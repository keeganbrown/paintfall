/** How hard it rains. Later levels have more pieces in the air, but none fall any faster. */

/** Seconds a piece takes to reach the ground. */
export const FALL_TIME = 6;

const FIRST_INTERVAL = 4.5;
const MIN_INTERVAL = 0.6;
const INTERVAL_PER_LEVEL = 0.74;
/** Pieces keep falling for this long, or until the level has as many as it can hold. */
const STORM_LENGTH = 240;
const MAX_DROPS = 320;

/** Average seconds between one piece starting to fall and the next. */
export const dropInterval = (levelNumber: number): number =>
  Math.max(MIN_INTERVAL, FIRST_INTERVAL * INTERVAL_PER_LEVEL ** (levelNumber - 1));

/** How many pieces a level needs to have ready. */
export const dropCount = (levelNumber: number): number =>
  Math.min(MAX_DROPS, Math.ceil(STORM_LENGTH / dropInterval(levelNumber)));
