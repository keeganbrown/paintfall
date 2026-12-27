import {
  Color,
  DataTexture,
  LinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three';

const CHROMA = 0.2;
const STEPS = 256;

export const INK = new Color(0x15141a);
/** Red is only ever something about to kill the player: its mark on the ground, and what is coming. */
export const DANGER_RED = new Color().setRGB(0.75, 0.03, 0.02);
export const INK_RED = new Color().setRGB(0.55, 0.018, 0.018);

/** Colour for a hue in [0, 1), via OKLCH so that no hue looks washed out next to another. */
export function paintColor(hue: number, target = new Color()): Color {
  const angle = hue * 2 * Math.PI;
  const lightness = lightnessOf(angle);
  setOklch(target, lightness, CHROMA, angle);
  // Where a screen cannot show a hue this vivid, dull it just enough, so that it stays the same hue.
  for (let chroma = CHROMA; !isShowable(target); chroma -= 0.005) {
    setOklch(target, lightness, chroma, angle);
  }
  return target;
}

/**
 * Yellows and greens are muddy unless they are light, and blues are weak unless they are dark. All
 * are dark enough to stand out against white.
 */
const DARKEST = 0.63;
const LIFT = 0.17;
const LIGHTEST_ANGLE = 2.2;
const lightnessOf = (angle: number): number =>
  DARKEST + LIFT * (0.5 + 0.5 * Math.cos(angle - LIGHTEST_ANGLE)) ** 1.25;

function setOklch(target: Color, lightness: number, chroma: number, angle: number): void {
  const a = chroma * Math.cos(angle);
  const b = chroma * Math.sin(angle);
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  target.r = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  target.g = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  target.b = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;
}

const isShowable = ({ r, g, b }: Color): boolean =>
  Math.min(r, g, b) >= 0 && Math.max(r, g, b) <= 1;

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
