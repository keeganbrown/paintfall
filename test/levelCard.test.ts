import { expect, it } from 'vitest';
import { cardOpacity, levelCard } from '../src/core/levelCard.ts';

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
});

it('waits for the ink to lift, then shows for a few seconds and gets out of the way', () => {
  expect(cardOpacity(0.5)).toBe(0);
  expect(cardOpacity(2)).toBe(1);
  expect(cardOpacity(20)).toBe(0);
});
