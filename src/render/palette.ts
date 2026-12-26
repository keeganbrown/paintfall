import {
  Color,
  DataTexture,
  LinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three';

/** Evenly bright, saturated paints: dark enough that every hue stands out against white. */
const LIGHTNESS = 0.66;
const CHROMA = 0.19;
const STEPS = 256;

export const INK = new Color(0x15141a);

/** Colour for a hue in [0, 1), via OKLCH so that no hue looks washed out next to another. */
export function paintColor(hue: number, target = new Color()): Color {
  const angle = hue * 2 * Math.PI;
  const a = CHROMA * Math.cos(angle);
  const b = CHROMA * Math.sin(angle);
  const l = (LIGHTNESS + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (LIGHTNESS - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (LIGHTNESS - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const channel = (v: number): number => Math.min(1, Math.max(0, v));
  return target.setRGB(
    channel(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    channel(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    channel(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  );
}

/** The palette as a one-row texture of linear colours, so shaders use exactly the same paints. */
export function createPaletteTexture(): DataTexture {
  const data = new Uint8Array(STEPS * 4);
  for (let i = 0; i < STEPS; i++) {
    const { r, g, b } = paintColor(i / STEPS);
    data.set([r * 255, g * 255, b * 255, 255], i * 4);
  }
  const texture = new DataTexture(data, STEPS, 1, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
