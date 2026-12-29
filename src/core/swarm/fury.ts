import { clamp } from '../math.ts';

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

/** The pace goes up by one in this many seconds, and never stops going up. */
const QUICKENS_OVER = 80;
/** Where later levels begin: they get ever closer to this, and are halfway there at HALFWAY. */
const HARSHEST_OPENING = 0.55;
const HALFWAY = 3;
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
