import { expect, it } from 'vitest';
import { layOutWord } from '../src/title/wordmark.ts';

it('fills the width it is given, on one line where there is room and on two where there is not', () => {
  const wide = layOutWord(1160);
  const narrow = layOutWord(340);
  expect(wide.letters.map(({ y }) => y)).toEqual(Array(7).fill(0));
  expect(new Set(narrow.letters.map(({ y }) => y)).size).toBe(2);
  for (const { letters, capHeight, width } of [wide, narrow]) {
    const right = Math.max(...letters.map((letter) => letter.x + letter.width));
    expect(right * capHeight).toBeCloseTo(width, 5);
  }
  expect(narrow.capHeight).toBeGreaterThan(60);
});

it('leaves a gap for the door where the I would be, between the H and the first T', () => {
  const { letters, door } = layOutWord(1160);
  const [h, t] = [letters[1], letters[2]];
  expect(h && h.x + h.width).toBeLessThan(door.x);
  expect(t?.x).toBeGreaterThan(door.x + door.width);
});
