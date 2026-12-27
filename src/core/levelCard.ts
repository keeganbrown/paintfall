import { clamp } from './math.ts';

/** How far the player has come since they last started from the beginning. */
export type Journey = Readonly<{
  /** Doors reached. */
  cleared: number;
  /** Straight-line distance covered by the cleared levels. */
  metres: number;
  /** The highest level reached, which survives falling. */
  furthest: number;
  /** The level the player has just fallen from, until they clear another. */
  fellOn: number | null;
}>;

/** The words shown at the start of a level. */
export type LevelCard = Readonly<{ title: string; lines: readonly string[] }>;

/** Time for the player to get their bearings, in seconds. */
const DELAY = 0.3;
const FADE = 0.5;
const HOLD = 5;

export function levelCard(level: number, metresToExit: number, journey: Journey): LevelCard {
  const { cleared, metres, furthest, fellOn } = journey;
  if (fellOn !== null) {
    return {
      title: `You fell on level ${fellOn}`,
      lines: [`Back to level ${level}`, `Furthest so far: level ${furthest}`],
    };
  }
  const doors = cleared === 1 ? '1 door' : `${cleared} doors`;
  return {
    title: `Level ${level}`,
    lines: [
      ...(cleared > 0 ? [`${doors} and ${Math.round(metres)} m behind you`] : []),
      `The way out is ${Math.round(metresToExit)} m away`,
    ],
  };
}

/** Fades the card in, holds it long enough to read, and fades it out. */
export function cardOpacity(levelTime: number): number {
  const fadeIn = (levelTime - DELAY) / FADE;
  const fadeOut = (DELAY + FADE + HOLD + FADE - levelTime) / FADE;
  return clamp(Math.min(fadeIn, fadeOut), 0, 1);
}
