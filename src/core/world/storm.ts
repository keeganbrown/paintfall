/** How hard it rains: the pace at which pieces fall, level by level. */

const FIRST_INTERVAL = 4.5;
const MIN_INTERVAL = 1.2;
const INTERVAL_PER_LEVEL = 0.82;
const FIRST_FALL_TIME = 6;
const MIN_FALL_TIME = 3;
const FALL_TIME_PER_LEVEL = 0.5;
/** Pieces keep falling for this long, by which time a level is well filled in. */
const STORM_LENGTH = 240;
const MAX_DROPS = 160;

/** Average seconds between one piece starting to fall and the next. */
export const dropInterval = (levelNumber: number): number =>
  Math.max(MIN_INTERVAL, FIRST_INTERVAL * INTERVAL_PER_LEVEL ** (levelNumber - 1));

/** Seconds a piece takes to reach the ground. */
export const fallTimeFor = (levelNumber: number): number =>
  Math.max(MIN_FALL_TIME, FIRST_FALL_TIME - FALL_TIME_PER_LEVEL * (levelNumber - 1));

/** How many pieces a level needs to have ready. */
export const dropCount = (levelNumber: number): number =>
  Math.min(MAX_DROPS, Math.ceil(STORM_LENGTH / dropInterval(levelNumber)));
