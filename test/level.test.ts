import { describe, expect, it } from 'vitest';
import { generateLevel } from '../src/core/level/level.ts';
import { SPAWN_EYE_HEIGHT } from '../src/core/level/placement.ts';
import { add, distanceBetween, normalize, scale, sub, UP, vec3 } from '../src/core/math.ts';
import { GLIDE_RATIO } from '../src/core/player/tuning.ts';
import { createSurface, raycast } from '../src/core/terrain/surface.ts';

const DOWN = scale(UP, -1);
const cases = [
  ...Array.from({ length: 60 }, (_, seed) => ({ seed, number: 1 + (seed % 6) })),
  // Where chasms are widest, and islands narrowest.
  ...Array.from({ length: 40 }, (_, seed) => ({ seed, number: 15 + 5 * (seed % 8) })),
];

it('is deterministic per seed and level number', () => {
  expect(generateLevel(5, 2)).toEqual(generateLevel(5, 2));
  expect(generateLevel(5, 2).solids).not.toEqual(generateLevel(6, 2).solids);
  expect(generateLevel(5, 2).solids).not.toEqual(generateLevel(5, 3).solids);
});

it('gets longer as the level number rises', () => {
  expect(generateLevel(1, 4).route.length).toBeGreaterThan(generateLevel(1, 1).route.length);
});

describe.each(cases)('seed $seed level $number', ({ seed, number }) => {
  const level = generateLevel(seed, number);
  const surface = createSurface(level.solids);
  it('spawns the player on open ground', () => {
    const eye = add(level.spawn, vec3(0, SPAWN_EYE_HEIGHT, 0));
    expect(raycast(surface, eye, DOWN, 5)).toBeCloseTo(SPAWN_EYE_HEIGHT, 1);
    expect(surface.distance(eye)).toBeGreaterThan(1.5);
  });

  it('shows the exit from the spawn point', () => {
    const eye = add(level.spawn, vec3(0, SPAWN_EYE_HEIGHT, 0));
    const door = add(level.exit, vec3(0, 1.2, 0));
    const direction = normalize(sub(door, eye));
    expect(raycast(surface, eye, direction, distanceBetween(eye, door) - 0.5)).toBeNull();
  });

  it('has open footing at every route point', () => {
    for (const point of level.route) {
      const above = add(point, vec3(0, 1.5, 0));
      expect(raycast(surface, above, DOWN, 3)).toBeCloseTo(1.5, 1);
    }
  });

  it('makes every chasm crossable by gliding', () => {
    for (const top of level.route.slice(0, -1)) {
      let z = top.z;
      const groundAt = (z: number) => raycast(surface, vec3(top.x, top.y + 1, z), DOWN, 60);
      while (groundAt(z) !== null) z -= 0.5;
      while (groundAt(z) === null && z > top.z - 100) z -= 0.5;
      const drop = (groundAt(z) as number) - 1;
      expect(drop * GLIDE_RATIO).toBeGreaterThan(top.z - z);
    }
  });
});
