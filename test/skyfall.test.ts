import { describe, expect, it } from 'vitest';
import { add, distanceBetween, UP, type Vec3, vec3, ZERO } from '../src/core/math.ts';
import { generateLevel, type Level } from '../src/core/world/level.ts';
import { towardLight } from '../src/core/world/light.ts';
import { findRest } from '../src/core/world/placement.ts';
import { heightOf, Skyfall, shadowStrength } from '../src/core/world/skyfall.ts';
import { moveSolid, type Solid } from '../src/core/world/solids.ts';
import { createSurface, raycast, Terrain } from '../src/core/world/surface.ts';

const DT = 1 / 60;
const DOWN = vec3(0, -1, 0);
const FAR_AWAY = vec3(0, -100, 0);
const floor: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(20, 1, 20), yaw: 0 };
const slab: Solid = { kind: 'box', center: vec3(0, 0.5, 0), half: vec3(2, 0.5, 2), yaw: 0 };

describe('where a piece comes to rest', () => {
  const terrain = new Terrain([floor, { ...slab, center: vec3(5, 1.5, 0), half: vec3(1, 1.5, 1) }]);

  it('is on the ground, or on top of whatever is under any part of it', () => {
    expect(findRest([slab], 0, 0, terrain)).toEqual({ height: 0, isSteady: true });
    expect(findRest([slab], 5, 0, terrain)?.height).toBeCloseTo(3);
    expect(findRest([slab], 2.5, 0, terrain)?.height).toBeCloseTo(3);
  });

  it('is only steady if its middle is held up, by more than a sliver', () => {
    expect(findRest([slab], 5, 0, terrain)?.isSteady).toBe(true);
    expect(findRest([slab], 2.5, 0, terrain)?.isSteady).toBe(false);
    const pole: Solid = { ...slab, center: vec3(5, 1.5, 0), half: vec3(0.25, 1.5, 0.25) };
    expect(findRest([slab], 5, 0, new Terrain([floor, pole]))?.isSteady).toBe(false);
  });

  it('takes account of overhangs in the piece itself', () => {
    const lintel: Solid = { ...slab, center: vec3(0, 2.5, 0) };
    const leg: Solid = { ...slab, center: vec3(-3, 1.5, 0), half: vec3(0.4, 1.5, 0.4) };
    // The leg stands on the floor. The lintel, 2 m up, is over the 3 m block, which holds it up.
    expect(findRest([lintel, leg], 5, 0, terrain)?.height).toBeCloseTo(1);
  });

  it('is nowhere when there is only chasm beneath', () => {
    expect(findRest([slab], 100, 0, terrain)).toBeNull();
  });
});

/** Runs the sky over a level with someone standing at `target`. */
function rain(level: Level, seconds: number, target: Vec3 = level.spawn): Skyfall {
  const sky = new Skyfall(level);
  for (let t = DT; t < seconds; t += DT) sky.advance(t, { origin: target, velocity: ZERO }, 0);
  return sky;
}

describe('pieces falling from the sky', () => {
  it('come down steadily, then stay for good', () => {
    const level = generateLevel(3, 1);
    const sky = new Skyfall(level);
    let t = DT;
    while (sky.drops.length === 0) {
      t += DT;
      sky.advance(t, { origin: level.spawn, velocity: ZERO }, 0);
    }
    const [drop] = sky.drops;
    if (!drop) throw new Error('nothing fell');
    let last = heightOf(drop, t);
    expect(last).toBeGreaterThan(50);
    while (sky.falling.includes(drop)) {
      t += DT;
      sky.advance(t, { origin: level.spawn, velocity: ZERO }, 0);
      expect(heightOf(drop, t)).toBeLessThanOrEqual(last);
      last = heightOf(drop, t);
    }
    expect(last).toBe(0);
    expect(heightOf(drop, t + 1000)).toBe(0);
  });

  it('are solid only once they have landed', () => {
    const level = generateLevel(3, 1);
    const sky = rain(level, 60);
    const landed = sky.drops.filter((drop) => !sky.falling.includes(drop));
    expect(landed.length).toBeGreaterThan(5);
    const middleOf = (drop: (typeof landed)[number]): Vec3 => (drop.solids[0] as Solid).center;
    for (const drop of landed) expect(sky.terrain.distance(middleOf(drop))).toBeLessThan(0);
  });

  it('pile up on one another', () => {
    const sky = rain(generateLevel(3, 6), 150);
    const ground = createSurface(generateLevel(3, 6).solids);
    const stacked = sky.drops.filter(({ at }) => at.y > (ground.heightAt(at.x, at.z) ?? 0) + 0.3);
    expect(stacked.length).toBeGreaterThan(3);
  });

  it('do not pile up out of reach', () => {
    const level = generateLevel(3, 9);
    const { drops } = rain(level, 200, vec3(level.spawn.x, 0, level.spawn.z - 12));
    for (const { at } of drops) expect(at.y).toBeLessThan(16);
  });

  it('come more often and fall faster in later levels', () => {
    const fallTime = (number: number): number =>
      rain(generateLevel(3, number), 40).drops[0]?.fallTime as number;
    const count = (number: number): number => rain(generateLevel(3, number), 40).drops.length;
    expect(count(4)).toBeGreaterThan(count(1));
    expect(count(8)).toBeGreaterThan(count(1) * 2);
    expect(fallTime(8)).toBeLessThan(fallTime(1) * 0.7);
  });

  it('often come down near the player', () => {
    const level = generateLevel(3, 5);
    const target = vec3(level.spawn.x, level.spawn.y, level.spawn.z - 14);
    const near = rain(level, 60, target).drops.filter(({ at }) => distanceBetween(at, target) < 12);
    const away = rain(level, 60, FAR_AWAY).drops.filter(
      ({ at }) => distanceBetween(at, target) < 12,
    );
    expect(near.length).toBeGreaterThan(away.length * 2);
  });

  it('come down ahead of a player on the move', () => {
    const level = generateLevel(3, 5);
    const origin = vec3(level.spawn.x, level.spawn.y, level.spawn.z - 8);
    const meanZ = (velocity: Vec3): number => {
      const sky = new Skyfall(level);
      for (let t = DT; t < 40; t += DT) sky.advance(t, { origin, velocity }, 0);
      const near = sky.drops.filter(({ at }) => at.z > level.spawn.z - 26);
      return near.reduce((sum, { at }) => sum + at.z, 0) / near.length;
    };
    expect(meanZ(vec3(0, 0, -4))).toBeLessThan(meanZ(ZERO) - 1.5);
  });

  it.each([1, 2, 3, 4, 5, 6, 7, 8])('never block the way out of level %i', (number) => {
    const level = generateLevel(number * 11, number);
    const eye = add(level.spawn, vec3(0, 1.6, 0));
    const { terrain } = rain(level, 200, vec3(level.spawn.x, 0, level.spawn.z - 12));
    expect(terrain.distance(eye)).toBeGreaterThan(1.5);
    for (const point of level.route) {
      expect(raycast(terrain, add(point, vec3(0, 40, 0)), DOWN, 60)).toBeCloseTo(40, 1);
    }
  });
});

describe('being under a falling piece', () => {
  const level = generateLevel(3, 1);

  /** Stands still beneath the first piece to fall, `offset` from its middle. */
  function standUnderFirstDrop(offset: Vec3): boolean {
    const sky = new Skyfall(level);
    let wasHit = false;
    let t = 0;
    while (sky.drops.length === 0) {
      t += DT;
      sky.advance(t, { origin: FAR_AWAY, velocity: ZERO }, 0);
    }
    const drop = sky.drops[0];
    if (!drop) throw new Error('nothing fell');
    const solid = drop.solids[0] as Solid;
    const feet = add(vec3(solid.center.x, drop.at.y, solid.center.z), offset);
    while (sky.falling.includes(drop)) {
      // Coarse steps, so that thin pieces would pass through anyone if only end points were checked.
      t += 1 / 20;
      sky.advance(t, { origin: FAR_AWAY, velocity: ZERO }, 0);
      wasHit ||= sky.hits([addUp(feet, 0.2), addUp(feet, 1), addUp(feet, 1.6)]);
    }
    return wasHit;
  }
  const addUp = (p: Vec3, y: number): Vec3 => add(p, vec3(0, y * UP.y, 0));

  it('is a hit', () => expect(standUnderFirstDrop(vec3(0, 0, 0))).toBe(true));
  it('is a miss from well to the side', () =>
    expect(standUnderFirstDrop(vec3(12, 0, 0))).toBe(false));
});

it('shadows appear near the ground, darken, and never get heavy', () => {
  expect(shadowStrength(60)).toBe(0);
  expect(shadowStrength(20)).toBeGreaterThan(0);
  expect(shadowStrength(5)).toBeGreaterThan(shadowStrength(20));
  expect(shadowStrength(0.1)).toBeLessThan(0.5);
});

it('the light comes from the exit, and from above', () => {
  const light = towardLight(vec3(0, 0, 0), vec3(30, 20, -40));
  expect(light.x / light.z).toBeCloseTo(-0.75);
  expect(light.z).toBeLessThan(0);
  expect(light.y).toBeGreaterThan(0.8);
  expect(towardLight(vec3(1, 0, 1), vec3(1, 20, 1))).toEqual(vec3(0, 1, 0));
});

it('moveSolid shifts a solid without changing its shape', () => {
  expect(moveSolid(slab, vec3(1, 2, 3))).toEqual({ ...slab, center: vec3(1, 2.5, 3) });
});
