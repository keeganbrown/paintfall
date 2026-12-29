import type { Vec3 } from '../math.ts';
import type { Bounds } from '../terrain/solids.ts';
import type { Terrain } from '../terrain/surface.ts';
import { AirMap, type Scale } from './airMap.ts';
import type { MutableVec } from './mutableVec.ts';

/** Enough to find any way that there is plenty of room in, from some way off. */
const WIDELY: Scale = { cell: 0.6, across: 16, below: 6, above: 15, room: 0.3, squeeze: 0.2 };
/**
 * Fine enough for any gap that a person could get their head through, which is all that there may be
 * between someone and the outside, and for many that they could not.
 */
const CLOSELY: Scale = { cell: 0.12, across: 32, below: 13, above: 20, room: 0.18, squeeze: 0.172 };

/** Places to look at per step. */
const WORK_PER_STEP = 600;

/**
 * Finds the way to one place, for many things flying there from anywhere around it. The way is worked
 * out a little per step, and afresh whenever the goal has moved, so that it is never more than a moment
 * old. If someone seems to be shut in, it feels around them for the smallest gap, and leads to that.
 */
export class Wayfinder {
  readonly #outside: AirMap;
  readonly #inside: AirMap;
  /** The way to the smallest gap, rather than to the goal. */
  readonly #toGap: AirMap;

  constructor(terrain: Terrain, bounds: Bounds) {
    this.#outside = new AirMap(terrain, WIDELY, bounds);
    this.#toGap = new AirMap(terrain, WIDELY, this.#outside);
    this.#inside = new AirMap(terrain, CLOSELY, null);
  }

  /** Call every step that a way is wanted. */
  update(goal: Vec3): void {
    let work = this.#outside.update(goal, WORK_PER_STEP);
    if (!this.#outside.isFor(goal) || !this.#outside.isShutIn) return;
    work = this.#inside.update(goal, work, this.#isOutside);
    if (this.#hasGap(goal)) this.#toGap.update(this.#inside.end, work);
  }

  /** Whether the way from here would be known by now, if there were one. */
  covers(p: Vec3): boolean {
    if (!this.#outside.covers(p)) return false;
    if (!this.#outside.isShutIn) return true;
    return this.#inside.isKnown && (this.#inside.isShutIn || this.#toGap.covers(p));
  }

  /** Whether there is a way from here. */
  reaches(p: Vec3): boolean {
    return this.lead(p, unused);
  }

  /** Finds a place further along the way that can be flown to directly. False if there is no way. */
  lead(p: Vec3, out: MutableVec): boolean {
    if (this.#outside.lead(p, out)) return true;
    if (!this.#outside.isShutIn || !this.#inside.isKnown) return false;
    return this.#inside.lead(p, out) || (!this.#inside.isShutIn && this.#toGap.lead(p, out));
  }

  readonly #isOutside = (p: Vec3): boolean => this.#outside.isCutOff(p);

  #hasGap(goal: Vec3): boolean {
    return this.#inside.isFor(goal) && !this.#inside.isShutIn;
  }
}

const unused: MutableVec = { x: 0, y: 0, z: 0 };
