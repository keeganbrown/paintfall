import { clamp, type Vec3 } from '../math.ts';
import type { Rng } from '../rng.ts';
import { isClear, type MutableVec } from './airMap.ts';
import type { Terrain } from './surface.ts';
import type { Fury } from './swarm.ts';
import type { Wayfinder } from './wayfinder.ts';

/** Someone being hunted. */
export type Quarry = {
  head: Vec3;
  /** Height of the feet. */
  feet: number;
  velocity: Vec3;
  /** How much of a climb they are making, from 0, standing or hanging still, to 1. */
  climbing: number;
  /** The compass heading that they are looking along. */
  facing: number;
  /** Whether nothing is allowed to touch them for now. */
  isHeld: boolean;
};

/** What a hunter needs to know of the world. */
export type Air = { terrain: Terrain; ways: Wayfinder; time: number; fury: Fury };

/**
 * What it is about: turning red as it leaves the flock; after the player; so close that it can hardly
 * turn any more; past them, having missed; or outside something that it cannot get into.
 */
export type Mood = 'leaving' | 'hunting' | 'striking' | 'missed' | 'waiting';

/** How it came to an end: on the player, or on anything else. */
export type End = 'struck' | 'spent' | null;

/** Seconds for one to turn from grey to red as it leaves the flock. */
export const TURNS_RED = 1.2;
export const HUNTER_RADIUS = 0.17;

/** It gets someone by coming this near, which is at arm's length. */
const REACH = 0.58;
/** Anyone this near to where one bursts is dead too, unless there is something in between. */
const BLAST = 0.75;
/**
 * They swoop down first to where they can be seen coming: about this many seconds away from the player,
 * and this many metres up for each metre off. They take no longer over that than they have to.
 */
const SWOOP = { seconds: 1.5, rise: 0.17, near: 4, atMost: 6.5, haste: 1.3, turns: 0.9 };
/** Radians to either side of straight ahead within which they are sure to be seen. */
const EASILY_SEEN = 0.6;
/** Metres higher to go while something is in the way of that. */
const OVER = 7;
/** Seconds from the player at which it commits itself. */
const COMMITS = 0.55;
/** How nearly it must be heading for them, as a cosine. */
const STRAIGHT = 0.98;
/** Seconds that one goes on after a miss, if it hits nothing. */
const GOES_ON = 0.6;

/** Seconds between looks at whether the player is in sight, and which way to go if not. */
const LOOKS_EVERY = 0.12;
/** Room it needs on either side to go straight for them. */
const SIGHT = 0.24;
/** How far ahead it aims, in seconds, at someone who is moving. */
const FARTHEST_LEAD = 1.1;
/** How far it can misjudge someone, in seconds of their own movement, and what that is for a climber. */
const MISJUDGES = 0.48;
/** Even the best of them is out by this share of that at first. */
const LEAST_ERROR = 0.22;
/**
 * Someone climbing cannot dodge, but is hard to get at against a wall. In metres: how far off they can be
 * at first, how far off they can be however long it goes on, and the least share of that.
 */
const CLIMBERS_LUCK = { atFirst: 3, always: 0.6, least: 0.45 };
/** What someone is aimed at: a share of the way from their feet to their eyes. */
const HEART = 0.7;

/** It steers clear of anything nearer than this. */
const WARY = 1.1;
/** Slower where it has to feel its way, and it can turn within about this many metres there. */
const FEELING_SPEED = 0.62;
const FEELING_TURN = 1;
/** Slower still, in metres per second, where there is no more room than this either side of it. */
const TIGHT = { room: 0.42, speed: 3.6, turn: 0.2 };
/** Where one that is too far off to know the way makes for: this high above the player. */
const OVERHEAD = 7;

/** Those that cannot get in circle this far out, and this far above whatever is in the way. */
const CIRCLE = { radius: 2.6, above: 1.6, turns: 1.7, speed: 0.55 };
/**
 * Now and then one of those darts at whatever is in the way, to try it. In seconds: how often, and how
 * long it keeps at it.
 */
const TRIES = { every: 3.4, for: 0.8, speed: 0.9 };
/** Metres per second into a wall that can be heard. */
const KNOCK = 2.5;
/** While nothing may touch the player, they draw back this much further. */
const DRAWS_BACK = 9;

/** Metres to go at most before checking again whether anything is in the way. */
const MAX_STRIDE = 0.25;

/** Where one is to come in from: a compass heading, and how many metres off it can be seen from there. */
export type Approach = Readonly<{ side: number; reach: number }>;

/** One of the flock as it leaves. It will write to where it is, and how it is moving. */
export type Leaving = Pick<Hunter, 'number' | 'speck' | 'leftAt' | 'at' | 'velocity'> &
  Readonly<{ approach: Approach }>;

/** One of the flock, on its own. It is written to in place, as there may be dozens. */
export class Hunter {
  /** Counting up from one, in the order they leave the flock. */
  readonly number: number;
  /** Which of the flock it was. */
  readonly speck: number;
  /** Level time. */
  readonly leftAt: number;
  readonly at: MutableVec;
  readonly velocity: MutableVec;
  mood: Mood = 'leaving';
  /** Whether it is out of sight of the player, and near enough to need to know the way. */
  needsWay = false;
  /** Whether it knocked against something during the last step. */
  hasKnocked = false;
  /** Where it is making for. */
  readonly #goal: MutableVec = { x: 0, y: 0, z: 0 };
  /** Where it was before the last step. */
  readonly #was: MutableVec;
  /** How it misjudges the player, from -1 to 1, and where in the circle it waits. */
  #error: number;
  readonly #circleFrom: number;
  /** Which way it comes in from, and how far off it can be seen there. */
  #side: number;
  readonly #reach: number;
  #isSwooping: boolean;
  #isOverSomething = false;
  #canSee = false;
  /** Whether it is going slowly enough to turn in a small space, having come round something. */
  #isFeeling = false;
  #sinceLook: number;
  #sinceMiss = 0;
  /** It cannot reach anything before it has gone this far. */
  #clearFor = 0;

  constructor({ number, speck, leftAt, at, velocity, approach }: Leaving, rng: Rng) {
    this.number = number;
    this.speck = speck;
    this.leftAt = leftAt;
    this.at = at;
    this.velocity = velocity;
    this.#side = approach.side;
    this.#reach = approach.reach;
    this.#isSwooping = approach.reach > 0;
    this.#was = { ...at };
    this.#error = rng.range(-1, 1);
    this.#circleFrom = rng.range(0, 2 * Math.PI);
    // The first look is at once, so that it knows where to go.
    this.#sinceLook = LOOKS_EVERY;
  }

  /** Whether it is after the player, with nothing in the way. */
  get isComing(): boolean {
    return this.#canSee && (this.mood === 'hunting' || this.mood === 'striking');
  }

  /** From 0, as grey as the rest of the flock, to 1. */
  rednessAt(time: number): number {
    return clamp((time - this.leftAt) / TURNS_RED, 0, 1);
  }

  /** Flies on for `dt`, and says whether that was the end of it. */
  step(quarry: Quarry, air: Air, dt: number): End {
    this.hasKnocked = false;
    this.#was.x = this.at.x;
    this.#was.y = this.at.y;
    this.#was.z = this.at.z;
    this.#think(quarry, air, dt);
    this.#steer(air, dt);
    return this.#move(quarry, air, dt);
  }

  /** Seconds until it reaches someone who carries on as they are, or infinity if it is not going to. */
  secondsTo(head: Vec3, { origin, velocity }: Readonly<{ origin: Vec3; velocity: Vec3 }>): number {
    if (!this.isComing) return Infinity;
    const middle = origin.y + (head.y - origin.y) * HEART;
    const [x, y, z] = [head.x - this.at.x, middle - this.at.y, head.z - this.at.z];
    const vx = this.velocity.x - velocity.x;
    const vy = this.velocity.y - velocity.y;
    const vz = this.velocity.z - velocity.z;
    const speed = Math.hypot(vx, vy, vz);
    const until = (x * vx + y * vy + z * vz) / Math.max(speed * speed, 1e-6);
    if (until < 0) return Infinity;
    const miss = Math.hypot(x - vx * until, y - vy * until, z - vz * until);
    const isSure = this.mood === 'striking' && miss > NEAR_MISS;
    return isSure ? Infinity : Math.max(0, until - REACH / Math.max(speed, 1e-6));
  }

  /** Whether paint that flew from one place to another during the last step went through it. */
  isHitBy(from: Vec3, to: Vec3): boolean {
    // As seen from the hunter, which was moving too.
    const [x, y, z] = [from.x - this.#was.x, from.y - this.#was.y, from.z - this.#was.z];
    const dx = to.x - this.at.x - x;
    const dy = to.y - this.at.y - y;
    const dz = to.z - this.at.z - z;
    const share = clamp(
      -(x * dx + y * dy + z * dz) / Math.max(dx * dx + dy * dy + dz * dz, 1e-9),
      0,
      1,
    );
    return Math.hypot(x + dx * share, y + dy * share, z + dz * share) < TARGET_RADIUS;
  }

  /** Decides what to do, and where to make for. */
  #think(quarry: Quarry, air: Air, dt: number): void {
    if (this.mood === 'missed') {
      this.#sinceMiss += dt;
      return;
    }
    if (this.mood === 'leaving' && air.time - this.leftAt >= TURNS_RED) this.mood = 'hunting';
    this.#sinceLook += dt;
    aimAt(quarry, this.#error, this.at, air.fury);
    if (this.#sinceLook >= LOOKS_EVERY) this.#look(quarry, air);
    if (this.mood === 'waiting') this.#circle(quarry, air);
    else if (this.#isSwooping) this.#swoop(quarry, air, dt);
    else if (this.#canSee) copy(aim, this.#goal);
    if (this.mood === 'hunting' && !this.#isSwooping) this.#considerStriking(air);
    else if (this.mood === 'striking') this.#noticeMiss();
  }

  /** Down to where it can be seen, over whatever is in the way. */
  #swoop({ head, facing }: Quarry, { terrain, fury, time }: Air, dt: number): void {
    const reach = Math.min(this.#reach, SWOOP.seconds * fury.speed);
    this.#side = keptInView(this.#side, facing, SWOOP.turns * dt);
    swoopFrom(head, this.#side, reach, this.#goal);
    const isLate = time - this.leftAt > SWOOP.atMost;
    if (isLate || distance(this.at, this.#goal) < SWOOP.near) this.#isSwooping = false;
    // Only looked into as often as anything else.
    const isDue = this.#sinceLook === 0;
    if (isDue) this.#isOverSomething = !isClear(terrain, this.at, this.#goal, SIGHT);
    if (this.#isOverSomething) this.#goal.y += OVER;
  }

  #look(quarry: Quarry, { terrain, ways, fury }: Air): void {
    this.#sinceLook = 0;
    if (terrain.distance(aim) < SIGHT) {
      // There is a wall on that side of them, so if it is to be wrong, it is about the other.
      this.#error = -this.#error;
      aimAt(quarry, this.#error, this.at, fury);
    }
    this.#canSee = !quarry.isHeld && isClear(terrain, this.at, aim, SIGHT);
    const isNear = distance(this.at, quarry.head) < NEEDS_WAY_WITHIN;
    this.needsWay = !this.#canSee && isNear && this.mood !== 'striking';
    if (this.mood === 'striking') return;
    if (this.mood === 'leaving') {
      this.#makeFor(quarry.head, OVERHEAD);
      return;
    }
    if (this.#canSee) {
      this.mood = 'hunting';
      return;
    }
    if (!quarry.isHeld && ways.lead(this.at, this.#goal)) {
      this.mood = 'hunting';
      return;
    }
    if (quarry.isHeld || ways.covers(this.at)) {
      this.mood = 'waiting';
      return;
    }
    this.#makeFor(quarry.head, OVERHEAD);
  }

  #makeFor({ x, y, z }: Vec3, above: number): void {
    this.#goal.x = x;
    this.#goal.y = y + above;
    this.#goal.z = z;
  }

  /** Round and round, just outside whatever the player is in. */
  #circle({ head, isHeld }: Quarry, { terrain, time }: Air): void {
    if (this.#isTrying(time) && !isHeld) {
      copy(head, this.#goal);
      return;
    }
    const top = terrain.heightAt(head.x, head.z) ?? head.y;
    const angle = this.#circleFrom + CIRCLE.turns * time * (this.number % 2 === 0 ? 1 : -1);
    const back = isHeld ? DRAWS_BACK : 0;
    const radius = CIRCLE.radius * (1 + 0.25 * this.#error) + back;
    this.#goal.x = head.x + radius * Math.cos(angle);
    this.#goal.y = Math.max(top, head.y) + CIRCLE.above + 0.6 * this.#error + back;
    this.#goal.z = head.z + radius * Math.sin(angle);
  }

  /** Each in its own time, so that there is always one or another at it. */
  #isTrying(time: number): boolean {
    return (time + this.#circleFrom) % TRIES.every < TRIES.for;
  }

  /** It has to be going straight for the player, or it would never make the turn. */
  #considerStriking({ fury }: Air): void {
    const { at, velocity } = this;
    if (!this.#canSee) {
      this.#isFeeling = true;
      return;
    }
    const [x, y, z] = [aim.x - at.x, aim.y - at.y, aim.z - at.z];
    const reach = Math.hypot(x, y, z);
    const straight =
      (x * velocity.x + y * velocity.y + z * velocity.z) / (reach * length(velocity));
    if (straight < STRAIGHT) return;
    this.#isFeeling = false;
    if (reach < COMMITS * fury.speed) this.mood = 'striking';
  }

  /** Once the player is behind it, there is no turning round. */
  #noticeMiss(): void {
    const { at, velocity } = this;
    const [x, y, z] = [aim.x - at.x, aim.y - at.y, aim.z - at.z];
    if (x * velocity.x + y * velocity.y + z * velocity.z < 0) this.mood = 'missed';
  }

  /** Turns toward its goal, no more sharply than it can, and away from whatever is in the way. */
  #steer({ terrain, fury, time }: Air, dt: number): void {
    if (this.mood === 'missed') return;
    const { at, velocity } = this;
    wish.x = this.#goal.x - at.x;
    wish.y = this.#goal.y - at.y;
    wish.z = this.#goal.z - at.z;
    normalize(wish);
    if (this.mood !== 'striking' && this.#clearFor < WARY) this.#shyAway(terrain);

    const speed = length(velocity);
    const isTight = this.#isFeeling && this.#clearFor < TIGHT.room;
    const wanted = isTight ? Math.min(TIGHT.speed, fury.speed) : fury.speed * this.#haste(time);
    const change = fury.speed * dt * QUICKENS;
    const faster = speed + clamp(wanted - speed, isTight ? -8 * change : -2 * change, change);
    const within = isTight ? TIGHT.turn : FEELING_TURN;
    const sharpest =
      this.mood === 'striking'
        ? fury.strikeAgility
        : Math.max(fury.agility, this.#isFeeling ? speed ** 2 / within : 0);
    turnToward(velocity, wish, (sharpest * dt) / Math.max(speed, 1));
    scaleTo(velocity, faster);
  }

  /** The share of its full speed that it goes at. */
  #haste(time: number): number {
    if (this.mood === 'leaving') return LEAVING_SPEED;
    if (this.mood === 'waiting') return this.#isTrying(time) ? TRIES.speed : CIRCLE.speed;
    if (this.#isSwooping) return SWOOP.haste;
    return this.#isFeeling ? FEELING_SPEED : 1;
  }

  /** Takes out of its wish whatever would bring it nearer to something close by. */
  #shyAway(terrain: Terrain): void {
    const gap = terrain.distance(this.at);
    this.#clearFor = gap;
    if (gap >= WARY) return;
    const away = terrain.normal(this.at);
    const into = wish.x * away.x + wish.y * away.y + wish.z * away.z;
    const care = 1 - Math.max(0, gap - HUNTER_RADIUS) / WARY;
    const push = Math.max(0, -into) * care + 0.35 * care * care;
    wish.x += away.x * push;
    wish.y += away.y * push;
    wish.z += away.z * push;
    normalize(wish);
  }

  #move(quarry: Quarry, { terrain }: Air, dt: number): End {
    const { at, velocity } = this;
    const reach = length(velocity) * dt;
    const strides = Math.ceil(reach / MAX_STRIDE);
    for (let i = 0; i < strides; i++) {
      at.x += (velocity.x * dt) / strides;
      at.y += (velocity.y * dt) / strides;
      at.z += (velocity.z * dt) / strides;
      if (!quarry.isHeld && gapToBody(at, quarry) < REACH) return 'struck';
      this.#clearFor -= reach / strides;
      if (this.#clearFor > HUNTER_RADIUS) continue;
      this.#clearFor = terrain.distance(at);
      if (this.#clearFor >= HUNTER_RADIUS) continue;
      // Only one that has thrown itself at the player is going too hard to take a knock.
      const isReckless = this.mood === 'striking' || this.mood === 'missed';
      if (isReckless || this.#clearFor < TOO_DEEP) return this.#blast(quarry, terrain);
      this.#slideOff(terrain);
    }
    return this.#sinceMiss > GOES_ON ? this.#blast(quarry, terrain) : null;
  }

  /** Comes off whatever it has touched, and goes on along it. */
  #slideOff(terrain: Terrain): void {
    const { at, velocity } = this;
    const away = terrain.normal(at);
    const out = HUNTER_RADIUS - this.#clearFor + 0.005;
    at.x += away.x * out;
    at.y += away.y * out;
    at.z += away.z * out;
    this.#clearFor = HUNTER_RADIUS;
    const into = -(velocity.x * away.x + velocity.y * away.y + velocity.z * away.z);
    if (into <= 0) return;
    this.hasKnocked ||= into > KNOCK;
    velocity.x += away.x * into * BOUNCES;
    velocity.y += away.y * into * BOUNCES;
    velocity.z += away.z * into * BOUNCES;
  }

  #blast(quarry: Quarry, terrain: Terrain): End {
    if (quarry.isHeld || gapToBody(this.at, quarry) > BLAST) return 'spent';
    nearestOfBody(this.at, quarry, aim);
    return isClear(terrain, aim, this.#was, BLAST_ROOM) ? 'struck' : 'spent';
  }
}

/** Paint that comes this near to one bursts it. Generous, as they are small and quick. */
const TARGET_RADIUS = 0.34;
/** Strikes that will miss by more than this are nothing to be warned of. */
const NEAR_MISS = 1;
/** Metres from the player within which those out of sight need to know the way. */
const NEEDS_WAY_WITHIN = 32;
/** They drift out of the flock at this share of the speed they will hunt at. */
const LEAVING_SPEED = 0.6;
/** How quickly they get up to speed: the share of it gained in a second. */
const QUICKENS = 1.2;
const BLAST_ROOM = 0.03;
/** Metres inside something, which it can only be if it was somehow put there. */
const TOO_DEEP = -0.3;
/** How much of its speed into a wall is turned back out: 1 would be none. */
const BOUNCES = 1.4;

/** Where one that comes in from `side` is seen to come from: `reach` metres off, and a little above. */
export function swoopFrom(head: Vec3, side: number, reach: number, out: MutableVec): MutableVec {
  out.x = head.x - reach * Math.sin(side);
  out.y = head.y + reach * SWOOP.rise;
  out.z = head.z - reach * Math.cos(side);
  return out;
}

/** Moves a heading round by up to `most`, toward where someone facing along `facing` would see it. */
function keptInView(heading: number, facing: number, most: number): number {
  const off = heading - facing - 2 * Math.PI * Math.round((heading - facing) / (2 * Math.PI));
  const beyond = Math.abs(off) - EASILY_SEEN;
  return beyond <= 0 ? heading : heading - Math.sign(off) * Math.min(beyond, most);
}

/** Where to aim at someone on the move, written to `aim`. */
function aimAt(
  { head, feet, velocity, climbing }: Quarry,
  error: number,
  from: Vec3,
  { speed, error: share }: Fury,
): void {
  aim.x = head.x;
  aim.y = feet + (head.y - feet) * HEART;
  aim.z = head.z;
  const lead = Math.min(FARTHEST_LEAD, distance(from, aim) / speed);
  aim.x += velocity.x * lead;
  aim.y += velocity.y * lead;
  aim.z += velocity.z * lead;
  // It is out to one side of them, as it sees them, and by more the faster they go.
  const running = length(velocity) * MISJUDGES * share * atLeast(LEAST_ERROR, error);
  const { atFirst, always, least } = CLIMBERS_LUCK;
  const hanging = (always + (atFirst - always) * share) * atLeast(least, error);
  const off = running + (hanging - running) * climbing;
  const [x, z] = [head.x - from.x, head.z - from.z];
  const across = Math.max(Math.hypot(x, z), 1e-6);
  aim.x += (off * z) / across;
  aim.y += off * 0.2;
  aim.z -= (off * x) / across;
}

/** The same way as `error`, which is from -1 to 1, but no nearer to nothing than `least`. */
const atLeast = (least: number, error: number): number =>
  Math.sign(error) * (least + (1 - least) * Math.abs(error));

/** The point of an upright body that is nearest to a place. */
function nearestOfBody(p: Vec3, { head, feet }: Quarry, out: MutableVec): void {
  out.x = head.x;
  out.y = clamp(p.y, Math.min(feet + KNEES, head.y), head.y);
  out.z = head.z;
}
const KNEES = 0.35;

function gapToBody(p: Vec3, quarry: Quarry): number {
  nearestOfBody(p, quarry, nearest);
  return distance(p, nearest);
}

const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const length = ({ x, y, z }: Vec3): number => Math.hypot(x, y, z);

function copy(from: Vec3, to: MutableVec): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}

function scaleTo(v: MutableVec, size: number): void {
  const by = size / Math.max(length(v), 1e-6);
  v.x *= by;
  v.y *= by;
  v.z *= by;
}
const normalize = (v: MutableVec): void => scaleTo(v, 1);

/** Turns `v` toward a unit vector by at most `angle`, keeping its length. */
function turnToward(v: MutableVec, toward: Vec3, angle: number): void {
  const size = Math.max(length(v), 1e-6);
  const [x, y, z] = [v.x / size, v.y / size, v.z / size];
  const cos = clamp(x * toward.x + y * toward.y + z * toward.z, -1, 1);
  const between = Math.acos(cos);
  if (between <= angle) {
    v.x = toward.x * size;
    v.y = toward.y * size;
    v.z = toward.z * size;
    return;
  }
  // The part of the way there that is square to where it is going now.
  side.x = toward.x - x * cos;
  side.y = toward.y - y * cos;
  side.z = toward.z - z * cos;
  if (length(side) < 1e-6) {
    // Dead behind, so any way round will do.
    side.x = -z;
    side.y = 0.3;
    side.z = x;
  }
  normalize(side);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  v.x = (x * c + side.x * s) * size;
  v.y = (y * c + side.y * s) * size;
  v.z = (z * c + side.z * s) * size;
}

/** Written to over and over, so that nothing is thrown away. */
const aim: MutableVec = { x: 0, y: 0, z: 0 };
const wish: MutableVec = { x: 0, y: 0, z: 0 };
const side: MutableVec = { x: 0, y: 0, z: 0 };
const nearest: MutableVec = { x: 0, y: 0, z: 0 };
