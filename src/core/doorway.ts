import { clamp, smoothstep } from './math.ts';

/**
 * How the exit looks from a distance in metres. The rules of the game know nothing of this: they only
 * ask whether the player has reached the threshold.
 */

/** Further than this the door is drawn larger than life, or the longest levels would lose it. */
const TRUE_SIZE_WITHIN = 60;

/** Grows more slowly than the distance does, so walking toward the door always brings it closer. */
export const doorScale = (distance: number): number =>
  Math.sqrt(Math.max(1, distance / TRUE_SIZE_WITHIN));

/** The next white stands at the far end of the ink, and comes up to meet the player. */
const BEYOND = { far: 0.15, near: 0.34, farAt: 14, nearAt: 1.4 };

/** The height of the doorway at the far end, as a share of the height of the one the player sees. */
export function whiteBeyond(distance: number): number {
  const nearness = 1 - smoothstep(BEYOND.nearAt, BEYOND.farAt, distance);
  return BEYOND.far + (BEYOND.near - BEYOND.far) * nearness;
}

const CLEAR_WITHIN = 40;
const HIDDEN_BEYOND = 80;

export const visibilityBeyond = (distance: number): number =>
  clamp((HIDDEN_BEYOND - distance) / (HIDDEN_BEYOND - CLEAR_WITHIN), 0, 1);
