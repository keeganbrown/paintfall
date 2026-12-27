import { describe, expect, it } from 'vitest';
import {
  type DoorShape,
  doorFor,
  doorScale,
  heightOfOpening,
  numeralVisibility,
  outlineOf,
  visibilityBeyond,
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

  it('shows more of the white beyond the closer the player comes, but never a whole doorway', () => {
    const shares = distances.map(whiteBeyond);
    expect(shares).toEqual([...shares].sort((a, b) => b - a));
    expect(whiteBeyond(1)).toBeLessThan(0.5);
  });

  it('is solid ink from far away, where a gap in it would only make it harder to see', () => {
    expect(visibilityBeyond(5)).toBe(1);
    expect(visibilityBeyond(200)).toBe(0);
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
