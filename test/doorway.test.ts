import { describe, expect, it } from 'vitest';
import {
  type DoorShape,
  depthWithin,
  detailWithin,
  doorFor,
  doorScale,
  heightOfOpening,
  numeralVisibility,
  outlineOf,
  whiteBeyond,
} from '../src/core/doorway.ts';

const distances = Array.from({ length: 150 }, (_, i) => 1 + 2 * i);
const doors: [number, DoorShape][] = Array.from({ length: 12 }, (_, i) => [i + 1, doorFor(i + 1)]);

describe('how the door looks from a distance', () => {
  it('is its true size to anyone who could reach it soon', () => {
    expect(doorScale(1)).toBe(1);
    expect(doorScale(50)).toBe(1);
  });

  it('is drawn larger from far away, but always looks bigger the nearer it is', () => {
    expect(doorScale(260)).toBeGreaterThan(1.8);
    const apparent = distances.map((d) => doorScale(d) / d);
    expect(apparent).toEqual([...apparent].sort((a, b) => b - a));
  });

  it('is mostly white opening from the start of a level, and mostly ink up close', () => {
    expect(whiteBeyond(100)).toBeGreaterThan(0.55);
    expect(whiteBeyond(260)).toBeGreaterThan(0.55);
    expect(whiteBeyond(4)).toBeLessThan(0.35);
  });

  it('always shows a larger opening the nearer the player is', () => {
    const apparent = distances.map((d) => (whiteBeyond(d) * doorScale(d)) / d);
    expect(apparent).toEqual([...apparent].sort((a, b) => b - a));
  });

  it('keeps the opening in the middle of the door from afar, and gives it depth up close', () => {
    expect(depthWithin(5)).toBe(1);
    expect(depthWithin(60)).toBe(0);
  });

  it('leaves out what is too fine to see from far away', () => {
    expect(detailWithin(8)).toBe(1);
    expect(detailWithin(30)).toBe(0);
    expect(numeralVisibility(5)).toBe(1);
    expect(numeralVisibility(60)).toBe(0);
  });
});

describe('the shape of the door', () => {
  it('differs from each level to the next, and is the same each time a level is played', () => {
    for (const [level, door] of doors) {
      expect(doorFor(level)).toEqual(door);
      expect(doorFor(level + 1)).not.toEqual(door);
    }
  });

  it.each(doors)(
    'of level %i is upright, even on both sides, and big enough to walk through',
    (_, door) => {
      const outline = outlineOf(door);
      const height = heightOfOpening(door);
      expect(door.halfWidth).toBeGreaterThan(0.55);
      expect(height).toBeGreaterThan(2.4);
      expect(height).toBeLessThan(3.6);
      expect(Math.max(...outline.map(({ y }) => y))).toBeCloseTo(height, 2);
      outline.forEach(({ x, y }, i) => {
        const opposite = outline[outline.length - 1 - i];
        expect(opposite?.x).toBeCloseTo(-x);
        expect(opposite?.y).toBeCloseTo(y);
      });
    },
  );

  it.each(doors)('of level %i has a head that starts where its sides end', (_, door) => {
    const { halfWidth, spring, arc } = door;
    expect(Math.hypot(halfWidth + arc.offset, spring - arc.y)).toBeCloseTo(arc.radius);
  });
});
