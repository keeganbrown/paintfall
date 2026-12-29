import { describe, expect, it } from 'vitest';
import { dripAfter } from '../src/title/drip.ts';

const times = Array.from({ length: 2000 }, (_, i) => i / 60);

describe('paint dripping off the word', () => {
  it('gathers slowly from nothing, and never hangs lower than its full length', () => {
    expect(dripAfter(0, 1, true).length).toBe(0);
    const lengths = times.map((t) => dripAfter(t, 1, true).length);
    expect(Math.max(...lengths)).toBeLessThanOrEqual(1);
    expect(Math.max(...lengths)).toBeGreaterThan(0.95);
  });

  it('lets a drop go now and then, which falls ever faster from where the drip ended', () => {
    const drops = times.flatMap((t) => dripAfter(t, 0.3, true).drop ?? []);
    expect(drops.length).toBeGreaterThan(30);
    expect(drops[0]).toBeCloseTo(0.3, 1);
    expect(drops.length).toBeLessThan(times.length / 4);
  });

  it('never jumps', () => {
    for (let i = 1; i < times.length; i++) {
      const [before, after] = [times[i - 1], times[i]].map((t) => dripAfter(t ?? 0, 0.3, true));
      expect(Math.abs((after?.length ?? 0) - (before?.length ?? 0))).toBeLessThan(0.03);
    }
  });

  it('only hangs there if it is not one to let go', () => {
    expect(times.every((t) => dripAfter(t, 0.3, false).drop === null)).toBe(true);
    expect(dripAfter(1000, 0.3, false).length).toBeCloseTo(0.3);
  });
});
