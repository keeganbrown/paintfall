import { expect, it } from 'vitest';
import { keepsRunning } from '../src/input/vrInput.ts';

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
