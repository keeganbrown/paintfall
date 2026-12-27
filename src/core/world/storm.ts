/** How hard it rains on a level. */
export type Storm = Readonly<{
  /** Average seconds between one piece starting to fall and the next. */
  interval: number;
  /** Seconds a piece takes to reach the ground. */
  fallTime: number;
  /** The share of pieces that come down near the player, wherever they are. */
  aimedShare: number;
  /** How near, in metres. */
  aimRadius: number;
  /** How many pieces the level has ready. */
  pieces: number;
}>;

/** Level 1. */
const GENTLEST = { interval: 4.5, fallTime: 6, aimedShare: 0.5, aimRadius: 6 };
/** What later levels get ever closer to, but never reach. */
const FIERCEST = { interval: 0.38, fallTime: 1.3, aimedShare: 0.95, aimRadius: 2 };
/** The level that is halfway between the two is this many after the first. */
const HALFWAY = 2;

/** Pieces keep falling for this long, or until the level has as many as it can hold. */
const STORM_LENGTH = 240;
const MAX_PIECES = 320;

export function stormOf(levelNumber: number): Storm {
  const hardness = (levelNumber - 1) / (levelNumber - 1 + HALFWAY);
  const between = (from: number, to: number): number => from + (to - from) * hardness;
  // By ratio, so that the gap shortens by a similar share each level.
  const interval = GENTLEST.interval * (FIERCEST.interval / GENTLEST.interval) ** hardness;
  return {
    interval,
    fallTime: between(GENTLEST.fallTime, FIERCEST.fallTime),
    aimedShare: between(GENTLEST.aimedShare, FIERCEST.aimedShare),
    aimRadius: between(GENTLEST.aimRadius, FIERCEST.aimRadius),
    pieces: Math.min(MAX_PIECES, Math.ceil(STORM_LENGTH / interval)),
  };
}
