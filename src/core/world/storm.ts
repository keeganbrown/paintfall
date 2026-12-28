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
  /** The share of those that are led exactly: they come down right where someone is going to be. */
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
const HALFWAY = 2;

/** Pieces keep falling for this long, or until the level has as many as it can hold. */
const STORM_LENGTH = 240;
const MAX_PIECES = 320;

/** The last level that is only more of the same. After it, things get worse in new ways. */
const LAST_FAIR_WARNING = 10;
/** Volleys begin on the level after, and by the second of these are as common as they get. */
const VOLLEYS = { from: LAST_FAIR_WARNING, to: 30, share: 0.5, fewest: 2, most: 5 };
/** Rare to begin with, and then ever more often. */
const VOLLEY_CURVE = 1.6;
/** Meanwhile, what was getting worse already does so more slowly. */
const SLOWER = 0.4;
/** Pieces fall this much faster, and closer together, by `to`. Then they go on getting worse, but slowly. */
const HASTE = { from: 16, to: 30, fallTime: 0.66, interval: 0.72 };

/** Then come pieces too big to step out from under. */
const GIANTS = { from: 20, to: 30, fewest: 0.08, most: 0.3 };

/** At last the sky knows where people are going. */
const LEADING = { from: 18, to: 30, most: 0.8 };

/** Chasms widen from the start, and again later on, when islands narrow too. */
const CHASM = { first: 13, step: 2, wide: 26, widest: 35 };
const STRETCH = { from: 12, to: 30 };
const NARROWING = { from: 18, to: 30, narrowest: 0.75 };

/** From 0 at one level to 1 at another, and very slowly on from there. */
function progress(levelNumber: number, { from, to }: { from: number; to: number }): number {
  const share = Math.max(0, levelNumber - from) / (to - from);
  return share <= 1 ? share : 1 + 0.1 * (1 - 1 / share);
}

export function stormOf(levelNumber: number): Storm {
  const past = Math.max(0, levelNumber - LAST_FAIR_WARNING);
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
    aimRadius: between(GENTLEST.aimRadius, FIERCEST.aimRadius),
    ledShare: LEADING.most * progress(levelNumber, LEADING),
    pieces: Math.min(MAX_PIECES, Math.ceil(STORM_LENGTH / interval)),
    volleyShare: VOLLEYS.share * volleys ** VOLLEY_CURVE,
    hugeShare: GIANTS.fewest + (GIANTS.most - GIANTS.fewest) * giants,
    volleySize: Math.round(VOLLEYS.fewest + (VOLLEYS.most - VOLLEYS.fewest) * volleys),
  };
}

export function landscapeOf(levelNumber: number): Landscape {
  const early = Math.min(CHASM.first + CHASM.step * (levelNumber - 1), CHASM.wide);
  return {
    chasm: early + (CHASM.widest - CHASM.wide) * progress(levelNumber, STRETCH),
    breadth: 1 - (1 - NARROWING.narrowest) * progress(levelNumber, NARROWING),
  };
}
