import { describe, expect, it } from 'vitest';
import { Trails } from '../../src/core/show/trails.ts';

const DT = 1 / 72;
/** One that flies along x at 10 m/s, until it is gone. */
const flown = (trails: Trails, from: number, to: number, isGone = false): void => {
  for (let time = from; time < to; time += DT) {
    trails.follow(isGone ? [] : [{ number: 7, at: { x: 10 * time, y: 1, z: 0 } }], time);
  }
};
const lengthOf = (trails: Trails): number => {
  const xs = Array.from({ length: trails.pointsPer }, (_, i) => trails.places[4 * i] as number);
  return Math.max(...xs) - Math.min(...xs);
};

describe('trails', () => {
  it('reach back from where something is, as far as it was a moment ago', () => {
    const trails = new Trails(3, 12, 0.5);
    flown(trails, 0, 2);
    expect(trails.count).toBe(1);
    expect(lengthOf(trails)).toBeGreaterThan(4);
    expect(lengthOf(trails)).toBeLessThan(5.6);
    expect(trails.places[0]).toBeCloseTo(20, 0);
  });

  it('thin out toward the end', () => {
    const trails = new Trails(3, 12, 0.5);
    flown(trails, 0, 2);
    const widths = Array.from({ length: 12 }, (_, i) => trails.places[4 * i + 3] as number);
    expect(widths[0]).toBeCloseTo(1);
    expect(widths.at(-1)).toBeLessThan(0.1);
    expect([...widths].sort((a, b) => b - a)).toEqual(widths);
  });

  it('draw in once it has gone, and then are gone too', () => {
    const trails = new Trails(3, 12, 0.5);
    flown(trails, 0, 2);
    const before = lengthOf(trails);
    flown(trails, 2, 2.25, true);
    expect(lengthOf(trails)).toBeLessThan(0.7 * before);
    flown(trails, 2.25, 2.6, true);
    expect(trails.count).toBe(0);
  });

  it('are never more than there is room for', () => {
    const trails = new Trails(3, 12, 0.5);
    const many = [1, 2, 3, 4, 5].map((number) => ({ number, at: { x: 0, y: number, z: 0 } }));
    trails.follow(many, 0);
    expect(trails.count).toBe(3);
    trails.clear();
    expect(trails.count).toBe(0);
  });
});
