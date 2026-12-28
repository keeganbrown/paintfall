import { describe, expect, it } from 'vitest';
import { fromYawPitch, IDENTITY, vec3, ZERO } from '../../src/core/math.ts';
import { findUnseen, type Onlooker } from '../../src/core/show/edgeHint.ts';

const looking: Onlooker = { eyes: ZERO, facing: IDENTITY, halfWidth: 1, halfHeight: 0.8 };
/** One that comes straight at the eyes at 10 m/s. */
const coming = (x: number, y: number, z: number, isComing = true) => {
  const far = Math.hypot(x, y, z);
  const velocity = vec3((-10 * x) / far, (-10 * y) / far, (-10 * z) / far);
  return { at: vec3(x, y, z), velocity, isComing };
};

describe('a hint at the edge of the view', () => {
  it('is not given of anything that can be seen', () => {
    expect(findUnseen([coming(0, 0, -9), coming(5, 2, -9)], looking)).toBeNull();
  });

  it('points to the side that something is coming from', () => {
    expect(findUnseen([coming(9, 0, 1)], looking)?.angle).toBeCloseTo(0);
    expect(findUnseen([coming(-9, 0, 1)], looking)?.angle).toBeCloseTo(Math.PI);
    expect(findUnseen([coming(0, 9, 0.1)], looking)?.angle).toBeCloseTo(Math.PI / 2);
    const turned = { ...looking, facing: fromYawPitch(Math.PI, 0) };
    expect(findUnseen([coming(9, 0, 1)], turned)?.angle).toBeCloseTo(Math.PI);
  });

  it('is about whichever will be there first, and grows as it nears', () => {
    const hint = findUnseen([coming(-12, 0, 0), coming(6, 0, 0)], looking);
    expect(hint?.angle).toBeCloseTo(0);
    const later = findUnseen([coming(-12, 0, 0)], looking);
    expect(hint?.urgency).toBeGreaterThan(later?.urgency ?? 1);
    expect(hint?.urgency).toBeLessThanOrEqual(1);
  });

  it('leaves out what is far off, behind something, or going away', () => {
    expect(findUnseen([coming(40, 0, 0)], looking)).toBeNull();
    expect(findUnseen([coming(6, 0, 0, false)], looking)).toBeNull();
    const leaving = { ...coming(6, 0, 0), velocity: vec3(10, 0, 0) };
    expect(findUnseen([leaving], looking)).toBeNull();
  });
});
