import { addScaled, cross, length, normalize, scale, UP, type Vec3, ZERO } from '../math.ts';
import type { Layer } from './layers.ts';
import { reachOf } from './splatShape.ts';

/** Paint on a surface, as it is stored. */
export type Mark = Readonly<{
  position: Vec3;
  /** Nothing of it is further than this from its position. */
  reach: number;
  normal: Vec3;
  radius: number;
  /** See `smearAxis`. */
  axis: Vec3;
  hue: number;
  layer: Layer;
  /** What it looked like before the latest paint pooled into it. New marks grow from nothing. */
  oldRadius: number;
  oldHue: number;
  /** Level time when the latest and the first paint hit. */
  hitAt: number;
  bornAt: number;
}>;

/** Drips run down surfaces at least this steep, as far as this many radii below the middle. */
export const DRIP_STEEPNESS = 0.7;
export const DRIP_REACH = 1.75;

/** Surfaces are looked up in the cell just in front of them. The shader does the same. */
export const LOOKUP_LIFT = 0.01;

/** How far from its middle a mark can reach, drips and all. */
export function reachOfMark(normal: Vec3, axis: Vec3, radius: number): number {
  return radius * Math.max(reachOf(axis), isSteep(normal) ? DRIP_REACH : 0);
}

const isSteep = (normal: Vec3): boolean => Math.abs(normal.y) < DRIP_STEEPNESS;

/** What places on a mark are measured from, and along, in metres. */
export type Frame = Readonly<{ middle: Vec3; along: Vec3; across: Vec3; side: Vec3; fall: Vec3 }>;

export function frameOf({ position, normal, axis, radius }: Mark): Frame {
  const stretch = Math.sqrt(length(axis));
  const forward = normalize(axis);
  const fallLine = isSteep(normal) ? addScaled(scale(UP, -1), normal, normal.y) : ZERO;
  const fall = scale(normalize(fallLine), radius);
  return {
    // Lifted into the cell that it is looked up in.
    middle: addScaled(position, normal, LOOKUP_LIFT),
    along: scale(forward, radius * stretch),
    across: scale(cross(normal, forward), radius / stretch),
    side: cross(normal, fall),
    fall,
  };
}
