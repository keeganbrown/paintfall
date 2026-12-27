import { describe, expect, it } from 'vitest';
import { add, distanceBetween, normalize, scale, sub, UP, vec3 } from '../src/core/math.ts';
import { GLIDE_RATIO, RISE_SPEED } from '../src/core/player/tuning.ts';
import { generateLevel, SPAWN_EYE_HEIGHT } from '../src/core/world/level.ts';
import { pieceStateAt } from '../src/core/world/pieces.ts';
import { solidBounds } from '../src/core/world/solids.ts';
import { createSurface, raycast, type Surface, Terrain } from '../src/core/world/surface.ts';

const DOWN = scale(UP, -1);
const cases = Array.from({ length: 60 }, (_, seed) => ({ seed, number: 1 + (seed % 6) }));

it('is deterministic per seed and level number', () => {
  expect(generateLevel(5, 2)).toEqual(generateLevel(5, 2));
  expect(generateLevel(5, 2).solids).not.toEqual(generateLevel(6, 2).solids);
  expect(generateLevel(5, 2).solids).not.toEqual(generateLevel(5, 3).solids);
});

it('gets longer as the level number rises', () => {
  expect(generateLevel(1, 4).route.length).toBeGreaterThan(generateLevel(1, 1).route.length);
});

describe('the changing landscape', () => {
  /** Mean number of times a piece starts to move, per minute. */
  const changesPerMinute = (number: number): number => {
    const rates = Array.from({ length: 10 }, (_, seed) => generateLevel(seed, number).pieces)
      .flat()
      .map(({ schedule: { up, moving, gone } }) => 120 / (up + 2 * moving + gone));
    return rates.reduce((sum, rate) => sum + rate, 0) / rates.length;
  };

  it('changes faster in later levels', () => {
    const rates = [1, 2, 4, 6, 8].map(changesPerMinute);
    expect(rates).toEqual([...rates].sort((a, b) => a - b));
    expect(rates.at(-1)).toBeGreaterThan((rates[0] as number) * 2.5);
  });

  it('never outruns a player standing on it, however late the level', () => {
    for (const { depth, schedule } of generateLevel(1, 50).pieces) {
      // Easing in and out makes the fastest moment half as fast again as the average.
      expect((1.5 * depth) / schedule.moving).toBeLessThan(RISE_SPEED);
    }
  });

  it('keeps a mix of pieces standing at any time', () => {
    const { pieces } = generateLevel(2, 3);
    for (const time of [0, 30, 60, 300]) {
      const standing = pieces.filter((piece) => pieceStateAt(piece, time).isPresent).length;
      expect(standing / pieces.length).toBeGreaterThan(0.35);
      expect(standing / pieces.length).toBeLessThan(0.9);
    }
  });
});

describe.each(cases)('seed $seed level $number', ({ seed, number }) => {
  const level = generateLevel(seed, number);
  const surface = new Terrain(level.solids, level.pieces);
  /** With every piece at rest, and at moments when some are moving or gone. */
  const throughTime = (check: (surface: Surface) => void): void => {
    check(createSurface([...level.solids, ...level.pieces.flatMap(({ solids }) => solids)]));
    for (const time of [0, 7, 19, 33, 58, 91]) {
      surface.advance(time);
      check(surface);
    }
  };

  it('spawns the player on open ground', () => {
    const eye = add(level.spawn, vec3(0, SPAWN_EYE_HEIGHT, 0));
    throughTime((surface) => {
      expect(raycast(surface, eye, DOWN, 5)).toBeCloseTo(SPAWN_EYE_HEIGHT, 1);
      expect(surface.distance(eye)).toBeGreaterThan(1.5);
    });
  });

  it('shows the exit from the spawn point', () => {
    const eye = add(level.spawn, vec3(0, SPAWN_EYE_HEIGHT, 0));
    const door = add(level.exit, vec3(0, 1.2, 0));
    const direction = normalize(sub(door, eye));
    throughTime((surface) => {
      expect(raycast(surface, eye, direction, distanceBetween(eye, door) - 0.5)).toBeNull();
    });
  });

  it('has permanent footing at every route point', () => {
    const permanent = createSurface(level.solids);
    for (const point of level.route) {
      const above = add(point, vec3(0, 1.5, 0));
      expect(raycast(permanent, above, DOWN, 3)).toBeCloseTo(1.5, 1);
    }
  });

  it('hides every piece underground while it is gone', () => {
    const permanent = createSurface(level.solids);
    for (const { solids, depth } of level.pieces) {
      const isUnderground = solids.some((solid) => {
        const { min, max } = solidBounds(solid);
        const top = vec3((min.x + max.x) / 2, max.y - depth, (min.z + max.z) / 2);
        return permanent.distance(top) < 0;
      });
      expect(isUnderground).toBe(true);
    }
  });

  it('makes every chasm crossable by gliding', () => {
    const surface = createSurface(level.solids);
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
