import {
  add,
  addScaled,
  clamp,
  distanceBetween,
  horizontal,
  lerp,
  scale,
  sub,
  type Vec3,
  vec3,
} from '../math.ts';
import type { Player } from '../player/player.ts';
import { BODY_RADIUS } from '../player/tuning.ts';
import { createRng, type Rng } from '../rng.ts';
import type { Level } from './level.ts';
import { raycast, type Terrain } from './surface.ts';

/**
 * A drop of red ink on its way down in a straight line. Where it will burst is settled as it is let
 * loose, since nothing in the world moves any more by then.
 */
export type Dart = Readonly<{
  /** They are numbered from one, in the order they are let loose. */
  number: number;
  from: Vec3;
  /** Where it bursts, and which way the surface there faces. */
  at: Vec3;
  normal: Vec3;
  /** Level time. */
  loosedAt: number;
  flightTime: number;
}>;

/** How hard the swarm presses at one moment. */
export type Fury = Readonly<{
  /** From 0 to 1, which everything else follows. */
  intensity: number;
  perSecond: number;
  /** They come in flights, this many seconds apart. */
  interval: number;
  /** Seconds each is in the air, with its mark showing where it will burst. */
  flightTime: number;
  /** The share that are meant for the player, and how near they come down, in metres. */
  aimedShare: number;
  aimRadius: number;
  /** How far from straight down they may come in, in radians. */
  lean: number;
}>;

/** A dart that will kill someone if they carry on as they are. */
export type Peril = Readonly<{ dart: Dart; secondsLeft: number }>;

/** Whoever the swarm is after. */
export type Prey = Pick<Player, 'origin' | 'velocity' | 'mode'>;

/** An upright body, for being hit. */
export type Body = Readonly<{ feet: Vec3; height: number }>;

/** Anyone this near to where one bursts is dead, unless there is something in between. */
export const BLAST_RADIUS = 1.25;
export const DART_RADIUS = 0.17;
/** At most this many are in the air at once. */
export const MOST_DARTS = 64;
/** They set off this far from where they burst. */
const FLIGHT_LENGTH = 62;
/** How far past the height of the player's feet to look for something to burst on. */
const BEYOND = 25;

const GENTLEST = {
  ...{ perSecond: 1.6, interval: 5, flightTime: 2.1 },
  ...{ aimedShare: 0.2, aimRadius: 6, lean: 0.14 },
};
const FIERCEST = {
  ...{ perSecond: 21, interval: 2.4, flightTime: 1.25 },
  ...{ aimedShare: 0.42, aimRadius: 3, lean: 0.85 },
};
/** Seconds from the gentlest to the fiercest. */
const BUILDS_OVER = 240;
/** How far along later levels begin: they get ever closer to this, and are halfway at HALFWAY. */
const HARSHEST_OPENING = 0.35;
const HALFWAY = 2;

/** Seconds for the player to take in what is happening before the first is let loose. */
const PRELUDE = 3;
/** The rest of the time between one flight and the next is a breath. */
const FLIGHT_SHARE = 0.65;
/** Climbers are slow and see little but wall, so darts meant for them land this much wider. */
const CLIMBERS_ROOM = 2.2;
/** The rest of a flight comes down anywhere within this distance of the player. */
const SCATTER_RADIUS = 26;
/** Darts in a flight stray from its direction by up to this much, in radians, either way. */
const STRAY = 0.05;
/** Ways down to try before letting one go to waste over a chasm. */
const ATTEMPTS = 3;
/** At its fiercest, ways in to try for a dart meant for someone under cover. */
const WAYS_IN = 6;
/** Those may come in from this far off straight down, in radians, which is through doorways. */
const STEEPEST_LEAN = 1.15;

/** Warnings come this long before a hit: soon enough to dodge, late enough to be rare. */
const FOREWARNED = 0.9;
/** A blast is taken to come from this far off the surface, so that small bumps do not stop it. */
const BLAST_LIFT = 0.25;
/** Where a blast can catch a body, as fractions of its height. */
const VITALS = [0.15, 0.6, 1];

export function furyAt(levelNumber: number, seconds: number): Fury {
  const opening = (HARSHEST_OPENING * (levelNumber - 1)) / (levelNumber - 1 + HALFWAY);
  const intensity = clamp(opening + seconds / BUILDS_OVER, 0, 1);
  const between = (key: keyof typeof GENTLEST): number =>
    GENTLEST[key] + (FIERCEST[key] - GENTLEST[key]) * intensity;
  return {
    intensity,
    perSecond: between('perSecond'),
    interval: between('interval'),
    flightTime: between('flightTime'),
    aimedShare: between('aimedShare'),
    aimRadius: between('aimRadius'),
    lean: between('lean'),
  };
}

export const positionOf = ({ from, at, loosedAt, flightTime }: Dart, time: number): Vec3 => {
  const flown = (time - loosedAt) / flightTime;
  return flown >= 1 ? at : lerp(from, at, Math.max(0, flown));
};

/**
 * When, between two times, a dart touches a body that is at `body` now and moving at `velocity`, or
 * null if it does not.
 */
export function meetingOf(
  { from, at, loosedAt, flightTime }: Dart,
  { feet, height }: Body,
  velocity: Vec3,
  [now, until]: readonly [number, number],
): number | null {
  const end = Math.min(until, loosedAt + flightTime);
  if (end < now) return null;
  // As seen from the body, the dart starts here and moves like this.
  const motion = 1 / flightTime;
  const flown = (now - loosedAt) * motion;
  const [vx, vy, vz] = [
    (at.x - from.x) * motion - velocity.x,
    (at.y - from.y) * motion - velocity.y,
    (at.z - from.z) * motion - velocity.z,
  ];
  const x = from.x + (at.x - from.x) * flown - feet.x;
  const y = from.y + (at.y - from.y) * flown - feet.y;
  const z = from.z + (at.z - from.z) * flown - feet.z;
  // It is level with the body only between these times.
  if (vy >= 0) return null;
  const first = Math.max(0, (height - y) / vy);
  const last = Math.min(end - now, -y / vy);
  if (first > last) return null;
  const nearest = clamp(-(x * vx + z * vz) / Math.max(vx * vx + vz * vz, 1e-9), first, last);
  const gap = Math.hypot(x + vx * nearest, z + vz * nearest);
  return gap < BODY_RADIUS + DART_RADIUS ? now + nearest : null;
}

/** Whether a body is near enough to a dart as it bursts, with nothing solid in between. */
export function isInBlast({ at, normal }: Dart, { feet, height }: Body, terrain: Terrain): boolean {
  const heart = addScaled(at, normal, BLAST_LIFT);
  return VITALS.some((share) => {
    const target = vec3(feet.x, feet.y + height * share, feet.z);
    const gap = distanceBetween(at, target);
    if (gap >= BLAST_RADIUS) return false;
    const toTarget = sub(target, heart);
    const reach = distanceBetween(target, heart);
    return raycast(terrain, heart, scale(toTarget, 1 / Math.max(reach, 1e-6)), reach) === null;
  });
}

/** When a dart will get someone who carries on at `velocity`, if that is soon. */
export function hitTime(
  dart: Dart,
  body: Body,
  velocity: Vec3,
  now: number,
  terrain: Terrain,
): number | null {
  const horizon = now + FOREWARNED;
  const met = meetingOf(dart, body, velocity, [now, horizon]);
  if (met !== null) return met;
  const burstsAt = dart.loosedAt + dart.flightTime;
  if (burstsAt > horizon) return null;
  const feet = addScaled(body.feet, velocity, burstsAt - now);
  return isInBlast(dart, { ...body, feet }, terrain) ? burstsAt : null;
}

type Path = Pick<Dart, 'from' | 'at' | 'normal'>;

/** One flight of darts, which come in together from one side. */
type Flight = { heading: number; lean: number; aimedShare: number; left: number; gap: number };

/**
 * What the sky turns to once it has run out of pieces: small red darts that burst where they land. It
 * builds until nobody could stand it for long, and only ends with the player's death or their exit.
 */
export class Swarm {
  readonly #terrain: Terrain;
  readonly #levelNumber: number;
  readonly #rng: Rng;
  readonly #flying: Dart[] = [];
  /** Kept from step to step, so that nothing is thrown away while nothing happens. */
  readonly #loosed: Dart[] = [];
  readonly #burst: Dart[] = [];
  #startedAt = Number.POSITIVE_INFINITY;
  #time = 0;
  #lastTime = 0;
  #count = 0;
  #flight: Flight = { heading: 0, lean: 0, aimedShare: 0, left: 0, gap: 0 };
  #nextFlightAt = 0;
  #nextDartAt = 0;

  /** `terrain` must not change once the swarm is loose. */
  constructor({ seed, number }: Pick<Level, 'seed' | 'number'>, terrain: Terrain) {
    this.#terrain = terrain;
    this.#levelNumber = number;
    this.#rng = createRng(seed * 15485863 + number);
  }

  get isLoose(): boolean {
    return this.#time >= this.#startedAt;
  }
  /** Level time when it began, or infinity if it has not. */
  get startedAt(): number {
    return this.#startedAt;
  }
  /** From 0 to 1. */
  get intensity(): number {
    return this.isLoose ? this.#fury.intensity : 0;
  }
  /** Everything in the air. */
  get flying(): readonly Dart[] {
    return this.#flying;
  }
  /** Those let loose during the last step. */
  get loosed(): readonly Dart[] {
    return this.#loosed;
  }
  /** Those that came to the end of their flight during the last step. */
  get burst(): readonly Dart[] {
    return this.#burst;
  }

  /** It can be made as fierce as it would be `seconds` after it began, for agents and tests. */
  begin(time: number, seconds = 0): void {
    this.#startedAt = time - seconds;
    this.#nextFlightAt = time + PRELUDE;
  }

  /** Moves on to `time`, in seconds since the level began. */
  advance(time: number, prey: Prey): void {
    this.#lastTime = this.#time;
    this.#time = time;
    this.#loosed.length = 0;
    this.#burst.length = 0;
    if (!this.isLoose) return;
    this.#land();
    if (time >= this.#nextFlightAt) this.#muster();
    while (this.#flight.left > 0 && time >= this.#nextDartAt) {
      this.#flight.left--;
      this.#nextDartAt += this.#flight.gap * this.#rng.range(0.4, 1.6);
      this.#loose(prey);
    }
  }

  /** Whether someone was hit, or caught in a blast, during the last step. */
  strikes(head: Vec3, { origin }: Pick<Prey, 'origin'>): boolean {
    if (this.#flying.length + this.#burst.length === 0) return false;
    const body = bodyOf(head, origin);
    const step = [this.#lastTime, this.#time] as const;
    const isMet = (dart: Dart): boolean => meetingOf(dart, body, STILL, step) !== null;
    return (
      this.#burst.some((dart) => isMet(dart) || isInBlast(dart, body, this.#terrain)) ||
      this.#flying.some(isMet)
    );
  }

  /** The first dart that will kill someone shortly, unless they change course. */
  warningTo(head: Vec3, { origin, velocity }: Omit<Prey, 'mode'>): Peril | null {
    const body = bodyOf(head, origin);
    let soonest: Peril | null = null;
    for (const dart of this.#flying) {
      const hitAt = hitTime(dart, body, velocity, this.#time, this.#terrain);
      if (hitAt === null) continue;
      const secondsLeft = hitAt - this.#time;
      if (!soonest || secondsLeft < soonest.secondsLeft) soonest = { dart, secondsLeft };
    }
    return soonest;
  }

  get #fury(): Fury {
    return furyAt(this.#levelNumber, this.#time - this.#startedAt);
  }

  /** Takes out whatever has come to the end of its flight, without making a new list every step. */
  #land(): void {
    let kept = 0;
    for (const dart of this.#flying) {
      if (this.#time >= dart.loosedAt + dart.flightTime) this.#burst.push(dart);
      else this.#flying[kept++] = dart;
    }
    this.#flying.length = kept;
  }

  #muster(): void {
    const { perSecond, interval, lean, aimedShare } = this.#fury;
    const isFirst = this.#count === 0;
    const left = Math.round(perSecond * interval);
    this.#flight = {
      heading: this.#rng.range(-Math.PI, Math.PI),
      lean: lean * this.#rng.range(0.25, 1),
      // The first shows what is coming, and is meant for nobody.
      aimedShare: isFirst ? 0 : aimedShare,
      left,
      gap: (interval * FLIGHT_SHARE) / left,
    };
    this.#nextDartAt = this.#nextFlightAt;
    this.#nextFlightAt += interval;
  }

  #loose(prey: Prey): void {
    if (this.#flying.length === MOST_DARTS) return;
    const { flightTime } = this.#fury;
    const path = this.#aim(prey);
    if (!path) return;
    const dart: Dart = { number: ++this.#count, ...path, loosedAt: this.#time, flightTime };
    this.#flying.push(dart);
    this.#loosed.push(dart);
  }

  /** A way down that ends on something, near where the player is heading or somewhere around them. */
  #aim(prey: Prey): Path | null {
    const { heading, lean, aimedShare } = this.#flight;
    const isAimed = this.#rng.next() < aimedShare;
    for (let i = 0; i < ATTEMPTS; i++) {
      const target = this.#pickTarget(prey, isAimed);
      const path = this.#pathTo(target, heading, lean);
      if (!path) continue;
      const isBlocked = distanceBetween(path.at, target) > BLAST_RADIUS;
      const isUnderCover = isAimed && isBlocked && prey.mode === 'grounded';
      return (isUnderCover && this.#wayIn(target)) || path;
    }
    return null;
  }

  /** Feels for a way round whatever the player is sheltering behind. It tries harder as time goes on. */
  #wayIn(target: Vec3): Path | null {
    const { intensity } = this.#fury;
    for (let i = 0; i < Math.round(WAYS_IN * intensity); i++) {
      const path = this.#pathTo(target, this.#angle(), STEEPEST_LEAN * this.#rng.next());
      if (path && distanceBetween(path.at, target) < BLAST_RADIUS) return path;
    }
    return null;
  }

  #pickTarget({ origin, velocity, mode }: Prey, isAimed: boolean): Vec3 {
    const { flightTime, aimRadius } = this.#fury;
    const nearby = aimRadius * (mode === 'climbing' ? CLIMBERS_ROOM : 1);
    const spread = isAimed ? nearby : SCATTER_RADIUS;
    // Anywhere from where the player is to where they will be when it lands, if they keep going.
    const middle = addScaled(origin, horizontal(velocity), this.#rng.next() * flightTime);
    return add(middle, awayBy(spread * Math.sqrt(this.#rng.next()), this.#angle()));
  }

  /** The way down toward a target from one side, as far as the first thing it meets. */
  #pathTo(target: Vec3, heading: number, lean: number): Path | null {
    const direction = downward(heading + this.#stray(), lean + this.#stray());
    const start = addScaled(target, direction, -FLIGHT_LENGTH);
    const reach = raycast(this.#terrain, start, direction, FLIGHT_LENGTH + BEYOND);
    if (reach === null) return null;
    const at = addScaled(start, direction, reach);
    const from = addScaled(at, direction, -FLIGHT_LENGTH);
    return { from, at, normal: this.#terrain.normal(at) };
  }

  #angle(): number {
    return this.#rng.range(-Math.PI, Math.PI);
  }

  #stray(): number {
    return this.#rng.range(-STRAY, STRAY);
  }
}

const STILL = vec3(0, 0, 0);

const bodyOf = (head: Vec3, { y }: Vec3): Body => ({
  feet: vec3(head.x, y, head.z),
  height: head.y - y,
});

const awayBy = (distance: number, angle: number): Vec3 =>
  vec3(distance * Math.cos(angle), 0, distance * Math.sin(angle));

/** `lean` radians from straight down, toward a compass heading. */
const downward = (heading: number, lean: number): Vec3 =>
  vec3(Math.sin(lean) * Math.cos(heading), -Math.cos(lean), Math.sin(lean) * Math.sin(heading));
