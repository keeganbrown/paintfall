import { expect, it } from 'vitest';
import { layOutWord } from '../src/title/wordmark.ts';

it('fills the width it is given, on one line where there is room and on two where there is not', () => {
  const wide = layOutWord(1160);
  const narrow = layOutWord(340);
  expect(wide.letters.map(({ y }) => y)).toEqual(Array(8).fill(0));
  expect(new Set(narrow.letters.map(({ y }) => y)).size).toBe(2);
  for (const { letters, capHeight, width } of [wide, narrow]) {
    const right = Math.max(...letters.map((letter) => letter.x + letter.width));
    expect(right * capHeight).toBeCloseTo(width, 5);
  }
  expect(narrow.capHeight).toBeGreaterThan(60);
});

it('leaves a gap for the door where the I would be, between the A and the N', () => {
  const { letters, door } = layOutWord(1160);
  const [a, n] = [letters[1], letters[2]];
  expect(a && a.x + a.width).toBeLessThan(door.x);
  expect(n?.x).toBeGreaterThan(door.x + door.width);
});

it('drips from the foot of a letter in the last line, however the word is broken', () => {
  for (const width of [1160, 340]) {
    const { drips, letters, lines } = layOutWord(width);
    expect(drips.length).toBeGreaterThan(1);
    for (const { x, y } of drips) {
      expect(y).toBeCloseTo((lines - 1) * 1.2 + 1);
      expect(letters.some((letter) => x > letter.x && x < letter.x + letter.width)).toBe(true);
    }
  }
});
