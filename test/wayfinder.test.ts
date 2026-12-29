import { describe, expect, it } from 'vitest';
import { distanceBetween, type Vec3, vec3 } from '../src/core/math.ts';
import { isClear } from '../src/core/swarm/airMap.ts';
import { Wayfinder } from '../src/core/swarm/wayfinder.ts';
import { type Bounds, mergeBounds, type Solid, solidBounds } from '../src/core/terrain/solids.ts';
import { createSurface, type Terrain } from '../src/core/terrain/surface.ts';

const box = (center: Vec3, half: Vec3): Solid => ({ kind: 'box', center, half });
const FLOOR = box(vec3(0, -1, 0), vec3(30, 1, 30));

/** A room round the origin, 6 m across and 3 m high, whose front wall (toward +Z) has a gap in it. */
const room = (gap: number): Solid[] => {
  const side = (6 - gap) / 4;
  return [
    ...[FLOOR, box(vec3(0, 3.2, 0), vec3(3.2, 0.2, 3.2))],
    ...[box(vec3(-3, 1.5, 0), vec3(0.2, 1.5, 3)), box(vec3(3, 1.5, 0), vec3(0.2, 1.5, 3))],
    box(vec3(0, 1.5, -3), vec3(3, 1.5, 0.2)),
    box(vec3(-3 + side, 1.5, 3), vec3(side, 1.5, 0.2)),
    box(vec3(3 - side, 1.5, 3), vec3(side, 1.5, 0.2)),
  ];
};
const boundsOf = (solids: readonly Solid[]): Bounds => mergeBounds(solids.map(solidBounds));

function finderTo(goal: Vec3, solids: readonly Solid[]): { ways: Wayfinder; terrain: Terrain } {
  const terrain = createSurface(solids);
  const ways = new Wayfinder(terrain, boundsOf(solids));
  for (let i = 0; i < 200; i++) ways.update(goal);
  return { ways, terrain };
}

/** Follows the way from `start`, a quarter of a metre at a time, and says how it went. */
function follow(start: Vec3, goal: Vec3, solids: readonly Solid[]) {
  const { ways, terrain } = finderTo(goal, solids);
  const lead = { x: 0, y: 0, z: 0 };
  let [place, tightest] = [start, Number.POSITIVE_INFINITY];
  for (let i = 0; i < 400; i++) {
    if (distanceBetween(place, goal) < 1.1) return { hasArrived: true, tightest, steps: i };
    if (!ways.lead(place, lead)) return { hasArrived: false, tightest, steps: i };
    const gap = distanceBetween(place, lead);
    const share = Math.min(1, 0.25 / Math.max(gap, 1e-6));
    place = vec3(
      place.x + (lead.x - place.x) * share,
      place.y + (lead.y - place.y) * share,
      place.z + (lead.z - place.z) * share,
    );
    tightest = Math.min(tightest, terrain.distance(place));
  }
  return { hasArrived: false, tightest, steps: 400 };
}

describe('finding a way to someone', () => {
  it('goes straight there over open ground', () => {
    const { hasArrived, steps } = follow(vec3(6, 6, 2), vec3(0, 1, 0), [FLOOR]);
    expect(hasArrived).toBe(true);
    expect(steps).toBeLessThan(45);
  });

  it('goes round a wall, without touching it', () => {
    const wall = box(vec3(0, 3, 3), vec3(4, 3, 0.15));
    const { hasArrived, tightest } = follow(vec3(0, 1, 6), vec3(0, 1, 0), [FLOOR, wall]);
    expect(hasArrived).toBe(true);
    expect(tightest).toBeGreaterThan(0.12);
  });

  it.each([1.3, 2, 4])('gets into a room through a gap %f m wide', (gap) => {
    const { hasArrived, tightest } = follow(vec3(1, 7, -4), vec3(0.4, 1, -1), room(gap));
    expect(hasArrived).toBe(true);
    expect(tightest).toBeGreaterThan(0.12);
  });

  it('knows that there is no way into a room without one', () => {
    const { hasArrived, steps } = follow(vec3(1, 7, -4), vec3(0.4, 1, -1), room(0));
    expect(hasArrived).toBe(false);
    expect(steps).toBe(0);
  });

  it('keeps up with someone who moves', () => {
    const solids = [FLOOR];
    const ways = new Wayfinder(createSurface(solids), boundsOf(solids));
    const lead = { x: 0, y: 0, z: 0 };
    for (let i = 0; i < 300; i++) ways.update(vec3(-8 + i * 0.05, 1, 0));
    expect(ways.lead(vec3(7, 1, 6), lead)).toBe(true);
    expect(lead.z).toBeLessThan(6);
  });

  it('knows nothing of places far from them', () => {
    const { ways } = finderTo(vec3(0, 1, 0), [FLOOR]);
    expect(ways.reaches(vec3(4, 3, 0))).toBe(true);
    expect(ways.covers(vec3(25, 3, 0))).toBe(false);
    expect(ways.reaches(vec3(25, 3, 0))).toBe(false);
  });
});

describe('a clear line', () => {
  const pillar = createSurface([FLOOR, box(vec3(0, 2, 0), vec3(0.3, 2, 0.3))]);
  it('leaves room on either side', () => {
    expect(isClear(pillar, vec3(-4, 1, 1), vec3(4, 1, 1), 0.3)).toBe(true);
    expect(isClear(pillar, vec3(-4, 1, 0.45), vec3(4, 1, 0.45), 0.3)).toBe(false);
    expect(isClear(pillar, vec3(-4, 1, 0), vec3(4, 1, 0), 0.3)).toBe(false);
    expect(isClear(pillar, vec3(-4, 1, 0), vec3(-1, 1, 0), 0.3)).toBe(true);
  });
});
