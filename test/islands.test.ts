import { describe, expect, it } from 'vitest';
import { buildIsland, groundAlong, KINDS_OF_PLACE } from '../src/core/level/islands.ts';
import { type Vec3, vec3 } from '../src/core/math.ts';
import { STEP_HEIGHT } from '../src/core/player/tuning.ts';
import { createRng } from '../src/core/rng.ts';
import { solidTop } from '../src/core/terrain/heights.ts';
import { mergeBounds, solidBounds } from '../src/core/terrain/solids.ts';
import { Terrain } from '../src/core/terrain/surface.ts';

const island = { center: vec3(5, 2, -100), halfWidth: 15, halfLength: 13 };
const landing = vec3(2, 0, -90.5);
const tower = vec3(9, 0, -109);
const TOWER_RADIUS = 3.6;
const PATH_RADIUS = 2.6;
const ways = {
  level: [{ x: tower.x, z: tower.z, radius: TOWER_RADIUS }],
  open: groundAlong(landing, tower, PATH_RADIUS),
  canStand: () => true,
};

const kinds = Array.from({ length: KINDS_OF_PLACE }, (_, kind) => kind);
const examples = kinds.flatMap((kind) =>
  [0, 0.3, 0.6, 0.95].map((ruin, seed) => ({ kind, ruin, seed: seed + 10 * kind })),
);

describe.each(examples)('kind $kind at ruin $ruin', ({ kind, ruin, seed }) => {
  const solids = buildIsland(createRng(seed), island, ways, kind, ruin);
  const terrain = new Terrain(solids);

  it('can be walked from landing to tower without climbing, or finding a gap', () => {
    for (const aside of [-0.8, 0, 0.8].map((share) => share * PATH_RADIUS)) {
      const at = (t: number): Vec3 =>
        vec3(
          landing.x + (tower.x - landing.x) * t + aside,
          0,
          landing.z + (tower.z - landing.z) * t,
        );
      let last = terrain.heightAt(at(0).x, at(0).z);
      expect(last).not.toBeNull();
      for (let t = 0; t <= 1; t += 0.01) {
        const height = terrain.heightAt(at(t).x, at(t).z);
        expect(Math.abs((height as number) - (last as number))).toBeLessThan(STEP_HEIGHT);
        last = height;
      }
    }
  });

  it('is level where the tower stands', () => {
    for (let angle = 0; angle < 6; angle += 0.5) {
      const [x, z] = [
        tower.x + 0.7 * TOWER_RADIUS * Math.cos(angle),
        tower.z + 0.7 * TOWER_RADIUS * Math.sin(angle),
      ];
      expect(terrain.heightAt(x, z)).toBeCloseTo(island.center.y);
    }
  });

  it('steps down before it ends, all the way around', () => {
    // Nobody should meet the drop at a stroll without having felt the ground change.
    for (let angle = 0; angle < 2 * Math.PI; angle += 0.15) {
      const heights: number[] = [];
      for (let r = 5; r < 22; r += 0.1) {
        const [x, z] = [
          island.center.x + r * Math.sin(angle),
          island.center.z + r * Math.cos(angle),
        ];
        const tops = solids.slice(0, 2).flatMap((solid) => solidTop(solid, x, z) ?? []);
        if (tops.length > 0) heights.push(Math.max(...tops));
      }
      expect(heights.at(-1)).toBeLessThan(island.center.y - 0.2);
    }
  });

  it('is as deep as every other, and hardly wider than it should be', () => {
    const { min, max } = mergeBounds(solids.map(solidBounds));
    expect(min.y).toBeCloseTo(island.center.y - 14);
    expect(max.x - min.x).toBeLessThan(2 * island.halfWidth + 4);
    expect(max.z).toBeLessThan(island.center.z + island.halfLength + 2);
  });
});

it('no two kinds of place look alike', () => {
  const counts = kinds.map((kind) => buildIsland(createRng(1), island, ways, kind, 0).length);
  expect(Math.min(...counts)).toBeGreaterThan(12);
  expect(new Set(counts).size).toBeGreaterThan(4);
});
