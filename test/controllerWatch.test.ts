import { expect, it } from 'vitest';
import { ALL_WELL, type ControllerWatch, stepWatch } from '../src/core/controllerWatch.ts';

const FRAME = 1 / 72;
function watched(seconds: number, isMissing: boolean, from = ALL_WELL): ControllerWatch {
  let watch = from;
  for (let t = 0; t < seconds; t += FRAME) watch = stepWatch(watch, isMissing, FRAME);
  return watch;
}

it('says nothing while the controllers are there', () => {
  expect(watched(10, false)).toEqual(ALL_WELL);
});

it('gives controllers a couple of seconds to wake up before asking for them', () => {
  expect(watched(1.8, true).notice).toBe(0);
  expect(watched(1.8, true).isMissing).toBe(true);
  expect(watched(2.6, true).notice).toBe(1);
});

it('eases the words in and out, and starts over each time', () => {
  const asking = watched(3, true);
  const [first, second] = [watched(0.05, false, asking), watched(0.4, false, asking)];
  expect(first.notice).toBeGreaterThan(0);
  expect(first.notice).toBeLessThan(1);
  expect(first.isMissing).toBe(false);
  expect(second).toEqual(ALL_WELL);
  expect(watched(1, true, second).notice).toBe(0);
});

it('is not hurried by a long gap between frames, as when the headset has been off', () => {
  expect(stepWatch(ALL_WELL, true, 60).notice).toBe(0);
});
