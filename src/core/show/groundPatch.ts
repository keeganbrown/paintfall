import {
  add,
  addScaled,
  cross,
  distanceBetween,
  FORWARD,
  normalize,
  scale,
  UP,
  type Vec3,
} from '../math.ts';
import type { Surface, Terrain } from '../world/surface.ts';

/** A patch is a middle, and points along spokes from it, as shares of its radius. */
export const PATCH_RINGS = [0.36, 0.7, 1];
export const PATCH_SPOKES = 16;
export const PATCH_POINTS = 1 + PATCH_RINGS.length * PATCH_SPOKES;

/** Flat arrays, which many patches share. */
export type PatchPoints = Readonly<{
  /** Three numbers for each point: where it is. */
  places: Float32Array;
  /** Two for each: which way it is from the middle, times how far, in radii. */
  offsets: Float32Array;
}>;

type Spot = Readonly<{ at: Vec3; normal: Vec3; radius: number }>;
type Ground = Pick<Surface, 'distance'>;

/** Near enough to a surface to be on it. */
const ON_SURFACE = 0.012;
/** Judged from this far off, because where two solids meet, the distance is zero even inside them. */
const PROBE = 0.05;
/** Clear of small bumps. The rest allows for a slope of 45 degrees. */
const LIFT = 0.1;
/** Halvings, to find where the ground ends. */
const SEARCHES = 4;
/** Feeling for the ground is allowed to overshoot by this much, to save time where it only grazes. */
const LEAST_REACH = 0.02;

/**
 * Lays a round patch over whatever is around a spot, however uneven, by feeling its way outward along
 * one spoke at a time. It stops at walls and at the edges of drops. `first` is the point in the arrays
 * to begin at.
 */
export class PatchLayer {
  readonly #ground: Ground;
  readonly #spot: Spot;
  readonly #points: PatchPoints;
  readonly #first: number;
  readonly #across: Vec3;
  readonly #around: Vec3;
  #laid = 0;

  constructor(terrain: Terrain, spot: Spot, points: PatchPoints, first: number) {
    const { at, normal } = spot;
    this.#ground = terrain.around(at);
    this.#spot = spot;
    this.#points = points;
    this.#first = first;
    this.#across = normalize(cross(normal, Math.abs(normal.y) < 0.9 ? UP : FORWARD));
    this.#around = cross(normal, this.#across);
    this.#put(0, at, 0);
  }

  get isDone(): boolean {
    return this.#laid === PATCH_SPOKES;
  }

  layNextSpoke(): void {
    const { at, normal, radius } = this.#spot;
    const spoke = this.#laid++;
    const angle = (2 * Math.PI * spoke) / PATCH_SPOKES;
    const outward = add(scale(this.#across, Math.cos(angle)), scale(this.#around, Math.sin(angle)));
    let place = at;
    let reached = 0;
    let hasEnded = false;
    PATCH_RINGS.forEach((ring, i) => {
      if (!hasEnded) {
        const stride = (ring - reached) * radius;
        const next = footingAt(this.#ground, place, outward, stride, normal);
        hasEnded = next === null;
        place = next ?? lastFooting(this.#ground, place, outward, stride, normal);
        reached = ring;
      }
      this.#put(1 + i * PATCH_SPOKES + spoke, place, angle);
    });
  }

  #put(point: number, place: Vec3, angle: number): void {
    const { places, offsets } = this.#points;
    const index = this.#first + point;
    const out = distanceBetween(place, this.#spot.at) / this.#spot.radius;
    places[3 * index] = place.x;
    places[3 * index + 1] = place.y;
    places[3 * index + 2] = place.z;
    offsets[2 * index] = out * Math.cos(angle);
    offsets[2 * index + 1] = out * Math.sin(angle);
  }
}

/** The surface a stride along from `from`, or null if there is only a wall or a drop. */
function footingAt(
  ground: Ground,
  from: Vec3,
  outward: Vec3,
  stride: number,
  normal: Vec3,
): Vec3 | null {
  const level = addScaled(from, outward, stride);
  // Nearly always the ground just carries on.
  const gap = ground.distance(addScaled(level, normal, PROBE));
  if (Math.abs(gap - PROBE) < ON_SURFACE) return level;
  const lift = LIFT + stride;
  const above = addScaled(level, normal, lift);
  if (ground.distance(above) < ON_SURFACE) return null;
  for (let dropped = 0; dropped <= 2 * lift; ) {
    const place = addScaled(above, normal, -dropped);
    const left = ground.distance(place);
    if (left < ON_SURFACE) return place;
    dropped += Math.max(left, LEAST_REACH);
  }
  return null;
}

function lastFooting(
  ground: Ground,
  from: Vec3,
  outward: Vec3,
  stride: number,
  normal: Vec3,
): Vec3 {
  let last = from;
  let [near, far] = [0, stride];
  for (let i = 0; i < SEARCHES; i++) {
    const middle = (near + far) / 2;
    const footing = footingAt(ground, from, outward, middle, normal);
    if (footing) [last, near] = [footing, middle];
    else far = middle;
  }
  return last;
}
