import type { Vec3 } from '../math.ts';
import { vec3 } from '../math.ts';
import type { Passable } from './surface.ts';

/** Spacing of the places tried. Fine enough to find any gap that a person could easily get through. */
const STEP = 0.2;
/** After this many places without finding the sky, it is taken to be there somewhere. */
const VAST = 6000;
/** Up first, as that is where the sky usually is. */
const NEIGHBOURS = [
  [0, 1, 0],
  [1, 0, 0],
  [-1, 0, 0],
  [0, 0, 1],
  [0, 0, -1],
  [0, -1, 0],
] as const;
const ACROSS = [0, -1, 1];
/** More steps than any search goes in one direction. */
const FAR = 1 << 10;

type Place = readonly [number, number, number];

/**
 * Looks for a way from somewhere to open sky, for a ball of a given radius that can go in any direction,
 * as the head of a climber can. The search may be spread over many frames.
 */
export class WayToSky {
  readonly #terrain: Passable;
  readonly #from: Vec3;
  readonly #radius: number;
  readonly #seen = new Set<number>();
  readonly #next: Place[] = [];
  #tried = 0;
  /** With no room to begin with, there is nothing to be learnt this way. */
  readonly #isCramped: boolean;

  constructor(terrain: Passable, from: Vec3, radius: number) {
    this.#terrain = terrain;
    this.#from = from;
    this.#radius = radius;
    this.#visit([0, 0, 0]);
    // The start itself may be a squeeze, in which case whatever is next to it will do.
    if (this.#next.length === 0) {
      for (const x of [-1, 0, 1]) {
        for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) this.#visit([x, y, z]);
      }
    }
    this.#isCramped = this.#next.length === 0;
  }

  /** Tries up to `places` more. True if there is a way, false if there is none, null if not yet known. */
  search(places: number): boolean | null {
    if (this.#isCramped) return true;
    for (let i = 0; i < places; i++) {
      const place = this.#next.pop();
      if (!place) return false;
      if (this.#tried++ > VAST || this.#isUnderSky(place)) return true;
      const [x, y, z] = place;
      // The last added is the first tried.
      for (const [dx, dy, dz] of NEIGHBOURS.toReversed()) this.#visit([x + dx, y + dy, z + dz]);
    }
    return null;
  }

  #visit(place: Place): void {
    const [x, y, z] = place;
    const key = ((x + FAR) * 2 * FAR + y + FAR) * 2 * FAR + z + FAR;
    if (this.#seen.has(key)) return;
    this.#seen.add(key);
    if (this.#terrain.distance(this.#at(place)) >= this.#radius) this.#next.push(place);
  }

  /** Whether a ball could go straight up from here, and not only light come straight down. */
  #isUnderSky(place: Place): boolean {
    const { x, y, z } = this.#at(place);
    return ACROSS.every((dx) =>
      ACROSS.every((dz) => {
        const top = this.#terrain.heightAt(x + dx * this.#radius, z + dz * this.#radius);
        return top === null || top < y;
      }),
    );
  }

  #at([x, y, z]: Place): Vec3 {
    const { x: x0, y: y0, z: z0 } = this.#from;
    return vec3(x0 + x * STEP, y0 + y * STEP, z0 + z * STEP);
  }
}

/** Whether there is no way for someone to get from here to open sky through gaps of this radius. */
export const isShutIn = (terrain: Passable, head: Vec3, radius: number): boolean =>
  new WayToSky(terrain, head, radius).search(Number.POSITIVE_INFINITY) === false;
