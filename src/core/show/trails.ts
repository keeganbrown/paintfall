import type { Vec3 } from '../math.ts';

/** Something that leaves a trail, and which of them it is. */
export type Trailing = Readonly<{ number: number; at: Vec3 }>;

/** Where one thing has been, as places and times, the latest first. */
type Trail = { number: number; isGone: boolean; places: Float32Array; length: number };

/**
 * Lines drawn behind things that fly, a moment long. Kept in flat arrays, so that nothing is thrown
 * away however many there are.
 */
export class Trails {
  readonly pointsPer: number;
  /** Four numbers for each point of each trail: where it is, and how thick the line is there. */
  readonly places: Float32Array;
  readonly #trails: Trail[];
  readonly #lasts: number;
  #count = 0;

  /** Each has `pointsPer` points, and goes back `lasts` seconds. */
  constructor(capacity: number, pointsPer: number, lasts: number) {
    this.pointsPer = pointsPer;
    this.places = new Float32Array(4 * capacity * pointsPer);
    this.#lasts = lasts;
    this.#trails = Array.from({ length: capacity }, () => ({
      ...{ number: 0, isGone: true, length: 0 },
      places: new Float32Array(4 * pointsPer),
    }));
  }

  /** How many there are. They are the first in the list of places. */
  get count(): number {
    return this.#count;
  }

  /** Call with everything that is flying, whenever time has passed. */
  follow(flying: readonly Trailing[], time: number): void {
    for (let i = 0; i < this.#count; i++) (this.#trails[i] as Trail).isGone = true;
    for (const { number, at } of flying) {
      const trail = this.#trailOf(number);
      if (!trail) continue;
      trail.isGone = false;
      this.#extend(trail, at, time);
    }
    for (let i = this.#count - 1; i >= 0; i--) this.#age(i, time);
    for (let i = 0; i < this.#count; i++) this.#draw(i, time);
  }

  clear(): void {
    this.#count = 0;
  }

  #trailOf(number: number): Trail | null {
    for (let i = 0; i < this.#count; i++) {
      const trail = this.#trails[i] as Trail;
      if (trail.number === number) return trail;
    }
    const fresh = this.#trails[this.#count];
    if (!fresh) return null;
    this.#count++;
    fresh.number = number;
    fresh.length = 0;
    return fresh;
  }

  /** The first place moves with it, until it is far enough from the next for that to be left behind. */
  #extend(trail: Trail, { x, y, z }: Vec3, time: number): void {
    const { places, length } = trail;
    const apart = this.#lasts / (this.pointsPer - 2);
    if (length < 2 || timeOf(trail, 0) - timeOf(trail, 1) >= apart) {
      places.copyWithin(4, 0, places.length - 4);
      trail.length = Math.min(this.pointsPer, length + 1);
    }
    places[0] = x;
    places[1] = y;
    places[2] = z;
    places[3] = time;
  }

  /** Lets go of whatever is too old, and of the trail when that is all of it. */
  #age(index: number, time: number): void {
    const trail = this.#trails[index] as Trail;
    const oldest = time - this.#lasts;
    // The last of them is kept until the one before it is too old, so that the end draws in smoothly.
    while (trail.length > 1 && timeOf(trail, trail.length - 2) < oldest) trail.length--;
    if (!trail.isGone || timeOf(trail, 0) > oldest) return;
    const last = --this.#count;
    [this.#trails[index], this.#trails[last]] = [this.#trails[last] as Trail, trail];
  }

  #draw(index: number, time: number): void {
    const { places, length } = this.#trails[index] as Trail;
    for (let i = 0; i < this.pointsPer; i++) {
      const from = 4 * Math.min(i, length - 1);
      const to = 4 * (index * this.pointsPer + i);
      for (let axis = 0; axis < 3; axis++) this.places[to + axis] = places[from + axis] as number;
      const age = (time - (places[from + 3] as number)) / this.#lasts;
      this.places[to + 3] = i < length ? Math.max(0, 1 - age) : 0;
    }
  }
}

const timeOf = ({ places }: Trail, point: number): number => places[4 * point + 3] as number;
