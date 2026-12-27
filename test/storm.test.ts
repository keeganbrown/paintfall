import { describe, expect, it } from 'vitest';
import { stormOf } from '../src/core/world/storm.ts';

describe('the storm', () => {
  const levels = [1, 2, 3, 5, 8, 10, 15, 50, 500];
  const storms = levels.map(stormOf);
  const isFalling = (values: number[]): boolean =>
    values.every((value, i) => i === 0 || value < (values[i - 1] as number));

  it('gets worse in every way with each level, and never levels off', () => {
    expect(isFalling(storms.map(({ fallTime }) => fallTime))).toBe(true);
    expect(isFalling(storms.map(({ interval }) => interval))).toBe(true);
    expect(isFalling(storms.map(({ aimRadius }) => aimRadius))).toBe(true);
    expect(isFalling(storms.map(({ aimedShare }) => -aimedShare))).toBe(true);
  });

  it('starts gently, and is fierce by level 10', () => {
    const [first, tenth] = [stormOf(1), stormOf(10)];
    expect(first.fallTime).toBeGreaterThanOrEqual(5);
    expect(tenth.fallTime).toBeLessThan(first.fallTime / 2);
    expect(tenth.interval).toBeLessThan(first.interval / 5);
  });

  it('has enough pieces to last a couple of minutes at any level', () => {
    for (const { interval, pieces } of storms) expect(interval * pieces).toBeGreaterThan(120);
  });
});
