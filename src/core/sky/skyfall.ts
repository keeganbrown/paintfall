import type { Level } from '../level/level.ts';
import { add, addScaled, horizontal, length, sub, UP, type Vec3, vec3 } from '../math.ts';
import { type Layer, onFalling, onStanding } from '../paint/layers.ts';
import type { Player } from '../player/player.ts';
import { GRAVITY } from '../player/tuning.ts';
import type { Solid } from '../terrain/solids.ts';
import {
  broadNormal,
  Cluster,
  gradient,
  MAX_DISTANCE,
  nearestOf,
  type Surface,
  Terrain,
} from '../terrain/surface.ts';
import {
  BODY_CLEARANCE,
  type Drop,
  endangers,
  HIT_MARGIN,
  heightOf,
  SHADOW_HEIGHT,
} from './drop.ts';
import { Dropper, type Quarry } from './dropper.ts';

/**
 * How paint is recorded: where what it hit will come to rest, which way that faces as a whole, and which
 * pieces the paint is on.
 */
export type Hit = Readonly<{ position: Vec3; normal: Vec3; layer: Layer }>;

const SWEEP_STEP = 0.2;

/** A piece that will hit the player, and how far and for how long it has yet to fall before it does. */
export type Threat = Readonly<{ drop: Drop; height: number; secondsLeft: number }>;

/** Someone who may be moving through the air. */
type Mover = Pick<Player, 'mode' | 'velocity'>;

/** How far ahead to look for someone in flight, in seconds. They rarely hold a course for longer. */
const FORESIGHT = 1.5;
const FORESIGHT_STEP = 1 / 30;
/** Someone gliding faster than this is only passing over what is below them. */
const PASSING_SPEED = 5;
/** Metres that someone off the ground can rise in one pull, too quickly to heed a warning by then. */
const ONE_PULL = 0.75;
/** Where a flying body can be hit, in metres below the eyes. */
const LOWEST_REACH = 1.3;
const BODY_BELOW_EYES = [0, 0.6, LOWEST_REACH];

/**
 * Everything that has fallen from the sky, or is on its way down: where it is, what it is about to hit,
 * and what is standing still for people to walk on.
 */
export class Skyfall {
  /** Everything that is standing still. */
  readonly terrain: Terrain;
  /** Everything that paint can hit, which includes pieces still falling. */
  readonly targets: Surface;
  readonly #dropper: Dropper;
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

  constructor(level: Level) {
    this.#dropper = new Dropper(level);
    this.terrain = new Terrain(level.solids);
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
    return this.#dropper.left;
  }

  /** Whether everything that will ever fall has landed. */
  get isSpent(): boolean {
    return this.stillToCome === 0 && this.#falling.length === 0;
  }

  /** Moves on to `time`, in seconds since the level began. */
  advance(time: number, quarry: Quarry): void {
    this.#lastTime = this.#time;
    this.#time = time;
    const next = this.#dropper.advance(time, quarry, this.#falling.length);
    if (next) this.#add(next);
    for (const drop of this.landed) this.#bodies.delete(drop);
    this.#moved = this.#falling;
    this.#falling = this.#moved.filter((drop) => time < drop.startedAt + drop.fallTime);
    for (const drop of this.landed) {
      this.terrain.add(drop.solids);
      this.#lastLanded = drop.number;
    }
  }

  #add(drop: Drop): void {
    this.#drops.push(drop);
    this.#bodies.set(drop, new Cluster(drop.solids));
    this.#falling = [...this.#falling, drop];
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

  /** The next piece that will land on someone whose head stays at `head`, once it casts a shadow. */
  threatTo(head: Vec3, clearance?: number): Threat | null {
    for (const drop of this.#falling) {
      const height = heightOf(drop, this.#time);
      if (height >= SHADOW_HEIGHT || !endangers(drop.solids, head, clearance)) continue;
      return { drop, height, secondsLeft: drop.startedAt + drop.fallTime - this.#time };
    }
    return null;
  }

  /**
   * What someone should be warned of: whatever will land where they are, or could reach before it does,
   * or if they are flying, whatever they will meet on the way.
   */
  warningTo(head: Vec3, { mode, velocity }: Mover): Threat | null {
    const headSoon = mode === 'grounded' ? head : add(head, vec3(0, ONE_PULL, 0));
    // In a glide, whatever is underneath will have been left behind long before anything lands there.
    const isPassing = mode === 'gliding' && length(horizontal(velocity)) > PASSING_SPEED;
    const below = isPassing ? null : this.threatTo(headSoon);
    if (mode !== 'airborne' && mode !== 'gliding') return below;
    const ahead = this.#collisionAhead(head, velocity, mode === 'airborne' ? GRAVITY : 0);
    return below && (!ahead || below.secondsLeft < ahead.secondsLeft) ? below : ahead;
  }

  /** The first piece that someone flying at `velocity` will meet in the air, if they do not steer. */
  #collisionAhead(head: Vec3, velocity: Vec3, gravity: number): Threat | null {
    const visible = this.#falling.filter((drop) => heightOf(drop, this.#time) < SHADOW_HEIGHT);
    for (let ahead = FORESIGHT_STEP; ahead <= FORESIGHT; ahead += FORESIGHT_STEP) {
      const fallen = vec3(0, (gravity * ahead ** 2) / 2, 0);
      const there = sub(addScaled(head, velocity, ahead), fallen);
      const time = this.#time + ahead;
      const drop = visible.find((candidate) => this.#meets(candidate, there, time));
      if (!drop) continue;
      const height = heightOf(drop, this.#time) - heightOf(drop, time);
      return { drop, height, secondsLeft: ahead };
    }
    return null;
  }

  /** Whether a piece passes someone whose head is at `head` within reach, just before `time`. */
  #meets(drop: Drop, head: Vec3, time: number): boolean {
    if (time > drop.startedAt + drop.fallTime) return false;
    const [lowest, highest] = [heightOf(drop, time), heightOf(drop, time - FORESIGHT_STEP)];
    // Nearly always it is nowhere near, which is much quicker to tell.
    const isNear = this.#bodies
      .get(drop)
      ?.mayTouch(
        vec3(head.x, head.y - highest - LOWEST_REACH, head.z),
        vec3(head.x, head.y - lowest, head.z),
        BODY_CLEARANCE,
      );
    if (!isNear) return false;
    for (let height = lowest; height <= highest; height += SWEEP_STEP) {
      const isMet = BODY_BELOW_EYES.some((below) => {
        const p = vec3(head.x, head.y - below, head.z);
        return this.#gapTo(drop, height, p, BODY_CLEARANCE) < BODY_CLEARANCE;
      });
      if (isMet) return true;
    }
    return false;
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
    return { position, normal, layer: onFalling(drop.number) };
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
}

function facingAt(solids: readonly Solid[], p: Vec3): Vec3 {
  const nearest = nearestOf(solids, p);
  return nearest ? broadNormal(nearest, p) : UP;
}
