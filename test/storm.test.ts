import { describe, expect, it } from 'vitest';
import { landscapeOf, stormOf } from '../src/core/world/storm.ts';

const isFalling = (values: number[]): boolean =>
  values.every((value, i) => i === 0 || value < (values[i - 1] as number));

describe('the storm', () => {
  const levels = [1, 2, 3, 5, 8, 10, 15, 20, 25, 30, 50, 500];
  const storms = levels.map(stormOf);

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

  const lasts = (number: number): number => stormOf(number).interval * stormOf(number).pieces;

  it('lasts a couple of minutes for as long as levels are fair, and then runs out ever sooner', () => {
    for (const number of [1, 2, 3, 5, 8, 10, 15]) expect(lasts(number)).toBeGreaterThan(120);
    expect(isFalling([15, 20, 25, 30, 50].map(lasts))).toBe(true);
    expect(lasts(500)).toBeGreaterThan(50);
  });
});

describe('levels past the tenth', () => {
  /** The first level at which something is worse than it was at the tenth. */
  const beginningOf = (measure: (number: number) => number): number => {
    let number = 11;
    while (measure(number) <= measure(10)) number++;
    return number;
  };
  const volleys = (number: number): number => stormOf(number).volleyShare;
  const chasms = (number: number): number => landscapeOf(number).chasm;
  const leading = (number: number): number => stormOf(number).ledShare;
  const narrowness = (number: number): number => -landscapeOf(number).breadth;
  // Falls get a little faster with every level, so look for where that picks up.
  const haste = (number: number): number => {
    const quickening = (n: number): number => 1 - stormOf(n + 1).fallTime / stormOf(n).fallTime;
    return Math.max(0, quickening(number - 1) - quickening(number - 2) - 0.005);
  };
  const giants = (number: number): number => stormOf(number).hugeShare;

  it('get worse in one new way after another', () => {
    const troubles = [volleys, chasms, leading, narrowness, haste, giants];
    expect(troubles.map(beginningOf)).toEqual([11, 13, 15, 17, 19, 21]);
  });

  it.each([
    ['volleys', volleys],
    ['chasms', chasms],
    ['leading', leading],
    ['narrowness', narrowness],
    ['giants', giants],
  ])('never let up: %s', (_, measure) => {
    const values = [20, 22, 25, 30, 40, 100].map((number) => -measure(number));
    // Some have only just begun by then.
    expect(isFalling(values.slice(1))).toBe(true);
  });

  it('bring none of that to the levels before', () => {
    for (let number = 1; number <= 10; number++) {
      expect(stormOf(number)).toMatchObject({ volleyShare: 0, ledShare: 0, hugeShare: 0.08 });
      expect(landscapeOf(number).breadth).toBe(1);
    }
  });
});
