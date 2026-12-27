import { describe, expect, it } from 'vitest';
import { add, distanceBetween, length, type Vec3, vec3, ZERO } from '../src/core/math.ts';
import type { Solid } from '../src/core/world/solids.ts';
import { createSurface, type Terrain } from '../src/core/world/surface.ts';
import {
  BLAST_RADIUS,
  type Dart,
  furyAt,
  hitTime,
  MOST_DARTS,
  meetingOf,
  positionOf,
  Swarm,
} from '../src/core/world/swarm.ts';

const DT = 1 / 60;
const FLOOR: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(200, 1, 200) };
const PLAIN = createSurface([FLOOR]);

/** Someone 1.6 m tall. */
const someone = (origin: Vec3, velocity = ZERO) => ({
  head: add(origin, vec3(0, 1.6, 0)),
  player: { origin, velocity, mode: 'grounded' as const },
});

type Watch = (swarm: Swarm, time: number) => void;

function unleash(
  terrain: Terrain,
  seconds: number,
  watch: Watch = () => {},
  { number = 1, seed = 1, at = ZERO, velocity = ZERO } = {},
): Swarm {
  const swarm = new Swarm({ seed, number }, terrain);
  swarm.begin(0);
  for (let time = DT; time < seconds; time += DT) {
    swarm.advance(time, { origin: at, velocity, mode: 'grounded' });
    watch(swarm, time);
  }
  return swarm;
}

/** Everything let loose over a while. */
function volley(terrain: Terrain, seconds: number, options = {}): Dart[] {
  const darts: Dart[] = [];
  unleash(terrain, seconds, (swarm) => darts.push(...swarm.loosed), options);
  return darts;
}

/** Seconds until someone standing still is killed. */
function survival(terrain: Terrain, at: Vec3, { number = 1, seed = 1 } = {}): number {
  const { head, player } = someone(at);
  const swarm = new Swarm({ seed, number }, terrain);
  swarm.begin(0);
  for (let time = DT; time < 600; time += DT) {
    swarm.advance(time, player);
    if (swarm.strikes(head, player)) return time;
  }
  return Number.POSITIVE_INFINITY;
}

const median = (values: number[]): number =>
  values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const seeds = Array.from({ length: 15 }, (_, i) => i);

describe('how fierce the swarm is', () => {
  it('builds steadily from a gentle opening to its worst', () => {
    const times = [0, 40, 80, 120, 160, 200, 240];
    const furies = times.map((time) => furyAt(1, time));
    furies.slice(1).forEach((fury, i) => {
      const before = furies[i] as typeof fury;
      expect(fury.intensity).toBeGreaterThanOrEqual(before.intensity);
      expect(fury.perSecond).toBeGreaterThanOrEqual(before.perSecond);
      expect(fury.flightTime).toBeLessThanOrEqual(before.flightTime);
      expect(fury.aimedShare).toBeGreaterThanOrEqual(before.aimedShare);
    });
    expect(furies[0]?.intensity).toBe(0);
    expect(furies.at(-1)?.intensity).toBe(1);
  });

  it('begins harsher on later levels, but never at its worst', () => {
    const openings = [1, 2, 3, 5, 10, 50].map((level) => furyAt(level, 0).intensity);
    openings.slice(1).forEach((intensity, i) => {
      expect(intensity).toBeGreaterThan(openings[i] as number);
    });
    expect(openings.at(-1)).toBeLessThan(0.6);
  });

  it('always leaves time to see a mark and walk off it', () => {
    expect(furyAt(99, 999).flightTime).toBeGreaterThan(1.1);
  });
});

describe('the swarm', () => {
  it('does nothing until it is let loose, then gives a moment to take it in', () => {
    const swarm = new Swarm({ seed: 1, number: 10 }, PLAIN);
    for (let time = 0; time < 5; time += DT) swarm.advance(time, someone(ZERO).player);
    expect(swarm.flying).toEqual([]);
    expect(swarm.intensity).toBe(0);
    expect(swarm.isLoose).toBe(false);

    const [first] = volley(PLAIN, 10, { number: 10 });
    expect(first?.loosedAt).toBeGreaterThan(2);
    expect(first?.loosedAt).toBeLessThan(4);
  });

  it('is the same every time for the same level', () => {
    expect(volley(PLAIN, 20)).toEqual(volley(PLAIN, 20));
    expect(volley(PLAIN, 20, { seed: 2 })).not.toEqual(volley(PLAIN, 20));
  });

  it('never has more in the air than can be drawn, and dozens at its worst', () => {
    let most = 0;
    unleash(PLAIN, 260, ({ flying }) => {
      most = Math.max(most, flying.length);
    });
    expect(most).toBeGreaterThan(24);
    expect(most).toBeLessThanOrEqual(MOST_DARTS);
  });

  it('lands each dart on whatever it was marked for, on time', () => {
    const started = new Map<Dart, number>();
    let finished = 0;
    unleash(PLAIN, 30, (swarm, time) => {
      for (const dart of swarm.loosed) started.set(dart, time);
      for (const dart of swarm.burst) {
        finished++;
        expect(time - (started.get(dart) ?? 0)).toBeCloseTo(dart.flightTime, 1);
        expect(swarm.flying).not.toContain(dart);
        expect(positionOf(dart, time)).toEqual(dart.at);
      }
    });
    expect(finished).toBeGreaterThan(20);
  });

  it('comes down from high above onto the first thing in the way', () => {
    const roof: Solid = { kind: 'box', center: vec3(0, 6, 0), half: vec3(30, 0.5, 30) };
    for (const dart of volley(createSurface([FLOOR, roof]), 30)) {
      const isOnRoof = Math.abs(dart.at.y - 6.5) < 0.02;
      const isBeside = Math.max(Math.abs(dart.at.x), Math.abs(dart.at.z)) > 29.9;
      expect(isOnRoof || isBeside).toBe(true);
      expect(dart.from.y).toBeGreaterThan(dart.at.y + 30);
      expect(length(dart.normal)).toBeCloseTo(1);
    }
  });

  it('comes down harmlessly over a chasm', () => {
    const island: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(5, 1, 5) };
    for (const { at } of volley(createSurface([island]), 30)) {
      expect(Math.max(Math.abs(at.x), Math.abs(at.z))).toBeLessThanOrEqual(5.01);
      expect(at.y).toBeGreaterThan(-2.01);
    }
  });

  it('leans in more as it builds, and each flight comes in together', () => {
    const lean = ({ from, at }: Dart): number =>
      Math.hypot(from.x - at.x, from.z - at.z) / (from.y - at.y);
    const darts = volley(PLAIN, 240);
    const early = darts.filter(({ loosedAt }) => loosedAt < 15).map(lean);
    const late = darts.filter(({ loosedAt }) => loosedAt > 200).map(lean);
    expect(Math.max(...early)).toBeLessThan(0.35);
    expect(Math.max(...late)).toBeGreaterThan(0.8);
  });

  it('leads someone who keeps running in a straight line', () => {
    const velocity = vec3(0, 0, -6.5);
    const darts = volley(PLAIN, 160, { velocity }).filter(({ loosedAt }) => loosedAt > 100);
    const near = darts.filter(({ at }) => length(at) < 14);
    const ahead = near.filter(({ at }) => at.z < 0);
    expect(ahead.length).toBeGreaterThan(0.6 * near.length);
  });
});

describe('who a dart kills', () => {
  /** Runs until a dart bursts that `accept` likes, then asks whether it kills whoever `placed` gives. */
  function firstBurst(terrain: Terrain, placed: (dart: Dart) => Vec3): boolean {
    let isKilled: boolean | null = null;
    unleash(terrain, 20, (swarm) => {
      const [dart] = swarm.burst;
      if (!dart || isKilled !== null) return;
      const { head, player } = someone(placed(dart));
      isKilled = swarm.strikes(head, player);
    });
    if (isKilled === null) throw new Error('Nothing burst');
    return isKilled;
  }
  const beside = (metres: number) => (dart: Dart) => add(dart.at, vec3(metres, 0, 0));

  it('kills within its blast, and not beyond', () => {
    expect(firstBurst(PLAIN, beside(0.9 * BLAST_RADIUS))).toBe(true);
    expect(firstBurst(PLAIN, beside(1.1 * BLAST_RADIUS))).toBe(false);
  });

  it('does not reach through a roof', () => {
    const roof: Solid = { kind: 'box', center: vec3(0, 2.2, 0), half: vec3(60, 0.1, 60) };
    const roofed = createSurface([FLOOR, roof]);
    expect(firstBurst(roofed, ({ at }) => vec3(at.x, 0, at.z))).toBe(false);
    expect(firstBurst(roofed, ({ at }) => at)).toBe(true);
  });

  /** Straight down onto the origin, two seconds after zero. */
  const plumb: Dart = {
    ...{ number: 1, from: vec3(0, 60, 0), at: ZERO, normal: vec3(0, 1, 0) },
    ...{ loosedAt: 0, flightTime: 2 },
  };

  it('kills whoever it meets on the way down, such as a climber', () => {
    const meeting = (x: number, from: number, until: number): number | null =>
      meetingOf(plumb, { feet: vec3(x, 12, 0), height: 1.6 }, ZERO, [from, until]);
    expect(meeting(0, 0, 2)).toBeCloseTo((2 * (60 - 13.6)) / 60);
    expect(meeting(0, 1.5, 1.6)).toBeCloseTo(1.55, 1);
    expect(meeting(0, 0, 1.5)).toBeNull();
    expect(meeting(0, 1.7, 2)).toBeNull();
    expect(meeting(0.8, 0, 2)).toBeNull();
  });

  it('warns only whoever will be hit if they carry on, and only shortly before', () => {
    const secondsLeft = (now: number, x: number, vx = 0): number | null => {
      const at = hitTime(plumb, { feet: vec3(x, 0, 0), height: 1.6 }, vec3(vx, 0, 0), now, PLAIN);
      return at === null ? null : at - now;
    };
    expect(secondsLeft(0.2, 0)).toBeNull();
    expect(secondsLeft(1.4, 0)).toBeCloseTo(0.5467);
    expect(secondsLeft(1.4, 3)).toBeNull();
    expect(secondsLeft(1.4, 3, -5)).toBeCloseTo(0.6);
    expect(secondsLeft(1.4, 0, 6)).toBeNull();
    expect(secondsLeft(1.4, 0.8)).toBeCloseTo(0.6);
  });
});

describe('how long someone lasts', () => {
  it('is long enough to understand it, but not long, if they stand still', () => {
    const inTheOpen = median(seeds.map((seed) => survival(PLAIN, ZERO, { seed })));
    expect(inTheOpen).toBeGreaterThan(12);
    expect(inTheOpen).toBeLessThan(45);
    const later = median(seeds.map((seed) => survival(PLAIN, ZERO, { seed, number: 10 })));
    expect(later).toBeLessThan(inTheOpen);
    expect(later).toBeGreaterThan(6);
  });

  it('is longer under a roof, but nowhere is safe for good', () => {
    // A table, open on every side.
    const roof: Solid = { kind: 'box', center: vec3(0, 2.6, 0), half: vec3(2, 0.2, 2) };
    const roofed = createSurface([FLOOR, roof]);
    const sheltered = seeds.map((seed) => survival(roofed, ZERO, { seed }));
    const open = seeds.map((seed) => survival(PLAIN, ZERO, { seed }));
    expect(median(sheltered)).toBeGreaterThan(1.3 * median(open));
    expect(Math.max(...sheltered)).toBeLessThan(180);
  });
});

it('marks no two darts on quite the same spot', () => {
  const darts = volley(PLAIN, 20);
  darts.slice(1).forEach((dart, i) => {
    expect(distanceBetween(dart.at, (darts[i] as Dart).at)).toBeGreaterThan(0.01);
  });
});
