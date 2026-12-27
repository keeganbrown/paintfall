import type { Vec3 } from '../math.ts';

export type Particle = Readonly<{
  position: Vec3;
  velocity: Vec3;
  /** Metres across, when new. */
  size: number;
  /** Seconds until it is gone. */
  life: number;
  /** Paint colour, from 0 to 1, for those that have one. */
  hue?: number;
  /** How strongly it shows, from 0 to 1. */
  strength?: number;
}>;

export type ParticleRules = Readonly<{
  capacity: number;
  /** Metres per second per second, downward. */
  gravity: number;
  /** Share of its speed lost per second, roughly. */
  drag: number;
}>;

/**
 * A fixed number of short-lived specks, kept in flat arrays so that moving them creates no garbage.
 * The living are always first: slots 0 to `count`. When it is full, the oldest slot is reused.
 */
export class Particles {
  readonly positions: Float32Array;
  readonly velocities: Float32Array;
  readonly sizes: Float32Array;
  readonly hues: Float32Array;
  readonly strengths: Float32Array;
  /** How far through its life each one is, from 0 to 1. */
  readonly ages: Float32Array;
  readonly #lives: Float32Array;
  readonly #rules: ParticleRules;
  #count = 0;

  constructor(rules: ParticleRules) {
    const { capacity } = rules;
    this.#rules = rules;
    this.positions = new Float32Array(capacity * 3);
    this.velocities = new Float32Array(capacity * 3);
    this.sizes = new Float32Array(capacity);
    this.hues = new Float32Array(capacity);
    this.strengths = new Float32Array(capacity);
    this.ages = new Float32Array(capacity);
    this.#lives = new Float32Array(capacity);
  }

  get count(): number {
    return this.#count;
  }

  add({ position, velocity, size, life, hue = 0, strength = 1 }: Particle): void {
    const slot = this.#count < this.#rules.capacity ? this.#count++ : this.#mostSpent();
    this.positions.set([position.x, position.y, position.z], 3 * slot);
    this.velocities.set([velocity.x, velocity.y, velocity.z], 3 * slot);
    this.sizes[slot] = size;
    this.hues[slot] = hue;
    this.strengths[slot] = strength;
    this.ages[slot] = 0;
    this.#lives[slot] = life;
  }

  step(dt: number): void {
    const { positions, velocities, ages } = this;
    const kept = Math.exp(-this.#rules.drag * dt);
    const fall = this.#rules.gravity * dt;
    for (let i = this.#count - 1; i >= 0; i--) {
      ages[i] = at(ages, i) + dt / at(this.#lives, i);
      if (at(ages, i) >= 1) {
        this.#remove(i);
        continue;
      }
      for (let axis = 3 * i; axis < 3 * i + 3; axis++) {
        const lost = axis === 3 * i + 1 ? fall : 0;
        velocities[axis] = at(velocities, axis) * kept - lost;
        positions[axis] = at(positions, axis) + at(velocities, axis) * dt;
      }
    }
  }

  clear(): void {
    this.#count = 0;
  }

  /** The last one takes the place of the one that has gone. */
  #remove(slot: number): void {
    const last = --this.#count;
    if (slot === last) return;
    for (const triples of [this.positions, this.velocities]) {
      triples.copyWithin(3 * slot, 3 * last, 3 * last + 3);
    }
    for (const values of [this.sizes, this.hues, this.strengths, this.ages, this.#lives]) {
      values[slot] = at(values, last);
    }
  }

  #mostSpent(): number {
    let slot = 0;
    for (let i = 1; i < this.#count; i++) {
      if (at(this.ages, i) > at(this.ages, slot)) slot = i;
    }
    return slot;
  }
}

/** Reads an index already known to be in range. */
const at = (values: Float32Array, index: number): number => values[index] as number;
