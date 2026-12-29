import { describe, expect, it } from 'vitest';
import { generateLevel, type Level } from '../src/core/level/level.ts';
import { add, type Vec3, vec3, ZERO } from '../src/core/math.ts';
import { Skyfall } from '../src/core/sky/skyfall.ts';
import { raycast } from '../src/core/terrain/surface.ts';

const DT = 1 / 60;
const DOWN = vec3(0, -1, 0);
const LONG = 200;

/** Runs the sky over a level until it is nearly full, with someone standing at `target`. */
function rain(level: Level, target: Vec3): Skyfall {
  const sky = new Skyfall(level);
  for (let t = DT; t < LONG; t += DT) sky.advance(t, { origin: target, velocity: ZERO });
  return sky;
}

function expectWayOut(level: Level, { terrain }: Skyfall): void {
  const eye = add(level.spawn, vec3(0, 1.6, 0));
  expect(terrain.distance(eye)).toBeGreaterThan(1.5);
  for (const point of level.route) {
    expect(raycast(terrain, add(point, vec3(0, 40, 0)), DOWN, 60)).toBeCloseTo(40, 1);
  }
}

describe('long storms', () => {
  it.each([1, 2, 3, 4, 5, 6])(
    'keep coming on level 9, however little space is left (%i)',
    (seed) => {
      const level = generateLevel(seed, 9);
      const sky = rain(level, level.spawn);
      const gaps = sky.drops
        .slice(1)
        .map((drop, i) => drop.startedAt - (sky.drops[i]?.startedAt ?? 0));
      expect(Math.max(...gaps)).toBeLessThan(4);
      // Nor do they pile up out of reach.
      for (const { at } of sky.drops) expect(at.y).toBeLessThan(16);
      expectWayOut(level, sky);
    },
  );

  it.each([1, 4, 6, 8, 15, 25, 40])('never block the way out of level %i', (number) => {
    const level = generateLevel(number * 11, number);
    expectWayOut(level, rain(level, vec3(level.spawn.x, 0, level.spawn.z - 12)));
  });
});
