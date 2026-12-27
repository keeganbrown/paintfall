import { smoothstep } from './math.ts';

export type CauseOfDeath = 'fell' | 'crushed';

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

export function levelCard(level: number, metresToExit: number, journey: Journey): LevelCard {
  const { cleared, metres, furthest, death } = journey;
  if (death) {
    const isFurthest = death.level === furthest;
    return {
      title: death.cause === 'crushed' ? 'You were crushed' : 'You fell',
      lines: [
        `Level ${death.level}${isFurthest ? ', your furthest.' : `. Your furthest is ${furthest}.`}`,
        `Back to level ${level}.`,
      ],
    };
  }
  const doors = cleared === 1 ? '1 door' : `${cleared} doors`;
  return {
    title: `Level ${level}`,
    lines: [
      `The door is ${Math.round(metresToExit)} m away.`,
      ...(cleared > 0 ? [`${doors} and ${Math.round(metres)} m behind you.`] : []),
    ],
  };
}

/** Eases the card in, holds it long enough to read, and lets it go more slowly than it came. */
export function cardOpacity(levelTime: number): number {
  const shown = DELAY + FADE_IN + HOLD;
  const fadeIn = smoothstep(DELAY, DELAY + FADE_IN, levelTime);
  return fadeIn * (1 - smoothstep(shown, shown + FADE_OUT, levelTime));
}
