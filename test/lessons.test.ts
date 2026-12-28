import { expect, it } from 'vitest';
import { hintFor, type Lessons, learnFrom, NOTHING_LEARNT } from '../src/core/lessons.ts';

const fell = { type: 'died', level: 1, cause: 'fell' } as const;
const crushed = { type: 'died', level: 1, cause: 'crushed' } as const;
const swarmed = { type: 'died', level: 1, cause: 'swarmed' } as const;
const cleared = { type: 'levelCleared', level: 1 } as const;
const after = (...events: Parameters<typeof learnFrom>[1][]): Lessons =>
  events.reduce(learnFrom, NOTHING_LEARNT);

it('starts by telling the player to paint the ground', () => {
  expect(hintFor(NOTHING_LEARNT)).toMatch(/paint/i);
});

it('says what would have helped with the last death', () => {
  expect(hintFor(after(fell))).toMatch(/paint/i);
  expect(hintFor(after(fell, fell))).toMatch(/glide/i);
  expect(hintFor(after(crushed))).toMatch(/red/i);
  expect(hintFor(after(fell, crushed))).toMatch(/red/i);
  expect(hintFor(after(crushed, swarmed))).toMatch(/dodge/i);
});

it('never says the same thing twice running', () => {
  expect(hintFor(after(fell))).not.toBe(hintFor(NOTHING_LEARNT));
});

it('says nothing more once the player has been through a door, even if they die later', () => {
  expect(hintFor(after(fell, cleared))).toBeNull();
  expect(hintFor(after(cleared, fell, fell))).toBeNull();
});

it('is short enough to fit on the card', () => {
  for (const lessons of [
    ...[NOTHING_LEARNT, after(fell), after(fell, fell)],
    ...[after(crushed), after(swarmed)],
  ]) {
    expect(hintFor(lessons)?.length).toBeLessThan(42);
  }
});
