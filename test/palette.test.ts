import { expect, it } from 'vitest';
import { paintColor } from '../src/render/palette.ts';

const HUES = Array.from({ length: 100 }, (_, i) => i / 100);
const channelsOf = (hue: number): number[] => paintColor(hue).toArray();

it('only has colours that a screen can show', () => {
  for (const channel of HUES.flatMap(channelsOf)) {
    expect(channel).toBeGreaterThanOrEqual(0);
    expect(channel).toBeLessThanOrEqual(1);
  }
});

it('has vivid colours, none of which could be taken for white', () => {
  for (const [r = 0, g = 0, b = 0] of HUES.map(channelsOf)) {
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeGreaterThan(0.3);
    expect(0.2126 * r + 0.7152 * g + 0.0722 * b).toBeLessThan(0.62);
  }
});

it('changes little from one shot to the next', () => {
  for (const hue of HUES) {
    const next = channelsOf(hue + 0.013);
    for (const [i, channel] of channelsOf(hue).entries()) {
      expect(Math.abs(channel - (next[i] ?? 0))).toBeLessThan(0.12);
    }
  }
});
