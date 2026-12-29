import type { Level } from '../level/level.ts';
import {
  findRest,
  ISLAND_INTERIOR,
  type Island,
  keepsWayClear,
  looksHopeless,
  makesPocket,
  type Shape,
  sparesShelter,
  spotOn,
  study,
} from '../level/placement.ts';
import { type Storm, stormOf } from '../level/storm.ts';
import {
  add,
  addScaled,
  clamp,
  distanceBetween,
  horizontal,
  length,
  normalize,
  sub,
  UP,
  type Vec3,
  vec3,
} from '../math.ts';
import { type Layer, onFalling, onStanding } from '../paint/layers.ts';
import type { Player } from '../player/player.ts';
import { GRAVITY } from '../player/tuning.ts';
import { createRng, type Rng } from '../rng.ts';
import { footprintDistance, footprintsOf } from '../terrain/footprint.ts';
import { WayToSky } from '../terrain/shutIn.ts';
import { moveSolid, type Solid } from '../terrain/solids.ts';
import {
  broadNormal,
  Cluster,
  gradient,
  MAX_DISTANCE,
  nearestOf,
  type Surface,
  Terrain,
  withAdded,
} from '../terrain/surface.ts';

/** A piece of the world that has fallen from the sky, or is on its way down. */
export type Drop = Readonly<{
  /** Pieces are numbered from one, in the order they fall, which is also the order they land. */
  number: number;
  /** Which of the level's shapes it is. Those are not used up in order. */
  shape: number;
  /** Where its base comes to rest. */
  at: Vec3;
  /** Its parts, where they will be once it has landed. */
  solids: readonly Solid[];
  /** Level time when it began to fall. */
  startedAt: number;
  fallTime: number;
}>;

/** A piece that is ready to fall. `index` says which of the level's shapes it is. */
type Waiting = Readonly<{ index: number; shape: Shape; refusals: number }>;

/** Somewhere for a piece to land, while it is checked that nobody would be shut in by it. */
type Proposal = Readonly<{
  piece: Waiting;
  at: Vec3;
  solids: readonly Solid[];
  waysOut: readonly WayToSky[];
}>;

type Spot = Readonly<{ island: Island; x: number; z: number }>;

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
const AIMED_ATTEMPTS = 20;
/** Pieces that are led land within this share of the usual distance. */
const LED_CLOSER = 0.5;
/** Metres from one piece of a volley to the next, and from where someone will be to the row of them. */
const VOLLEY_SPACING = 3.6;
const VOLLEY_AHEAD = 1.2;
const VOLLEY_SPREAD = 0.9;
/** Pieces in the air that can all have shadows. */
const MOST_AT_ONCE = 10;
/** Spots to try for each piece of a volley before leaving a gap in it. */
const VOLLEY_ATTEMPTS = 3;
/** Spots to glance at per step. */
const GLANCES = 4;
/** How many of the next pieces are ready at once. Whichever fits a spot goes first. */
const READY = 8;
/** A piece that has been turned away from this many spots goes to the back of the queue. */
const MAX_REFUSALS = 20;
/** How far a player may be below an island's top and still count as on it. */
const ISLAND_REACH = 3;
/** Seconds without room for any more, after which there is not going to be. */
const FULL_AFTER = 10;
/** Nothing comes to rest with its base higher than this above the island. */
const MAX_PILE = 12;

/** Close enough to a falling piece to be hit by it. */
export const HIT_MARGIN = 0.1;
const SWEEP_STEP = 0.2;

/** About where a player's eyes are, above their feet. */
const EYES = 1.6;
/** Half the width of a gap that someone could find in an all-white world, and fit through. */
const WAY_OUT = 0.35;
/** How much of the search for a way out to do per step. */
const PLACES_PER_STEP = 8;
/** Nothing further away than this from someone shuts them in. */
const SHUTTING_RANGE = 8;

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
      footprint.bottom < head.y + HIT_MARGIN &&
      footprintDistance(footprint, head.x, head.z) < clearance,
  );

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
  /** Everything that has yet to fall, in the order it will be tried. */
  #queue: readonly Waiting[];
  #nextDropAt = FIRST_DROP_AT;
  #aimedAttemptsLeft = 0;
  /** Where the rest of a volley is still to come down, and the tries left for the next of it. */
  #volley: readonly Spot[] = [];
  #volleyAttemptsLeft = 0;
  #proposal: Proposal | null = null;

  constructor(level: Level) {
    this.#level = level;
    this.#storm = stormOf(level.number);
    this.#rng = createRng(level.seed * 104729 + level.number);
    this.terrain = new Terrain(level.solids);
    this.#settled = new Terrain(level.solids);
    this.#queue = level.shapes.map((shape, index) => ({ index, shape, refusals: 0 }));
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
    return this.#queue.length;
  }

  /** Whether everything that will ever fall has landed. */
  get isSpent(): boolean {
    return this.#queue.length === 0 && this.#falling.length === 0;
  }

  /** Moves on to `time`, in seconds since the level began. */
  advance(time: number, quarry: Quarry): void {
    this.#lastTime = this.#time;
    this.#time = time;
    const isDue = time >= this.#nextDropAt || this.#volley.length > 0;
    if (isDue && this.#falling.length < MOST_AT_ONCE) this.#release(quarry);
    else this.#prepare();
    for (const drop of this.landed) this.#bodies.delete(drop);
    this.#moved = this.#falling;
    this.#falling = this.#moved.filter((drop) => time < drop.startedAt + drop.fallTime);
    for (const drop of this.landed) {
      this.terrain.add(drop.solids);
      this.#lastLanded = drop.number;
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

  /**
   * Lets a piece go, if a spot turns up that one of those waiting fits. Only one is looked into per
   * step, because checking what is under it takes a while.
   */
  #release(quarry: Quarry): void {
    if (this.#isFull()) {
      this.#queue = [];
      this.#proposal = null;
      return;
    }
    if (this.#proposal) {
      this.#consider(this.#proposal, quarry);
      return;
    }
    if (this.#volley.length > 0 && this.#volleyAttemptsLeft-- === 0) {
      this.#aimNextOfVolley(this.#volley.slice(1));
      return;
    }
    const candidate = this.#findCandidate(quarry);
    if (!candidate) return;
    const { piece, spot } = candidate;
    const { island, x, z } = spot;
    const highest = island.center.y + MAX_PILE;
    if (looksHopeless(piece.shape, x, z, this.#settled, highest)) {
      this.#refuse(piece);
      return;
    }
    const rest = findRest(piece.shape, x, z, this.#settled, highest);
    const at = vec3(x, rest?.height ?? 0, z);
    const isFit =
      rest?.isSteady &&
      sparesShelter(piece.shape, at, this.#level) &&
      !makesPocket(piece.shape, at, this.#settled, this.#level);
    if (!isFit) {
      this.#refuse(piece);
      return;
    }
    const solids = moveAll(piece.shape, at);
    this.#proposal = { piece, at, solids, waysOut: this.#waysOut(quarry, solids) };
    this.#consider(this.#proposal, quarry);
  }

  /**
   * More pieces, all at once, in a row across the way that someone is going: the first over them, or
   * where they will be, and the rest to either side.
   */
  #beginVolley({ origin, velocity }: Quarry): void {
    const { route, islands } = this.#level;
    const { fallTime, volleySize } = this.#storm;
    const there = addScaled(origin, horizontal(velocity), fallTime);
    const goal = route.find(({ z }) => z < origin.z - 1) ?? (route.at(-1) as Vec3);
    const onward = normalize(horizontal(sub(goal, there)), vec3(0, 0, -1));
    const across = vec3(-onward.z, 0, onward.x);
    const middle = addScaled(there, onward, VOLLEY_AHEAD);
    const places = Array.from({ length: volleySize }, (_, i) => {
      const place = (i % 2 === 0 ? 1 : -1) * Math.ceil(i / 2);
      return addScaled(middle, across, place * VOLLEY_SPACING);
    });
    this.#aimNextOfVolley(
      places.flatMap((place) => {
        const island = islands.find((candidate) => isOver(candidate, place));
        return island ? [{ island, x: place.x, z: place.z }] : [];
      }),
    );
  }

  #aimNextOfVolley(rest: readonly Spot[]): void {
    this.#volley = rest;
    this.#volleyAttemptsLeft = VOLLEY_ATTEMPTS;
  }

  /** Lets a piece go, unless it would shut the player in. That can take several steps to find out. */
  #consider({ piece, at, solids, waysOut }: Proposal, quarry: Quarry): void {
    const [way, ...others] = waysOut;
    const hasWay = way?.search(PLACES_PER_STEP) ?? null;
    if (way && hasWay === null) return;
    const isUndecided = hasWay && others.length > 0;
    this.#proposal = isUndecided ? { piece, at, solids, waysOut: others } : null;
    if (isUndecided) return;
    if (hasWay === false) {
      this.#refuse(piece);
      return;
    }
    const drop: Drop = {
      number: this.#drops.length + 1,
      shape: piece.index,
      at,
      solids,
      startedAt: this.#time,
      fallTime: this.#storm.fallTime,
    };
    this.#settled.add(drop.solids);
    this.#drops.push(drop);
    this.#bodies.set(drop, new Cluster(drop.solids));
    this.#falling = [...this.#falling, drop];
    this.#queue = this.#queue.filter((other) => other !== piece);
    if (this.#volley.length > 0) {
      this.#aimNextOfVolley(this.#volley.slice(1));
      return;
    }
    const { volleyShare } = this.#storm;
    const hasRoom = this.#falling.length + this.#storm.volleySize <= MOST_AT_ONCE;
    if (hasRoom && volleyShare > 0 && this.#rng.next() < volleyShare) this.#beginVolley(quarry);
    this.#aimedAttemptsLeft = this.#rng.next() < this.#storm.aimedShare ? AIMED_ATTEMPTS : 0;
    // Counted from when this piece was due, not when a spot was found, so that delays do not add up.
    this.#nextDropAt += this.#storm.interval * this.#rng.range(0.7, 1.3);
  }

  /** The way to the sky once solids have landed, from where someone is, and from where they are going. */
  #waysOut({ origin, velocity }: Quarry, solids: readonly Solid[]): WayToSky[] {
    const after = withAdded(this.#settled, solids);
    return [0, this.#storm.fallTime].flatMap((ahead) => {
      const { x, y, z } = addScaled(origin, horizontal(velocity), ahead);
      const eyes = vec3(x, y + EYES, z);
      const isNear = solids.some(({ center }) => distanceBetween(center, eyes) < SHUTTING_RANGE);
      return isNear ? [new WayToSky(after, eyes, WAY_OUT)] : [];
    });
  }

  /**
   * A spot, and a piece that would not be in the way there. That depends only on where it is on the
   * map, which is quick to tell, so several spots can be glanced at per step.
   */
  #findCandidate(quarry: Quarry): { piece: Waiting; spot: Spot } | null {
    const ready = this.#queue.slice(0, READY);
    for (let i = 0; i < GLANCES; i++) {
      const spot = this.#pickSpot(quarry);
      const piece = ready.find(({ shape }) => keepsWayClear(shape, spot.x, spot.z, this.#level));
      if (piece) return { piece, spot };
    }
    return null;
  }

  /** Whether pieces have been due for a long time without anywhere being found to put one. */
  #isFull(): boolean {
    const lastAt = this.#drops.at(-1)?.startedAt ?? 0;
    return this.#time - Math.max(this.#nextDropAt, lastAt) > FULL_AFTER;
  }

  /** Lets the others that are ready have a go, and later on those behind them. */
  #refuse(piece: Waiting): void {
    const others = this.#queue.filter((other) => other !== piece);
    const refusals = piece.refusals + 1;
    const isBeaten = refusals === MAX_REFUSALS;
    const place = isBeaten ? others.length : READY - 1;
    this.#queue = others.toSpliced(place, 0, { ...piece, refusals: isBeaten ? 0 : refusals });
  }

  /** Does a little of the work of finding a spot before a piece is due, to spread it out. */
  #prepare(): void {
    this.#queue.slice(0, READY).some(({ shape }) => study(shape));
  }

  #pickSpot({ origin, velocity }: Quarry): Spot {
    const { islands } = this.#level;
    const next = this.#volley[0];
    if (next) {
      const spread = (): number => this.#rng.range(-VOLLEY_SPREAD, VOLLEY_SPREAD);
      return { island: next.island, x: next.x + spread(), z: next.z + spread() };
    }
    // Anywhere from where the player is to where they will be when it lands, if they keep going.
    const { ledShare, fallTime } = this.#storm;
    const isLed = ledShare > 0 && this.#rng.next() < ledShare;
    const target = addScaled(origin, velocity, isLed ? fallTime : this.#rng.next() * fallTime);
    const aimRadius = this.#storm.aimRadius * (isLed ? LED_CLOSER : 1);
    // Those that are led can wait on the far side of a chasm for someone who is about to get there.
    const landfall = vec3(target.x, origin.y, target.z);
    const beneath =
      islands.find((island) => isOver(island, origin)) ??
      (isLed ? islands.find((island) => isOver(island, landfall)) : undefined);
    if (!beneath || this.#aimedAttemptsLeft === 0) {
      const island = this.#rng.pick(islands);
      const { x, z } = spotOn(this.#rng, island);
      return { island, x, z };
    }
    this.#aimedAttemptsLeft--;
    const angle = this.#rng.range(0, 2 * Math.PI);
    const distance = aimRadius * Math.sqrt(this.#rng.next());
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
