import { describe, expect, it } from 'vitest';
import {
  apertureOf,
  type Motion,
  type Narrowing,
  OPEN,
  parseComfort,
  stepNarrowing,
} from '../src/core/comfort.ts';

const FRAME = 1 / 72;
const still: Motion = { speed: 0, isClimbing: false, turned: 0 };
const moving = (speed: number): Motion => ({ ...still, speed });

function movedFor(seconds: number, motion: Motion, from: Narrowing = OPEN): Narrowing {
  let narrowing = from;
  for (let t = 0; t < seconds; t += FRAME) narrowing = stepNarrowing(narrowing, motion, FRAME);
  return narrowing;
}

describe('narrowing the view while the player moves', () => {
  it('leaves the view alone while the player stands still', () => {
    expect(movedFor(5, still)).toEqual(OPEN);
  });

  it('closes further the faster the player goes', () => {
    const [walk = 0, run = 0, glide = 0] = [3.5, 6.5, 13].map((v) => movedFor(2, moving(v)).closed);
    expect(walk).toBeGreaterThan(0.3);
    expect(run).toBeGreaterThan(walk + 0.1);
    expect(glide).toBeGreaterThan(run + 0.1);
    expect(movedFor(2, moving(35)).closed).toBeLessThanOrEqual(1);
  });

  it('closes within about a tenth of a second, and opens more slowly', () => {
    const full = movedFor(2, moving(6.5)).closed;
    expect(movedFor(0.13, moving(6.5)).closed).toBeGreaterThan(0.85 * full);
    const stopping = movedFor(2, moving(6.5));
    expect(movedFor(0.12, still, stopping).closed).toBeGreaterThan(0.35 * full);
    expect(movedFor(0.5, still, stopping).closed).toBeLessThan(0.05 * full);
  });

  it('opens all the way, so that nothing need be drawn', () => {
    expect(movedFor(3, still, movedFor(1, moving(13))).closed).toBe(0);
  });

  it('is much lighter while climbing, as the player is the one moving the world', () => {
    const pull = moving(2);
    expect(movedFor(1, { ...pull, isClimbing: true }).closed).toBeLessThan(
      0.5 * movedFor(1, pull).closed,
    );
  });

  it('blinks for a snap turn, and then opens again', () => {
    const turned = stepNarrowing(OPEN, { ...still, turned: Math.PI / 6 }, FRAME);
    expect(movedFor(0.1, still, turned).closed).toBeGreaterThan(0.4);
    expect(movedFor(0.8, still, turned).closed).toBeLessThan(0.05);
  });

  it('does not care how the frames fall', () => {
    const once = stepNarrowing(OPEN, moving(6.5), 0.05).closed;
    let often = OPEN;
    for (let i = 0; i < 5; i++) often = stepNarrowing(often, moving(6.5), 0.01);
    expect(often.closed).toBeCloseTo(once, 5);
  });
});

describe('the opening that is left', () => {
  const clear = { danger: 0, veiled: 0 };

  it('is all there is to see when the setting is off, or the player is still', () => {
    expect(apertureOf('off', { ...clear, closed: 1 })).toBeNull();
    expect(apertureOf('strong', { ...clear, closed: 0 })).toBeNull();
  });

  it('is smaller when strong than when light, but never less than the middle of the view', () => {
    const [light = 0, strong = 0] = (['light', 'strong'] as const).map((comfort) =>
      apertureOf(comfort, { ...clear, closed: 1 }),
    ) as number[];
    expect(strong).toBeLessThan(light);
    expect(strong).toBeGreaterThan(20);
  });

  it('gives way to a warning, and to the ink between levels', () => {
    const usual = apertureOf('strong', { ...clear, closed: 1 }) ?? 0;
    expect(apertureOf('strong', { danger: 1, veiled: 0, closed: 1 })).toBeGreaterThan(usual + 8);
    expect(apertureOf('strong', { danger: 0, veiled: 1, closed: 1 })).toBeNull();
  });
});

it('understands only the settings there are', () => {
  expect(parseComfort('strong')).toBe('strong');
  expect(parseComfort('dizzy')).toBe('off');
  expect(parseComfort(null)).toBe('off');
});
