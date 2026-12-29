import { add, rotateY, type Vec3, vec3 } from '../math.ts';
import type { Rng } from '../rng.ts';
import type { Loop, Point } from '../terrain/outlines.ts';
import {
  type Arc,
  type Box,
  type Cylinder,
  type Prism,
  type Solid,
  STANDING,
} from '../terrain/solids.ts';
import type { Shape } from './placement.ts';

/** Ways to put stones together, shared by everything built. */

/** Height of a stair. People walk up steps this high without having to climb. */
export const RISER = 0.28;
/**
 * The furthest that anything meant to be climbed may stick out over what is below it. Someone on a flat
 * screen, who can only push upward, gets stuck beneath more than this.
 */
export const LIP = 0.11;
const BEVEL = 0.04;

type Look<T> = Partial<Omit<T, 'kind' | 'center' | 'half' | 'radius' | 'halfHeight'>>;

/** A cut stone standing on `base`, the middle of its underside. */
export const block = (
  base: Vec3,
  halfX: number,
  height: number,
  halfZ: number,
  look: Look<Box> = {},
): Box => ({
  kind: 'box',
  center: add(base, vec3(0, height / 2, 0)),
  half: vec3(halfX, height / 2, halfZ),
  yaw: 0,
  bevel: Math.min(BEVEL, height / 4, halfX / 3, halfZ / 3),
  ...look,
});

/** A round stone standing on `base`. */
export const drum = (
  base: Vec3,
  radius: number,
  height: number,
  look: Look<Cylinder> = {},
): Cylinder => ({
  kind: 'cylinder',
  center: add(base, vec3(0, height / 2, 0)),
  radius,
  halfHeight: height / 2,
  ...look,
});

/** A wall in the shape of a profile seen from the front, `halfDepth` thick either side of `base`. */
export const profiled = (base: Vec3, loops: readonly Loop[], halfDepth: number): Prism => ({
  kind: 'prism',
  center: base,
  pitch: STANDING,
  loops,
  halfHeight: halfDepth,
});

/** An arch around `center`. */
export const arch = (
  center: Vec3,
  inner: number,
  outer: number,
  halfDepth: number,
  halfAngle = Math.PI / 2,
): Arc => ({
  ...{ kind: 'arc', center, pitch: STANDING },
  ...{ inner, outer, halfAngle, halfHeight: halfDepth },
});

/** A point on a profile: metres to the right, and metres up. */
export const at = (x: number, up: number): Point => ({ x, z: -up });

export const moved = (shape: Shape, by: Vec3): Shape =>
  shape.map((solid) => ({ ...solid, center: add(solid.center, by) }));

/** Turns a shape to the left about the upright axis. */
export const turned = (shape: Shape, yaw: number): Shape =>
  shape.map((solid) => ({
    ...solid,
    center: rotateY(solid.center, yaw),
    yaw: (solid.yaw ?? 0) + yaw,
  }));

/** Metres around a column from one flute to the next. */
const FLUTE_SPACING = 0.3;
export const flutesFor = (radius: number): number =>
  Math.min(36, Math.max(10, Math.round((2 * Math.PI * radius) / FLUTE_SPACING)));

const ARCH_FACETS = 12;

/** Up one side of a round-headed opening, over the top, and down the other. */
export function archedOpening(left: number, right: number, springing: number, foot = 0): Loop {
  const middle = (left + right) / 2;
  const radius = (right - left) / 2;
  const head = Array.from({ length: ARCH_FACETS + 1 }, (_, i) => {
    const angle = Math.PI * (1 - i / ARCH_FACETS);
    return at(middle + radius * Math.cos(angle), springing + radius * Math.sin(angle));
  });
  return [at(left, foot), ...head, at(right, foot)];
}

/**
 * The top edge of a wall that has lost stones, from `from` at full height down to `lowest` at `to`,
 * one course at a time.
 */
export function brokenEdge(
  rng: Rng,
  from: number,
  to: number,
  height: number,
  lowest: number,
): Point[] {
  const courses = Math.max(2, Math.round((height - lowest) / rng.range(0.45, 0.8)));
  const shares = Array.from({ length: courses }, () => rng.range(0.4, 1.6));
  const total = shares.reduce((a, b) => a + b, 0);
  let x = from;
  return shares.flatMap((share, i) => {
    const up = height - ((height - lowest) * i) / courses;
    const start = x;
    x += ((to - from) * share) / total;
    return i === 0 ? [at(x, up)] : [at(start, up), at(x, up)];
  });
}

/** A flight of steps rising toward -z, whose lowest step starts at `base`. Each lies on the last. */
export function flight(
  base: Vec3,
  halfWidth: number,
  count: number,
  tread: number,
  landing = tread,
): Solid[] {
  const back = base.z - (count - 1) * tread - landing;
  return Array.from({ length: count }, (_, i) => {
    const front = base.z - i * tread;
    const middle = vec3(base.x, base.y + i * RISER, (front + back) / 2);
    return block(middle, halfWidth, RISER, (front - back) / 2);
  });
}

export const chance = (rng: Rng, share: number): boolean => rng.next() < share;
/** Whole numbers from 0, `count` of them. */
export const upTo = (count: number): number[] => Array.from({ length: count }, (_, i) => i);
/** `count` values spread evenly either side of zero. */
export const spread = (count: number, spacing: number): number[] =>
  upTo(count).map((i) => (i - (count - 1) / 2) * spacing);

/** A wall that goes around `center`, bowed away from the viewer. */
export const curved = (
  { x, y, z }: { x: number; y: number; z: number },
  up: number,
  height: number,
  inner: number,
  outer: number,
  halfAngle: number,
): Solid => ({
  ...{ kind: 'arc', center: vec3(x, y + up + height / 2, z) },
  ...{ inner, outer, halfAngle, halfHeight: height / 2 },
});
