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

const NORMAL_EPSILON = 1e-3;

/** The direction in which a distance grows fastest: straight out from the nearest surface. */
export function gradient(distance: (p: Vec3) => number, p: Vec3): Vec3 {
  const e = NORMAL_EPSILON;
  const at = (x: number, y: number, z: number): number => distance(vec3(p.x + x, p.y + y, p.z + z));
  return normalize(
    vec3(at(e, 0, 0) - at(-e, 0, 0), at(0, e, 0) - at(0, -e, 0), at(0, 0, e) - at(0, 0, -e)),
    UP,
  );
}

/** Which way a solid faces as a whole near a point on it, as if any flutes had been filled in. */
export function broadNormal(solid: Solid, p: Vec3): Vec3 {
  const plain = solid.kind === 'cylinder' && solid.flutes ? { ...solid, flutes: 0 } : solid;
  return gradient((q) => solidDistance(plain, q), p);
}

export function nearestOf(solids: Iterable<Solid>, p: Vec3): Solid | null {
  let [nearest, gap]: [Solid | null, number] = [null, Number.POSITIVE_INFINITY];
  for (const solid of solids) {
    const distance = solidDistance(solid, p);
    if (distance < gap) [nearest, gap] = [solid, distance];
  }
  return nearest;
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

  /** False if none of them can be within `margin` of the line up from `low` to `high`. */
  mayTouch(low: Vec3, high: Vec3, margin: number): boolean {
    const { min, max } = this.#bounds;
    return (
      low.x > min.x - margin &&
      low.x < max.x + margin &&
      low.z > min.z - margin &&
      low.z < max.z + margin &&
      high.y > min.y - margin &&
      low.y < max.y + margin
    );
  }

  /** The highest surface at (x, z), or null if none of them is there. */
  heightAt(x: number, z: number): number | null {
    let highest: number | null = null;
    for (const { solid, bounds } of this.#parts) {
      const { min, max } = bounds;
      if (x < min.x || x > max.x || z < min.z || z > max.z) continue;
      const top = solidTop(solid, x, z);
      if (top !== null && (highest === null || top > highest)) highest = top;
    }
    return highest;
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

/** Numbers make far faster keys than strings. No level is anywhere near this many cells long. */
const MAX_CELLS = 1 << 16;

/** Sorts solids into square columns by where they are on the map, for fast lookup. */
class Columns {
  readonly #cellSize: number;
  /** Solids are listed wherever they are within this distance of. */
  readonly #margin: number;
  readonly #lists = new Map<number, Placed[]>();

  constructor(cellSize: number, margin: number) {
    this.#cellSize = cellSize;
    this.#margin = margin;
  }

  add(placed: Placed): void {
    const { min, max } = placed.bounds;
    const [fromX, toX] = [this.#cellOf(min.x - this.#margin), this.#cellOf(max.x + this.#margin)];
    const [fromZ, toZ] = [this.#cellOf(min.z - this.#margin), this.#cellOf(max.z + this.#margin)];
    for (let cx = fromX; cx <= toX; cx++) {
      for (let cz = fromZ; cz <= toZ; cz++) {
        const key = cx * MAX_CELLS + cz;
        const list = this.#lists.get(key);
        if (list) insertByTop(list, placed);
        else this.#lists.set(key, [placed]);
      }
    }
  }

  at(x: number, z: number): readonly Placed[] {
    return this.#lists.get(this.#cellOf(x) * MAX_CELLS + this.#cellOf(z)) ?? NOTHING;
  }

  #cellOf(v: number): number {
    return Math.floor(v / this.#cellSize);
  }
}
const NOTHING: readonly Placed[] = [];

/** Keeps the highest first, so that whoever wants the highest can stop early. */
function insertByTop(list: Placed[], placed: Placed): void {
  const top = placed.bounds.max.y;
  const place = list.findIndex(({ bounds }) => bounds.max.y < top);
  if (place === -1) list.push(placed);
  else list.splice(place, 0, placed);
}

/** As much as anything needs to know to find a way through. */
export type Passable = Pick<Terrain, 'distance' | 'heightAt'>;

/** What a terrain would be like with more solids in it. */
export function withAdded(terrain: Terrain, solids: readonly Solid[]): Passable {
  const added = new Cluster(solids);
  return {
    distance: (p) => added.distance(p, terrain.distance(p)),
    heightAt: (x, z) => {
      const [before, top] = [terrain.heightAt(x, z), added.heightAt(x, z)];
      return before === null || top === null ? (before ?? top) : Math.max(before, top);
    },
  };
}

/** The union of solids. More can be added. */
export class Terrain implements Surface {
  readonly #nearby = new Columns(4, MAX_DISTANCE);
  /** Only what is directly above or below, which is far less. */
  readonly #overhead = new Columns(2, 0);

  constructor(solids: readonly Solid[]) {
    this.add(solids);
  }

  add(solids: readonly Solid[]): void {
    for (const solid of solids) {
      const placed = { solid, bounds: solidBounds(solid) };
      this.#nearby.add(placed);
      this.#overhead.add(placed);
    }
  }

  distance(p: Vec3): number {
    let nearest = MAX_DISTANCE;
    for (const { solid, bounds } of this.#nearby.at(p.x, p.z)) {
      if (isWithin(nearest, p, bounds)) nearest = Math.min(nearest, solidDistance(solid, p));
    }
    return nearest;
  }

  normal(p: Vec3): Vec3 {
    return gradient((q) => this.distance(q), p);
  }

  /** Everything within reach of a point on the map, and some that is not. */
  solidsNear({ x, z }: Vec3): readonly Solid[] {
    return this.#nearby.at(x, z).map(({ solid }) => solid);
  }

  /** What is within `MAX_DISTANCE` of a spot by itself, for asking a lot about that spot quickly. */
  around(p: Vec3): Pick<Surface, 'distance'> {
    const near = this.#nearby
      .at(p.x, p.z)
      .filter(({ bounds }) => isWithin(MAX_DISTANCE, p, bounds));
    const cluster = new Cluster(near.map(({ solid }) => solid));
    return { distance: (q) => cluster.distance(q, MAX_DISTANCE) };
  }

  /** The highest surface at (x, z), or null over a chasm. */
  heightAt(x: number, z: number): number | null {
    let highest: number | null = null;
    for (const { solid, bounds } of this.#overhead.at(x, z)) {
      const { min, max } = bounds;
      if (highest !== null && max.y <= highest) break;
      if (x < min.x || x > max.x || z < min.z || z > max.z) continue;
      const top = solidTop(solid, x, z);
      if (top !== null && (highest === null || top > highest)) highest = top;
    }
    return highest;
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
