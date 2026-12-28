import { expect, it } from 'vitest';
import { distanceBetween, dot, sub, vec3, ZERO } from '../../src/core/math.ts';
import { weave } from '../../src/core/show/weave.ts';

const velocity = vec3(6, -5, 3);
const drawn = (at: ReturnType<typeof vec3>, redness: number, time: number) => {
  const out = { x: 0, y: 0, z: 0 };
  weave({ number: 3, at, velocity }, redness, ZERO, time, out);
  return out;
};

it('circles about its path when far off, once it is red', () => {
  const far = vec3(20, 20, 0);
  for (const time of [0, 0.3, 1.7]) {
    const offset = sub(drawn(far, 1, time), far);
    expect(distanceBetween(offset, ZERO)).toBeCloseTo(0.5);
    expect(dot(offset, velocity)).toBeCloseTo(0);
    expect(distanceBetween(drawn(far, 0, time), far)).toBeCloseTo(0);
  }
  expect(distanceBetween(drawn(far, 1, 0), drawn(far, 1, 0.4))).toBeGreaterThan(0.4);
});

it('is seen where it is when it is close', () => {
  const near = vec3(3, 3, 0);
  expect(distanceBetween(drawn(near, 1, 2), near)).toBeCloseTo(0);
});
