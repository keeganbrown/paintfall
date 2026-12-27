import { describe, expect, it } from 'vitest';
import {
  AT_REST,
  ease,
  kick,
  type Spring,
  type Springiness,
  softLimit,
  stepSpring,
} from '../../src/core/show/spring.ts';

const SETTLING: Springiness = { rate: 14, damping: 1 };
const WOBBLY: Springiness = { rate: 30, damping: 0.25 };

function follow(from: Spring, target: number, by: Springiness, seconds: number, dt: number) {
  const values: number[] = [];
  let spring = from;
  for (let t = 0; t < seconds; t += dt) {
    spring = stepSpring(spring, target, by, dt);
    values.push(spring.value);
  }
  return values;
}

describe.each([
  ['settling', SETTLING],
  ['wobbly', WOBBLY],
])('a %s spring', (_, springiness) => {
  it('ends up at its target', () => {
    expect(follow(AT_REST, 2, springiness, 3, 1 / 72).at(-1)).toBeCloseTo(2, 3);
  });

  it('moves the same way whatever the frame rate', () => {
    const start = { value: 1, speed: -3 };
    const coarse = stepSpring(start, 0.4, springiness, 0.1);
    let fine: Spring = start;
    for (let i = 0; i < 100; i++) fine = stepSpring(fine, 0.4, springiness, 0.001);
    expect(coarse.value).toBeCloseTo(fine.value, 8);
    expect(coarse.speed).toBeCloseTo(fine.speed, 6);
  });

  it('travels as far as it was kicked, then comes back', () => {
    const path = follow(kick(AT_REST, 0.05, springiness), 0, springiness, 4, 1 / 1000);
    expect(Math.max(...path)).toBeCloseTo(0.05, 4);
    expect(path.at(-1)).toBeCloseTo(0, 5);
  });
});

it('only overshoots if it is wobbly', () => {
  expect(Math.max(...follow(AT_REST, 1, SETTLING, 3, 1 / 72))).toBeLessThanOrEqual(1);
  expect(Math.max(...follow(AT_REST, 1, WOBBLY, 3, 1 / 72))).toBeGreaterThan(1.2);
});

it('eases at the same pace whatever the frame rate', () => {
  expect(ease(ease(0, 1, 5, 0.05), 1, 5, 0.05)).toBeCloseTo(ease(0, 1, 5, 0.1), 10);
});

it('limits softly', () => {
  expect(softLimit(0.01, 0.2)).toBeCloseTo(0.01, 4);
  expect(softLimit(50, 0.2)).toBeLessThanOrEqual(0.2);
  expect(softLimit(-50, 0.2)).toBeGreaterThanOrEqual(-0.2);
});
