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
  /** The share of those aimed at exactly where someone will be when they land. */
  ledShare: number;
  /** How many pieces the level has ready. */
  pieces: number;
  /** The share of pieces that bring a volley with them, and how many more that is. */
  volleyShare: number;
  volleySize: number;
  /** The share of pieces that are enormous. */
  hugeShare: number;
}>;

/** How a level is laid out. */
export type Landscape = Readonly<{
  /** Metres between islands. Towers are as much taller as it takes to cross. */
  chasm: number;
  /** How wide islands are, compared to those of early levels. */
  breadth: number;
}>;

/** Level 1. */
const GENTLEST = { interval: 4.5, fallTime: 6, aimedShare: 0.5, aimRadius: 6 };
/** What later levels get ever closer to, but never reach. */
const FIERCEST = { interval: 0.38, fallTime: 1.3, aimedShare: 0.95, aimRadius: 2 };
/** The level that is halfway between the two is this many after the first. */
const HALFWAY = 1.93;

/** Pieces keep falling for this long, or until the level has as many as it can hold. */
const STORM_LENGTH = 240;
const MAX_PIECES = 320;

/**
 * The last level that is only more of the same. After it a new kind of trouble begins every other level,
 * and each is as bad as it gets, or nearly, by `WORST`.
 */
const LAST_FAMILIAR = 10;
const WORST = 32;
/** Above 1, so that each is only a taste of itself to begin with. */
const ONSET = 1.5;
/** Meanwhile, what was already getting worse does so more slowly. */
const SLOWER = 0.7;

/** Several pieces at once, in a row across the way ahead. */
const VOLLEYS = { from: LAST_FAMILIAR, share: 0.5, fewest: 2, most: 3 };
/**
 * Chasms widen from the start, and again from here on, with taller towers to cross them from. Not by
 * much: nothing falls on people who are over a chasm, so wide ones make levels easier.
 */
const CHASM = { from: 12, first: 13, step: 2, wide: 26, widest: 29 };
/** Narrower islands, with less room to dodge, but still enough for pieces to find a footing. */
const NARROWING = { from: 14, narrowest: 0.92 };
/** Pieces fall faster, closer together and nearer. There are fewer, so that the swarm comes sooner. */
const HASTE = { from: 16, fallTime: 0.68, interval: 0.72, pieces: 0.65, aimRadius: 0.7 };
/** Pieces aimed at where someone will be if they keep going, even if that is across a chasm. */
const LEADING = { from: 18, most: 0.5 };
/** More pieces that are too big to step out from under. */
const GIANTS = { from: 20, fewest: 0.08, most: 0.25 };

/** How far some trouble has come: from 0 at one level to 1 at `WORST`, and very slowly on from there. */
function progress(levelNumber: number, { from }: { from: number }): number {
  const share = Math.max(0, levelNumber - from) / (WORST - from);
  return share <= 1 ? share ** ONSET : 1 + 0.1 * (1 - 1 / share);
}

export function stormOf(levelNumber: number): Storm {
  const past = Math.max(0, levelNumber - LAST_FAMILIAR);
  const steps = levelNumber - past * (1 - SLOWER) - 1;
  const hardness = steps / (steps + HALFWAY);
  const between = (from: number, to: number): number => from + (to - from) * hardness;
  // By ratio, so that the gap shortens by a similar share each level.
  const steady = GENTLEST.interval * (FIERCEST.interval / GENTLEST.interval) ** hardness;
  const haste = progress(levelNumber, HASTE);
  const interval = steady * HASTE.interval ** haste;
  const volleys = progress(levelNumber, VOLLEYS);
  const giants = progress(levelNumber, GIANTS);
  return {
    interval,
    fallTime: between(GENTLEST.fallTime, FIERCEST.fallTime) * HASTE.fallTime ** haste,
    aimedShare: between(GENTLEST.aimedShare, FIERCEST.aimedShare),
    aimRadius: between(GENTLEST.aimRadius, FIERCEST.aimRadius) * HASTE.aimRadius ** haste,
    ledShare: LEADING.most * progress(levelNumber, LEADING),
    pieces: Math.ceil(Math.min(MAX_PIECES, STORM_LENGTH / interval) * HASTE.pieces ** haste),
    volleyShare: VOLLEYS.share * volleys,
    hugeShare: GIANTS.fewest + (GIANTS.most - GIANTS.fewest) * giants,
    volleySize: Math.round(VOLLEYS.fewest + (VOLLEYS.most - VOLLEYS.fewest) * volleys),
  };
}

export function landscapeOf(levelNumber: number): Landscape {
  const early = Math.min(CHASM.first + CHASM.step * (levelNumber - 1), CHASM.wide);
  return {
    chasm: early + (CHASM.widest - CHASM.wide) * progress(levelNumber, CHASM),
    breadth: 1 - (1 - NARROWING.narrowest) * progress(levelNumber, NARROWING),
  };
}
