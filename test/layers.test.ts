import { describe, expect, it } from 'vitest';
import { coversLayer, isOn, onFalling, onStanding } from '../src/core/paint/layers.ts';

const GROUND = 0;
const PIECES = [0, 1, 2, 3, 4, 5];

describe('paint on something standing', () => {
  it('is on all that stood there at the time', () => {
    expect(isOn(onStanding(2), GROUND)).toBe(true);
    expect(isOn(onStanding(2), 1)).toBe(true);
    expect(isOn(onStanding(2), 2)).toBe(true);
  });

  it('is never on what was still in the air, or came later', () => {
    expect(isOn(onStanding(2), 3)).toBe(false);
    expect(isOn(onStanding(0), 1)).toBe(false);
  });
});

it('is on a falling piece alone, if that is what it hit', () => {
  expect(PIECES.filter((piece) => isOn(onFalling(3), piece))).toEqual([3]);
});

it('covers other paint only if it is everywhere that is', () => {
  const layers = [0, 1, 2, 3, -1, -2, -3];
  for (const over of layers) {
    for (const under of layers) {
      const isEverywhere = PIECES.every((piece) => !isOn(under, piece) || isOn(over, piece));
      expect(coversLayer(over, under)).toBe(isEverywhere);
    }
  }
});
