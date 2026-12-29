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
  addScaled,
  clamp,
  distanceBetween,
  horizontal,
  normalize,
  sub,
  type Vec3,
  vec3,
} from '../math.ts';
import { createRng, type Rng } from '../rng.ts';
import { WayToSky } from '../terrain/shutIn.ts';
import { moveSolid, type Solid } from '../terrain/solids.ts';
import { Terrain, withAdded } from '../terrain/surface.ts';
import type { Drop } from './drop.ts';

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

/** Whoever the pieces are aimed at. */
export type Quarry = Readonly<{ origin: Vec3; velocity: Vec3 }>;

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

/** About where a player's eyes are, above their feet. */
const EYES = 1.6;
/** Half the width of a gap that someone could find in an all-white world, and fit through. */
const WAY_OUT = 0.35;
/** How much of the search for a way out to do per step. */
const PLACES_PER_STEP = 8;
/** Nothing further away than this from someone shuts them in. */
const SHUTTING_RANGE = 8;

/**
 * Decides which of a level's shapes falls next, when, and where: some of them close to the player, but
 * none where it would block the way through the level, or shut the player in.
 */
export class Dropper {
  readonly #level: Level;
  readonly #storm: Storm;
  readonly #rng: Rng;
  /** The terrain as it will be once everything in the air has landed. */
  readonly #settled: Terrain;
  /** Everything that has yet to fall, in the order it will be tried. */
  #queue: readonly Waiting[];
  #time = 0;
  #dropped = 0;
  /** When the last piece was let go. */
  #lastAt = 0;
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
    this.#settled = new Terrain(level.solids);
    this.#queue = level.shapes.map((shape, index) => ({ index, shape, refusals: 0 }));
  }

  /** At most how many more will fall. */
  get left(): number {
    return this.#queue.length;
  }

  /** Moves on to `time`, with so many pieces `inAir`, and hands over a piece if one starts to fall. */
  advance(time: number, quarry: Quarry, inAir: number): Drop | null {
    this.#time = time;
    const isDue = time >= this.#nextDropAt || this.#volley.length > 0;
    if (isDue && inAir < MOST_AT_ONCE) return this.#release(quarry, inAir);
    this.#prepare();
    return null;
  }

  /**
   * Lets a piece go, if a spot turns up that one of those waiting fits. Only one is looked into per
   * step, because checking what is under it takes a while.
   */
  #release(quarry: Quarry, inAir: number): Drop | null {
    if (this.#isFull()) {
      this.#queue = [];
      this.#proposal = null;
      return null;
    }
    if (this.#proposal) return this.#consider(this.#proposal, quarry, inAir);
    if (this.#volley.length > 0 && this.#volleyAttemptsLeft-- === 0) {
      this.#aimNextOfVolley(this.#volley.slice(1));
      return null;
    }
    const candidate = this.#findCandidate(quarry);
    if (!candidate) return null;
    const { piece, spot } = candidate;
    const { island, x, z } = spot;
    const highest = island.center.y + MAX_PILE;
    if (looksHopeless(piece.shape, x, z, this.#settled, highest)) {
      this.#refuse(piece);
      return null;
    }
    const rest = findRest(piece.shape, x, z, this.#settled, highest);
    const at = vec3(x, rest?.height ?? 0, z);
    const isFit =
      rest?.isSteady &&
      sparesShelter(piece.shape, at, this.#level) &&
      !makesPocket(piece.shape, at, this.#settled, this.#level);
    if (!isFit) {
      this.#refuse(piece);
      return null;
    }
    const solids = moveAll(piece.shape, at);
    this.#proposal = { piece, at, solids, waysOut: this.#waysOut(quarry, solids) };
    return this.#consider(this.#proposal, quarry, inAir);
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
  #consider({ piece, at, solids, waysOut }: Proposal, quarry: Quarry, inAir: number): Drop | null {
    const [way, ...others] = waysOut;
    const hasWay = way?.search(PLACES_PER_STEP) ?? null;
    if (way && hasWay === null) return null;
    const isUndecided = hasWay && others.length > 0;
    this.#proposal = isUndecided ? { piece, at, solids, waysOut: others } : null;
    if (isUndecided) return null;
    if (hasWay === false) {
      this.#refuse(piece);
      return null;
    }
    const drop: Drop = {
      number: ++this.#dropped,
      shape: piece.index,
      at,
      solids,
      startedAt: this.#time,
      fallTime: this.#storm.fallTime,
    };
    this.#settled.add(drop.solids);
    this.#queue = this.#queue.filter((other) => other !== piece);
    this.#lastAt = this.#time;
    this.#planNext(quarry, inAir + 1);
    return drop;
  }

  /** Settles what the piece after this one is aimed at, and when it is due. */
  #planNext(quarry: Quarry, inAir: number): void {
    if (this.#volley.length > 0) {
      this.#aimNextOfVolley(this.#volley.slice(1));
      return;
    }
    const { volleyShare, volleySize, aimedShare, interval } = this.#storm;
    const hasRoom = inAir + volleySize <= MOST_AT_ONCE;
    if (hasRoom && volleyShare > 0 && this.#rng.next() < volleyShare) this.#beginVolley(quarry);
    this.#aimedAttemptsLeft = this.#rng.next() < aimedShare ? AIMED_ATTEMPTS : 0;
    // Counted from when this piece was due, not when a spot was found, so that delays do not add up.
    this.#nextDropAt += interval * this.#rng.range(0.7, 1.3);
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
    return this.#time - Math.max(this.#nextDropAt, this.#lastAt) > FULL_AFTER;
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

const moveAll = (shape: Shape, by: Vec3): Shape => shape.map((solid) => moveSolid(solid, by));

const isOver = ({ center, halfWidth, halfLength }: Island, p: Vec3): boolean =>
  Math.abs(p.x - center.x) < halfWidth &&
  Math.abs(p.z - center.z) < halfLength &&
  p.y > center.y - ISLAND_REACH;
