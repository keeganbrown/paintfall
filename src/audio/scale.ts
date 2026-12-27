/** Semitones above the first level's note: a scale with no sour intervals, whichever two are heard. */
const STEPS = [0, 2, 4, 7, 9, 12, 14, 16, 19];
const FIRST_NOTE = 196;

/** The note a level is tuned to, in hertz. Each is a little higher than the last, up to a point. */
export function keyOf(levelNumber: number): number {
  const step = STEPS[Math.min(levelNumber, STEPS.length) - 1] ?? 0;
  return FIRST_NOTE * 2 ** (step / 12);
}

/** Volume that makes any level's note sound as loud as the first: the ear hears high notes better. */
export const evenVolume = (key: number): number => (FIRST_NOTE / key) ** 0.7;

/** Frequency ratios of intervals above a note. */
export const FOURTH = 4 / 3;
export const THIRD = 5 / 4;
export const FIFTH = 3 / 2;
export const OCTAVE = 2;
