import { add, scale, sub, type Vec3, vec3 } from '../math.ts';
import {
  flutedDistance,
  type Loop,
  loopsDistance,
  type Sector,
  sectorDistance,
} from './outlines.ts';

/** How a solid is turned: first tipped away from the viewer by `pitch`, then turned left by `yaw`. */
type Pose = Readonly<{ center: Vec3; yaw?: number; pitch?: number }>;
/** How wide the top is, as a share of the bottom. Nothing in between bulges. */
type Tapered = Readonly<{ taper?: number }>;

/** Sharp, or with its edges taken off by `bevel` metres. */
export type Box = Pose & Tapered & Readonly<{ kind: 'box'; half: Vec3; bevel?: number }>;
/** `flutes` is how many grooves run up its side. */
export type Cylinder = Pose &
  Tapered &
  Readonly<{ kind: 'cylinder'; radius: number; halfHeight: number; flutes?: number }>;
export type Sphere = Pose & Readonly<{ kind: 'sphere'; radius: number }>;
/** A curved wall, or an arch when stood up. */
export type Arc = Pose & Sector & Readonly<{ kind: 'arc'; halfHeight: number }>;
/** Any outline, with holes if there is more than one loop. Stood up, it is a wall with a profile. */
export type Prism = Pose &
  Tapered &
  Readonly<{ kind: 'prism'; loops: readonly Loop[]; halfHeight: number }>;
/** Part of a hollow ball: everything within `halfAngle` of its top. Its rim is rounded. */
export type Shell = Pose &
  Readonly<{ kind: 'shell'; radius: number; halfThickness: number; halfAngle: number }>;

/** The building blocks of the world. */
export type Solid = Box | Cylinder | Sphere | Arc | Prism | Shell;

export type Bounds = Readonly<{ min: Vec3; max: Vec3 }>;

/** The pitch that stands an outline up, so that what was ahead (-z) points up. */
export const STANDING = Math.PI / 2;

/**
 * Distance from `p` to the solid's surface; negative inside. Exact for most solids. Where it is not, it
 * errs toward the surface, so that a step of this length never passes through anything.
 */
export function solidDistance(solid: Solid, p: Vec3): number {
  const { center, yaw, pitch } = solid;
  let x = p.x - center.x;
  let y = p.y - center.y;
  let z = p.z - center.z;
  if (yaw) {
    const c = Math.cos(yaw);
    const s = Math.sin(yaw);
    [x, z] = [c * x - s * z, s * x + c * z];
  }
  if (pitch) {
    const c = Math.cos(pitch);
    const s = Math.sin(pitch);
    [y, z] = [c * y + s * z, c * z - s * y];
  }
  return localDistance(solid, x, y, z);
}

function localDistance(solid: Solid, x: number, y: number, z: number): number {
  switch (solid.kind) {
    case 'box': {
      const { half, bevel = 0, taper = 1 } = solid;
      if (taper !== 1) return taperedBoxDistance(half, taper, bevel, x, y, z);
      const dx = Math.abs(x) - half.x + bevel;
      const dy = Math.abs(y) - half.y + bevel;
      const dz = Math.abs(z) - half.z + bevel;
      const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0), Math.max(dz, 0));
      return outside + Math.min(Math.max(dx, dy, dz), 0) - bevel;
    }
    case 'cylinder': {
      const { radius, halfHeight, flutes, taper = 1 } = solid;
      const size = sizeAt(y, halfHeight, taper);
      const side = flutes
        ? flutedDistance(x, z, radius * size, flutes)
        : Math.hypot(x, z) - radius * size;
      return thicken(side, Math.abs(y) - halfHeight, slopeOf(radius, halfHeight, taper));
    }
    case 'sphere':
      return Math.hypot(x, y, z) - solid.radius;
    case 'arc':
      return thicken(sectorDistance(x, z, solid), Math.abs(y) - solid.halfHeight, 0);
    case 'prism': {
      const { loops, halfHeight, taper = 1 } = solid;
      const rise = Math.abs(y) - halfHeight;
      if (taper === 1) return thicken(loopsDistance(x, z, loops), rise, 0);
      const size = sizeAt(y, halfHeight, taper);
      const side = size * loopsDistance(x / size, z / size, loops);
      return thicken(side, rise, slopeOf(reachOf(loops), halfHeight, taper));
    }
    case 'shell': {
      const { radius, halfThickness, halfAngle } = solid;
      const out = Math.hypot(x, z);
      const rimOut = radius * Math.sin(halfAngle);
      const rimUp = radius * Math.cos(halfAngle);
      const isPastRim = out * rimUp > y * rimOut;
      const gap = isPastRim
        ? Math.hypot(out - rimOut, y - rimUp)
        : Math.abs(Math.hypot(out, y) - radius);
      return gap - halfThickness;
    }
  }
}

/** The four sides lean by different amounts, so each is measured square to itself. */
function taperedBoxDistance(
  half: Vec3,
  taper: number,
  bevel: number,
  x: number,
  y: number,
  z: number,
): number {
  const size = sizeAt(y, half.y, taper);
  const slopeX = slopeOf(half.x, half.y, taper);
  const slopeZ = slopeOf(half.z, half.y, taper);
  const dx = (Math.abs(x) - half.x * size + bevel) / Math.hypot(1, slopeX);
  const dz = (Math.abs(z) - half.z * size + bevel) / Math.hypot(1, slopeZ);
  const side =
    dx > 0 && dz > 0
      ? Math.max(dx, dz, Math.hypot(dx, dz) / sharing(Math.min(slopeX, slopeZ)))
      : Math.max(dx, dz);
  const slope = Math.max(slopeX, slopeZ);
  return combine(side, Math.abs(y) - half.y + bevel, sharing(slope)) - bevel;
}

/** Smallest a tapering solid is ever taken to be, so that a point can be scaled up to match it. */
const MIN_SIZE = 1e-3;
const sizeAt = (y: number, halfHeight: number, taper: number): number =>
  taper === 1 ? 1 : Math.max(MIN_SIZE, 1 + ((taper - 1) * (y + halfHeight)) / (2 * halfHeight));

/** Metres that the side moves in for each metre up, at its furthest from the middle. */
const slopeOf = (reach: number, halfHeight: number, taper: number): number =>
  (Math.abs(1 - taper) * reach) / (2 * halfHeight);

function reachOf(loops: readonly Loop[]): number {
  let furthest = 0;
  for (const { x, z } of loops[0] ?? []) furthest = Math.max(furthest, x * x + z * z);
  return Math.sqrt(furthest);
}

/** Gives an outline thickness. `side` is measured across; `slope` is how much the side leans. */
const thicken = (side: number, rise: number, slope: number): number =>
  combine(slope === 0 ? side : side / Math.hypot(1, slope), rise, sharing(slope));

/**
 * Near an edge the distance is found from both faces that meet there, as if they were square to each
 * other. Where they lean together that would be too far, by at most this much.
 */
const sharing = (slope: number): number =>
  slope === 0 ? 1 : Math.sqrt(1 + slope / Math.hypot(1, slope));

function combine(side: number, rise: number, overshoot: number): number {
  if (side <= 0 || rise <= 0) return Math.max(side, rise);
  return Math.max(side, rise, Math.hypot(side, rise) / overshoot);
}

export const moveSolid = (solid: Solid, by: Vec3): Solid => ({
  ...solid,
  center: add(solid.center, by),
});

/** Height of the solid's upper surface at (x, z), or null if it does not reach there. */
export const solidTop = (solid: Solid, x: number, z: number): number | null =>
  heightAt(solid, x, z, 1);

/** Height of the solid's underside at (x, z), or null if it does not reach there. */
export const solidBottom = (solid: Solid, x: number, z: number): number | null =>
  heightAt(solid, x, z, -1);

/** The surface met first when coming down from above (`side` 1) or up from below (-1). */
function heightAt(solid: Solid, x: number, z: number, side: 1 | -1): number | null {
  const { center, yaw = 0, pitch = 0 } = solid;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const dx = x - center.x;
  const dz = z - center.z;
  const across = c * dx - s * dz;
  const along = s * dx + c * dz;
  if (solid.kind === 'sphere') {
    const squared = solid.radius ** 2 - dx ** 2 - dz ** 2;
    return squared >= 0 ? center.y + side * Math.sqrt(squared) : null;
  }
  if (solid.kind === 'prism' && pitch === STANDING) {
    if (Math.abs(along) > solid.halfHeight) return null;
    const crossing = furthestCrossing(solid.loops, across, side);
    return crossing === null ? null : center.y + crossing;
  }
  const isPlain =
    pitch === 0 && solid.kind !== 'shell' && (solid.kind === 'arc' || (solid.taper ?? 1) === 1);
  if (isPlain) {
    const halfHeight = solid.kind === 'box' ? solid.half.y : solid.halfHeight;
    return coversPoint(solid, across, along) ? center.y + side * halfHeight : null;
  }
  return traceHeight(solid, x, z, side);
}

/** Whether an upright solid is over this spot. */
function coversPoint(solid: Box | Cylinder | Arc | Prism, x: number, z: number): boolean {
  switch (solid.kind) {
    case 'box':
      return Math.abs(x) <= solid.half.x && Math.abs(z) <= solid.half.z;
    case 'cylinder':
      return Math.hypot(x, z) <= solid.radius;
    case 'arc':
      return sectorDistance(x, z, solid) <= 0;
    case 'prism':
      return loopsDistance(x, z, solid.loops) <= 0;
  }
}

/** The highest (`side` 1) or lowest point where a line straight up crosses a standing outline. */
export function furthestCrossing(loops: readonly Loop[], x: number, side: 1 | -1): number | null {
  let furthest: number | null = null;
  for (const loop of loops) {
    let from = loop[loop.length - 1];
    for (const to of loop) {
      if (from && to.x > x !== from.x > x) {
        const up = -(to.z + ((from.z - to.z) * (x - to.x)) / (from.x - to.x));
        if (furthest === null || (up - furthest) * side > 0) furthest = up;
      }
      from = to;
    }
  }
  return furthest;
}

const TRACE_TOLERANCE = 2e-3;
const MIN_TRACE_STEP = 1e-2;

/** Feels for the surface, for solids whose height at a point is awkward to work out. */
function traceHeight(solid: Solid, x: number, z: number, side: 1 | -1): number | null {
  const { min, max } = solidBounds(solid);
  if (x < min.x || x > max.x || z < min.z || z > max.z) return null;
  const height = max.y - min.y;
  const start = side === 1 ? max.y : min.y;
  for (let travelled = 0; travelled <= height; ) {
    const gap = solidDistance(solid, vec3(x, start - side * travelled, z));
    if (gap < TRACE_TOLERANCE) return start - side * travelled;
    travelled += Math.max(gap, MIN_TRACE_STEP);
  }
  return null;
}

export function solidBounds(solid: Solid): Bounds {
  const { center, yaw = 0, pitch = 0 } = solid;
  const { min, max } = localBounds(solid);
  const half = vec3((max.x - min.x) / 2, (max.y - min.y) / 2, (max.z - min.z) / 2);
  const middle = vec3((max.x + min.x) / 2, (max.y + min.y) / 2, (max.z + min.z) / 2);
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);

  const tippedY = cp * middle.y - sp * middle.z;
  const tippedZ = sp * middle.y + cp * middle.z;
  const at = add(center, vec3(cy * middle.x + sy * tippedZ, tippedY, cy * tippedZ - sy * middle.x));
  const reachY = Math.abs(cp) * half.y + Math.abs(sp) * half.z;
  const reachZ = Math.abs(sp) * half.y + Math.abs(cp) * half.z;
  const isRound = pitch === 0 && (solid.kind === 'cylinder' || solid.kind === 'shell');
  const extent =
    isRound || solid.kind === 'sphere'
      ? half
      : vec3(
          Math.abs(cy) * half.x + Math.abs(sy) * reachZ,
          reachY,
          Math.abs(sy) * half.x + Math.abs(cy) * reachZ,
        );
  const bounds = { min: sub(at, extent), max: add(at, extent) };
  if (solid.kind !== 'shell') return bounds;
  // However it is turned, a shell stays within the ball it is part of.
  const reach = solid.radius + solid.halfThickness;
  const ball = around(reach, reach, reach);
  return {
    min: atLeast(bounds.min, add(center, ball.min)),
    max: scale(atLeast(scale(bounds.max, -1), scale(add(center, ball.max), -1)), -1),
  };
}

const atLeast = (a: Vec3, b: Vec3): Vec3 =>
  vec3(Math.max(a.x, b.x), Math.max(a.y, b.y), Math.max(a.z, b.z));

function localBounds(solid: Solid): Bounds {
  switch (solid.kind) {
    case 'box': {
      const widest = Math.max(1, solid.taper ?? 1);
      return around(solid.half.x * widest, solid.half.y, solid.half.z * widest);
    }
    case 'cylinder': {
      const radius = solid.radius * Math.max(1, solid.taper ?? 1);
      return around(radius, solid.halfHeight, radius);
    }
    case 'sphere':
      return around(solid.radius, solid.radius, solid.radius);
    case 'arc': {
      const { inner, outer, halfAngle, halfHeight } = solid;
      const x = halfAngle >= Math.PI / 2 ? outer : outer * Math.sin(halfAngle);
      const cos = Math.cos(halfAngle);
      const nearest = -Math.min(inner * cos, outer * cos);
      return { min: vec3(-x, -halfHeight, -outer), max: vec3(x, halfHeight, nearest) };
    }
    case 'prism': {
      const corners = solid.loops[0] ?? [];
      const widest = Math.max(1, solid.taper ?? 1);
      const xs = corners.map(({ x }) => x * widest);
      const zs = corners.map(({ z }) => z * widest);
      return {
        min: vec3(Math.min(...xs), -solid.halfHeight, Math.min(...zs)),
        max: vec3(Math.max(...xs), solid.halfHeight, Math.max(...zs)),
      };
    }
    case 'shell': {
      const { radius, halfThickness: t, halfAngle } = solid;
      const x = t + (halfAngle >= Math.PI / 2 ? radius : radius * Math.sin(halfAngle));
      return {
        min: vec3(-x, radius * Math.cos(halfAngle) - t, -x),
        max: vec3(x, radius + t, x),
      };
    }
  }
}

const around = (x: number, y: number, z: number): Bounds => ({
  min: vec3(-x, -y, -z),
  max: vec3(x, y, z),
});

export function mergeBounds(all: readonly Bounds[]): Bounds {
  const pick = (f: (b: Bounds) => number, agg: (...n: number[]) => number): number =>
    all.reduce((acc, b) => agg(acc, f(b)), f(all[0] as Bounds));
  return {
    min: vec3(
      pick((b) => b.min.x, Math.min),
      pick((b) => b.min.y, Math.min),
      pick((b) => b.min.z, Math.min),
    ),
    max: vec3(
      pick((b) => b.max.x, Math.max),
      pick((b) => b.max.y, Math.max),
      pick((b) => b.max.z, Math.max),
    ),
  };
}
