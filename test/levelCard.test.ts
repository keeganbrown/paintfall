import { expect, it } from 'vitest';
import { cardOpacity, levelCard } from '../src/core/levelCard.ts';

const start = { cleared: 0, metres: 0, furthest: 1, death: null };

it('points a new player at the door', () => {
  expect(levelCard(1, 96.4, start)).toEqual({
    title: 'Level 1',
    lines: ['The way out is 96 m away'],
  });
});

it('says how far the player has come', () => {
  const journey = { ...start, cleared: 2, metres: 214.2, furthest: 3 };
  expect(levelCard(3, 150, journey)).toEqual({
    title: 'Level 3',
    lines: ['2 doors and 214 m behind you', 'The way out is 150 m away'],
  });
  expect(levelCard(2, 150, { ...journey, cleared: 1 }).lines[0]).toBe(
    '1 door and 214 m behind you',
  );
});

it('says where a fallen player got to', () => {
  expect(levelCard(1, 96, { ...start, furthest: 5, death: { level: 4, cause: 'fell' } })).toEqual({
    title: 'You fell on level 4',
    lines: ['Back to level 1', 'Furthest so far: level 5'],
  });
});

it('says when it was a falling piece that did it', () => {
  const crushed = { ...start, furthest: 2, death: { level: 2, cause: 'crushed' } } as const;
  expect(levelCard(1, 96, crushed).title).toBe('You were crushed on level 2');
});

it('shows for a few seconds and then gets out of the way', () => {
  expect(cardOpacity(0)).toBe(0);
  expect(cardOpacity(2)).toBe(1);
  expect(cardOpacity(20)).toBe(0);
});
