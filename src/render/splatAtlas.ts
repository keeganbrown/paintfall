import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import { clamp } from '../core/math.ts';
import {
  createSplatShape,
  depthInside,
  SHAPE_REACH,
  type SplatShape,
} from '../core/paint/splatShape.ts';
import { createRng } from '../core/rng.ts';

export const SHAPE_COUNT = 8;
export const ATLAS_SIZE = 160;
const TEXEL = (2 * SHAPE_REACH) / ATLAS_SIZE;

/** Depths up to this many radii inside or outside the edge can be told apart. */
export const DEPTH_RANGE = 0.25;
/** The steepest slope that can be recorded: rise over run. */
export const SLOPE_RANGE = 1;

/** Paint is this thick, in radii, once this far in from its edge: a rounded, standing lip. */
const THICKNESS = 0.045;
const LIP = 0.1;
/** Behind the lip it sinks back a little, as wet paint does. */
const RIDGE = 0.016;
const RIDGE_AT = 0.11;
const RIDGE_WIDTH = 0.07;
/** Broad and very shallow, so that light pools unevenly on it. */
const SWELL = 0.011;
const SWELLS = 3;
const SWELL_WAVE = [3, 7] as const;

/**
 * Every splat shape, worked out once so that drawing one takes a single lookup. The depth inside the
 * edge is in red, the slope of the paint's surface in green and blue, and its thickness in alpha.
 */
export function createSplatAtlas(): DataArrayTexture {
  const layerLength = ATLAS_SIZE * ATLAS_SIZE * 4;
  const data = new Uint8Array(layerLength * SHAPE_COUNT);
  for (let i = 0; i < SHAPE_COUNT; i++) {
    data.set(bake(createSplatShape(i + 1), createSwell(i + 1)), i * layerLength);
  }
  const texture = new DataArrayTexture(data, ATLAS_SIZE, ATLAS_SIZE, SHAPE_COUNT);
  texture.format = RGBAFormat;
  texture.type = UnsignedByteType;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return texture;
}

type Swell = (x: number, y: number) => number;

/** A few gentle waves, each crossing the splat its own way. */
function createSwell(seed: number): Swell {
  const rng = createRng(seed);
  const waves = Array.from({ length: SWELLS }, () => {
    const angle = rng.range(0, Math.PI);
    const wave = rng.range(...SWELL_WAVE);
    return { x: wave * Math.cos(angle), y: wave * Math.sin(angle), start: rng.range(0, 6) };
  });
  return (x, y) =>
    waves.reduce((sum, wave) => sum + Math.sin(wave.x * x + wave.y * y + wave.start), 0) * SWELL;
}

function bake(shape: SplatShape, swell: Swell): Uint8Array {
  const depths = new Float32Array(ATLAS_SIZE * ATLAS_SIZE);
  const raw = new Float32Array(ATLAS_SIZE * ATLAS_SIZE);
  for (let i = 0; i < depths.length; i++) {
    const x = ((i % ATLAS_SIZE) + 0.5) * TEXEL - SHAPE_REACH;
    const y = (Math.floor(i / ATLAS_SIZE) + 0.5) * TEXEL - SHAPE_REACH;
    const depth = depthInside(shape, x, y);
    depths[i] = depth;
    raw[i] = heightAt(depth) + swell(x, y) * clamp(depth / LIP, 0, 1);
  }
  // Softening rounds off the creases where the nearest edge changes from one side to the other.
  const heights = soften(raw);
  const at = (x: number, y: number): number =>
    heights[clamp(y, 0, ATLAS_SIZE - 1) * ATLAS_SIZE + clamp(x, 0, ATLAS_SIZE - 1)] as number;

  const texels = new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4);
  for (let y = 0; y < ATLAS_SIZE; y++) {
    for (let x = 0; x < ATLAS_SIZE; x++) {
      const i = y * ATLAS_SIZE + x;
      const slopeX = (at(x + 1, y) - at(x - 1, y)) / (2 * TEXEL);
      const slopeY = (at(x, y + 1) - at(x, y - 1)) / (2 * TEXEL);
      texels[i * 4] = signedByte((depths[i] as number) / DEPTH_RANGE);
      texels[i * 4 + 1] = signedByte(slopeX / SLOPE_RANGE);
      texels[i * 4 + 2] = signedByte(slopeY / SLOPE_RANGE);
      texels[i * 4 + 3] = 255 * clamp(at(x, y) / (THICKNESS + RIDGE), 0, 1);
    }
  }
  return texels;
}

function heightAt(depth: number): number {
  const lip = 1 - clamp(1 - depth / LIP, 0, 1) ** 2;
  const ridge = RIDGE * Math.exp(-(((depth - RIDGE_AT) / RIDGE_WIDTH) ** 2));
  return depth <= 0 ? 0 : THICKNESS * lip + ridge * lip;
}

/** Blends each value with its neighbours. */
function soften(values: Float32Array): Float32Array {
  const across = blend(values, 1);
  return blend(across, ATLAS_SIZE);
}

const blend = (values: Float32Array, step: number): Float32Array =>
  values.map((value, i) => (value * 2 + (values[i - step] ?? 0) + (values[i + step] ?? 0)) / 4);

/** Zero must survive the trip exactly, or flat paint would lean. See `signed` in the shader. */
const signedByte = (value: number): number => Math.round(128 + 127 * clamp(value, -1, 1));
