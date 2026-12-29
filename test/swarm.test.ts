import { describe, expect, it } from 'vitest';
import { add, distanceBetween, length, type Vec3, vec3, ZERO } from '../src/core/math.ts';
import { createRng } from '../src/core/rng.ts';
import { FLOCK_SIZE, hasGathered, placeInFlock } from '../src/core/swarm/flock.ts';
import { furyAt, paceAt } from '../src/core/swarm/fury.ts';
import { type Air, Hunter, type Leaving, TURNS_RED } from '../src/core/swarm/hunter.ts';
import type { Quarry } from '../src/core/swarm/quarry.ts';
import { MOST_HUNTERS, Swarm } from '../src/core/swarm/swarm.ts';
import { Wayfinder } from '../src/core/swarm/wayfinder.ts';
import { mergeBounds, type Solid, solidBounds } from '../src/core/terrain/solids.ts';
import { createSurface, type Terrain } from '../src/core/terrain/surface.ts';

const DT = 1 / 60;
const box = (center: Vec3, half: Vec3): Solid => ({ kind: 'box', center, half });
const FLOOR = box(vec3(0, -1, 0), vec3(120, 1, 120));
const EYES = vec3(0, 1.6, 0);

type Setup = Partial<{ solids: Solid[]; number: number; seed: number; from: number }>;

function createSwarm({ solids = [], number = 1, seed = 1, from = 0 }: Setup = {}): Swarm {
  const all = [FLOOR, ...solids];
  const bounds = mergeBounds([...solids, box(ZERO, vec3(30, 5, 30))].map(solidBounds));
  const swarm = new Swarm({ seed, number, bounds }, createSurface(all));
  swarm.begin(0, from);
  return swarm;
}

const standing = (origin = ZERO, velocity = ZERO) => ({
  origin,
  velocity,
  mode: 'grounded' as const,
  gaze: vec3(0, 0, -1),
});

const leaving = (
  leftAt: number,
  at: Leaving['at'],
  velocity: Leaving['velocity'],
  approach: Leaving['approach'],
): Leaving => ({ number: 1, speck: 0, leftAt, at, velocity, approach });

/** Seconds that someone standing still lasts. */
function survival(setup: Setup = {}, most = 120): number {
  const swarm = createSwarm(setup);
  for (let time = DT; time < most; time += DT) {
    swarm.advance(time, EYES, standing());
    if (swarm.hasStruck) return time;
  }
  return most;
}
const median = (values: number[]): number =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const byValue = (a: number, b: number): number => a - b;
const SEEDS = Array.from({ length: 9 }, (_, i) => i);

describe('how hard the swarm presses', () => {
  it('gets faster for ever', () => {
    for (const pace of [0, 0.5, 1, 2, 4, 8]) {
      const [now, later] = [furyAt(pace), furyAt(pace + 0.5)];
      expect(later.speed).toBeGreaterThan(now.speed);
      expect(later.interval).toBeLessThan(now.interval);
      expect(later.pack).toBeGreaterThanOrEqual(now.pack);
      expect(later.agility).toBeGreaterThan(now.agility);
      expect(later.strikeAgility).toBeGreaterThan(now.strikeAgility);
      expect(later.error).toBeLessThanOrEqual(now.error);
    }
    expect(paceAt(1, 0)).toBe(0);
    expect(paceAt(1, 600)).toBeGreaterThan(2 * paceAt(1, 200));
  });

  it('begins further along on later levels', () => {
    const openings = [1, 2, 3, 5, 10, 50].map((level) => paceAt(level, 0));
    openings.slice(1).forEach((pace, i) => {
      expect(pace).toBeGreaterThan(openings[i] as number);
    });
  });
});

describe('the flock', () => {
  it('wheels overhead, never coming near the ground', () => {
    const place = { x: 0, y: 0, z: 0 };
    for (let speck = 0; speck < FLOCK_SIZE; speck += 7) {
      for (const time of [0, 13, 200]) {
        placeInFlock(speck, time, ZERO, place);
        expect(place.y).toBeGreaterThan(8);
        expect(Math.hypot(place.x, place.z)).toBeLessThan(110);
      }
    }
  });

  it('gathers a few at a time', () => {
    const share = (gathered: number): number =>
      Array.from({ length: FLOCK_SIZE }, (_, i) => i).filter((i) => hasGathered(i, gathered))
        .length / FLOCK_SIZE;
    expect(share(0)).toBe(0);
    expect(share(0.5)).toBeCloseTo(0.46, 1);
    expect(share(1)).toBe(1);
  });
});

describe('leaving the flock', () => {
  it('does nothing until it is let loose, then sends one, alone, after a moment', () => {
    const idle = new Swarm(
      { seed: 1, number: 9, bounds: solidBounds(FLOOR) },
      createSurface([FLOOR]),
    );
    for (let time = 0; time < 5; time += DT) idle.advance(time, EYES, standing());
    expect(idle.isLoose).toBe(false);
    expect(idle.hunters).toEqual([]);

    const swarm = createSwarm({ number: 9 });
    const left: number[] = [];
    for (let time = DT; time < 9; time += DT) {
      swarm.advance(time, EYES, standing());
      for (const _ of swarm.left) left.push(time);
    }
    expect(left[0]).toBeGreaterThan(3);
    expect(left[0]).toBeLessThan(6);
    expect(left[1] as number).toBeGreaterThan((left[0] as number) + 1.5);
  });

  it('takes a speck out of the flock just where it was, going the way it was', () => {
    const swarm = createSwarm({ from: 60 });
    const place = { x: 0, y: 0, z: 0 };
    let seen = 0;
    for (let time = DT; time < 15; time += DT) {
      const before = Float32Array.from(swarm.leftAt);
      swarm.advance(time, EYES, standing());
      const gone = [...swarm.leftAt.keys()].filter((i) => swarm.leftAt[i] !== before[i]);
      expect(gone).toHaveLength(swarm.left.length);
      gone.forEach((speck, i) => {
        placeInFlock(speck, swarm.age, swarm.middle, place);
        const hunter = swarm.left[i] as Hunter;
        // It has flown for one step since.
        expect(distanceBetween(hunter.at, place)).toBeLessThan(0.5);
        expect(hunter.rednessAt(time)).toBeLessThan(0.05);
        seen++;
      });
    }
    expect(seen).toBeGreaterThan(2);
  });

  it('is the same every time for the same level', () => {
    const history = (seed: number): string => {
      const swarm = createSwarm({ seed, from: 60 });
      const places: Vec3[] = [];
      for (let time = DT; time < 12; time += DT) {
        swarm.advance(time, EYES, standing());
        places.push(...swarm.hunters.map(({ at }) => ({ ...at })));
      }
      return JSON.stringify(places);
    };
    expect(history(1)).toBe(history(1));
    expect(history(2)).not.toBe(history(1));
  });

  it('never has more out than can be drawn', () => {
    const swarm = createSwarm({ from: 900 });
    let most = 0;
    for (let time = DT; time < 20; time += DT) {
      // Held off, so that they gather.
      swarm.advance(time, EYES, standing(), true);
      most = Math.max(most, swarm.hunters.length);
    }
    expect(most).toBeGreaterThan(20);
    expect(most).toBeLessThanOrEqual(MOST_HUNTERS);
  });
});

describe('the hunt', () => {
  type Course = (time: number, secondsLeft: number, hunter: Hunter) => Vec3;

  /** One hunter, from 35 m away, against someone who moves as `course` says. */
  function duel(pace: number, seed: number, course: Course, solids: Solid[] = []): boolean {
    const terrain: Terrain = createSurface([FLOOR, ...solids]);
    const ways = new Wayfinder(terrain, solidBounds(box(vec3(0, 5, 0), vec3(30, 6, 30))));
    const air: Air = { terrain, ways, time: 0, fury: furyAt(pace) };
    const start = { x: 24, y: 24, z: 8 };
    const hunter = new Hunter(
      leaving(0, start, { x: 0, y: 0, z: 5 }, { side: -1.8, reach: 14 }),
      createRng(seed),
    );
    let origin = ZERO;
    for (let time = 0; time < 20; time += DT) {
      air.time = time;
      const head = add(origin, EYES);
      const still = hunter.secondsTo(head, { origin, velocity: ZERO });
      const velocity = course(time, still, hunter);
      const quarry: Quarry = { head, feet: 0, velocity, climbing: 0, facing: 0, isHeld: false };
      if (hunter.needsWay) ways.update(head);
      const end = hunter.step(quarry, air, DT);
      if (end) return end === 'struck';
      origin = add(origin, vec3(velocity.x * DT, 0, velocity.z * DT));
    }
    return false;
  }
  const hits = (pace: number, course: Course, solids?: Solid[]): number =>
    SEEDS.filter((seed) => duel(pace, seed, course, solids)).length / SEEDS.length;
  const still: Course = () => ZERO;
  /** Runs across its path from the moment that it is `leaves` seconds away. */
  const dodge = (leaves: number): Course => {
    let way: Vec3 | null = null;
    return (_, secondsLeft, { velocity: { x, z } }) => {
      if (secondsLeft < leaves)
        way ??= vec3((-6.5 * z) / Math.hypot(x, z), 0, (6.5 * x) / Math.hypot(x, z));
      return way ?? ZERO;
    };
  };

  it('always gets someone who stands still in the open', () => {
    expect(hits(0, still)).toBe(1);
    expect(hits(2, still)).toBe(1);
  });

  it('can be dodged at the last moment, but not once it is fast enough', () => {
    expect(hits(0, dodge(0.4))).toBeLessThan(0.2);
    expect(hits(1.5, dodge(0.3))).toBeLessThan(0.3);
    expect(hits(5, dodge(0.4))).toBe(1);
  });

  it('comes for someone running, and misjudges them less and less', () => {
    const run: Course = () => vec3(0, 0, -6.5);
    expect(hits(0, run)).toBeLessThan(0.5);
    expect(hits(4, run)).toBe(1);
  });

  it('comes round a wall, and in under a roof, to get at someone behind it', () => {
    const wall = box(vec3(4, 3, 0), vec3(0.2, 3, 6));
    expect(hits(0, still, [wall])).toBeGreaterThan(0.8);
    const roof = box(vec3(0, 3, 0), vec3(5, 0.2, 5));
    expect(hits(0, still, [roof])).toBeGreaterThan(0.8);
  });

  it('turns red as it leaves, and is only then dangerous', () => {
    const hunter = new Hunter(
      leaving(10, { x: 0, y: 30, z: 0 }, { x: 5, y: 0, z: 0 }, { side: 0, reach: 14 }),
      createRng(1),
    );
    expect(hunter.rednessAt(10)).toBe(0);
    expect(hunter.rednessAt(10 + TURNS_RED / 2)).toBeCloseTo(0.5);
    expect(hunter.rednessAt(20)).toBe(1);
    expect(hunter.secondsTo(EYES, standing())).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('someone who stays put', () => {
  it('has a little while to understand, and not much more', () => {
    const alone = median(SEEDS.map((seed) => survival({ seed })));
    expect(alone).toBeGreaterThan(8);
    expect(alone).toBeLessThan(22);
  });

  /** A room with a doorway, or without. */
  const room = (door: number): Solid[] => [
    ...[box(vec3(0, 3.2, 0), vec3(3.2, 0.2, 3.2)), box(vec3(0, 1.5, -3), vec3(3.2, 1.5, 0.2))],
    ...[box(vec3(-3, 1.5, 0), vec3(0.2, 1.5, 3.2)), box(vec3(3, 1.5, 0), vec3(0.2, 1.5, 3.2))],
    box(vec3(-1.6 - door / 4, 1.5, 3), vec3(1.6 - door / 4, 1.5, 0.2)),
    box(vec3(1.6 + door / 4, 1.5, 3), vec3(1.6 - door / 4, 1.5, 0.2)),
  ];

  it.each([1.6, 0.8, 0.5])('is found in a room with a way in %f m wide', (door) => {
    const inside = SEEDS.map((seed) => survival({ seed, solids: room(door) })).sort(byValue);
    expect(median(inside)).toBeLessThan(25);
    expect(inside.at(-1)).toBeLessThan(45);
  });

  it('is waited for by more and more of them, close outside, where there is no way in', () => {
    const swarm = createSwarm({ solids: room(0) });
    const gathered: number[] = [];
    let knocks = 0;
    let time = 0;
    for (const until of [30, 60, 90]) {
      for (; time < until; time += DT) {
        swarm.advance(time, EYES, standing());
        expect(swarm.hasStruck).toBe(false);
        knocks += swarm.hunters.filter(({ hasKnocked }) => hasKnocked).length;
      }
      const near = swarm.hunters.filter(({ at }) => distanceBetween(at, EYES) < 7);
      gathered.push(near.length);
    }
    expect(gathered[0]).toBeGreaterThan(2);
    expect(gathered[1]).toBeGreaterThan(gathered[0] as number);
    expect(gathered[2]).toBeGreaterThan(gathered[1] as number);
    expect(knocks).toBeGreaterThan(20);

    // Out they come, by a back door.
    const outside = vec3(0, 0, 8);
    const shown = time;
    for (; !swarm.hasStruck && time < shown + 10; time += DT) {
      swarm.advance(time, add(outside, EYES), standing(outside));
    }
    expect(time - shown).toBeLessThan(2.5);
  });
});

describe('what the player can do about one', () => {
  /** Lets it run until one is about to hit. */
  function untilClose(): { swarm: Swarm; hunter: Hunter; secondsLeft: number; time: number } {
    const swarm = createSwarm();
    for (let time = DT; time < 60; time += DT) {
      swarm.advance(time, EYES, standing());
      const peril = swarm.warningTo(EYES, standing());
      if (peril) return { swarm, ...peril, time };
    }
    throw new Error('None came');
  }

  it('is warned of it shortly before, and not if it is held off', () => {
    const { swarm, secondsLeft, time } = untilClose();
    expect(secondsLeft).toBeLessThan(0.95);
    expect(secondsLeft).toBeGreaterThan(0.6);
    for (let t = time; t < time + 4; t += DT) {
      swarm.advance(t, EYES, standing(), true);
      expect(swarm.hasStruck).toBe(false);
    }
  });

  it('can burst it with paint', () => {
    const { swarm, hunter } = untilClose();
    const { x, y, z } = hunter.at;
    const [before, after] = [vec3(x, y, z - 1), vec3(x, y, z + 1)];
    expect(swarm.shoot(add(before, vec3(3, 0, 0)), add(after, vec3(3, 0, 0)), 0.4)).toBeNull();
    const burst = swarm.shoot(before, after, 0.4);
    expect(burst).toMatchObject({ hue: 0.4, at: { x, y, z } });
    expect(length(burst?.course ?? ZERO)).toBeGreaterThan(5);
    expect(swarm.hunters).not.toContain(hunter);
  });
});
