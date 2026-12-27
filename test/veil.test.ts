import { describe, expect, it } from 'vitest';
import type { Journey } from '../src/core/levelCard.ts';
import { UP, vec3 } from '../src/core/math.ts';
import { RESCUE } from '../src/core/player/rescue.ts';
import { CLEAR, type Moment, veilOver } from '../src/core/veil.ts';

const started: Journey = { cleared: 0, metres: 0, furthest: 1, death: null };
const cleared: Journey = { ...started, cleared: 1, furthest: 2 };
const crushed: Journey = { ...started, death: { level: 2, cause: 'crushed' } };
const fallen: Journey = { ...started, death: { level: 2, cause: 'fell' } };

const DOOR = vec3(0, 10, -90);
const START = vec3(0, 1.6, 0);
/** With the player's eyes this many metres in front of the door. */
const facingDoor = (metres: number): Partial<Moment> => ({ head: vec3(0, 11.2, -90 + metres) });
const at = (journey: Journey, levelTime: number, change: Partial<Moment> = {}) =>
  veilOver({ journey, levelTime, falling: 0, exit: DOOR, head: START, ...change });

const FRAME = 1 / 72;
const closedOverTime = (journey: Journey): number[] =>
  Array.from({ length: 200 }, (_, i) => at(journey, i * FRAME).closed);

describe('the veil of ink', () => {
  it('leaves an ordinary moment alone', () => {
    expect(at(started, 30)).toEqual(CLEAR);
    expect(at(cleared, 30)).toEqual(CLEAR);
  });

  it('closes in around the door as the player walks into it', () => {
    const steps = [4, 2.5, 2, 1.5].map((metres) => at(started, 30, facingDoor(metres)).closed);
    expect(steps[0]).toBe(0);
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(at(started, 30, facingDoor(1.4)).closed).toBeGreaterThan(0.8);
    expect(at(started, 30, facingDoor(2)).light.z).toBeCloseTo(-1);
  });

  it.each([
    ['the title page', started],
    ['a door', cleared],
    ['a fall', fallen],
    ['being crushed', crushed],
  ])('is whole after %s, and lifts without a jump toward the new door', (_, journey) => {
    const closed = closedOverTime(journey);
    expect(closed[0]).toBe(1);
    expect(closed.at(-1)).toBe(0);
    for (let i = 1; i < closed.length; i++) {
      const change = (closed[i - 1] ?? 0) - (closed[i] ?? 0);
      expect(change).toBeGreaterThanOrEqual(0);
      expect(change).toBeLessThan(0.05);
    }
    expect(at(journey, 0.5).light.z).toBeLessThan(-0.9);
  });

  /** Seconds during which nothing but ink can be seen, if the first light shows at this much. */
  const FIRST_LIGHT = 0.9;
  const darkFor = (journey: Journey): number =>
    Array.from({ length: 200 }, (_, i) => at(journey, i * FRAME)).filter(
      ({ closed, slit }) => closed > FIRST_LIGHT && slit < 0.02,
    ).length * FRAME;

  it('is dark only briefly, as the player is already in control of what comes next', () => {
    expect(darkFor(cleared)).toBeLessThan(0.35);
    expect(darkFor(fallen)).toBeLessThan(0.4);
    expect(darkFor(crushed)).toBeGreaterThan(0.3);
    expect(darkFor(crushed)).toBeLessThan(0.5);
  });

  it('rises from below as the player falls, leaving the light overhead until last', () => {
    const early = at(started, 30, { falling: 0.3 });
    expect(early.closed).toBeGreaterThan(0);
    expect(early.closed).toBeLessThan(at(started, 30, { falling: 0.8 }).closed);
    expect(at(started, 30, { falling: 1 })).toEqual({ closed: 1, light: UP, slit: 0 });
  });

  it('squeezes the light out over several frames when the player is crushed, and only then', () => {
    const slits = Array.from({ length: 6 }, (_, i) => at(crushed, i * FRAME).slit);
    expect(slits[0]).toBe(1);
    expect(slits).toEqual([...slits].sort((a, b) => b - a));
    expect(slits[5]).toBeGreaterThan(0);
    expect(at(crushed, 0.12).slit).toBe(0);
    expect(at(fallen, 0).slit).toBe(0);
    expect(at(cleared, 0).slit).toBe(0);
  });
});

describe('while a trapped player is moved', () => {
  const closedAt = (rescueTime: number): number => at(started, 30, { rescueTime }).closed;
  const frames = Array.from({ length: 90 }, (_, i) => closedAt(i * FRAME));

  it('closes quickly but not at once, is whole when they are moved, and opens again', () => {
    expect(frames[0]).toBeLessThan(0.01);
    expect(closedAt(RESCUE.closing - FRAME)).toBe(1);
    expect(closedAt(RESCUE.closing + FRAME)).toBe(1);
    expect(frames.at(-1)).toBe(0);
    for (let i = 1; i < frames.length; i++) {
      expect(Math.abs((frames[i] ?? 0) - (frames[i - 1] ?? 0))).toBeLessThan(0.08);
    }
  });
});

it('darkens as the head goes into something it does not fit through', () => {
  const closed = [0.2, 0.08, 0.03, -0.1].map((squeeze) => at(started, 30, { squeeze }).closed);
  expect(closed).toEqual([...closed].sort((a, b) => a - b));
  expect(closed[0]).toBe(0);
  expect(closed.at(-1)).toBeGreaterThan(0.9);
});
