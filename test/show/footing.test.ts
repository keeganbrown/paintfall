import { describe, expect, it } from 'vitest';
import { vec3 } from '../../src/core/math.ts';
import { type Player, spawnPlayer } from '../../src/core/player/player.ts';
import { easeFooting, LEVEL } from '../../src/core/show/footing.ts';

const DT = 1 / 72;
const at = (y: number, change: Partial<Player> = {}): Player => ({
  ...spawnPlayer(vec3(0, y, 0)),
  ...change,
});

/** The height the player sees from, step by step, relative to their eyes. */
function viewed(path: readonly Player[]): number[] {
  let footing = LEVEL;
  return path.slice(1).map((after, i) => {
    footing = easeFooting(footing, path[i] as Player, after, DT);
    return after.origin.y + footing;
  });
}

const biggestJump = (heights: readonly number[]): number =>
  Math.max(...heights.slice(1).map((y, i) => Math.abs(y - (heights[i] as number))));

describe('the view over uneven ground', () => {
  it.each([-0.28, 0.28])('eases over a step of %f m, and ends up where the player is', (step) => {
    const path = [at(0), at(0), ...Array.from({ length: 60 }, () => at(step))];
    const heights = viewed(path);
    expect(biggestJump(heights)).toBeLessThan(0.07);
    expect(heights.at(-1)).toBeCloseTo(step, 3);
  });

  it('eases down stairs at a run', () => {
    const path = Array.from({ length: 120 }, (_, i) => at(-0.28 * Math.floor(i / 5)));
    expect(biggestJump(viewed(path))).toBeLessThan(0.1);
  });

  it('eases onto a ledge that has just been climbed', () => {
    const path = [at(0, { mode: 'climbing' }), at(0, { mode: 'climbing' }), at(0.28), at(0.28)];
    expect(biggestJump(viewed(path))).toBeLessThan(0.07);
  });

  it('never strays far from the player, however long the stairs', () => {
    const path = Array.from({ length: 200 }, (_, i) => at(-0.28 * Math.floor(i / 7)));
    viewed(path).forEach((y, i) => {
      expect(Math.abs(y - (path[i + 1] as Player).origin.y)).toBeLessThanOrEqual(0.5);
    });
  });

  it('is exactly what the player feels while falling, and when they land', () => {
    const falling = { mode: 'airborne', velocity: vec3(0, -7.2, 0) } as const;
    const path = [at(0.3, falling), at(0.2, falling), at(0.1, falling), at(0), at(0)];
    viewed(path).forEach((y, i) => {
      expect(y).toBeCloseTo((path[i + 1] as Player).origin.y);
    });
  });
});
