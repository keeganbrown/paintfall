import { add, rotateY, type Vec3, vec3 } from '../math.ts';
import { furthestCrossing, standingSectorHeight } from './heights.ts';
import { rectDistance, type Sector, sectorDistance } from './outlines.ts';
import { type Shell, type Solid, STANDING, solidBounds } from './solids.ts';

/**
 * A patch of the map that part of a shape covers, and the height of its underside there. Whoever is in
 * the patch, and not entirely below that height, is hit when the shape comes down.
 */
export type Footprint = Spot & Outline;
type Spot = Readonly<{ x: number; z: number; yaw: number; bottom: number }>;
type Outline =
  | Readonly<{ kind: 'rect'; halfX: number; halfZ: number }>
  | Readonly<{ kind: 'disc'; radius: number }>
  | (Readonly<{ kind: 'sector' }> & Sector);

/** Signed distance across the map to a footprint's outline. */
export function footprintDistance(footprint: Footprint, x: number, z: number): number {
  const { yaw } = footprint;
  const dx = x - footprint.x;
  const dz = z - footprint.z;
  if (footprint.kind === 'disc') return Math.hypot(dx, dz) - footprint.radius;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const across = c * dx - s * dz;
  const along = s * dx + c * dz;
  return footprint.kind === 'rect'
    ? rectDistance(across, along, footprint.halfX, footprint.halfZ)
    : sectorDistance(across, along, footprint);
}

export const moveFootprint = (footprint: Footprint, { x, y, z }: Vec3): Footprint => ({
  ...footprint,
  x: footprint.x + x,
  z: footprint.z + z,
  bottom: footprint.bottom + y,
});

const known = new WeakMap<readonly Solid[], readonly Footprint[]>();

/**
 * The fewest patches that say where a shape would land on someone. A part directly over another
 * adds nothing. Remembered, because the same shape is asked about many times while a spot is found.
 */
export function footprintsOf(shape: readonly Solid[]): readonly Footprint[] {
  const remembered = known.get(shape);
  if (remembered) return remembered;
  // Largest and lowest first, as those are what others are most likely to be over.
  const all = shape
    .flatMap(patchesUnder)
    .sort((a, b) => a.bottom - b.bottom || reachOf(b) - reachOf(a));
  const needed: Footprint[] = [];
  for (const patch of all) if (!needed.some((other) => isOver(patch, other))) needed.push(patch);
  known.set(shape, needed);
  return needed;
}

const OVERLAP_TOLERANCE = 0.12;

/** Whether one patch lies within another that is no higher up. */
const isOver = (patch: Footprint, other: Footprint): boolean =>
  other.bottom <= patch.bottom &&
  (isHollow(patch) || isHollow(other) || isNear(patch, other)) &&
  rimOf(patch).every(({ x, z }) => footprintDistance(other, x, z) < OVERLAP_TOLERANCE);

const isHollow = ({ kind }: Footprint): boolean => kind === 'sector';
/** Unless its middle is within the other, there is no need to look at all of it. */
const isNear = (patch: Footprint, other: Footprint): boolean =>
  footprintDistance(other, patch.x, patch.z) < 0;

/** How far a footprint extends from its own middle. */
export function reachOf(footprint: Footprint): number {
  switch (footprint.kind) {
    case 'rect':
      return Math.hypot(footprint.halfX, footprint.halfZ);
    case 'disc':
      return footprint.radius;
    case 'sector':
      return footprint.outer;
  }
}

const RIM_POINTS = 12;

/** Points around the edge of a footprint, on the map. */
export function rimOf(footprint: Footprint): Vec3[] {
  const middle = vec3(footprint.x, 0, footprint.z);
  const place = (x: number, z: number): Vec3 => add(middle, rotateY(vec3(x, 0, z), footprint.yaw));
  const steps = Array.from({ length: RIM_POINTS }, (_, i) => i);
  switch (footprint.kind) {
    case 'rect': {
      const { halfX, halfZ } = footprint;
      return [-1, 0, 1].flatMap((i) => [-1, 0, 1].map((j) => place(i * halfX, j * halfZ)));
    }
    case 'disc':
      return steps.map((i) => {
        const angle = (2 * Math.PI * i) / RIM_POINTS;
        return place(footprint.radius * Math.cos(angle), footprint.radius * Math.sin(angle));
      });
    case 'sector':
      return steps.flatMap((i) => {
        const angle = footprint.halfAngle * ((2 * i) / (RIM_POINTS - 1) - 1);
        return [footprint.inner, footprint.outer].map((radius) =>
          place(radius * Math.sin(angle), -radius * Math.cos(angle)),
        );
      });
  }
}

function patchesUnder(solid: Solid): Footprint[] {
  const { yaw = 0, pitch = 0 } = solid;
  const { min, max } = solidBounds(solid);
  const upright = { x: solid.center.x, z: solid.center.z, yaw, bottom: min.y };
  switch (solid.kind) {
    case 'sphere':
      return [{ ...upright, kind: 'disc', radius: solid.radius }];
    case 'shell':
      if (pitch !== 0 && pitch !== Math.PI) break;
      return pitch === 0
        ? [{ ...upright, kind: 'disc', radius: (max.x - min.x) / 2 }]
        : discsUnderBowl(solid, upright);
    case 'cylinder':
      if (pitch !== 0) return strips(solid, solid.radius, solid.halfHeight, solid.radius);
      return [{ ...upright, kind: 'disc', radius: solid.radius * Math.max(1, solid.taper ?? 1) }];
    case 'box': {
      if (pitch !== 0) return strips(solid, solid.half.x, solid.half.y, solid.half.z);
      const widest = Math.max(1, solid.taper ?? 1);
      const { x, z } = solid.half;
      return [{ ...upright, kind: 'rect', halfX: x * widest, halfZ: z * widest }];
    }
    case 'arc': {
      if (pitch === STANDING) {
        return patchesAlong(solid, (x) => standingSectorHeight(solid, x, -1));
      }
      if (pitch === -STANDING) {
        return patchesAlong(solid, (x) => {
          const flipped = standingSectorHeight(solid, x, 1);
          return flipped === null ? null : -flipped;
        });
      }
      if (pitch !== 0) break;
      const { inner, outer, halfAngle } = solid;
      return [{ ...upright, kind: 'sector', inner, outer, halfAngle }];
    }
    case 'prism':
      if (pitch === STANDING) {
        return patchesAlong(solid, (x) => furthestCrossing(solid.loops, x, -1));
      }
  }
  // Nothing better to go on, so everything within its bounds.
  return [
    {
      ...{ kind: 'rect', yaw: 0, bottom: min.y },
      ...{ x: (min.x + max.x) / 2, z: (min.z + max.z) / 2 },
      ...{ halfX: (max.x - min.x) / 2, halfZ: (max.z - min.z) / 2 },
    },
  ];
}

/** Metres that an underside may rise by before a new patch is worthwhile. */
const PATCH_RISE = 0.9;
/** Undersides that rise a long way are cut into no more than this many heights. */
const MAX_HEIGHTS = 3;

/** The foot of a bowl, and then all of it, which is further up. */
function discsUnderBowl({ radius, halfThickness, halfAngle }: Shell, upright: Spot): Footprint[] {
  const outer = radius + halfThickness;
  const foot = Math.sqrt(outer ** 2 - Math.max(0, outer - PATCH_RISE) ** 2);
  const rim = radius * Math.sin(halfAngle) + halfThickness;
  if (foot >= rim) return [{ ...upright, kind: 'disc', radius: rim }];
  return [
    { ...upright, kind: 'disc', radius: foot },
    { ...upright, kind: 'disc', radius: rim, bottom: upright.bottom + PATCH_RISE },
  ];
}

/** Cuts something leaning into lengths, each with its own patch, so that what is overhead is known. */
function strips(solid: Solid, halfX: number, halfY: number, halfZ: number): Footprint[] {
  const { center, yaw = 0, pitch = 0 } = solid;
  const isTall = halfY > halfZ;
  const [long, short] = isTall ? [halfY, halfZ] : [halfZ, halfY];
  // The direction it is long in, and how far each length reaches along the map and down.
  const [run, rise] = isTall
    ? [Math.sin(pitch), Math.cos(pitch)]
    : [Math.cos(pitch), -Math.sin(pitch)];
  const count = Math.max(1, Math.ceil((2 * long * Math.abs(rise)) / PATCH_RISE));
  const isWorthCutting = Math.abs(run) * long > PATCH_RISE / 2;
  const lengths = isWorthCutting ? Math.min(count, MAX_STRIPS) : 1;
  const half = long / lengths;
  return Array.from({ length: lengths }, (_, i) => {
    const along = -long + half * (2 * i + 1);
    const middle = add(center, rotateY(vec3(0, along * rise, along * run), yaw));
    const below = Math.abs(rise) * half + Math.abs(run) * short;
    const halfLength = Math.abs(run) * half + Math.abs(rise) * short;
    return {
      ...{ kind: 'rect', x: middle.x, z: middle.z, yaw },
      ...{ bottom: middle.y - below, halfX, halfZ: halfLength },
    };
  });
}

const MAX_STRIPS = 5;
/** How finely the underside of something standing is looked at. */
const LOOK_STEP = 0.2;

/** Cuts something standing wherever its underside rises, such as beneath an arch. */
function patchesAlong(
  solid: Extract<Solid, { halfHeight: number }>,
  undersideAt: (x: number) => number | null,
): Footprint[] {
  const { center, yaw = 0, halfHeight } = solid;
  const { min, max } = solidBounds({ ...solid, center: vec3(0, 0, 0), yaw: 0 });
  const steps = Math.ceil((max.x - min.x) / LOOK_STEP);
  const width = (max.x - min.x) / steps;
  // Just inside each end of every step, and at its middle.
  const undersides = Array.from({ length: steps }, (_, i) =>
    [0.02, 0.5, 0.98].flatMap((t) => undersideAt(min.x + (i + t) * width) ?? []),
  );
  const all = undersides.flat();
  const rise = Math.max(PATCH_RISE, (Math.max(...all) - Math.min(...all)) / MAX_HEIGHTS);

  const patches: Footprint[] = [];
  let from = 0;
  let heights: number[] = [];
  const finish = (to: number): void => {
    if (heights.length > 0) {
      const halfX = ((to - from) * width) / 2;
      const { x, z } = add(center, rotateY(vec3(min.x + from * width + halfX, 0, 0), yaw));
      const bottom = center.y + Math.min(...heights);
      patches.push({ kind: 'rect', x, z, yaw, bottom, halfX, halfZ: halfHeight });
    }
    from = to;
    heights = [];
  };
  undersides.forEach((next, i) => {
    const together = [...heights, ...next];
    if (next.length === 0 || Math.max(...together) - Math.min(...together) > rise) finish(i);
    if (next.length === 0) from = i + 1;
    heights.push(...next);
  });
  finish(steps);
  return patches;
}
