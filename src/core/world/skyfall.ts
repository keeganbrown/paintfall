import { addScaled, clamp, UP, type Vec3, vec3 } from '../math.ts';
import { type Layer, onFalling, onStanding } from '../paint/layers.ts';
import { createRng, type Rng } from '../rng.ts';
import { footprintDistance, footprintsOf } from './footprint.ts';
import type { Level } from './level.ts';
import {
  findRest,
  ISLAND_INTERIOR,
  type Island,
  keepsWayClear,
  type Shape,
  spotOn,
  studyUnderside,
} from './placement.ts';
import { moveSolid, type Solid } from './solids.ts';
import { type Storm, stormOf } from './storm.ts';
import {
  broadNormal,
  Cluster,
  gradient,
  MAX_DISTANCE,
  nearestOf,
  type Surface,
  Terrain,
} from './surface.ts';

/** A piece of the world that has fallen from the sky, or is on its way down. */
export type Drop = Readonly<{
  /** Which of the level's shapes it is. */
  shape: number;
  /** Where its base comes to rest. */
  at: Vec3;
  /** Its parts, where they will be once it has landed. */
  solids: readonly Solid[];
  /** Level time when it began to fall. */
  startedAt: number;
  fallTime: number;
}>;

type Spot = Readonly<{ island: Island; x: number; z: number }>;

/** Pieces are numbered from one, in the order they fall and land. */
export const numberOf = ({ shape }: Drop): number => shape + 1;

/**
 * How paint is recorded: where what it hit will come to rest, which way that faces as a whole, and which
 * pieces the paint is on.
 */
export type Hit = Readonly<{ position: Vec3; normal: Vec3; layer: Layer }>;

/** Whoever the pieces are aimed at. */
export type Quarry = Readonly<{ origin: Vec3; velocity: Vec3 }>;

/** High enough to look up and see it coming. */
const FALL_HEIGHT = 70;
const FIRST_DROP_AT = 4;

/** Spots to try near the player before settling for anywhere. */
const AIMED_ATTEMPTS = 40;
/** Spots to try in all before giving up on a piece, so that an awkward one cannot hold up the rest. */
const MAX_ATTEMPTS = 60;
const GLANCES_PER_STEP = 5;
/** How far a player may be below an island's top and still count as on it. */
const ISLAND_REACH = 3;
/** Nothing comes to rest with its base higher than this above the island. */
const MAX_PILE = 12;

/** Close enough to a falling piece to be hit by it. */
const HIT_MARGIN = 0.1;
const SWEEP_STEP = 0.2;

/** High enough that there is time to get out from under, even at a walk. */
const SHADOW_HEIGHT = 50;
const MAX_SHADOW = 0.5;
/** Room a body needs beside something that is landing. */
const BODY_CLEARANCE = 0.35;

/** How far a piece still has to fall. It picks up speed on the way, and ends at exactly zero. */
export function heightOf({ startedAt, fallTime }: Drop, time: number): number {
  const t = clamp((time - startedAt) / fallTime, 0, 1);
  return FALL_HEIGHT * (1 - (t + t * t) / 2);
}

/** How dark the shadow under a piece is: nothing at first, growing to `darkest` as it lands. */
export const shadowStrength = (height: number, darkest = MAX_SHADOW): number =>
  darkest * clamp(1 - height / SHADOW_HEIGHT, 0, 1);

/** Whether solids coming straight down to where they are would hit someone whose head is at `head`. */
export const endangers = (
  solids: readonly Solid[],
  head: Vec3,
  clearance = BODY_CLEARANCE,
): boolean =>
  footprintsOf(solids).some(
    (footprint) =>
      footprint.bottom < head.y && footprintDistance(footprint, head.x, head.z) < clearance,
  );

/** A piece that will hit the player unless they move. */
export type Threat = Readonly<{ drop: Drop; height: number; secondsLeft: number }>;

/** Drops a level's shapes from the sky, some of them close to the player, to stay where they land. */
export class Skyfall {
  /** Everything that is standing still. */
  readonly terrain: Terrain;
  /** Everything that paint can hit, which includes pieces still falling. */
  readonly targets: Surface;
  readonly #level: Level;
  readonly #storm: Storm;
  readonly #rng: Rng;
  /** The terrain as it will be once everything in the air has landed. */
  readonly #settled: Terrain;
  readonly #drops: Drop[] = [];
  #falling: readonly Drop[] = [];
  /** The solid parts of whatever is falling, for measuring distances to. */
  readonly #bodies = new Map<Drop, Cluster>();
  /** Pieces that moved during the last step, including any that landed. */
  #moved: readonly Drop[] = [];
  #time = 0;
  #lastTime = 0;
  /** The number of the last piece to land. */
  #lastLanded = 0;
  #nextShape = 0;
  #nextDropAt = FIRST_DROP_AT;
  #aimedAttemptsLeft = 0;
  #attemptsLeft = MAX_ATTEMPTS;

  constructor(level: Level) {
    this.#level = level;
    this.#storm = stormOf(level.number);
    this.#rng = createRng(level.seed * 104729 + level.number);
    this.terrain = new Terrain(level.solids);
    this.#settled = new Terrain(level.solids);
    const distance = (p: Vec3): number => Math.min(this.terrain.distance(p), this.#nearest(p).gap);
    this.targets = { distance, normal: (p) => gradient(distance, p) };
  }

  /** Every piece so far, in the order they fell. */
  get drops(): readonly Drop[] {
    return this.#drops;
  }
  get falling(): readonly Drop[] {
    return this.#falling;
  }
  /** Pieces that touched down during the last step. */
  get landed(): readonly Drop[] {
    return this.#moved.filter((drop) => !this.#falling.includes(drop));
  }
  /** At most how many more will fall. */
  get stillToCome(): number {
    return this.#level.shapes.length - this.#nextShape;
  }

  /** Moves on to `time`, in seconds since the level began. */
  advance(time: number, quarry: Quarry): void {
    this.#lastTime = this.#time;
    this.#time = time;
    if (time >= this.#nextDropAt) this.#release(quarry);
    else this.#prepareShape();
    for (const drop of this.landed) this.#bodies.delete(drop);
    this.#moved = this.#falling;
    this.#falling = this.#moved.filter((drop) => time < drop.startedAt + drop.fallTime);
    for (const drop of this.landed) {
      this.terrain.add(drop.solids);
      this.#lastLanded = numberOf(drop);
    }
  }

  /** Whether a piece passed through any of these points during the last step. */
  hits(points: readonly Vec3[]): boolean {
    return this.#moved.some((drop) => {
      const highest = heightOf(drop, this.#lastTime);
      for (let height = heightOf(drop, this.#time); height <= highest; height += SWEEP_STEP) {
        if (points.some((p) => this.#gapTo(drop, height, p, HIT_MARGIN) < HIT_MARGIN)) return true;
      }
      return false;
    });
  }

  /** The next piece that will land on someone whose head is at `head`, once it casts a shadow. */
  threatTo(head: Vec3, clearance?: number): Threat | null {
    for (const drop of this.#falling) {
      const height = heightOf(drop, this.#time);
      if (height >= SHADOW_HEIGHT || !endangers(drop.solids, head, clearance)) continue;
      return { drop, height, secondsLeft: drop.startedAt + drop.fallTime - this.#time };
    }
    return null;
  }

  /** What paint that hits the surface at `p` is on. */
  hitAt(p: Vec3): Hit {
    const { gap, drop } = this.#nearest(p);
    if (!drop || gap > this.terrain.distance(p)) {
      const normal = facingAt(this.terrain.solidsNear(p), p);
      return { position: p, normal, layer: onStanding(this.#lastLanded) };
    }
    const position = vec3(p.x, p.y - heightOf(drop, this.#time), p.z);
    const normal = facingAt(drop.solids, position);
    return { position, normal, layer: onFalling(numberOf(drop)) };
  }

  #nearest(p: Vec3): { gap: number; drop: Drop | null } {
    let nearest: { gap: number; drop: Drop | null } = { gap: MAX_DISTANCE, drop: null };
    for (const drop of this.#falling) {
      const gap = this.#gapTo(drop, heightOf(drop, this.#time), p, nearest.gap);
      if (gap < nearest.gap) nearest = { gap, drop };
    }
    return nearest;
  }

  /** Distance from `p` to a piece that is `height` above where it will land, or `limit` if less. */
  #gapTo(drop: Drop, height: number, p: Vec3, limit: number): number {
    const atRest = vec3(p.x, p.y - height, p.z);
    return this.#bodies.get(drop)?.distance(atRest, limit) ?? limit;
  }

  /**
   * Lets the next piece go, if a suitable spot turns up. Only one spot is looked into per step,
   * because checking what is under it takes a while.
   */
  #release(quarry: Quarry): void {
    const { shapes } = this.#level;
    const shape = shapes[this.#nextShape];
    if (!shape) return;
    if (this.#attemptsLeft === 0) {
      this.#prepareNext();
      return;
    }
    const spot = this.#findClearSpot(quarry, shape);
    if (!spot) return;
    const { island, x, z } = spot;
    const rest = findRest(shape, x, z, this.#settled, island.center.y + MAX_PILE);
    if (!rest?.isSteady) return;

    const at = vec3(x, rest.height, z);
    const drop: Drop = {
      shape: this.#nextShape,
      at,
      solids: moveAll(shape, at),
      startedAt: this.#time,
      fallTime: this.#storm.fallTime,
    };
    this.#settled.add(drop.solids);
    this.#drops.push(drop);
    this.#bodies.set(drop, new Cluster(drop.solids));
    this.#falling = [...this.#falling, drop];
    this.#prepareNext();
    // Counted from when this piece was due, not when a spot was found, so that delays do not add up.
    this.#nextDropAt += this.#storm.interval * this.#rng.range(0.7, 1.3);
  }

  /**
   * A spot where the shape would not be in the way, which depends only on where it is on the map, and
   * not how high up. That is quick to tell, so several can be tried per step.
   */
  #findClearSpot(quarry: Quarry, shape: Shape): Spot | null {
    for (let i = 0; i < GLANCES_PER_STEP && this.#attemptsLeft > 0; i++) {
      this.#attemptsLeft--;
      const spot = this.#pickSpot(quarry);
      if (keepsWayClear(shape, spot.x, spot.z, this.#level)) return spot;
    }
    return null;
  }

  /** Spreads the work of finding a spot over more than one step. */
  #prepareShape(): void {
    const shape = this.#level.shapes[this.#nextShape];
    if (shape) studyUnderside(shape);
  }

  #prepareNext(): void {
    this.#nextShape++;
    this.#attemptsLeft = MAX_ATTEMPTS;
    this.#aimedAttemptsLeft = this.#rng.next() < this.#storm.aimedShare ? AIMED_ATTEMPTS : 0;
  }

  #pickSpot({ origin, velocity }: Quarry): Spot {
    const { islands } = this.#level;
    // Anywhere from where the player is to where they will be when it lands, if they keep going.
    const lead = this.#rng.next() * this.#storm.fallTime;
    const target = addScaled(origin, velocity, lead);
    const beneath = islands.find((island) => isOver(island, origin));
    if (!beneath || this.#aimedAttemptsLeft === 0) {
      const island = this.#rng.pick(islands);
      const { x, z } = spotOn(this.#rng, island);
      return { island, x, z };
    }
    this.#aimedAttemptsLeft--;
    const angle = this.#rng.range(0, 2 * Math.PI);
    const distance = this.#storm.aimRadius * Math.sqrt(this.#rng.next());
    const { center } = beneath;
    const halfWidth = beneath.halfWidth * ISLAND_INTERIOR;
    const halfLength = beneath.halfLength * ISLAND_INTERIOR;
    return {
      island: beneath,
      x: clamp(target.x + distance * Math.cos(angle), center.x - halfWidth, center.x + halfWidth),
      z: clamp(target.z + distance * Math.sin(angle), center.z - halfLength, center.z + halfLength),
    };
  }
}

function facingAt(solids: readonly Solid[], p: Vec3): Vec3 {
  const nearest = nearestOf(solids, p);
  return nearest ? broadNormal(nearest, p) : UP;
}

const moveAll = (shape: Shape, by: Vec3): Shape => shape.map((solid) => moveSolid(solid, by));

const isOver = ({ center, halfWidth, halfLength }: Island, p: Vec3): boolean =>
  Math.abs(p.x - center.x) < halfWidth &&
  Math.abs(p.z - center.z) < halfLength &&
  p.y > center.y - ISLAND_REACH;
