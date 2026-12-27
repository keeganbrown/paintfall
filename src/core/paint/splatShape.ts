import {
  addScaled,
  clamp,
  cross,
  dot,
  length,
  normalize,
  scale,
  UP,
  type Vec3,
  vec3,
} from '../math.ts';
import { createRng, type Rng } from '../rng.ts';

/**
 * What thrown paint looks like from above, measured in splat radii. A round body with lobes, some
 * fingers flung out of it that end in beads, and a few drops that got away. Paint thrown at a slant
 * travels toward +x, so more of it is flung that way.
 */
export type SplatShape = Readonly<{ body: readonly Blob[]; drops: readonly Blob[] }>;

/** A round-ended stroke from (x, y) to (toX, toY), whose radius changes evenly along it. */
type Blob = Readonly<{
  x: number;
  y: number;
  toX: number;
  toY: number;
  radius: number;
  toRadius: number;
}>;

/** Nothing in a shape is further than this from its middle. */
export const SHAPE_REACH = 1.3;
/** This much of the middle is always covered. */
export const BODY_RADIUS = 0.7;

const LOBES = 5;
const FINGERS = 8;
const LOOSE_DROPS = 5;
/** How smoothly fingers grow out of the body. */
const WEBBING = 0.12;
/** How much further paint is flung forward than back. */
const FORWARD_BIAS = 0.1;
/** A paintball that hits at a slant smears, but not without limit. */
const MAX_STRETCH = 1.6;
const SMEAR = 0.45;
/** Below this, a splat is as good as round, and may as well point any way. */
const ROUND = 1.12;

export function createSplatShape(seed: number): SplatShape {
  const rng = createRng(seed);
  const body: Blob[] = [spot(0, 0, BODY_RADIUS)];
  const drops: Blob[] = [];
  for (let i = 0; i < LOBES; i++) {
    const angle = around(rng, i, LOBES);
    const radius = rng.range(0.26, 0.46);
    const out = rng.range(0.74, 0.86) - radius;
    body.push(spot(out * Math.cos(angle), out * Math.sin(angle), radius));
  }
  for (let i = 0; i < FINGERS; i++) {
    const angle = around(rng, i, FINGERS);
    // Squared, so that most fingers are stubby and only a few reach far.
    const flung = rng.next() ** 2;
    const tip = (0.82 + 0.32 * flung) * forward(angle);
    const bead = rng.range(0.035, 0.07) * (1.3 - 0.5 * flung);
    const neck = tip - bead;
    body.push(
      stroke(angle, 0.55, neck, rng.range(0.05, 0.12), bead * 0.6),
      stroke(angle, neck, neck, bead, bead),
    );
    // What a finger throws off flies on the way it was going.
    if (flung > 0.2) drops.push(drop(rng, angle + rng.range(-0.05, 0.05), tip + 0.05));
  }
  for (let i = 0; i < LOOSE_DROPS; i++) drops.push(drop(rng, around(rng, i, LOOSE_DROPS), 0.95));
  return { body, drops };
}

/** Drawn out in the direction that it flew, with its heavier end in front. */
function drop(rng: Rng, angle: number, nearest: number): Blob {
  const size = 0.012 + 0.045 * rng.next() ** 2;
  const length = size * rng.range(0.3, 2.5);
  const furthest = SHAPE_REACH - 0.03 - size - length;
  const from = Math.min(nearest * forward(angle) + 0.2 * rng.next(), furthest);
  return stroke(angle, from, from + length, size * 0.7, size);
}

const around = (rng: Rng, i: number, count: number): number =>
  ((i + rng.range(-0.42, 0.42)) / count) * 2 * Math.PI;

const forward = (angle: number): number => 1 + FORWARD_BIAS * Math.cos(angle);

const spot = (x: number, y: number, radius: number): Blob => ({
  ...{ x, y, toX: x, toY: y },
  ...{ radius, toRadius: radius },
});

const stroke = (
  angle: number,
  from: number,
  to: number,
  radius: number,
  toRadius: number,
): Blob => ({
  x: from * Math.cos(angle),
  y: from * Math.sin(angle),
  toX: to * Math.cos(angle),
  toY: to * Math.sin(angle),
  radius,
  toRadius,
});

/** How far inside the paint a point is; negative outside it. */
export function depthInside({ body, drops }: SplatShape, x: number, y: number): number {
  let depth = Number.NEGATIVE_INFINITY;
  for (const blob of body) {
    depth = smoothMax(depth, depthInBlob(blob, x, y, depth - WEBBING), WEBBING);
  }
  for (const drop of drops) depth = Math.max(depth, depthInBlob(drop, x, y, depth));
  return depth;
}

/** Gives up, returning minus infinity, if the point is less than `least` inside. */
function depthInBlob(blob: Blob, px: number, py: number, least: number): number {
  const { x, y, toX, toY, radius, toRadius } = blob;
  const furthest = Math.max(radius, toRadius) - least;
  if (furthest <= 0) return Number.NEGATIVE_INFINITY;
  const alongX = toX - x;
  const alongY = toY - y;
  const squared = alongX * alongX + alongY * alongY;
  const onward = (px - x) * alongX + (py - y) * alongY;
  const t = squared === 0 ? 0 : clamp(onward / squared, 0, 1);
  const dx = px - x - alongX * t;
  const dy = py - y - alongY * t;
  const distanceSquared = dx * dx + dy * dy;
  if (distanceSquared >= furthest * furthest) return Number.NEGATIVE_INFINITY;
  return radius + (toRadius - radius) * t - Math.sqrt(distanceSquared);
}

/** The larger of two values, but blending smoothly from one to the other where they are close. */
function smoothMax(a: number, b: number, blend: number): number {
  if (b <= a - blend) return a;
  if (a <= b - blend) return b;
  const overlap = 1 - Math.abs(a - b) / blend;
  return Math.max(a, b) + (overlap * overlap * blend) / 4;
}

/**
 * Which way along the surface a splat points. Its length is how many times longer than wide the
 * splat is. `turn`, in [0, 1), decides for paint that lands squarely and so has no direction.
 */
export function smearAxis(normal: Vec3, direction: Vec3, turn: number): Vec3 {
  const squareness = Math.abs(dot(normal, direction));
  const stretch = Math.min(1 + SMEAR * (1 / Math.max(squareness, 1e-3) - 1), MAX_STRETCH);
  if (stretch > ROUND) {
    const onward = addScaled(direction, normal, -dot(direction, normal));
    return scale(normalize(onward), stretch);
  }
  const sideways = normalize(cross(normal, Math.abs(normal.y) < 0.9 ? UP : vec3(1, 0, 0)));
  const angle = turn * 2 * Math.PI;
  return addScaled(scale(sideways, Math.cos(angle)), cross(normal, sideways), Math.sin(angle));
}

/** How far a smeared splat reaches, in radii. Smearing keeps its area the same. */
export const reachOf = (axis: Vec3): number => SHAPE_REACH * Math.sqrt(length(axis));

/**
 * Paint folds over edges. This finds the point on a flat splat that ends up at `offset` from its middle,
 * on a surface that faces `normal`. What has gone over an edge carries on the way the surface goes, and
 * partly straight out from the middle, so that it does not break up where the edge is rounded off by
 * many small faces. What is only set back, or stands out, but faces the same way, is hardly moved.
 *
 * All of that changes smoothly with which way the surface faces, or curved walls would show their faces.
 * The point is as far from the middle as the offset is, give or take nothing that shows, so all that
 * could be seen of a splat lies within its reach. The shader does the same.
 */
export function unfold(offset: Vec3, facing: Vec3, normal: Vec3): Vec3 {
  const height = dot(offset, facing);
  const flat = addScaled(offset, facing, -height);
  const outward = addScaled(normal, facing, -dot(normal, facing));
  const over = scale(outward, -height);
  // A surface that faces back past the middle, such as the far side of a column, would fold inward.
  const inward = Math.max(-dot(over, flat), 0) / Math.max(dot(flat, flat), 1e-6);
  const onward = addScaled(over, flat, 1 + 2 * inward);
  const setBack = length(offset) - length(flat);
  const further = setBack + (Math.abs(height) - setBack) * length(outward);
  return addScaled(flat, onward, further / Math.max(length(onward), 1e-6));
}

/** Whether a point on the surface is under the part of a splat that is always covered. */
export function isUnderBody(point: Vec3, middle: Vec3, axis: Vec3, radius: number): boolean {
  return isInBody(point.x - middle.x, point.y - middle.y, point.z - middle.z, axis, radius);
}

/** The same, for an offset from the middle that has been unfolded. */
export function isInBody(x: number, y: number, z: number, axis: Vec3, radius: number): boolean {
  const stretch = Math.sqrt(dot(axis, axis));
  const along = (x * axis.x + y * axis.y + z * axis.z) / stretch;
  const acrossSquared = x * x + y * y + z * z - along * along;
  return (along * along) / stretch + acrossSquared * stretch < (BODY_RADIUS * radius) ** 2;
}
