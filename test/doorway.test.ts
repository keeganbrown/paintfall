import { expect, it } from 'vitest';
import { doorScale, visibilityBeyond, whiteBeyond } from '../src/core/doorway.ts';

const distances = Array.from({ length: 150 }, (_, i) => 1 + 2 * i);

it('is its true size to anyone who could reach it soon', () => {
  expect(doorScale(1)).toBe(1);
  expect(doorScale(50)).toBe(1);
});

it('is drawn larger from far away, but always looks bigger the nearer it is', () => {
  expect(doorScale(260)).toBeGreaterThan(1.8);
  const apparent = distances.map((d) => doorScale(d) / d);
  expect(apparent).toEqual([...apparent].sort((a, b) => b - a));
});

it('shows more of the white beyond the closer the player comes, but never a whole doorway of it', () => {
  const shares = distances.map(whiteBeyond);
  expect(shares).toEqual([...shares].sort((a, b) => b - a));
  expect(whiteBeyond(1)).toBeLessThan(0.5);
});

it('is solid ink from far away, where a gap in it would only make it harder to see', () => {
  expect(visibilityBeyond(5)).toBe(1);
  expect(visibilityBeyond(200)).toBe(0);
});
