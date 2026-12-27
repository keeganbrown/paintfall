import { clamp } from '../math.ts';
import { RISE_SPEED } from '../player/tuning.ts';
import type { Rng } from '../rng.ts';
import type { Solid } from './solids.ts';

/**
 * Part of the world that comes and goes, rising out of the ground and sinking back into it. Pieces
 * only ever move straight up and down.
 */
export type Piece = Readonly<{
  /** Where it is when fully risen. */
  solids: readonly Solid[];
  /** How far it must sink to be out of sight. */
  depth: number;
  schedule: Schedule;
}>;

/** A piece's life repeats: up, sinking, gone, rising. All in seconds. */
export type Schedule = Readonly<{
  up: number;
  /** How long it takes to sink, and to rise. */
  moving: number;
  gone: number;
  /** How far into its cycle it is when the level begins. */
  start: number;
}>;

export type PieceState = Readonly<{
  /** Height relative to fully risen; never above zero. */
  lift: number;
  isPresent: boolean;
  /** 1 while rising, -1 while sinking. */
  motion: -1 | 0 | 1;
  /** Signed like `motion`, but builds up beforehand as a warning, and fades away afterwards. */
  stir: number;
}>;

/** How long a piece stirs before it starts to sink. */
const WARNING_TIME = 2;
const SETTLING_TIME = 0.8;

const UP_TIME = { min: 40, max: 90 };
const GONE_TIME = { min: 25, max: 60 };
/** Each level shortens the waits. At worst they are this fraction of what they were. */
const MIN_WAIT_FACTOR = 0.2;
const QUICKENING = 0.4;
const FIRST_SPEED = 1;
const SPEED_PER_LEVEL = 0.25;
/** Eased motion peaks at 1.5 times its average speed, which must not outrun a player on top. */
const MAX_SPEED = RISE_SPEED * 0.6;

const smoothstep = (t: number): number => t * t * (3 - 2 * t);

export function pieceStateAt({ depth, schedule }: Piece, time: number): PieceState {
  const { up, moving, gone, start } = schedule;
  const t = (time + start) % (up + moving + gone + moving);
  if (t < up) {
    const warning = clamp(1 - (up - t) / WARNING_TIME, 0, 1);
    const settling = clamp(1 - t / SETTLING_TIME, 0, 1);
    return { lift: 0, isPresent: true, motion: 0, stir: warning > 0 ? -warning : settling };
  }
  if (t < up + moving) {
    const lift = -depth * smoothstep((t - up) / moving);
    return { lift, isPresent: true, motion: -1, stir: -1 };
  }
  if (t < up + moving + gone) return { lift: -depth, isPresent: false, motion: 0, stir: 0 };
  const risen = smoothstep((t - up - moving - gone) / moving);
  return { lift: -depth * (1 - risen), isPresent: true, motion: 1, stir: 1 };
}

/** Later levels wait less between changes, and change more quickly. */
export function createSchedule(rng: Rng, levelNumber: number, depth: number): Schedule {
  const levelsIn = levelNumber - 1;
  const wait = Math.max(MIN_WAIT_FACTOR, 1 / (1 + QUICKENING * levelsIn));
  const up = rng.range(UP_TIME.min, UP_TIME.max) * wait;
  const gone = rng.range(GONE_TIME.min, GONE_TIME.max) * wait;
  const moving = depth / Math.min(FIRST_SPEED + SPEED_PER_LEVEL * levelsIn, MAX_SPEED);
  return { up, moving, gone, start: rng.range(0, up + gone + 2 * moving) };
}
