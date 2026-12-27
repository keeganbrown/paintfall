import { expect, it, vi } from 'vitest';
import { type BuiltLevel, buildLevel, LevelsAhead } from '../src/levelsAhead.ts';

const SEED = 3;
/** What comes back from a worker is a copy. */
const elsewhere = () =>
  vi.fn(async (seed: number, number: number) => structuredClone(buildLevel(seed, number)));
const settled = () => new Promise((resolve) => setTimeout(resolve));

it('has the next level, and the first, built before they are needed', async () => {
  const build = elsewhere();
  const levels = new LevelsAhead(SEED, build);
  levels.take(2);
  expect(build.mock.calls).toEqual([
    [SEED, 1],
    [SEED, 3],
  ]);
  const [, next] = (await Promise.all(build.mock.results.map(({ value }) => value))) as [
    BuiltLevel,
    BuiltLevel,
  ];
  await settled();
  const level = levels.take(3);
  expect(level).toBe(next.level);
  expect(levels.meshOf(level)).toBe(next.mesh);
});

it('does not wait for a level that is not ready, and gives the same one either way', async () => {
  const hurried = new LevelsAhead(SEED, elsewhere());
  hurried.take(1);
  const patient = new LevelsAhead(SEED, elsewhere());
  patient.take(1);
  await settled();
  const [now, later] = [hurried.take(2), patient.take(2)];
  expect(now).toEqual(later);
  expect(hurried.meshOf(now)).toEqual(patient.meshOf(later));
});

it('does not ask again for a level that is still unused', async () => {
  const build = elsewhere();
  const levels = new LevelsAhead(SEED, build);
  levels.take(2);
  await settled();
  levels.take(3);
  expect(build.mock.calls.filter(([, number]) => number === 1)).toHaveLength(1);
});

it('asks for each level once, however quickly the player gets through them', () => {
  const build = elsewhere();
  const levels = new LevelsAhead(SEED, build);
  for (const number of [1, 1, 1, 2, 3]) levels.take(number);
  expect(build.mock.calls.map(([, number]) => number)).toEqual([1, 2, 3, 4]);
});

it('forgets levels that the player has gone past', async () => {
  const build = elsewhere();
  const levels = new LevelsAhead(SEED, build);
  levels.take(1);
  levels.take(2);
  await settled();
  const late = (await build.mock.results[1]?.value) as BuiltLevel;
  expect(late.level.number).toBe(2);
  expect(levels.take(2)).not.toBe(late.level);
});
