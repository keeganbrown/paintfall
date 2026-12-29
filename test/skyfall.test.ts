import { describe, expect, it } from 'vitest';
import { generateLevel, type Level } from '../src/core/level/level.ts';
import { findRest, type Island, looksHopeless } from '../src/core/level/placement.ts';
import { add, distanceBetween, sub, UP, type Vec3, vec3, ZERO } from '../src/core/math.ts';
import { type Drop, endangers, heightOf, shadowStrength } from '../src/core/sky/drop.ts';
import { Skyfall } from '../src/core/sky/skyfall.ts';
import { solidBottom } from '../src/core/terrain/heights.ts';
import { moveSolid, type Solid, solidBounds, solidDistance } from '../src/core/terrain/solids.ts';
import { createSurface, Terrain } from '../src/core/terrain/surface.ts';
import { MAX_CASTERS } from '../src/render/world/shadowUniforms.ts';

const DT = 1 / 60;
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

  it('is nowhere if that is higher than allowed', () => {
    expect(findRest([slab], 5, 0, terrain, 2.9)).toBeNull();
    expect(findRest([slab], 5, 0, terrain, 3.1)?.height).toBeCloseTo(3);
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

  it('can be told at a glance for most large pieces with nowhere to stand, and rarely wrongly', () => {
    const large: Solid = { ...slab, half: vec3(5, 0.5, 5) };
    const isHopeless = (x: number, highest: number): boolean =>
      looksHopeless([large], x, 0, terrain, highest);
    expect(isHopeless(-8, 12)).toBe(false);
    expect(isHopeless(5, 2)).toBe(true);
    expect(isHopeless(100, 12)).toBe(true);
    // Small ones are left to be checked properly.
    expect(looksHopeless([slab], 100, 0, terrain, 12)).toBe(false);
  });

  it('is nowhere when there is only chasm beneath', () => {
    expect(findRest([slab], 100, 0, terrain)).toBeNull();
  });
});

/** A spot on the ground that the underside of a piece will come down on, or `up` metres above it. */
function beneath({ solids, at }: Drop, up: number): Vec3 {
  for (const solid of solids) {
    const { min, max } = solidBounds(solid);
    for (let x = min.x + 0.05; x < max.x; x += 0.1) {
      for (let z = min.z + 0.05; z < max.z; z += 0.1) {
        const bottom = solidBottom(solid, x, z);
        const isLow = bottom !== null && bottom < at.y + 0.05;
        if (isLow && solidDistance(solid, vec3(x, at.y + 0.1, z)) < -0.05)
          return vec3(x, at.y + up, z);
      }
    }
  }
  throw new Error('Nothing of it reaches the ground');
}

/** Runs the sky over a level with someone standing at `target`. */
function rain(level: Level, seconds: number, target: Vec3 = level.spawn): Skyfall {
  const sky = new Skyfall(level);
  for (let t = DT; t < seconds; t += DT) sky.advance(t, { origin: target, velocity: ZERO });
  return sky;
}

/** In the open, a few steps from the shelter. */
const outsideOf = ({ spawn }: Level): Vec3 => vec3(spawn.x, spawn.y, spawn.z - 10);

describe('pieces falling from the sky', () => {
  it('come down steadily, then stay for good', () => {
    const level = generateLevel(3, 1);
    const sky = new Skyfall(level);
    let t = DT;
    while (sky.drops.length === 0) {
      t += DT;
      sky.advance(t, { origin: level.spawn, velocity: ZERO });
    }
    const [drop] = sky.drops;
    if (!drop) throw new Error('nothing fell');
    let last = heightOf(drop, t);
    expect(last).toBeGreaterThan(50);
    while (sky.falling.includes(drop)) {
      t += DT;
      sky.advance(t, { origin: level.spawn, velocity: ZERO });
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
    for (const drop of landed) expect(sky.terrain.distance(beneath(drop, 0.1))).toBeLessThan(0);
  });

  it('pile up on one another', () => {
    const sky = rain(generateLevel(3, 6), 150);
    const ground = createSurface(generateLevel(3, 6).solids);
    const stacked = sky.drops.filter(({ at }) => at.y > (ground.heightAt(at.x, at.z) ?? 0) + 0.3);
    expect(stacked.length).toBeGreaterThan(3);
  });

  it('come thicker and faster in later levels', () => {
    const drops = (number: number) => {
      const level = generateLevel(3, number);
      return rain(level, 40, outsideOf(level)).drops;
    };
    const counts = [1, 2, 4, 6, 8, 12, 50].map((number) => drops(number).length);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts.at(-1)).toBeGreaterThan((counts[0] as number) * 5);
    expect(drops(10)[0]?.fallTime).toBeLessThan((drops(1)[0]?.fallTime ?? 0) / 2);
  });

  /** Seconds that someone who never moves typically lasts, up to a minute. Some spots are sheltered. */
  const lifetime = (number: number): number => {
    const seeds = Array.from({ length: 16 }, (_, seed) => seed);
    const lifetimes = seeds.map((seed) => {
      const level = generateLevel(seed, number);
      const [x, z] = [level.spawn.x, level.spawn.z - 12];
      const origin = vec3(x, createSurface(level.solids).heightAt(x, z) ?? 0, z);
      const body = [0.2, 1, 1.6].map((y) => add(origin, vec3(0, y, 0)));
      const sky = new Skyfall(level);
      let t = 0;
      while (t < 60 && !sky.hits(body)) {
        t += DT;
        sky.advance(t, { origin, velocity: ZERO });
      }
      return t;
    });
    return lifetimes.sort((a, b) => a - b)[seeds.length / 2] as number;
  };

  it('seldom hit someone standing still on level 1, but soon do by level 10', () => {
    expect(lifetime(1)).toBeGreaterThan(40);
    expect(lifetime(10)).toBeLessThan(15);
  });

  it('often come down near the player', () => {
    const nearby = (from: (target: Vec3) => Vec3): number =>
      [1, 2, 3, 4].reduce((sum, seed) => {
        const level = generateLevel(seed, 5);
        const target = vec3(level.spawn.x, level.spawn.y, level.spawn.z - 14);
        const { drops } = rain(level, 60, from(target));
        return sum + drops.filter(({ at }) => distanceBetween(at, target) < 12).length;
      }, 0);
    expect(nearby((target) => target)).toBeGreaterThan(2 * nearby(() => FAR_AWAY));
  });

  it('come down ahead of a player on the move', () => {
    const level = generateLevel(3, 5);
    const origin = vec3(level.spawn.x, level.spawn.y, level.spawn.z - 8);
    const meanZ = (velocity: Vec3): number => {
      const sky = new Skyfall(level);
      for (let t = DT; t < 40; t += DT) sky.advance(t, { origin, velocity });
      const near = sky.drops.filter(({ at }) => at.z > level.spawn.z - 26);
      return near.reduce((sum, { at }) => sum + at.z, 0) / near.length;
    };
    expect(meanZ(vec3(0, 0, -4))).toBeLessThan(meanZ(ZERO) - 1.5);
  });

  it('wait beyond a chasm at high levels for whoever is about to land there', () => {
    const waiting = (number: number, velocity: Vec3): number =>
      [1, 2, 3, 4].reduce((sum, seed) => {
        const level = generateLevel(seed, number);
        const { center, halfLength } = level.islands[1] as Island;
        const edge = vec3(center.x, center.y + 6, center.z + halfLength);
        const sky = new Skyfall(level);
        const quarry = { origin: add(edge, vec3(0, 0, 3)), velocity };
        for (let t = DT; t < 30; t += DT) sky.advance(t, quarry);
        return sum + sky.drops.filter(({ at }) => distanceBetween(at, edge) < 9).length;
      }, 0);
    const gliding = vec3(0, -1, -7);
    expect(waiting(40, gliding)).toBeGreaterThan(2 * waiting(40, ZERO));
    expect(waiting(10, gliding)).toBe(waiting(10, ZERO));
  });
});

describe('volleys', () => {
  /** How often three pieces set off in quicker succession than they do one at a time. */
  const volleysOn = (number: number): number =>
    [1, 2, 3, 4].reduce((sum, seed) => {
      const level = generateLevel(seed, number);
      const { drops } = rain(level, 40, outsideOf(level));
      const starts = drops.map(({ startedAt }) => startedAt);
      return sum + starts.filter((at, i) => (starts[i + 2] ?? Infinity) - at < 0.4).length;
    }, 0);

  it('come at high levels, and not before', () => {
    expect(volleysOn(10)).toBe(0);
    expect(volleysOn(25)).toBeGreaterThan(10);
  });

  it('never put more in the air than can have shadows', () => {
    for (const number of [10, 20, 30, 50]) {
      const level = generateLevel(5, number);
      const sky = new Skyfall(level);
      let most = 0;
      for (let t = DT; t < 60; t += DT) {
        sky.advance(t, { origin: outsideOf(level), velocity: ZERO });
        most = Math.max(most, sky.falling.length);
      }
      expect(most).toBeLessThanOrEqual(MAX_CASTERS);
    }
  });
});

it('every piece casts a shadow for half a second or more before it lands, at any level', () => {
  for (const number of [1, 10, 20, 30, 50, 200]) {
    const [drop] = rain(generateLevel(3, number), 12).drops;
    if (!drop) throw new Error('nothing fell');
    const landsAt = drop.startedAt + drop.fallTime;
    expect(shadowStrength(heightOf(drop, landsAt - 0.5))).toBeGreaterThan(0);
  }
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
      sky.advance(t, { origin: FAR_AWAY, velocity: ZERO });
    }
    const drop = sky.drops[0];
    if (!drop) throw new Error('nothing fell');
    const feet = add(beneath(drop, 0), offset);
    while (sky.falling.includes(drop)) {
      // Coarse steps, so that thin pieces would pass through anyone if only end points were checked.
      t += 1 / 20;
      sky.advance(t, { origin: FAR_AWAY, velocity: ZERO });
      wasHit ||= sky.hits([addUp(feet, 0.2), addUp(feet, 1), addUp(feet, 1.6)]);
    }
    return wasHit;
  }
  const addUp = (p: Vec3, y: number): Vec3 => add(p, vec3(0, y * UP.y, 0));

  it('is a hit', () => expect(standUnderFirstDrop(vec3(0, 0, 0))).toBe(true));
  it('is a miss from well to the side', () =>
    expect(standUnderFirstDrop(vec3(12, 0, 0))).toBe(false));
});

describe('the warning a player gets', () => {
  const level = generateLevel(3, 1);
  const quarry = { origin: FAR_AWAY, velocity: ZERO };
  const sky = new Skyfall(level);
  let t = 0;
  while (sky.drops.length === 0) {
    t += DT;
    sky.advance(t, quarry);
  }
  const drop = sky.drops[0];
  if (!drop) throw new Error('nothing fell');
  const under = add(beneath(drop, 0), vec3(0, 1.6, 0));
  const beside = add(under, vec3(12, 0, 0));

  it('starts well before it lands, and only for whoever is underneath', () => {
    expect(sky.threatTo(under)).toBeNull();
    let warnedAt = 0;
    while (sky.falling.includes(drop)) {
      const threat = sky.threatTo(under);
      warnedAt = Math.max(warnedAt, threat?.secondsLeft ?? 0);
      expect(threat?.drop ?? drop).toBe(drop);
      expect(sky.threatTo(beside)).toBeNull();
      t += DT;
      sky.advance(t, quarry);
    }
    expect(warnedAt).toBeGreaterThan(3);
    expect(sky.threatTo(under)).toBeNull();
  });

  describe('while flying', () => {
    const FLYING = { mode: 'gliding', velocity: vec3(0, -1.8, -13) } as const;
    const inTheAir = new Skyfall(level);
    let now = 0;
    const isLow = (): boolean => {
      const [first] = inTheAir.falling;
      return first !== undefined && heightOf(first, now) < 40;
    };
    while (!isLow()) {
      now += DT;
      inTheAir.advance(now, quarry);
    }
    const [falling] = inTheAir.falling as [Drop];
    /** Where to be now, so as to meet the piece in a second at this speed. */
    const { x, y, z } = add(beneath(falling, 0), vec3(0, heightOf(falling, now + 1) + 0.5, 0));
    const start = vec3(x, y + 1.8, z + 13);

    it('comes before their path meets that of a piece', () => {
      expect(inTheAir.threatTo(start)).toBeNull();
      const threat = inTheAir.warningTo(start, FLYING);
      expect(threat?.drop).toBe(falling);
      expect(threat?.secondsLeft).toBeGreaterThan(0.6);
      expect(threat?.secondsLeft).toBeLessThan(1.1);
    });

    it('does not come if the piece will pass, or if they are not flying', () => {
      const wide = add(start, vec3(14, 0, 0));
      expect(inTheAir.warningTo(wide, FLYING)).toBeNull();
      const early = add(start, vec3(0, 0, -20));
      expect(inTheAir.warningTo(early, FLYING)).toBeNull();
      expect(inTheAir.warningTo(start, { ...FLYING, mode: 'grounded' })).toBeNull();
    });
  });

  describe('while climbing toward where something will land', () => {
    const overhead = new Skyfall(level);
    let now = 0;
    while (!overhead.falling[0] || heightOf(overhead.falling[0], now) > 30) {
      now += DT;
      overhead.advance(now, quarry);
    }
    const [falling] = overhead.falling as [Drop];
    const eyesBelow = (gap: number): Vec3 => sub(beneath(falling, 0), vec3(0, gap, 0));
    const climbing = { mode: 'climbing', velocity: ZERO } as const;

    it('comes while it is still a pull away', () => {
      expect(overhead.warningTo(eyesBelow(0.6), climbing)?.drop).toBe(falling);
      // Between holds they bob up and down, and the warning must not come and go with that.
      const lettingGo = { ...climbing, mode: 'airborne' } as const;
      expect(overhead.warningTo(eyesBelow(0.6), lettingGo)?.drop).toBe(falling);
      expect(overhead.warningTo(eyesBelow(1.5), climbing)).toBeNull();
      expect(overhead.warningTo(eyesBelow(0.6), { ...climbing, mode: 'grounded' })).toBeNull();
    });

    it('does not come to someone gliding across long before it lands', () => {
      const head = add(beneath(falling, 0), vec3(0, 1.6, 0));
      expect(overhead.threatTo(head)).not.toBeNull();
      const velocity = vec3(0, -1.8, -13);
      expect(overhead.warningTo(head, { mode: 'gliding', velocity })).toBeNull();
    });
  });

  it('is not raised for an arch that will land around them', () => {
    const arch = [
      { ...slab, center: vec3(0, 5, 0) },
      { ...slab, center: vec3(-2, 2, 0), half: vec3(0.4, 2, 0.5) },
    ];
    expect(endangers(arch, vec3(0, 1.6, 0))).toBe(false);
    expect(endangers(arch, vec3(-2, 1.6, 0))).toBe(true);
    expect(endangers(arch, vec3(0, 4.8, 0))).toBe(true);
  });
});

it('shadows darken all the way down', () => {
  expect(shadowStrength(69)).toBe(0);
  const strengths = [45, 30, 15, 1].map((height) => shadowStrength(height));
  expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
  expect(strengths[0]).toBeGreaterThan(0);
  expect(strengths.at(-1)).toBeGreaterThan(0.4);
});

it('moveSolid shifts a solid without changing its shape', () => {
  expect(moveSolid(slab, vec3(1, 2, 3))).toEqual({ ...slab, center: vec3(1, 2.5, 3) });
});

describe('paint that hits', () => {
  const level = generateLevel(3, 1);
  const quarry = { origin: FAR_AWAY, velocity: ZERO };
  const sky = new Skyfall(level);
  let t = 0;
  const waitFor = (isTime: () => boolean): void => {
    while (!isTime()) {
      t += DT;
      sky.advance(t, quarry);
    }
  };
  waitFor(() => sky.drops.length === 2);
  const [first, second] = sky.drops as [Drop, Drop];
  const ground = level.spawn;
  const sideOf = (drop: Drop): Vec3 => add(beneath(drop, 0), vec3(0, heightOf(drop, t), 0));

  it('the ground is on whatever has landed, and a falling piece on that piece alone', () => {
    waitFor(() => heightOf(first, t) < 20);
    expect(sky.hitAt(ground)).toMatchObject({ position: ground, layer: 0 });
    const early = sky.hitAt(sideOf(first));
    expect(early.layer).toBe(-first.number);
    expect(distanceBetween(early.position, beneath(first, 0))).toBeCloseTo(0);

    waitFor(() => !sky.falling.includes(first));
    expect(sky.hitAt(ground).layer).toBe(first.number);
    expect(sky.hitAt(sideOf(second)).layer).toBe(-second.number);
    waitFor(() => !sky.falling.includes(second));
    expect(sky.hitAt(sideOf(first)).layer).toBe(second.number);
  });

  it('is on pieces in the order they land, which is the order they fall', () => {
    const { drops } = rain(generateLevel(3, 9), 60);
    const landings = drops.map(({ startedAt, fallTime }) => startedAt + fallTime);
    expect(landings).toEqual([...landings].sort((a, b) => a - b));
    expect(drops.map(({ number }) => number)).toEqual(drops.map((_, i) => i + 1));
    // Whichever shape fits falls next, so their place in the level says nothing about it.
    const shapes = drops.map(({ shape }) => shape);
    expect(shapes).not.toEqual([...shapes].sort((a, b) => a - b));
  });
});
