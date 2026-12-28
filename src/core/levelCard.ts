import { smoothstep } from './math.ts';

export type CauseOfDeath = 'fell' | 'crushed' | 'swarmed';

/** How far the player has come since they last started from the beginning. */
export type Journey = Readonly<{
  /** Doors reached. */
  cleared: number;
  /** Straight-line distance covered by the cleared levels. */
  metres: number;
  /** The highest level reached, which survives dying. */
  furthest: number;
  /** How the last run ended, until the player clears a level of this one. */
  death: Readonly<{ level: number; cause: CauseOfDeath }> | null;
}>;

/** The words shown at the start of a level. */
export type LevelCard = Readonly<{ title: string; lines: readonly string[] }>;

/** In seconds. The words wait until the ink has lifted, and the player has seen the door. */
const DELAY = 0.8;
const FADE_IN = 0.7;
const HOLD = 4.2;
const FADE_OUT = 1.2;
/** Time to read it, for a player who sets to work before it has even appeared. */
const LEAST_HOLD = 0.9;
const DISMISSAL = 0.7;
/** How far ink may have closed over the view before the words are gone. */
const GONE_BY = 0.35;

const EPITAPHS: Record<CauseOfDeath, string> = {
  fell: 'You fell',
  crushed: 'You were crushed',
  swarmed: 'You were swarmed',
};

/** `hint` is one line for a player who is still finding out how things work. */
export function levelCard(
  level: number,
  metresToExit: number,
  journey: Journey,
  hint: string | null = null,
): LevelCard {
  const { cleared, metres, furthest, death } = journey;
  if (death) {
    const reached = `Level ${death.level}`;
    const worth =
      death.level === furthest
        ? `${reached}, your furthest.`
        : `${reached}. Your furthest is ${furthest}.`;
    return {
      title: EPITAPHS[death.cause],
      lines: [hint ?? worth, `Back to level ${level}.`],
    };
  }
  const doors = cleared === 1 ? '1 door' : `${cleared} doors`;
  return {
    title: `Level ${level}`,
    lines: [
      `The door is ${Math.round(metresToExit)} m away.`,
      ...(hint ? [hint] : []),
      ...(cleared > 0 ? [`${doors} and ${Math.round(metres)} m behind you.`] : []),
    ],
  };
}

/** How many letters nearer the middle another space must be to be better than the end of a sentence. */
const SENTENCE_END = 6;

/** Breaks a line that is too long near its middle, between sentences if one ends about there. */
export function breakLine(line: string, fits: (text: string) => boolean): readonly string[] {
  const words = line.split(' ');
  if (fits(line) || words.length === 1) return [line];
  const halves = words.slice(1).map((_, i) => {
    const [first, second] = [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')];
    const unevenness = Math.abs(first.length - second.length);
    return { lines: [first, second], cost: unevenness - (first.endsWith('.') ? SENTENCE_END : 0) };
  });
  return halves.reduce((best, next) => (next.cost < best.cost ? next : best)).lines;
}

export type Reading = Readonly<{
  levelTime: number;
  /** When in the level the player set to work, by painting or moving off, if they have. */
  dismissedAt: number | null;
  /** How far ink has closed over the view, from 0 to 1. */
  veiled: number;
}>;

/** Eases the card in, holds it long enough to read, and lets it go more slowly than it came. */
export function cardOpacity({ levelTime, dismissedAt, veiled }: Reading): number {
  const readable = DELAY + FADE_IN;
  const shown = readable + HOLD;
  const dismissed = Math.max(dismissedAt ?? Number.POSITIVE_INFINITY, readable + LEAST_HOLD);
  const fadeIn = smoothstep(DELAY, readable, levelTime);
  const fadeOut = 1 - smoothstep(shown, shown + FADE_OUT, levelTime);
  const dismissal = levelTime < dismissed ? 1 : 1 - (levelTime - dismissed) / DISMISSAL;
  return Math.max(0, Math.min(fadeIn, fadeOut, dismissal)) * legibility(veiled);
}

/** How much of any words to show, from 0 to 1, as ink closes over the view behind them. */
export const legibility = (veiled: number): number => 1 - smoothstep(0, GONE_BY, veiled);
