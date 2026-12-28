import { approach } from './math.ts';

/**
 * Whether the player in the headset has anything to play with. Some have put their controllers down,
 * or are using their hands, and would otherwise see a world that ignores them.
 */
export type ControllerWatch = Readonly<{
  isMissing: boolean;
  /** Seconds since either controller was last there. */
  seconds: number;
  /** How much the words asking for them show, from 0 to 1. */
  notice: number;
}>;

export const ALL_WELL: ControllerWatch = { isMissing: false, seconds: 0, notice: 0 };

/** Controllers take a moment to wake up, and most need no telling. */
const PATIENCE = 2;
const FADE = 0.3;
/** Frames stop while the headset is off, which is not time spent looking for anything. */
const MAX_STEP = 0.1;

/** Goes by real time, as the game itself waits. */
export function stepWatch(
  { seconds, notice }: ControllerWatch,
  isMissing: boolean,
  elapsed: number,
): ControllerWatch {
  const dt = Math.min(Math.max(elapsed, 0), MAX_STEP);
  const missingFor = isMissing ? seconds + dt : 0;
  const wanted = missingFor >= PATIENCE ? 1 : 0;
  return { isMissing, seconds: missingFor, notice: approach(notice, wanted, dt / FADE) };
}
