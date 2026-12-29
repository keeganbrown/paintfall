import { lerp, type Vec3, vec3 } from '../math.ts';
import type { Rng } from '../rng.ts';
import { footprintDistance, footprintsOf, rimOf } from '../terrain/footprint.ts';
import { type Loop, loopsDistance } from '../terrain/outlines.ts';
import {
  bedrock,
  coastline,
  EDGE_WIDTH,
  type Extent,
  frieze,
  type Ground,
  islets,
} from './coastline.ts';
import {
  block,
  chance,
  curved,
  drum,
  flight,
  flutesFor,
  moved,
  RISER,
  spread,
  turned,
  upTo,
} from './masonry.ts';
import { FAMILIES } from './pieces.ts';
import type { Island, Shape } from './placement.ts';

/**
 * Islands are broken-off parts of one great building, each laid out as a different kind of place.
 * Whatever else has crumbled, there is always open ground from where a player lands to where they need
 * to go next.
 */
export type Ways = Readonly<{
  /** Ground that must be level, and have nothing on it. */
  level: readonly Ground[];
  /** Ground to walk along. It may have steps in it, but nothing standing on it. */
  open: readonly Ground[];
  /** Whether something may stand where it is, or would hide what should be seen. */
  canStand: (shape: Shape) => boolean;
}>;

type Site = Extent &
  Readonly<{
    rng: Rng;
    ruin: number;
    /** Where the path is, from left to right, at some distance from the middle. */
    lane: (z: number) => number;
    /** The part between what has to stay level: its middle and half its length. */
    clearing: Readonly<{ z: number; half: number }>;
  }>;

type Plan = Readonly<{
  /** Outline of a part of the floor that is sunk. */
  court?: Loop;
  /** Something low enough to walk over, and what stands on it. */
  platform?: Readonly<{ steps: Shape; ruins: readonly Shape[] }>;
  /** Things that stand on the floor, and are walked around. */
  ruins: readonly Shape[];
}>;

/** Whether a kind of place reaches out to its sides, so that they need to be whole. */
type Kind = Readonly<{ keepsSides: boolean; plan: (site: Site) => Plan }>;

/** How far apart the patches of ground along a path are. */
const STRIDE = 2;

export function groundAlong(from: Vec3, to: Vec3, radius: number): Ground[] {
  const count = Math.ceil(Math.hypot(to.x - from.x, to.z - from.z) / STRIDE);
  return upTo(count + 1).map((i) => {
    const { x, z } = lerp(from, to, count === 0 ? 0 : i / count);
    return { x, z, radius };
  });
}

/** `kind` picks the sort of place it is. `ruin` is from 0, for well kept, to 1, for mostly gone. */
export function buildIsland(
  rng: Rng,
  island: Island,
  ways: Ways,
  kind: number,
  ruin: number,
): Shape {
  const { center, halfWidth, halfLength } = island;
  const extent = { halfWidth, halfLength };
  const local = ({ x, z, radius }: Ground): Ground => ({
    x: x - center.x,
    z: z - center.z,
    radius,
  });
  const [level, open] = [ways.level.map(local), ways.open.map(local)];
  const everywhere = [...level, ...open];
  const { keepsSides, plan } = KINDS[kind % KINDS.length] as Kind;
  const outline = coastline(rng, extent, everywhere, ruin, keepsSides);
  const lane = (z: number): number =>
    everywhere.reduce((a, b) => (Math.abs(b.z - z) < Math.abs(a.z - z) ? b : a)).x;
  const clearing = clearingOf(level, halfLength);
  const { court, platform, ruins } = plan({ ...extent, rng, ruin, lane, clearing });

  const hollow = court && isCourtClear(court, level, outline) ? court : null;
  const isOnLand = (shape: Shape): boolean =>
    footprintsOf(shape)
      .flatMap(rimOf)
      .every(
        ({ x, z }) =>
          loopsDistance(x, z, [outline]) < -EDGE_WIDTH &&
          (hollow === null || loopsDistance(x, z, [hollow]) > 0.3),
      );
  const isKept = (shape: Shape): boolean =>
    isOnLand(shape) &&
    isClearOf(shape, everywhere) &&
    ways.canStand(moved(shape, center)) &&
    !chance(rng, 0.2 * ruin);
  const hasPlatform = platform && isOnLand(platform.steps) && isClearOf(platform.steps, level);
  return moved(
    [
      ...bedrock(rng, extent, outline, hollow),
      ...frieze(extent, outline),
      ...islets(rng, extent, outline, ruin).flat(),
      ...(hasPlatform ? [...platform.steps, ...platform.ruins.filter(isKept).flat()] : []),
      ...ruins.filter(isKept).flat(),
    ],
    center,
  );
}

/** From the furthest thing that must stay level at the far end, to the nearest at the near end. */
function clearingOf(level: readonly Ground[], halfLength: number): { z: number; half: number } {
  const margin = 0.7;
  const far = level.filter(({ z }) => z < 0).map(({ z, radius }) => z + radius + margin);
  const near = level.filter(({ z }) => z > 0).map(({ z, radius }) => z - radius - margin);
  const from = Math.max(margin + EDGE_WIDTH - halfLength, ...far);
  const to = Math.min(halfLength - margin - EDGE_WIDTH, ...near);
  return { z: (from + to) / 2, half: (to - from) / 2 };
}

const isClearOf = (shape: Shape, grounds: readonly Ground[]): boolean =>
  footprintsOf(shape).every((footprint) =>
    grounds.every(({ x, z, radius }) => footprintDistance(footprint, x, z) > radius),
  );

const isCourtClear = (court: Loop, level: readonly Ground[], outline: Loop): boolean =>
  level.every(({ x, z, radius }) => loopsDistance(x, z, [court]) > radius) &&
  court.every(({ x, z }) => loopsDistance(x, z, [outline]) < -1.5);

const place = (shape: Shape, x: number, z: number, yaw = 0, y = 0): Shape =>
  moved(turned(shape, yaw), vec3(x, y, z));

/** Facing in from the left (-1) or right side. */
const inward = (side: number): number => (-side * Math.PI) / 2;
const SIDES = [-1, 1] as const;
/** Room to leave beside the path. */
const PATH_CLEARANCE = 3.2;

/** A low platform between two rows of columns and plinths. */
function forum({ rng, halfWidth, halfLength, clearing }: Site): Plan {
  const [halfX, halfZ] = [0.58 * halfWidth, Math.min(6.5, clearing.half) - 0.5];
  const { z } = clearing;
  const steps = [
    block(vec3(0, 0, z), halfX + 0.5, RISER, halfZ + 0.5),
    block(vec3(0, RISER, z), halfX, RISER, halfZ),
  ];
  const isTallOutside = chance(rng, 0.5);
  const rows = SIDES.flatMap((side) =>
    spread(3, 0.72 * halfZ).map((along, i) => {
      const build = (i === 1) === isTallOutside ? FAMILIES.pedestal : FAMILIES.column;
      return place(build(rng, 0.9), side * (halfX - 1.4), z + along, 0, 2 * RISER);
    }),
  );
  const gate = FAMILIES.moonGate(rng, 1.5);
  return {
    platform: { steps, ruins: rows },
    ruins: [place(gate, 0.72 * halfWidth, -0.62 * halfLength, 0.5)],
  };
}

/** A floor sunk between two broken colonnades. */
function court({ rng, halfWidth, clearing }: Site): Plan {
  const halfX = rng.range(0.34, 0.44) * halfWidth;
  const halfZ = clearing.half * rng.range(0.75, 0.95);
  const isRound = chance(rng, 0.4);
  const corners = isRound ? upTo(16) : [2, 6, 10, 14];
  const reach = isRound ? 1 : Math.SQRT2;
  const hollow = corners.map((i) => {
    const angle = (Math.PI * i) / 8;
    const [x, z] = [reach * halfX * Math.cos(angle), reach * halfZ * Math.sin(angle)];
    return { x, z: clearing.z + z };
  });
  const colonnades = SIDES.map((side) =>
    place(FAMILIES.colonnade(rng, 1.15), side * (halfX + 2.6), clearing.z, inward(side)),
  );
  return { court: hollow, ruins: colonnades };
}

/** A round platform ringed with columns, some still joined overhead. */
function rotunda({ rng, halfWidth, ruin, clearing }: Site): Plan {
  const radius = Math.min(0.55 * halfWidth, clearing.half);
  const steps = upTo(3).map((i) => drum(vec3(0, i * RISER, clearing.z), radius - 0.5 * i, RISER));
  const floor = 3 * RISER;
  const count = 10;
  const height = rng.range(3.2, 4.4);
  const ring = radius - 1.9;
  const column = 0.34;
  const joints = upTo(count).map(() => chance(rng, 0.8 - 0.4 * ruin));
  const columns = joints.map((isWhole, i) => {
    const angle = (2 * Math.PI * i) / count;
    const base = vec3(-ring * Math.sin(angle), floor, clearing.z - ring * Math.cos(angle));
    const up = isWhole ? height : height * rng.range(0.2, 0.7);
    const foot = drum(base, column + 0.14, 0.2);
    const shaft = drum(base, column, up, { flutes: flutesFor(column), taper: 0.9 });
    const isJoined = isWhole && joints[(i + 1) % count];
    if (!isJoined) return [foot, shaft];
    const middle = vec3(0, floor + up, clearing.z);
    const beam = curved(middle, 0, 0.5, ring - 0.36, ring + 0.36, Math.PI / count + 0.06);
    return [foot, shaft, { ...beam, yaw: angle + Math.PI / count }];
  });
  return { platform: { steps, ruins: columns }, ruins: [] };
}

/** A hillside of terraces up one side, with a stair to each. */
function terraces({ rng, halfWidth, halfLength, lane }: Site): Plan {
  const side = lane(0) > 0 ? -1 : 1;
  const edge = halfWidth - EDGE_WIDTH - 0.2;
  const nearest = Math.max(...[-0.5, 0, 0.5].map((z) => side * lane(z * halfLength)));
  const deep = Math.min(3, (edge - nearest - PATH_CLEARANCE) / 3);
  const rise = 4 * RISER;
  const half = 0.6 * halfLength;
  const levels = upTo(3).flatMap((i) => {
    const reach = ((3 - i) * deep) / 2;
    const [x, long] = [side * (edge - reach), half - 1.7 * i];
    const stair = flight(vec3(x, i * rise, long - 1.2 * i + 1.1), 1, 3, 0.4, 0.4);
    return [block(vec3(x, i * rise, -1.2 * i), reach, rise, long), ...stair];
  });
  const crown = place(FAMILIES.obelisk(rng, 0.9), side * (edge - 0.5 * deep), -2.4, 0, 3 * rise);
  const seat = place(FAMILIES.exedra(rng, 1.1), -side * 0.68 * halfWidth, 0, inward(-side));
  return { ruins: [[...levels, ...crown], seat] };
}

/** Raised walks along both sides, beneath what is left of their arches. */
function cloister({ rng, halfWidth, halfLength }: Site): Plan {
  const deep = 2;
  const x = halfWidth - EDGE_WIDTH - 0.2 - deep;
  const half = halfLength - 4.2;
  const walks = SIDES.flatMap((side) => [
    block(vec3(side * (x - 0.3), 0, 0), deep + 0.3, RISER, half),
    block(vec3(side * x, RISER, 0), deep, RISER, half - 0.4),
  ]);
  const arches = SIDES.flatMap((side) =>
    spread(2, 1.05 * half).map((z) =>
      place(FAMILIES.arcade(rng, 0.95), side * (x - 0.6), z, inward(side), 2 * RISER),
    ),
  );
  return { platform: { steps: walks, ruins: arches }, ruins: [] };
}

/** What is left of a great room: walls with windows in them, and a way through. */
function hall({ rng, halfWidth, halfLength, lane }: Site): Plan {
  const x = 0.62 * halfWidth;
  const walls = SIDES.flatMap((side) =>
    spread(2, 0.8 * halfLength).map((z) =>
      place(FAMILIES.windowWall(rng, 1.35), side * x, z, inward(side)),
    ),
  );
  const across = -0.15 * halfLength;
  const ends = SIDES.map((side) =>
    place(FAMILIES.windowWall(rng, 0.9), lane(across) + side * 6, across, side === 1 ? 0 : Math.PI),
  );
  return { ruins: [...walls, ...ends] };
}

/** A field of blocks at every height, like stepping stones. */
function plinths({ rng, halfWidth, halfLength }: Site): Plan {
  const stones = spread(7, (1.7 * halfWidth) / 7).flatMap((x) =>
    spread(6, (1.7 * halfLength) / 6).flatMap((z): Shape[] => {
      if (chance(rng, 0.25)) return [];
      const half = rng.range(0.7, 1.2);
      const height = RISER * rng.int(1, 7);
      const stone = [
        block(vec3(0, 0, 0), half, height, half),
        block(vec3(0, height, 0), half - 0.14, 0.12, half - 0.14),
      ];
      const yaw = chance(rng, 0.25) ? Math.PI / 4 : 0;
      return [place(stone, x + rng.range(-0.3, 0.3), z + rng.range(-0.3, 0.3), yaw)];
    }),
  );
  return { ruins: stones };
}

const KINDS: readonly Kind[] = [
  { plan: forum, keepsSides: false },
  { plan: court, keepsSides: false },
  { plan: rotunda, keepsSides: false },
  { plan: terraces, keepsSides: true },
  { plan: cloister, keepsSides: true },
  { plan: hall, keepsSides: false },
  { plan: plinths, keepsSides: false },
];

export const KINDS_OF_PLACE = KINDS.length;
