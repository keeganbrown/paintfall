import { clamp, type Vec3 } from '../math.ts';
import type { Player } from '../player/player.ts';
import { createRng, type Rng } from '../rng.ts';
import { ease } from '../show/spring.ts';
import { isClear, type MutableVec } from './airMap.ts';
import { FLOCK_SIZE, hasGathered, placeInFlock, streamOf } from './flock.ts';
import { type Air, type Approach, Hunter, type Quarry, swoopFrom } from './hunter.ts';
import type { Level } from './level.ts';
import type { Terrain } from './surface.ts';
import { Wayfinder } from './wayfinder.ts';

/** How hard the swarm presses. */
export type Fury = Readonly<{
  /** Seconds between one pack leaving the flock and the next, and how many are in it. */
  interval: number;
  pack: number;
  /** Metres per second. */
  speed: number;
  /** How sharply they can turn while they hunt, and once they have begun to strike: m/s². */
  agility: number;
  strikeAgility: number;
  /** How far they may misjudge someone on the move, as a share of how far they ever do. */
  error: number;
}>;

/** A hunter that is about to kill someone, unless they do something about it. */
export type Peril = Readonly<{ hunter: Hunter; secondsLeft: number }>;

/** Someone being hunted, and which way they are looking. */
export type Prey = Pick<Player, 'origin' | 'velocity' | 'mode'> & Readonly<{ gaze: Vec3 }>;

/** One that has just burst. */
export type Burst = Readonly<{
  at: Vec3;
  /** Which way it was going. */
  course: Vec3;
  /** The colour of the paint that hit it, if that is what did it. */
  hue: number | null;
}>;

/** Long before any time there is. */
export const NEVER = -1e6;
/** At most this many are out of the flock at once. */
export const MOST_HUNTERS = 40;

/** Seconds for the player to take in what is happening before the first one comes. */
const PRELUDE = 5;
/** The pace goes up by one in this many seconds, and never stops going up. */
const QUICKENS_OVER = 80;
/** Where later levels begin: they get ever closer to this, and are halfway there at HALFWAY. */
const HARSHEST_OPENING = 0.55;
const HALFWAY = 3;
/** The pace at which the flock is all there, and the sound of it is at its worst. */
const FULL_CRY = 3.5;

/** Seconds between those of one pack. */
const IN_PACK = 0.22;
/** They set off from about this far away, if any are. */
const SETS_OFF_FROM = 46;
/** How many specks to look at when choosing one. */
const CHOICES = 40;
/**
 * Radians either side of where the player is looking, that they come in from. The first few have to be
 * seen, to show what they do. After that, some may come from anywhere.
 */
const SIDES = { atFirst: 0.35, later: 0.7, share: 0.8 };
const SHOWN_COMING = 3;
/** Those of one pack come in this much to either side of each other. */
const PACK_SPREAD = 0.3;
/** Ways to try before coming in from somewhere that the player cannot see. */
const SIDES_TRIED = 11;
const WIDER = 0.45;
/** Metres of clear air that will do. */
const FAR_ENOUGH = 14;
/** Distances at which they might be seen coming, best first, and the room there has to be around that. */
const IN_VIEW = [34, 22, 14, 9, 6] as const;
const ROOM = 0.3;
/** Metres that being on quite the wrong side counts for, in choosing a speck. */
const WRONG_SIDE = 40;
/** Seconds for another speck to take the place of one that has left. */
export const REFILL = { after: 2.5, over: 1 };

/** Seconds for the first of the flock to gather, and the share of it that has by then. */
const GATHERS_IN = 5;
const FIRST_SHARE = 0.45;
/** Per second: how closely the flock keeps after the player. */
const FOLLOWS = 0.6;

/** Climbing at this speed, in metres per second, is a real effort. */
const FULL_CLIMB = 0.9;
/** Per second: how soon that counts, and how soon it is forgotten. */
const CLIMB = { shows: 5, fades: 0.7 };

/** Warnings come this long before a hit: soon enough to dodge, late enough to be rare. */
const FOREWARNED = 0.9;

/** `pace` starts at 0 on the first level, and goes up for ever. */
export function furyAt(pace: number): Fury {
  return {
    interval: 5 / (1 + 0.7 * pace),
    pack: 1 + Math.floor(0.9 * pace),
    speed: 12 + 5.5 * pace,
    agility: 26 + 16 * pace,
    strikeAgility: 5 + 7 * pace,
    error: clamp(1 - pace / 3.5, 0, 1),
  };
}

export const paceAt = (levelNumber: number, seconds: number): number =>
  (HARSHEST_OPENING * (levelNumber - 1)) / (levelNumber - 1 + HALFWAY) + seconds / QUICKENS_OVER;

/**
 * What the sky turns to once it has run out of pieces: a flock of specks, wheeling overhead. One after
 * another they peel off, turn red, and hunt the player down. It gets faster for as long as it goes on,
 * and only ends with the player's death or their exit.
 */
export class Swarm {
  /** Where the flock is, and when each speck last left it, in seconds since the swarm began. */
  readonly middle: MutableVec = { x: 0, y: 0, z: 0 };
  readonly leftAt = new Float32Array(FLOCK_SIZE).fill(NEVER);
  readonly #terrain: Terrain;
  readonly #ways: Wayfinder;
  readonly #levelNumber: number;
  readonly #rng: Rng;
  readonly #hunters: Hunter[] = [];
  /** Kept from step to step, so that nothing is thrown away while nothing happens. */
  readonly #left: Hunter[] = [];
  readonly #burst: Burst[] = [];
  #startedAt = Number.POSITIVE_INFINITY;
  #time = 0;
  #count = 0;
  #hasStruck = false;
  #isPlaced = false;
  #climbing = 0;
  #nextPackAt = 0;
  #nextInPackAt = 0;
  #leftInPack = 0;
  /** The last to leave, which the rest of its pack are taken from beside. */
  #leader = 0;
  #approach: Approach = { side: 0, reach: 0 };

  /** `terrain` must not change once the swarm is loose. */
  constructor(level: Pick<Level, 'seed' | 'number' | 'bounds'>, terrain: Terrain) {
    this.#terrain = terrain;
    this.#ways = new Wayfinder(terrain, level.bounds);
    this.#levelNumber = level.number;
    this.#rng = createRng(level.seed * 15485863 + level.number);
  }

  get isLoose(): boolean {
    return this.#time >= this.#startedAt;
  }
  /** Level time when it began, or infinity if it has not. */
  get startedAt(): number {
    return this.#startedAt;
  }
  /** Seconds since it began. */
  get age(): number {
    return this.#time - this.#startedAt;
  }
  /** Goes up for ever. */
  get pace(): number {
    return this.isLoose ? paceAt(this.#levelNumber, this.age) : 0;
  }
  /** From 0 to 1, for whatever has to stop somewhere. */
  get intensity(): number {
    return Math.min(1, this.pace / FULL_CRY);
  }
  /** The share of the flock that is there. */
  get gathered(): number {
    const first = FIRST_SHARE * clamp(this.age / GATHERS_IN, 0, 1);
    return first + (1 - FIRST_SHARE) * this.intensity;
  }
  /** Every speck that has left the flock and has yet to burst. */
  get hunters(): readonly Hunter[] {
    return this.#hunters;
  }
  /** Those that left it during the last step. */
  get left(): readonly Hunter[] {
    return this.#left;
  }
  /** Those that burst during the last step. */
  get burst(): readonly Burst[] {
    return this.#burst;
  }
  /** Whether one got the player during the last step. */
  get hasStruck(): boolean {
    return this.#hasStruck;
  }

  /** It can be made as fierce as it would be `seconds` after it began, for agents and tests. */
  begin(time: number, seconds = 0): void {
    this.#startedAt = time - seconds;
    this.#nextPackAt = time + PRELUDE;
  }

  /** Moves on to `time`, in seconds since the level began. While `isHeld`, none of them will strike. */
  advance(time: number, head: Vec3, prey: Prey, isHeld = false): void {
    const dt = time - this.#time;
    this.#time = time;
    this.#left.length = 0;
    this.#burst.length = 0;
    this.#hasStruck = false;
    if (!this.isLoose) return;
    this.#follow(head, dt);
    this.#watch(prey, dt);
    if (time >= this.#nextPackAt) this.#muster();
    while (this.#leftInPack > 0 && time >= this.#nextInPackAt) {
      this.#leftInPack--;
      this.#nextInPackAt += IN_PACK;
      this.#sendOne(head, prey);
    }
    this.#fly(head, prey, isHeld, dt);
  }

  /** Bursts whichever is hit by paint that flew from one place to another during the last step. */
  shoot(from: Vec3, to: Vec3, hue: number): Burst | null {
    const index = this.#hunters.findIndex((hunter) => hunter.isHitBy(from, to));
    const hunter = this.#hunters[index];
    if (!hunter) return null;
    this.#hunters.splice(index, 1);
    return burstOf(hunter, hue);
  }

  /** The first that will get someone shortly, unless they do something about it. */
  warningTo(head: Vec3, prey: Pick<Prey, 'origin' | 'velocity'>): Peril | null {
    let soonest: Peril | null = null;
    for (const hunter of this.#hunters) {
      const secondsLeft = hunter.secondsTo(head, prey);
      if (secondsLeft > (soonest?.secondsLeft ?? FOREWARNED)) continue;
      soonest = { hunter, secondsLeft };
    }
    return soonest;
  }

  /** It gathers over the player, and lags behind them after that. */
  #follow(head: Vec3, elapsed: number): void {
    const dt = this.#isPlaced ? elapsed : Number.POSITIVE_INFINITY;
    this.#isPlaced = true;
    this.middle.x = ease(this.middle.x, head.x, FOLLOWS, dt);
    this.middle.y = ease(this.middle.y, head.y, FOLLOWS, dt);
    this.middle.z = ease(this.middle.z, head.z, FOLLOWS, dt);
  }

  /** Climbers move in fits and starts, so it is what they do over a second or so that counts. */
  #watch({ mode, velocity }: Prey, dt: number): void {
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    const effort = mode === 'climbing' ? clamp(speed / FULL_CLIMB, 0, 1) : 0;
    this.#climbing = ease(
      this.#climbing,
      effort,
      effort > this.#climbing ? CLIMB.shows : CLIMB.fades,
      dt,
    );
  }

  #muster(): void {
    const { interval, pack } = furyAt(this.pace);
    this.#nextInPackAt = this.#nextPackAt;
    this.#nextPackAt += interval * this.#rng.range(0.8, 1.2);
    this.#leftInPack = this.#count === 0 ? 1 : pack;
    this.#leader = -1;
  }

  /** Where they come in from: as near to where the player is looking as they can be seen from. */
  #chooseSide(head: Vec3, facing: number): void {
    const isShown = this.#count < SHOWN_COMING;
    const isAnywhere = !isShown && this.#rng.next() > SIDES.share;
    const spread = isShown ? SIDES.atFirst : isAnywhere ? Math.PI : SIDES.later;
    const first = this.#rng.range(-spread, spread);
    const way = first < 0 ? -1 : 1;
    this.#approach = { side: facing + first, reach: 0 };
    for (let i = 0; i < SIDES_TRIED; i++) {
      // Wider and wider, to one side and then the other, for someone with something in their face.
      const turn = first + (i % 2 === 0 ? 1 : -1) * way * Math.ceil(i / 2) * WIDER;
      const side = facing + turn;
      const reach = IN_VIEW.find((metres) =>
        isClear(this.#terrain, head, swoopFrom(head, side, metres, place), ROOM),
      );
      if (reach !== undefined && reach > this.#approach.reach) this.#approach = { side, reach };
      if (this.#approach.reach >= FAR_ENOUGH) return;
    }
  }

  /** Lets the best placed of a few specks go: a leader from about the right distance, or one beside it. */
  #sendOne(head: Vec3, prey: Prey): void {
    if (this.#hunters.length >= MOST_HUNTERS) return;
    if (this.#leader < 0) this.#chooseSide(head, headingOf(prey.gaze));
    const { age, middle } = this;
    let [chosen, least] = [-1, Number.POSITIVE_INFINITY];
    for (let i = 0; i < CHOICES; i++) {
      const speck = this.#rng.int(0, FLOCK_SIZE - 1);
      if (!this.#isInFlock(speck)) continue;
      placeInFlock(speck, age, middle, place);
      const cost = this.#leader < 0 ? this.#costOf(head) : this.#straying(speck);
      if (cost < least) [chosen, least] = [speck, cost];
    }
    if (chosen < 0) return;
    if (this.#leader < 0) this.#leader = chosen;
    placeInFlock(chosen, age, middle, place);
    placeInFlock(chosen, age + 0.01, middle, soon);
    const velocity = {
      x: (soon.x - place.x) / 0.01,
      y: (soon.y - place.y) / 0.01,
      z: (soon.z - place.z) / 0.01,
    };
    const { side, reach } = this.#approach;
    const approach = { side: side + this.#rng.range(-PACK_SPREAD, PACK_SPREAD), reach };
    const [number, leftAt] = [++this.#count, this.#time];
    const leaving = { number, speck: chosen, leftAt, at: { ...place }, velocity, approach };
    const hunter = new Hunter(leaving, this.#rng);
    this.leftAt[chosen] = age;
    this.#hunters.push(hunter);
    this.#left.push(hunter);
  }

  #isInFlock(speck: number): boolean {
    const since = this.age - (this.leftAt[speck] as number);
    return since > REFILL.after + REFILL.over && hasGathered(speck, this.gathered);
  }

  /** How badly placed a speck at `place` is to lead a pack. */
  #costOf(head: Vec3): number {
    const [dx, dy, dz] = [place.x - head.x, place.y - head.y, place.z - head.z];
    const across = Math.max(Math.hypot(dx, dz), 1e-6);
    const { side } = this.#approach;
    const toward = (-dx * Math.sin(side) - dz * Math.cos(side)) / across;
    return Math.abs(Math.hypot(across, dy) - SETS_OFF_FROM) + (WRONG_SIDE * (1 - toward)) / 2;
  }

  /** How far a speck at `place` is from the leader of the pack. */
  #straying(speck: number): number {
    placeInFlock(this.#leader, this.age, this.middle, soon);
    const apart = Math.hypot(place.x - soon.x, place.y - soon.y, place.z - soon.z);
    return apart + (streamOf(speck) === streamOf(this.#leader) ? 0 : 10);
  }

  #fly(head: Vec3, prey: Prey, isHeld: boolean, dt: number): void {
    const { origin, velocity } = prey;
    quarry.head = head;
    quarry.feet = origin.y;
    quarry.velocity = velocity;
    quarry.climbing = this.#climbing;
    quarry.facing = headingOf(prey.gaze);
    quarry.isHeld = isHeld;
    air.terrain = this.#terrain;
    air.ways = this.#ways;
    air.time = this.#time;
    air.fury = furyAt(this.pace);
    if (this.#hunters.some((hunter) => hunter.needsWay)) this.#ways.update(head);
    let kept = 0;
    for (const hunter of this.#hunters) {
      const end = hunter.step(quarry, air, dt);
      if (end === 'struck') this.#hasStruck = true;
      if (end) this.#burst.push(burstOf(hunter, null));
      else this.#hunters[kept++] = hunter;
    }
    this.#hunters.length = kept;
  }
}

const headingOf = ({ x, z }: Vec3): number => Math.atan2(-x, -z);

const burstOf = ({ at, velocity }: Hunter, hue: number | null): Burst => ({
  at: { ...at },
  course: { ...velocity },
  hue,
});

/** All of these are written to over and over, so that nothing is thrown away. */
const place: MutableVec = { x: 0, y: 0, z: 0 };
const soon: MutableVec = { x: 0, y: 0, z: 0 };
const quarry: Quarry = {
  head: place,
  feet: 0,
  velocity: place,
  climbing: 0,
  facing: 0,
  isHeld: false,
};
const air = {} as Air;
