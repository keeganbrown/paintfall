import type { Recipe } from './kit.ts';

/**
 * Every short sound in the game. The player's own are close, dry and soft; only what is far away or
 * momentous echoes.
 */

/** A soft puff of air: "thup". It is heard seven times a second, so it is over almost at once. */
export const SHOT: Recipe = {
  varies: { pitch: 0.09, volume: 0.15 },
  repeats: { within: 0.5, volume: 0.65 },
  layers: [
    { volume: 0.24, seconds: 0.09, note: { wave: 'sine', from: 290, to: 120 } },
    {
      ...{ volume: 0.55, seconds: 0.1, attack: 0.005 },
      filter: { type: 'bandpass', from: 1000, to: 360, q: 0.8 },
    },
  ],
};

/** A wet slap, then a drip coming away. */
export const SPLAT: Recipe = {
  varies: { pitch: 0.08, volume: 0.2 },
  repeats: { within: 0.5, volume: 0.75 },
  gap: 0.02,
  echo: 0.12,
  layers: [
    { volume: 0.8, seconds: 0.1, filter: { type: 'bandpass', from: 1700, to: 420, q: 0.9 } },
    { volume: 0.3, seconds: 0.08, note: { wave: 'sine', from: 230, to: 130 } },
    {
      ...{ volume: 0.13, seconds: 0.06, attack: 0.012, after: 0.045 },
      note: { wave: 'sine', from: 380, to: 820 },
    },
  ],
};

/** A soft sole on a hard floor: the heel, then the scuff of the rest of the foot. */
export const FOOTSTEP: Recipe = {
  varies: { pitch: 0.08, volume: 0.15 },
  echo: 0.05,
  layers: [
    { volume: 0.3, seconds: 0.09, note: { wave: 'sine', from: 180, to: 80 } },
    { volume: 0.55, seconds: 0.08, filter: { type: 'lowpass', from: 1200, to: 350 } },
    {
      ...{ volume: 0.13, seconds: 0.08, attack: 0.02, after: 0.05 },
      filter: { type: 'bandpass', from: 1500, to: 1000, q: 0.8 },
    },
  ],
};

/** Pushing off: a scuff, and cloth stretching upward. */
export const JUMP: Recipe = {
  varies: { pitch: 0.06, volume: 0.1 },
  layers: [
    { volume: 0.25, seconds: 0.1, note: { wave: 'sine', from: 140, to: 230 } },
    { volume: 0.45, seconds: 0.09, filter: { type: 'lowpass', from: 1500, to: 500 } },
    {
      ...{ volume: 0.24, seconds: 0.25, attack: 0.05 },
      filter: { type: 'bandpass', from: 500, to: 1300, q: 0.8 },
    },
  ],
};

export const LANDING: Recipe = {
  varies: { pitch: 0.06, volume: 0.1 },
  gap: 0.1,
  echo: 0.25,
  layers: [
    { volume: 0.7, seconds: 0.3, note: { wave: 'sine', from: 170, to: 52 } },
    { volume: 1.5, seconds: 0.2, filter: { type: 'lowpass', from: 1500, to: 220 } },
    {
      ...{ volume: 0.3, seconds: 0.25, attack: 0.03, after: 0.05 },
      filter: { type: 'bandpass', from: 1400, to: 700, q: 0.7 },
    },
  ],
};

/** A palm patting a wall, and the wall creaking as it takes the weight. */
export const GRIP: Recipe = {
  varies: { pitch: 0.1, volume: 0.12 },
  gap: 0.06,
  layers: [
    { volume: 0.32, seconds: 0.08, note: { wave: 'sine', from: 260, to: 140 } },
    { volume: 0.75, seconds: 0.07, filter: { type: 'lowpass', from: 1700, to: 450 } },
    {
      ...{ volume: 0.28, seconds: 0.28, attack: 0.05, after: 0.05 },
      // Wood creaks by sticking and slipping, dozens of times a second.
      note: { wave: 'sawtooth', from: 58, to: 96 },
      filter: { type: 'bandpass', from: 720, to: 940, q: 5 },
    },
  ],
};

/** The air as the player flings themselves off a wall. */
export const THROW: Recipe = {
  varies: { pitch: 0.08, volume: 0.1 },
  layers: [
    {
      ...{ volume: 0.55, seconds: 0.42, attack: 0.08 },
      filter: { type: 'bandpass', from: 380, to: 1100, q: 1.1 },
    },
    { volume: 0.1, seconds: 0.12, note: { wave: 'sine', from: 150, to: 220 } },
  ],
};

/** Canvas snapping taut, then shivering. */
export const WINGS_OPEN: Recipe = {
  varies: { pitch: 0.06, volume: 0.1 },
  gap: 0.4,
  echo: 0.1,
  layers: [
    { volume: 0.55, seconds: 0.13, filter: { type: 'bandpass', from: 1300, to: 420, q: 0.7 } },
    { volume: 0.25, seconds: 0.12, note: { wave: 'sine', from: 170, to: 85 } },
    ...[0.075, 0.135, 0.19, 0.24].map((after, i) => ({
      ...{ volume: 0.27 * 0.7 ** i, seconds: 0.1, after },
      filter: { type: 'bandpass', from: 1050 - 80 * i, to: 480 } as const,
    })),
  ],
};

export const WINGS_FOLD: Recipe = {
  varies: { pitch: 0.06, volume: 0.1 },
  gap: 0.4,
  layers: [
    {
      ...{ volume: 0.36, seconds: 0.17, attack: 0.035 },
      filter: { type: 'bandpass', from: 750, to: 300, q: 0.9 },
    },
    { volume: 0.2, seconds: 0.09, after: 0.09, filter: { type: 'lowpass', from: 700, to: 250 } },
  ],
};

/** A piece of the sky meeting the ground, and the dust and rubble settling. */
export const TOUCHDOWN: Recipe = {
  varies: { pitch: 0.05, volume: 0 },
  echo: 0.5,
  layers: [
    { volume: 1.7, seconds: 0.7, note: { wave: 'sine', from: 130, to: 26 } },
    { volume: 2.6, seconds: 0.9, filter: { type: 'lowpass', from: 2200, to: 90 } },
    {
      ...{ volume: 0.3, seconds: 0.6, attack: 0.12, after: 0.1 },
      filter: { type: 'bandpass', from: 1300, to: 500, q: 0.6 },
    },
  ],
};

/** The same, from underneath. */
export const CRUSHED: Recipe = {
  echo: 0.6,
  isUrgent: true,
  layers: [
    { volume: 0.45, seconds: 1.2, note: { wave: 'sine', from: 120, to: 30 } },
    { volume: 0.2, seconds: 0.5, note: { wave: 'triangle', from: 190, to: 45 } },
    { volume: 0.8, seconds: 0.9, filter: { type: 'lowpass', from: 1700, to: 70 } },
  ],
};

/** One of the flock peeling off: a thin breath drawn in, and a tick as it lets go. */
export const PEEL: Recipe = {
  varies: { pitch: 0.12, volume: 0.2 },
  gap: 0.12,
  echo: 0.6,
  layers: [
    { volume: 0.08, seconds: 0.3, attack: 0.45, note: { wave: 'sine', from: 620, to: 1150 } },
    {
      ...{ volume: 0.19, seconds: 0.15, attack: 0.5 },
      filter: { type: 'bandpass', from: 1200, to: 2800, q: 1.8 },
    },
  ],
};

/** One trying a wall, from the other side of it: a small hard rap. */
export const KNOCK: Recipe = {
  varies: { pitch: 0.2, volume: 0.3 },
  gap: 0.07,
  echo: 0.35,
  layers: [
    { volume: 0.3, seconds: 0.05, note: { wave: 'triangle', from: 520, to: 240 } },
    { volume: 0.35, seconds: 0.03, filter: { type: 'bandpass', from: 1600, to: 800, q: 1.2 } },
  ],
};

/** One bursting: a dry snap with a wet end to it, like a grape underfoot. */
export const POP: Recipe = {
  varies: { pitch: 0.22, volume: 0.25 },
  repeats: { within: 0.12, volume: 0.6 },
  gap: 0.035,
  echo: 0.16,
  layers: [
    { volume: 0.44, seconds: 0.05, filter: { type: 'bandpass', from: 2300, to: 700, q: 0.9 } },
    { volume: 0.28, seconds: 0.09, note: { wave: 'sine', from: 420, to: 95 } },
    {
      ...{ volume: 0.12, seconds: 0.09, attack: 0.01, after: 0.03 },
      filter: { type: 'bandpass', from: 1100, to: 2100, q: 1.2 },
    },
  ],
};

/** The sky turning: a low bell with a sour note beside it, and air being drawn in under both. */
export const TIME_UP: Recipe = {
  echo: 0.9,
  isUrgent: true,
  layers: [
    { volume: 0.36, seconds: 3.4, attack: 0.012, note: { wave: 'sine', from: 98, to: 97 } },
    { volume: 0.19, seconds: 3, attack: 0.012, note: { wave: 'triangle', from: 196, to: 194 } },
    { volume: 0.17, seconds: 2.8, attack: 0.02, note: { wave: 'sine', from: 277, to: 274 } },
    { volume: 0.08, seconds: 1.4, attack: 0.012, note: { wave: 'sine', from: 541 } },
    { volume: 0.2, seconds: 0.5, attack: 2.2, filter: { type: 'bandpass', from: 300, to: 1300 } },
  ],
};

/** One of them, too close. */
export const SWARMED: Recipe = {
  echo: 0.6,
  isUrgent: true,
  layers: [
    { volume: 0.7, seconds: 0.12, filter: { type: 'bandpass', from: 2000, to: 500, q: 0.8 } },
    { volume: 0.45, seconds: 0.9, note: { wave: 'sine', from: 210, to: 38 } },
    { volume: 0.5, seconds: 0.6, filter: { type: 'lowpass', from: 1300, to: 90 } },
  ],
};

/** The last of the light going, after a long fall. */
export const LOST: Recipe = {
  echo: 0.8,
  isUrgent: true,
  layers: [
    { volume: 0.16, seconds: 1.4, attack: 0.08, note: { wave: 'sine', from: 196, to: 98 } },
    { volume: 0.25, seconds: 0.9, attack: 0.1, filter: { type: 'lowpass', from: 900, to: 120 } },
  ],
};

/**
 * One beat of a warning: a knuckle on a deep hollow door. Its two notes are a semitone apart, which
 * grates just enough to be uneasy.
 */
export const WARNING: Recipe = {
  isUrgent: true,
  layers: [
    { volume: 0.24, seconds: 0.36, attack: 0.004, note: { wave: 'triangle', from: 196, to: 185 } },
    { volume: 0.21, seconds: 0.36, attack: 0.004, note: { wave: 'triangle', from: 208, to: 196 } },
    { volume: 0.18, seconds: 0.26, attack: 0.004, note: { wave: 'sine', from: 588, to: 555 } },
    { volume: 0.14, seconds: 0.26, attack: 0.004, note: { wave: 'sine', from: 624, to: 588 } },
    { volume: 0.2, seconds: 0.03, filter: { type: 'lowpass', from: 1800 } },
  ],
};

/** The pitch that notes are written at, in hertz. */
export const NOTE_PITCH = 220;

/** A soft mallet on a wooden bar. */
export const NOTE: Recipe = {
  echo: 0.7,
  isUrgent: true,
  layers: [
    { volume: 0.14, seconds: 1.5, attack: 0.006, note: { wave: 'sine', from: 220 } },
    { volume: 0.035, seconds: 0.8, attack: 0.006, note: { wave: 'sine', from: 440.8 } },
    { volume: 0.02, seconds: 0.14, note: { wave: 'sine', from: 864 } },
    { volume: 0.04, seconds: 0.04, filter: { type: 'lowpass', from: 900 } },
  ],
};

/** The hall drawing breath as a level begins. */
export const BREATH: Recipe = {
  echo: 0.6,
  layers: [
    { volume: 0.14, seconds: 1.1, attack: 0.5, filter: { type: 'bandpass', from: 350, to: 700 } },
    { volume: 0.05, seconds: 1.8, attack: 0.35, note: { wave: 'sine', from: 220 } },
    { volume: 0.05, seconds: 1.6, attack: 0.35, note: { wave: 'sine', from: 110 } },
  ],
};
