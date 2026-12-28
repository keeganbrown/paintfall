import type { GameEvent } from './game.ts';
import type { CauseOfDeath } from './levelCard.ts';

/** What a new player has been through since the page was opened. */
export type Lessons = Readonly<{
  falls: number;
  lastDeath: CauseOfDeath | null;
  /** Someone who has reached one door knows enough to be left alone. */
  hasClearedDoor: boolean;
}>;

export const NOTHING_LEARNT: Lessons = { falls: 0, lastDeath: null, hasClearedDoor: false };

export function learnFrom(lessons: Lessons, event: GameEvent): Lessons {
  if (event.type === 'levelCleared') return { ...lessons, hasClearedDoor: true };
  if (event.type !== 'died') return lessons;
  const falls = lessons.falls + (event.cause === 'fell' ? 1 : 0);
  return { ...lessons, falls, lastDeath: event.cause };
}

/** One line for the level card, about whatever went wrong last, or null once it is not needed. */
export function hintFor({ falls, lastDeath, hasClearedDoor }: Lessons): string | null {
  if (hasClearedDoor) return null;
  if (lastDeath === 'crushed') return 'A red shadow is yours. Step out of it.';
  if (lastDeath === 'swarmed') return 'Dodge the red ones late, or shoot them.';
  if (falls > 1) return 'Too far to jump. Climb high, and glide.';
  if (falls === 1) return 'The ground stops. Paint it to see where.';
  return 'Paint the ground before you trust it.';
}
