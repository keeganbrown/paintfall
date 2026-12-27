import { expect, it } from 'vitest';
import { breakLine, cardOpacity, levelCard } from '../src/core/levelCard.ts';

const start = { cleared: 0, metres: 0, furthest: 1, death: null };

it('points a new player at the door', () => {
  expect(levelCard(1, 96.4, start)).toEqual({
    title: 'Level 1',
    lines: ['The door is 96 m away.'],
  });
});

it('says how far the player has come', () => {
  const journey = { ...start, cleared: 2, metres: 214.2, furthest: 3 };
  expect(levelCard(3, 150, journey)).toEqual({
    title: 'Level 3',
    lines: ['The door is 150 m away.', '2 doors and 214 m behind you.'],
  });
  expect(levelCard(2, 150, { ...journey, cleared: 1 }).lines[1]).toBe(
    '1 door and 214 m behind you.',
  );
});

it('says how the last run ended, and what it was worth', () => {
  const fallen = { ...start, furthest: 5, death: { level: 4, cause: 'fell' } } as const;
  expect(levelCard(1, 96, fallen)).toEqual({
    title: 'You fell',
    lines: ['Level 4. Your furthest is 5.', 'Back to level 1.'],
  });
  const crushed = { ...start, furthest: 2, death: { level: 2, cause: 'crushed' } } as const;
  expect(levelCard(1, 96, crushed)).toEqual({
    title: 'You were crushed',
    lines: ['Level 2, your furthest.', 'Back to level 1.'],
  });
  const swarmed = { ...crushed, death: { level: 2, cause: 'swarmed' } } as const;
  expect(levelCard(1, 96, swarmed).title).toBe('You were swarmed');
});

it('gives a new player a hint, in place of what they have no use for yet', () => {
  const hint = 'Paint the ground before you trust it.';
  expect(levelCard(1, 96, start, hint).lines).toEqual(['The door is 96 m away.', hint]);
  const fallen = { ...start, death: { level: 1, cause: 'fell' } } as const;
  expect(levelCard(1, 96, fallen, hint)).toEqual({
    title: 'You fell',
    lines: [hint, 'Back to level 1.'],
  });
});

const reading = { levelTime: 3, dismissedAt: null, veiled: 0 };

it('waits for the ink to lift, then shows for a few seconds and gets out of the way', () => {
  expect(cardOpacity({ ...reading, levelTime: 0.5 })).toBe(0);
  expect(cardOpacity(reading)).toBe(1);
  expect(cardOpacity({ ...reading, levelTime: 20 })).toBe(0);
});

it('is never printed over ink', () => {
  expect(cardOpacity({ ...reading, veiled: 0.1 })).toBeLessThan(1);
  expect(cardOpacity({ ...reading, veiled: 0.4 })).toBe(0);
});

it('leaves soon after the player sets to work, but not before it can be read, nor all at once', () => {
  expect(cardOpacity({ ...reading, dismissedAt: 2.9 })).toBeGreaterThan(0.8);
  expect(cardOpacity({ ...reading, levelTime: 4, dismissedAt: 3 })).toBe(0);
  expect(cardOpacity({ ...reading, levelTime: 2, dismissedAt: 0.1 })).toBe(1);
  expect(cardOpacity({ ...reading, levelTime: 3.5, dismissedAt: 0.1 })).toBe(0);
});

it('breaks a line that does not fit into two of much the same length, between sentences if it can', () => {
  const fits = (text: string): boolean => text.length <= 24;
  expect(breakLine('Back to level 1.', fits)).toEqual(['Back to level 1.']);
  expect(breakLine('Paint the ground before you trust it.', fits)).toEqual([
    'Paint the ground',
    'before you trust it.',
  ]);
  expect(breakLine('A red shadow is yours. Step out of it.', fits)).toEqual([
    'A red shadow is yours.',
    'Step out of it.',
  ]);
  expect(breakLine('Indivisiblyandwithoutanyspaces', fits)).toHaveLength(1);
});
