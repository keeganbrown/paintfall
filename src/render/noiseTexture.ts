import {
  DataTexture,
  DataUtils,
  HalfFloatType,
  LinearFilter,
  RedFormat,
  RepeatWrapping,
} from 'three';
import { smoothstep } from '../core/math.ts';
import { createRng } from '../core/rng.ts';

/** It repeats after this many units each way. */
export const NOISE_PERIOD = 8;
const TEXELS_PER_UNIT = 16;
const SEED = 5;

/**
 * Smooth random hills between 0 and 1, about a unit across, for shaders to look up instead of working
 * out. Kept at high precision, as a shader that sharpens them would sharpen any steps too.
 */
function createNoiseTexture(): DataTexture {
  const rng = createRng(SEED);
  const heights = Array.from({ length: NOISE_PERIOD ** 2 }, () => rng.next());
  const heightAt = (x: number, y: number): number =>
    heights[(y % NOISE_PERIOD) * NOISE_PERIOD + (x % NOISE_PERIOD)] as number;

  const size = NOISE_PERIOD * TEXELS_PER_UNIT;
  const data = Uint16Array.from({ length: size * size }, (_, i) => {
    const x = (i % size) / TEXELS_PER_UNIT;
    const y = Math.floor(i / size) / TEXELS_PER_UNIT;
    const [left, below] = [Math.floor(x), Math.floor(y)];
    const across = smoothstep(0, 1, x - left);
    const lower = mix(heightAt(left, below), heightAt(left + 1, below), across);
    const upper = mix(heightAt(left, below + 1), heightAt(left + 1, below + 1), across);
    return DataUtils.toHalfFloat(mix(lower, upper, smoothstep(0, 1, y - below)));
  });
  const texture = new DataTexture(data, size, size, RedFormat, HalfFloatType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const mix = (a: number, b: number, share: number): number => a + (b - a) * share;

export const sharedNoise = createNoiseTexture();
