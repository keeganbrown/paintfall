import { expect, it } from 'vitest';
import { hasControllers, keepsRunning, VrInput } from '../src/input/vrInput.ts';

const forward = { x: 0, y: 1 };
const centred = { x: 0, y: 0 };

it('starts running when the stick is clicked, and keeps going once it is let up', () => {
  expect(keepsRunning(false, false, forward)).toBe(false);
  expect(keepsRunning(false, true, forward)).toBe(true);
  expect(keepsRunning(true, false, forward)).toBe(true);
});

it('stops running when the stick returns to the centre', () => {
  expect(keepsRunning(true, false, centred)).toBe(false);
  expect(keepsRunning(false, true, centred)).toBe(false);
});

it('tells how far the trigger is pulled, but only counts it as pulled past halfway', () => {
  const pose = {
    transform: { position: { x: 0, y: 0, z: 0 }, orientation: { x: 0, y: 0, z: 0, w: 1 } },
  };
  const read = (value: number) => {
    const source = { handedness: 'right', gamepad: { axes: [], buttons: [{ value }] } };
    const frame = {
      session: { inputSources: [source] },
      getViewerPose: () => pose,
      getPose: () => pose,
    };
    const input = new VrInput().read(frame as unknown as XRFrame, {} as XRReferenceSpace);
    return input.hands.right;
  };
  expect(read(0.3)).toMatchObject({ pull: 0.3, trigger: false });
  expect(read(0.8)).toMatchObject({ pull: 0.8, trigger: true });
});

it('tells controllers from bare hands, however those are described', () => {
  const session = (source: object) => ({
    inputSources: [{ gamepad: {}, profiles: [], ...source }] as unknown as XRInputSourceArray,
  });
  const touch = { profiles: ['meta-quest-touch-plus', 'generic-trigger-squeeze-thumbstick'] };
  expect(hasControllers(session(touch))).toBe(true);
  expect(hasControllers(session({ profiles: ['oculus-hand', 'generic-trigger'] }))).toBe(false);
  expect(hasControllers(session({ profiles: ['generic-hand-select'] }))).toBe(false);
  expect(hasControllers(session({ ...touch, hand: {} }))).toBe(false);
  expect(hasControllers({ inputSources: [] as unknown as XRInputSourceArray })).toBe(false);
});
