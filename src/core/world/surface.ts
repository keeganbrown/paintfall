import { addScaled, normalize, UP, type Vec3, vec3 } from '../math.ts';
import { type Solid, solidBounds, solidDistance } from './solids.ts';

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

const cellKey = (cx: number, cz: number): string => `${cx},${cz}`;

/** The union of all solids, bucketed into vertical columns for fast lookup. */
export function createSurface(solids: readonly Solid[]): Surface {
  const columns = new Map<string, Solid[]>();
  for (const solid of solids) {
    const { min, max } = solidBounds(solid);
    const cellOf = (v: number): number => Math.floor(v / CELL_SIZE);
    for (let cx = cellOf(min.x - MAX_DISTANCE); cx <= cellOf(max.x + MAX_DISTANCE); cx++) {
      for (let cz = cellOf(min.z - MAX_DISTANCE); cz <= cellOf(max.z + MAX_DISTANCE); cz++) {
        const key = cellKey(cx, cz);
        const column = columns.get(key);
        if (column) column.push(solid);
        else columns.set(key, [solid]);
      }
    }
  }

  const distance = (p: Vec3): number => {
    const column = columns.get(cellKey(Math.floor(p.x / CELL_SIZE), Math.floor(p.z / CELL_SIZE)));
    let nearest = MAX_DISTANCE;
    if (column) {
      for (const solid of column) nearest = Math.min(nearest, solidDistance(solid, p));
    }
    return nearest;
  };

  const normal = (p: Vec3): Vec3 => {
    const e = NORMAL_EPSILON;
    return normalize(
      vec3(
        distance(vec3(p.x + e, p.y, p.z)) - distance(vec3(p.x - e, p.y, p.z)),
        distance(vec3(p.x, p.y + e, p.z)) - distance(vec3(p.x, p.y - e, p.z)),
        distance(vec3(p.x, p.y, p.z + e)) - distance(vec3(p.x, p.y, p.z - e)),
      ),
      UP,
    );
  };

  return { distance, normal };
}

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
