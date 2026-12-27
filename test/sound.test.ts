import { describe, expect, it } from 'vitest';
import { windAt } from '../src/audio/air.ts';
import { createEcho, ECHO_SECONDS } from '../src/audio/echo.ts';
import { soundsOf } from '../src/audio/foley.ts';
import { DART_SECONDS } from '../src/audio/recipes.ts';
import { evenVolume, keyOf } from '../src/audio/scale.ts';
import { GLIDE_SPEED, TERMINAL_SPEED } from '../src/core/player/tuning.ts';
import { createRng } from '../src/core/rng.ts';

const levels = Array.from({ length: 60 }, (_, i) => i + 1);

describe('the note of a level', () => {
  it('rises with each level at first, and never falls or grows shrill', () => {
    for (const level of levels.slice(1)) {
      expect(keyOf(level)).toBeGreaterThanOrEqual(keyOf(level - 1));
    }
    expect(keyOf(5)).toBeGreaterThan(keyOf(1));
    expect(keyOf(60)).toBeLessThan(700);
  });

  it('is played more softly the higher it is', () => {
    expect(evenVolume(keyOf(1))).toBe(1);
    expect(evenVolume(keyOf(9))).toBeLessThan(0.6);
  });
});

describe('the wind', () => {
  it('is silent at rest and during a hop, and swells and brightens with speed', () => {
    expect(windAt(0).strength).toBe(0);
    expect(windAt(2.5).strength).toBe(0);
    const [gliding, falling] = [windAt(GLIDE_SPEED), windAt(TERMINAL_SPEED)];
    expect(gliding.strength).toBeGreaterThan(0.2);
    expect(falling.strength).toBe(1);
    expect(falling.pitch).toBeGreaterThan(gliding.pitch);
  });
});

describe('the echo of the hall', () => {
  const RATE = 8000;
  const echo = createEcho(RATE, createRng(1).next);
  const loudness = (from: number, to: number): number => {
    const part = echo.subarray(from * RATE, to * RATE);
    return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
  };

  it('comes back after a moment, then dies away to nothing', () => {
    expect(loudness(0, 0.02)).toBe(0);
    expect(loudness(0.1, 0.3)).toBeGreaterThan(5 * loudness(0.8, 1));
    expect(loudness(ECHO_SECONDS - 0.1, ECHO_SECONDS)).toBeLessThan(0.005 * loudness(0.1, 0.3));
  });

  it('darkens as it fades', () => {
    /** How fast it wiggles for its size, which is how high-pitched it is. */
    const pitch = (from: number, to: number): number => {
      const part = echo.subarray(from * RATE, to * RATE);
      const changes = part.map((v, i) => v - (part[i - 1] ?? v));
      return Math.sqrt(changes.reduce((sum, v) => sum + v * v, 0)) / loudness(from, to);
    };
    expect(pitch(1, 1.2)).toBeLessThan(0.75 * pitch(0.1, 0.3));
  });
});

describe('what the player hears of what they do', () => {
  const soundOf = (event: Parameters<typeof soundsOf>[0]) => {
    const [sound] = soundsOf(event);
    if (!sound) throw new Error(`Nothing is heard of ${event.type}`);
    return { volume: 1, pitch: 1, ...sound };
  };

  it('treads harder and deeper at a run', () => {
    const [walk, run] = [0.5, 1].map((vigour) =>
      soundOf({ type: 'footfall', foot: 'left', vigour }),
    );
    expect(run?.volume).toBeGreaterThan(walk?.volume ?? 9);
    expect(run?.pitch).toBeLessThan(walk?.pitch ?? 0);
  });

  it('gives each foot and hand its own side', () => {
    const left = soundOf({ type: 'footfall', foot: 'left', vigour: 1 });
    const right = soundOf({ type: 'footfall', foot: 'right', vigour: 1 });
    expect(left.pitch).not.toBe(right.pitch);
    expect(left.place).not.toEqual(right.place);
  });

  it('lands louder and deeper the faster the fall, up to a point', () => {
    const [soft, hard, harder] = [2, 16, 35].map((speed) => soundOf({ type: 'landed', speed }));
    expect(hard?.volume).toBeGreaterThan(3 * (soft?.volume ?? 9));
    expect(hard?.pitch).toBeLessThan(soft?.pitch ?? 0);
    expect(harder).toEqual(hard);
  });

  it('splats deeper the bigger the splat, and at the spot', () => {
    const position = { x: 1, y: 2, z: 3 };
    const splat = (radius: number) =>
      soundOf({ type: 'splatted', position, normal: position, radius, hue: 0 });
    expect(splat(0.8).pitch).toBeLessThan(splat(0.5).pitch);
    expect(splat(0.8).place).toMatchObject({ at: position });
  });

  it('times the whistle of a dart to end as it lands, there', () => {
    const at = { x: 4, y: 0, z: 0 };
    const dart = { number: 1, from: at, at, normal: at, loosedAt: 0, flightTime: 2 };
    const whistle = soundOf({ type: 'dartLoosed', dart });
    expect(whistle.place).toMatchObject({ at });
    expect((whistle.after ?? 0) + DART_SECONDS).toBeCloseTo(2);
  });

  it('warns more loudly and shrilly as time runs out', () => {
    const [early, late] = [3, 0.3].map((secondsLeft) => soundOf({ type: 'warned', secondsLeft }));
    expect(late?.volume).toBeGreaterThan(early?.volume ?? 9);
    expect(late?.pitch).toBeGreaterThan(early?.pitch ?? 9);
  });
});
