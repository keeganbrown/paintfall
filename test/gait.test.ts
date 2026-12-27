import { expect, it } from 'vitest';
import { eyeRise, type Gait, STANDING, stepGait } from '../src/core/player/gait.ts';
import { RUN_SPEED, WALK_SPEED } from '../src/core/player/tuning.ts';

const DT = 1 / 72;

/** The height of the eyes over time while moving at a steady speed. */
function rises(speed: number, seconds: number, from: Gait = STANDING): number[] {
  let gait = from;
  return Array.from({ length: Math.round(seconds / DT) }, () => {
    gait = stepGait(gait, speed, DT);
    return eyeRise(gait);
  });
}

const steps = (heights: number[]): number =>
  heights.filter((h, i) => i > 0 && h > (heights[i - 1] ?? 0) && h >= (heights[i + 1] ?? h)).length;

it('is still when the player is', () => {
  expect(Math.max(...rises(0, 2))).toBe(0);
});

it('rises and falls with each step, faster and higher at a run', () => {
  const walk = rises(WALK_SPEED, 4);
  const run = rises(RUN_SPEED, 4);
  expect(steps(walk)).toBeGreaterThan(6);
  expect(steps(run)).toBeGreaterThan(steps(walk));
  expect(Math.max(...run)).toBeGreaterThan(Math.max(...walk));
});

it('stays subtle and smooth', () => {
  const run = rises(RUN_SPEED, 4);
  expect(Math.max(...run)).toBeLessThan(0.06);
  for (let i = 1; i < run.length; i++) {
    expect(Math.abs((run[i] as number) - (run[i - 1] as number))).toBeLessThan(0.01);
  }
});

it('settles soon after stopping', () => {
  let gait = STANDING;
  for (let t = 0; t < 1.1; t += DT) gait = stepGait(gait, RUN_SPEED, DT);
  expect(rises(0, 1, gait).at(-1)).toBeLessThan(0.001);
});
