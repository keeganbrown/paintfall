import { vec3 } from '../math.ts';
import type { Rng } from '../rng.ts';
import { inset, type Loop, loopsDistance, type Point } from '../terrain/outlines.ts';
import type { Prism, Solid } from '../terrain/solids.ts';
import { archedOpening, at, block, chance, profiled, RISER, upTo } from './masonry.ts';
import type { Shape } from './placement.ts';

/** What islands are made of below the floor: a ragged outline, a stepped edge, a cliff, and torn roots. */

/** A round patch of the map that must have ground on it. */
export type Ground = Readonly<{ x: number; z: number; radius: number }>;

export type Extent = Readonly<{ halfWidth: number; halfLength: number }>;

const THICKNESS = 14;
/** The edge goes down in steps, so that it is seen, and felt, before it is too late. */
const EDGE_STEPS = 2;
const EDGE_TREAD = 0.45;
/** How far in from the outline the floor proper starts. */
export const EDGE_WIDTH = EDGE_STEPS * EDGE_TREAD;
/** How far down the sides go straight before the island starts to narrow. */
const CLIFF = 4.5;
/** How many steps lead down into a sunken court. */
const COURT_STEPS = 5;

const OUTLINE_ATTEMPTS = 12;

/**
 * An outline with shaped corners, and bays bitten out of its sides unless `keepsSides`. There is land
 * wherever `grounds` says there must be.
 */
export function coastline(
  rng: Rng,
  extent: Extent,
  grounds: readonly Ground[],
  ruin: number,
  keepsSides: boolean,
): Loop {
  for (let i = 0; i < OUTLINE_ATTEMPTS; i++) {
    const outline = ragged(rng, extent, ruin, keepsSides);
    if (isLand(outline, grounds)) return outline;
  }
  return CORNERS.flatMap((corner) => cutCorner(corner, extent, 'sliced', 2, 2));
}

const isLand = (outline: Loop, grounds: readonly Ground[]): boolean =>
  grounds.every(({ x, z, radius }) => loopsDistance(x, z, [outline]) < -radius);

type Corner = Readonly<{ x: 1 | -1; z: 1 | -1 }>;
/** Near left, far left, far right, near right. */
const CORNERS: readonly Corner[] = [
  { x: -1, z: 1 },
  { x: -1, z: -1 },
  { x: 1, z: -1 },
  { x: 1, z: 1 },
];

const CUTS = ['square', 'sliced', 'notched', 'rounded', 'scooped'] as const;
type Cut = (typeof CUTS)[number];

type Shaping = Readonly<{ cut: Cut; across: number; along: number }>;

function ragged(rng: Rng, extent: Extent, ruin: number, keepsSides: boolean): Loop {
  const shaping = (): Shaping => ({
    cut: rng.pick([...CUTS]),
    across: rng.range(2.5, 5 + 1.5 * ruin),
    along: keepsSides ? rng.range(2, 3) : rng.range(3, 7 + 2 * ruin),
  });
  // Laid out with both sides alike, until something breaks off.
  const [near, far] = [shaping(), shaping()];
  const [nearLeft, farLeft, farRight, nearRight] = [near, far, far, near].map((planned, i) => {
    const { cut, across, along } = chance(rng, ruin) ? shaping() : planned;
    return cutCorner(CORNERS[i] as Corner, extent, cut, across, along);
  }) as [Point[], Point[], Point[], Point[]];
  const bay = (side: 1 | -1, corners: Point[]): Point[] => {
    if (keepsSides || !chance(rng, 0.35 + 0.5 * ruin)) return [];
    const along = corners.filter(({ x }) => x === side * extent.halfWidth).map(({ z }) => z);
    const near = along.filter((z) => z > 0).reduce((a, b) => Math.min(a, b), extent.halfLength);
    const far = along.filter((z) => z < 0).reduce((a, b) => Math.max(a, b), -extent.halfLength);
    return biteSide(rng, extent.halfWidth, side, { near, far }, ruin);
  };
  const left = bay(-1, [...nearLeft, ...farLeft]);
  const right = bay(1, [...farRight, ...nearRight]);
  return [...nearLeft, ...left, ...farLeft, ...farRight, ...right, ...nearRight];
}

const CURVE_FACETS = 6;

/** Points around a corner with a piece `across` by `along` missing. */
function cutCorner(
  { x, z }: Corner,
  { halfWidth, halfLength }: Extent,
  cut: Cut,
  across: number,
  along: number,
): Point[] {
  const corner = { x: x * halfWidth, z: z * halfLength };
  const onEnd = { x: corner.x - x * across, z: corner.z };
  const onSide = { x: corner.x, z: corner.z - z * along };
  // Outlines go around with the left side coming after the near one.
  const [from, to] = x * z < 0 ? [onEnd, onSide] : [onSide, onEnd];
  const inner = { x: onEnd.x, z: onSide.z };
  switch (cut) {
    case 'square':
      return [corner];
    case 'sliced':
      return [from, to];
    case 'notched':
      return [from, inner, to];
    case 'rounded':
      return curve(from, to, inner);
    case 'scooped':
      return curve(from, to, corner);
  }
}

/** A quarter of an ellipse between two points, with its middle at a third. */
const curve = (from: Point, to: Point, middle: Point): Point[] =>
  upTo(CURVE_FACETS + 1).map((i) => {
    const angle = (Math.PI / 2) * (i / CURVE_FACETS);
    const [a, b] = [Math.cos(angle), Math.sin(angle)];
    return {
      x: middle.x + a * (from.x - middle.x) + b * (to.x - middle.x),
      z: middle.z + a * (from.z - middle.z) + b * (to.z - middle.z),
    };
  });

/** Straight side to leave on either side of a bay. */
const BAY_SHOULDER = 2.5;

/** A bay in the left (-1) or right side: square, round, or going in by steps. */
function biteSide(
  rng: Rng,
  halfWidth: number,
  side: 1 | -1,
  { near, far }: { near: number; far: number },
  ruin: number,
): Point[] {
  const widest = (near - far) / 2 - BAY_SHOULDER;
  if (widest < 1.8) return [];
  const half = Math.min(widest, rng.range(1.8, 2.8 + 2 * ruin));
  const depth = rng.range(2, 3.5 + 3 * ruin);
  const middle = rng.range(far + BAY_SHOULDER + half, near - BAY_SHOULDER - half);
  // The left side is followed away from the viewer, and the right side back again.
  const point = (along: number, inward: number): Point => ({
    x: side * (halfWidth - inward * depth),
    z: middle + side * along * half,
  });
  switch (rng.int(0, 2)) {
    case 0:
      return [point(-1, 0), point(-1, 1), point(1, 1), point(1, 0)];
    case 1:
      return upTo(2 * CURVE_FACETS + 1).map((i) => {
        const angle = (Math.PI * i) / (2 * CURVE_FACETS);
        return point(-Math.cos(angle), Math.sin(angle));
      });
    default:
      return [
        point(-1, 0),
        point(-1, 0.5),
        point(-0.3, 0.5),
        point(-0.3, 1),
        point(1, 1),
        point(1, 0),
      ];
  }
}

/** Everything below the floor, which is at 0. `court` is where it is sunk, down steps on every side. */
export function bedrock(rng: Rng, extent: Extent, outline: Loop, court: Loop | null): Shape {
  const layers = court ? COURT_STEPS : EDGE_STEPS;
  const steps = upTo(layers).map((i): Solid => {
    const edge = inset(outline, Math.max(0, EDGE_STEPS - i) * EDGE_TREAD);
    const loops = court ? [edge, inset(court, i * EDGE_TREAD)] : [edge];
    return layer(loops, -(i + 1) * RISER, -i * RISER);
  });
  return [...steps, layer([outline], -CLIFF, -layers * RISER), ...roots(rng, extent, outline)];
}

const layer = (loops: readonly Loop[], from: number, to: number): Prism => ({
  kind: 'prism',
  center: vec3(0, (from + to) / 2, 0),
  loops,
  halfHeight: (to - from) / 2,
});

/** Where an island was torn from whatever it stood on. Seen from below, or on the way down. */
function roots(rng: Rng, { halfWidth, halfLength }: Extent, outline: Loop): Solid[] {
  const waist = 0.62;
  const depth = rng.range(3, 4.5);
  const neck: Prism = {
    ...layer([outline.map(({ x, z }) => ({ x: x * waist, z: z * waist }))], -CLIFF - depth, -CLIFF),
    taper: 0.96 / waist,
  };
  const count = rng.int(4, 6);
  const hanging = upTo(count).map((i) => {
    // The first hangs lowest, which makes every island as deep as every other.
    const bottom = i === 0 ? THICKNESS : rng.range(CLIFF + depth, THICKNESS - 1);
    const height = bottom - CLIFF - 0.5;
    const half = rng.range(1, 2.4);
    const spot = vec3(
      rng.range(-0.42, 0.42) * halfWidth,
      -bottom,
      rng.range(-0.42, 0.42) * halfLength,
    );
    const look = { taper: rng.range(1.5, 2.4), yaw: rng.range(-0.3, 0.3) };
    return block(spot, half, height, half * rng.range(0.7, 1.4), look);
  });
  return [neck, ...hanging];
}

const FRIEZE_RELIEF = 0.28;
const FRIEZE_BAY = 2.8;

/** A row of blind arches along the near cliff, for whoever is gliding toward it to paint and climb. */
export function frieze(extent: Extent, outline: Loop): Solid[] {
  const near = outline.filter(({ z }) => z === extent.halfLength).map(({ x }) => x);
  const [left, right] = [Math.min(...near) + 0.4, Math.max(...near) - 0.4];
  const bays = Math.floor((right - left) / FRIEZE_BAY);
  const [bottom, top] = [-CLIFF + 0.2, -EDGE_STEPS * RISER - 0.15];
  const bay = (right - left) / bays;
  const pier = 0.36;
  const springing = top - 0.35 - (bay / 2 - pier);
  const arches = upTo(bays).flatMap((i) =>
    archedOpening(left + i * bay + pier, left + (i + 1) * bay - pier, springing, bottom),
  );
  const wall = [at(left, bottom), ...arches, at(right, bottom), at(right, top), at(left, top)];
  return [profiled(vec3(0, 0, extent.halfLength), [wall], FRIEZE_RELIEF)];
}

/** Corners that have broken off but not yet fallen, a stride away from where they belong. */
export function islets(
  rng: Rng,
  { halfWidth, halfLength }: Extent,
  outline: Loop,
  ruin: number,
): Shape[] {
  return CORNERS.flatMap(({ x, z }): Shape[] => {
    const corner = { x: x * halfWidth, z: z * halfLength };
    const missing = loopsDistance(corner.x, corner.z, [outline]);
    if (missing < 1.8 || !chance(rng, 0.35 + 0.5 * ruin)) return [];
    const half = Math.min(1.9, 0.55 * missing);
    const drift = rng.range(0.2, 0.9);
    const top = rng.range(-0.8, 0.5);
    const middle = { x: corner.x - x * (half - drift), z: corner.z - z * (half - drift) };
    const depth = rng.range(2.5, 5);
    const look = { yaw: rng.range(-0.25, 0.25) };
    return [
      [
        block(vec3(middle.x, top - RISER, middle.z), half - 0.3, RISER, half - 0.3, look),
        block(vec3(middle.x, top - RISER - 1, middle.z), half, 1, half, look),
        block(vec3(middle.x, top - RISER - 1 - depth, middle.z), 0.4 * half, depth, 0.4 * half, {
          ...look,
          taper: 2.3,
        }),
      ],
    ];
  });
}
