import { addScaled, normalize, UP, type Vec3, vec3 } from '../math.ts';
import { solidTop } from './heights.ts';
import { type Bounds, mergeBounds, type Solid, solidBounds, solidDistance } from './solids.ts';

/** Everything the game needs to know about geometry: how far away it is, and which way it faces. */
export interface Surface {
  /** Signed distance to the nearest surface, capped at MAX_DISTANCE. */
  distance(p: Vec3): number;
  /** Unit direction away from the nearest surface. Only meaningful within MAX_DISTANCE. */
  normal(p: Vec3): Vec3;
}

/** Distances beyond this are not resolved, which lets each lookup consider only nearby solids. */
export const MAX_DISTANCE = 2;

const CELL_SIZE = 4;
const NORMAL_EPSILON = 1e-3;

const cellOf = (v: number): number => Math.floor(v / CELL_SIZE);
/** Numbers make far faster keys than strings. No level is anywhere near this many cells long. */
const MAX_CELLS = 1 << 16;
const cellKey = (cx: number, cz: number): number => cx * MAX_CELLS + cz;

/** The direction in which a distance grows fastest: straight out from the nearest surface. */
export function gradient(distance: (p: Vec3) => number, p: Vec3): Vec3 {
  const e = NORMAL_EPSILON;
  const at = (x: number, y: number, z: number): number => distance(vec3(p.x + x, p.y + y, p.z + z));
  return normalize(
    vec3(at(e, 0, 0) - at(-e, 0, 0), at(0, e, 0) - at(0, -e, 0), at(0, 0, e) - at(0, 0, -e)),
    UP,
  );
}

/** Bounds are kept because most solids nearby can be ruled out by them alone. */
type Placed = Readonly<{ solid: Solid; bounds: Bounds }>;

/** A few solids that move together, such as a piece that is falling. */
export class Cluster {
  readonly #parts: readonly Placed[];
  readonly #bounds: Bounds;

  constructor(solids: readonly Solid[]) {
    this.#parts = solids.map((solid) => ({ solid, bounds: solidBounds(solid) }));
    this.#bounds = mergeBounds(this.#parts.map(({ bounds }) => bounds));
  }

  /** Signed distance to the nearest of them, or `limit` if that is nearer. */
  distance(p: Vec3, limit: number): number {
    if (!isWithin(limit, p, this.#bounds)) return limit;
    let nearest = limit;
    for (const { solid, bounds } of this.#parts) {
      if (isWithin(nearest, p, bounds)) nearest = Math.min(nearest, solidDistance(solid, p));
    }
    return nearest;
  }
}

/** The union of solids, bucketed into vertical columns for fast lookup. Solids can be added. */
export class Terrain implements Surface {
  readonly #columns = new Map<number, Placed[]>();

  constructor(solids: readonly Solid[]) {
    this.add(solids);
  }

  add(solids: readonly Solid[]): void {
    for (const solid of solids) {
      const placed = { solid, bounds: solidBounds(solid) };
      const { min, max } = placed.bounds;
      for (let cx = cellOf(min.x - MAX_DISTANCE); cx <= cellOf(max.x + MAX_DISTANCE); cx++) {
        for (let cz = cellOf(min.z - MAX_DISTANCE); cz <= cellOf(max.z + MAX_DISTANCE); cz++) {
          const key = cellKey(cx, cz);
          const column = this.#columns.get(key);
          if (column) column.push(placed);
          else this.#columns.set(key, [placed]);
        }
      }
    }
  }

  distance(p: Vec3): number {
    let nearest = MAX_DISTANCE;
    for (const { solid, bounds } of this.#columnAt(p.x, p.z)) {
      if (isWithin(nearest, p, bounds)) nearest = Math.min(nearest, solidDistance(solid, p));
    }
    return nearest;
  }

  normal(p: Vec3): Vec3 {
    return gradient((q) => this.distance(q), p);
  }

  /** The highest surface at (x, z), or null over a chasm. */
  heightAt(x: number, z: number): number | null {
    let highest: number | null = null;
    for (const { solid, bounds } of this.#columnAt(x, z)) {
      const { min, max } = bounds;
      if (x < min.x || x > max.x || z < min.z || z > max.z) continue;
      if (highest !== null && max.y <= highest) continue;
      const top = solidTop(solid, x, z);
      if (top !== null && (highest === null || top > highest)) highest = top;
    }
    return highest;
  }

  #columnAt(x: number, z: number): readonly Placed[] {
    return this.#columns.get(cellKey(cellOf(x), cellOf(z))) ?? [];
  }
}

/** Whether a point is nearer than `distance` to a solid's bounds, or inside them. */
export function isWithin(distance: number, { x, y, z }: Vec3, { min, max }: Bounds): boolean {
  if (distance <= 0)
    return x > min.x && x < max.x && y > min.y && y < max.y && z > min.z && z < max.z;
  const dx = Math.max(min.x - x, 0, x - max.x);
  const dy = Math.max(min.y - y, 0, y - max.y);
  const dz = Math.max(min.z - z, 0, z - max.z);
  return dx * dx + dy * dy + dz * dz < distance * distance;
}

export const createSurface = (solids: readonly Solid[]): Terrain => new Terrain(solids);

const HIT_TOLERANCE = 1e-3;
const MIN_MARCH_STEP = 2e-3;

/** Distance along the ray to the first surface, or null if nothing is hit within `maxDistance`. */
export function raycast(
  surface: Surface,
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
): number | null {
  let travelled = 0;
  while (travelled <= maxDistance) {
    const d = surface.distance(addScaled(origin, direction, travelled));
    if (d < HIT_TOLERANCE) return travelled;
    travelled += Math.max(d, MIN_MARCH_STEP);
  }
  return null;
}
