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

it('counts controllers as something to play with, but not bare hands', () => {
  const sessionWith = (...inputSources: object[]) => ({ inputSources }) as unknown as XRSession;
  const controller = { gamepad: {} };
  // Meta's browser gives hands a gamepad too, for the pinch.
  const hand = { gamepad: {}, hand: {} };
  expect(hasControllers(sessionWith())).toBe(false);
  expect(hasControllers(sessionWith(hand, hand))).toBe(false);
  expect(hasControllers(sessionWith(hand, controller))).toBe(true);
});
