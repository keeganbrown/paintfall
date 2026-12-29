import type { Vec3 } from '../math.ts';
import { createRng } from '../rng.ts';
import type { MutableVec } from './mutableVec.ts';

/** How many specks wheel overhead once all of them have gathered. */
export const FLOCK_SIZE = 1800;
const SEED = 23;

/**
 * Four numbers between 0 and 1 for each speck, which say where in the flock it belongs. They are chosen
 * once, and kept as the GPU will have them.
 */
export const FLOCK_LUCK = Float32Array.from({ length: 4 * FLOCK_SIZE }, luckFrom(SEED));

function luckFrom(seed: number): () => number {
  const rng = createRng(seed);
  return () => rng.next();
}

/**
 * The shape of the flock: a few long streams, which wheel round overhead at different heights and rise
 * and fold as they go, like starlings. `FLOCK_SHADER` draws exactly the same.
 */
const STREAMS = 5;

/** Where a speck is, in a flock that has been wheeling for `time` around and above `middle`. */
export function placeInFlock(speck: number, time: number, middle: Vec3, out: MutableVec): void {
  const x = FLOCK_LUCK[4 * speck] as number;
  const y = FLOCK_LUCK[4 * speck + 1] as number;
  const z = FLOCK_LUCK[4 * speck + 2] as number;
  const w = FLOCK_LUCK[4 * speck + 3] as number;
  const stream = Math.floor(x * STREAMS);
  const side = x * STREAMS - stream - 0.5;
  const along = (y - 0.5) * (1 + 0.8 * w);
  const across = (z - 0.5) * Math.abs(side) * 2;
  const bulge = 1 - along * along;
  const radius = 26 + 11 * stream;
  const angle = stream * 2.4 + along * 2.6 + (time * 5.5) / radius;
  const from = radius + 16 * across * bulge + 6 * Math.sin(2 * angle + 0.4 * time + stream);
  const height =
    27 +
    4 * stream +
    9 * side * bulge +
    6 * Math.sin(1.7 * along + 0.55 * time + 2 * stream) +
    3 * Math.sin(3 * angle - 0.3 * time);
  out.x = middle.x + from * Math.cos(angle);
  out.y = middle.y + height;
  out.z = middle.z + from * Math.sin(angle);
}

/** Which of the streams a speck is in. */
export const streamOf = (speck: number): number =>
  Math.floor((FLOCK_LUCK[4 * speck] as number) * STREAMS);

/** Whether a speck is among the share of the flock that has gathered so far. */
export const hasGathered = (speck: number, share: number): boolean =>
  (FLOCK_LUCK[4 * speck + 3] as number) + GATHERING < share * (1 + GATHERING);

/** Each speck takes this much of the time that all of them take, to grow. */
const GATHERING = 0.08;

/** `placeInFlock` and the size of a speck, in GLSL, for a `luck` given as a vec4. */
export const FLOCK_SHADER = /* glsl */ `
vec3 placeInFlock(vec4 luck, float time, vec3 middle) {
  float stream = floor(luck.x * ${STREAMS.toFixed(1)});
  float side = luck.x * ${STREAMS.toFixed(1)} - stream - 0.5;
  // Bunched toward the middle of the stream, and drawn out along it.
  float along = (luck.y - 0.5) * (1.0 + 0.8 * luck.w);
  float across = (luck.z - 0.5) * abs(side) * 2.0;
  float bulge = 1.0 - along * along;
  float radius = 26.0 + 11.0 * stream;
  float angle = stream * 2.4 + along * 2.6 + time * 5.5 / radius;
  float from = radius + 16.0 * across * bulge + 6.0 * sin(2.0 * angle + 0.4 * time + stream);
  float height = 27.0 + 4.0 * stream + 9.0 * side * bulge
    + 6.0 * sin(1.7 * along + 0.55 * time + 2.0 * stream) + 3.0 * sin(3.0 * angle - 0.3 * time);
  return middle + vec3(from * cos(angle), height, from * sin(angle));
}
/** From 0 for a speck that has yet to join the flock, to 1. */
float gathered(vec4 luck, float share) {
  return smoothstep(luck.w, luck.w + ${GATHERING.toFixed(2)}, share * ${(1 + GATHERING).toFixed(2)});
}
`;
