import { vec3 } from '../math.ts';
import { type Loop, loopsContain, type Point, type Sector, sectorDistance } from './outlines.ts';
import { type Shell, type Solid, STANDING, solidBounds, solidDistance } from './solids.ts';

/** Height of a solid's upper surface at (x, z), or null if it does not reach there. */
export const solidTop = (solid: Solid, x: number, z: number): number | null =>
  heightAt(solid, x, z, 1);

/** Height of a solid's underside at (x, z), or null if it does not reach there. */
export const solidBottom = (solid: Solid, x: number, z: number): number | null =>
  heightAt(solid, x, z, -1);

/** The upper surface, or the underside. */
type Side = 1 | -1;

function heightAt(solid: Solid, x: number, z: number, side: Side): number | null {
  const { center, yaw = 0 } = solid;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const dx = x - center.x;
  const dz = z - center.z;
  const height = localHeight(solid, c * dx - s * dz, s * dx + c * dz, side);
  if (height === UNKNOWN) return traceHeight(solid, x, z, side);
  return height === null ? null : center.y + height;
}

/** Says that a height is too awkward to work out, and must be felt for. */
const UNKNOWN = Number.POSITIVE_INFINITY;

/** Height above the solid's centre, before it is turned to face any particular way. */
function localHeight(solid: Solid, x: number, z: number, side: Side): number | null {
  const { pitch = 0 } = solid;
  const isLying = Math.abs(pitch) === STANDING;
  switch (solid.kind) {
    case 'sphere':
      return halfChord(solid.radius, Math.hypot(x, z), side);
    case 'box': {
      const { half, taper = 1 } = solid;
      if (pitch === 0) {
        const spread = Math.max(Math.abs(x) / half.x, Math.abs(z) / half.z);
        return taperedHeight(spread, taper, half.y, side);
      }
      if (taper !== 1) return UNKNOWN;
      if (Math.abs(x) > half.x) return null;
      return leaningHeight(half.y, half.z, pitch, z, side);
    }
    case 'cylinder': {
      const { radius, halfHeight, taper = 1 } = solid;
      if (pitch === 0) {
        return taperedHeight(Math.hypot(x, z) / radius, taper, halfHeight, side);
      }
      if (!isLying || taper !== 1) return UNKNOWN;
      return Math.abs(z) > halfHeight ? null : halfChord(radius, Math.abs(x), side);
    }
    case 'arc': {
      if (pitch === 0) return sectorDistance(x, z, solid) > 0 ? null : side * solid.halfHeight;
      if (!isLying) return UNKNOWN;
      if (Math.abs(z) > solid.halfHeight) return null;
      if (pitch > 0) return standingSectorHeight(solid, x, side);
      const flipped = standingSectorHeight(solid, x, side === 1 ? -1 : 1);
      return flipped === null ? null : -flipped;
    }
    case 'prism': {
      const { loops, halfHeight, taper = 1 } = solid;
      if (taper !== 1) return UNKNOWN;
      if (pitch === 0) return loopsContain(x, z, loops) ? side * halfHeight : null;
      if (pitch !== STANDING) return UNKNOWN;
      return Math.abs(z) > halfHeight ? null : furthestCrossing(loops, x, side);
    }
    case 'shell':
      return shellHeight(solid, Math.hypot(x, z), side);
  }
}

/** Half the height of a circle, `aside` from its middle. */
const halfChord = (radius: number, aside: number, side: Side): number | null =>
  aside > radius ? null : side * Math.sqrt(radius * radius - aside * aside);

/** `spread` is how far out the point is, as a share of the way to the edge of the bottom. */
function taperedHeight(
  spread: number,
  taper: number,
  halfHeight: number,
  side: Side,
): number | null {
  if (spread > Math.max(1, taper)) return null;
  const isUnderSlope = side === 1 ? spread > taper : spread > 1;
  if (!isUnderSlope) return side * halfHeight;
  return halfHeight * ((2 * (1 - spread)) / (1 - taper) - 1);
}

/** Where a line straight up leaves a leaning slab: whichever pair of its faces comes first. */
function leaningHeight(
  halfY: number,
  halfZ: number,
  pitch: number,
  z: number,
  side: Side,
): number | null {
  const c = Math.cos(pitch);
  const s = Math.sin(pitch);
  // In the slab's own terms the line starts at (s z, c z), and runs along (c, -s).
  const limits = (start: number, run: number, half: number): [number, number] => {
    const ends = [(-half - start) / run, (half - start) / run];
    return [Math.min(...ends), Math.max(...ends)];
  };
  const [lowY, highY] = limits(s * z, c, halfY);
  const [lowZ, highZ] = limits(c * z, -s, halfZ);
  const [low, high] = [Math.max(lowY, lowZ), Math.min(highY, highZ)];
  if (low > high) return null;
  return side === 1 ? high : low;
}

/** The top or underside of a standing arch or ring, `x` to one side of its middle. */
export function standingSectorHeight(sector: Sector, x: number, side: Side): number | null {
  const { inner, outer, halfAngle } = sector;
  const aside = Math.abs(x);
  if (aside >= outer) return null;
  const over = Math.asin(aside / outer);
  const outerHeight = Math.sqrt(outer * outer - aside * aside);
  if (side === 1 && over <= halfAngle) return outerHeight;
  if (side === -1 && Math.PI - over <= halfAngle) return -outerHeight;
  // Failing that, it is one of its ends, or the inside of the curve.
  const [innerEnd, outerEnd] = [inner * Math.sin(halfAngle), outer * Math.sin(halfAngle)];
  const isAtEnd = aside >= Math.min(innerEnd, outerEnd) && aside <= Math.max(innerEnd, outerEnd);
  if (isAtEnd) return aside / Math.tan(halfAngle);
  const isInside = side === -1 && aside < innerEnd;
  return isInside ? Math.sqrt(inner * inner - aside * aside) : null;
}

/** Exact beneath and above a dome or bowl. Its rounded rim must be felt for. */
function shellHeight(shell: Shell, out: number, side: Side): number | null {
  const { radius, halfThickness, halfAngle, isFilled, pitch = 0 } = shell;
  const isBowl = pitch === Math.PI;
  if (halfAngle > Math.PI / 2 || (pitch !== 0 && !isBowl)) return UNKNOWN;
  const reach = radius * Math.sin(halfAngle);
  if (out > reach + halfThickness) return null;
  if (out > reach - halfThickness) return UNKNOWN;
  if (isFilled && side === -1) return 0;
  const isOutside = (side === 1) !== isBowl;
  const skin = radius + (isOutside ? halfThickness : -halfThickness);
  return halfChord(skin, out, isBowl ? -1 : 1);
}

/** The highest (`side` 1) or lowest point where a line straight up crosses a standing outline. */
export function furthestCrossing(loops: readonly Loop[], x: number, side: Side): number | null {
  let furthest: number | null = null;
  for (const loop of loops) {
    let from = loop[loop.length - 1] as Point;
    for (const to of loop) {
      if (to.x > x !== from.x > x) {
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

/** Comes down from above, or up from below, until it meets the surface. */
function traceHeight(solid: Solid, x: number, z: number, side: Side): number | null {
  const { min, max } = solidBounds(solid);
  const start = side === 1 ? max.y : min.y;
  for (let travelled = 0; travelled <= max.y - min.y; ) {
    const gap = solidDistance(solid, vec3(x, start - side * travelled, z));
    if (gap < TRACE_TOLERANCE) return start - side * travelled;
    travelled += Math.max(gap, MIN_TRACE_STEP);
  }
  return null;
}
