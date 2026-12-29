import { describe, expect, it } from 'vitest';
import { distanceBetween, scale, UP, type Vec3, vec3 } from '../src/core/math.ts';
import { JOINS } from '../src/core/paint/joins.ts';
import type { Mark } from '../src/core/paint/mark.ts';
import { isUnderBody } from '../src/core/paint/splatShape.ts';
import {
  CELL_SIZE,
  FLOATS_PER_SPLAT,
  MAX_SPLATS,
  SLOTS_PER_CELL,
  type Splat,
  SplatStore,
} from '../src/core/paint/splatStore.ts';

const bounds = { min: vec3(-10, 0, -10), max: vec3(10, 10, 10) };
const splat = (x: number, z: number, extra: Partial<Splat> = {}): Splat => ({
  position: vec3(x, 0, z),
  normal: UP,
  direction: scale(UP, -1),
  radius: 0.5,
  hue: 0.25,
  at: 0,
  layer: 0,
  ...extra,
});

it('finds a splat from every cell it reaches into, and no others', () => {
  const store = new SplatStore(bounds);
  const edge = store.gridOrigin.x + 3 * CELL_SIZE;
  store.add(splat(edge, 0));
  expect(store.marksNear(vec3(edge - 0.1, 0, 0))).toHaveLength(1);
  expect(store.marksNear(vec3(edge + 0.1, 0, 0))).toHaveLength(1);
  expect(store.marksNear(vec3(edge + CELL_SIZE + 0.1, 0, 0))).toHaveLength(0);
});

it('lists paint on a wall further down, where it drips', () => {
  const store = new SplatStore(bounds);
  const wall = vec3(0, store.gridOrigin.y + 2 * CELL_SIZE + 0.8, 0);
  store.add(splat(0, 0, { position: wall, normal: vec3(1, 0, 0), direction: vec3(-1, 0, 0) }));
  expect(store.marksNear(vec3(0, wall.y - 0.85, 0))).toHaveLength(1);
});

it('pools repeated paint into one growing splat, but not onto the far side of a wall', () => {
  const store = new SplatStore(bounds);
  store.add(splat(0, 0));
  store.add(splat(0.05, 0, { hue: 0.75 }));
  expect(store.total).toBe(1);
  const [pool] = store.marksNear(vec3(0, 0, 0));
  expect(pool?.radius).toBeGreaterThan(0.5);
  expect(pool?.hue).toBe(0.75);
  store.add(splat(0, 0, { normal: scale(UP, -1) }));
  expect(store.total).toBe(2);
});

it('shows every shot where it hits, rather than pooling it into paint that is buried', () => {
  const store = new SplatStore(bounds);
  const here = vec3(0.7, 0, 0.7);
  store.add(splat(here.x, here.z, { hue: 0.1 }));
  // Too far off to pool with the first, but over the middle of it.
  store.add(splat(here.x + 0.25, here.z, { hue: 0.3, at: 1 }));
  store.add(splat(here.x + 0.02, here.z, { hue: 0.6, at: 2 }));
  const isOver = (mark: Mark): boolean => isUnderBody(here, mark.position, mark.axis, mark.radius);
  expect(store.marksNear(here).find(isOver)?.hue).toBeCloseTo(0.6);
});

it('remembers what a pool was like, so that it can grow and change colour smoothly', () => {
  const store = new SplatStore(bounds);
  store.add(splat(0, 0, { at: 2 }));
  const [fresh] = store.marksNear(vec3(0, 0, 0));
  expect(fresh).toMatchObject({ oldRadius: 0, oldHue: 0.25, hitAt: 2, bornAt: 2 });
  store.add(splat(0.05, 0, { hue: 0.75, at: 5 }));
  const [pool] = store.marksNear(vec3(0, 0, 0));
  expect(pool).toMatchObject({ oldRadius: 0.5, oldHue: 0.25, hitAt: 5, bornAt: 2 });
});

it('keeps the newest paint first', () => {
  const store = new SplatStore(bounds);
  for (let i = 0; i < 3; i++) store.add(splat(i * 0.4, 0, { hue: i / 4 }));
  expect(store.marksNear(vec3(0, 0, 0)).map((mark) => mark.hue)).toEqual([0.5, 0.25, 0]);
});

it('drops paint that is hidden from a full cell, however new, before paint that shows', () => {
  const store = new SplatStore(bounds);
  const corner = store.gridOrigin.x + 5 * CELL_SIZE;
  const alone = splat(corner + 0.12, corner + 0.12, { hue: 0.5, radius: 0.15 });
  store.add(alone);
  // Far more than fit, all in the rest of the same cell, and small enough to leave each other showing.
  for (let i = 0; i < 3 * SLOTS_PER_CELL; i++) {
    const nudge = (n: number): number => corner + 0.42 + (n % 12) * 0.045;
    store.add(splat(nudge(i), nudge(i / 12), { hue: 0, radius: 0.1, at: i }));
  }
  const marks = store.marksNear(alone.position);
  expect(marks.length).toBeGreaterThan(SLOTS_PER_CELL / 2);
  expect(marks.some((mark) => mark.hue === 0.5)).toBe(true);
});

it('leaves no gaps in ground that has been painted over and over', () => {
  const store = new SplatStore(bounds);
  const spots: Vec3[] = [];
  for (let i = 0; i < 600; i++) {
    const spot = vec3(((i * 0.618) % 1) * 8 - 4, 0, ((i * 0.7549) % 1) * 8 - 4);
    spots.push(spot);
    store.add(splat(spot.x, spot.z, { at: i * 0.14 }));
  }
  const isPainted = (p: Vec3): boolean =>
    store.marksNear(p).some((mark) => distanceBetween(mark.position, p) < mark.radius);
  expect(spots.filter((spot) => !isPainted(spot))).toEqual([]);
});

it('keeps paint that is hidden where it is flat, if part of it may fold onto something else', () => {
  const store = new SplatStore(bounds);
  const corner = store.gridOrigin.x + 5 * CELL_SIZE;
  // Hidden in the next cell along, where there might be a step for the rest of it to fold onto.
  store.add(splat(corner - 0.1, corner + 1, { radius: 0.8, hue: 0.5 }));
  for (let i = 1; i < 12; i++) {
    store.add(splat(corner + 0.75, corner + 0.4 + i * 0.1, { radius: 0.8, hue: 0, at: i }));
  }
  const next = store.marksNear(vec3(corner + 0.5, 0, corner + 1));
  expect(next.some((mark) => mark.hue === 0.5)).toBe(true);
});

it('forgets paint once all of it is hidden, unless what hides it is on fewer pieces', () => {
  const paintOver = (layer: number): number[] => {
    const store = new SplatStore(bounds);
    store.add(splat(0, 0, { hue: 0.5, radius: 0.3 }));
    for (let i = 1; i < 30; i++) {
      const angle = i * 2.4;
      const [x, z] = [0.25 * Math.cos(angle), 0.25 * Math.sin(angle)];
      store.add(splat(x, z, { hue: 0, radius: 0.8, at: i, layer }));
    }
    store.settle(40);
    return store.marksNear(vec3(0, 0, 0)).map((mark) => mark.hue);
  };
  expect(paintOver(1)).not.toContain(0.5);
  expect(paintOver(-1)).toContain(0.5);
});

it('never pools paint on a falling piece with paint on the ground beneath it', () => {
  const store = new SplatStore(bounds);
  store.add(splat(0, 0, { layer: 0 }));
  store.add(splat(0, 0, { layer: -1 }));
  store.add(splat(0, 0, { layer: 1 }));
  expect(store.marksNear(vec3(0, 0, 0)).map((mark) => mark.layer)).toEqual([1, -1, 0]);
});

describe('splats that meet', () => {
  /** How many of the places around each splat have joined another, oldest splat first. */
  const joinsAfter = (splats: readonly Splat[]): number[] => {
    const store = new SplatStore(bounds);
    for (const each of splats) store.add(each);
    store.settle(100);
    return splats.map((_, i) => countBits(store.splatData[i * FLOATS_PER_SPLAT + 16] as number));
  };
  const countBits = (n: number): number => n.toString(2).replaceAll('0', '').length;

  it('join where they overlap and nowhere else, whichever is on top', () => {
    const [left = 0, right = 0] = joinsAfter([splat(0, 0), splat(0.5, 0, { at: 1 })]);
    for (const joins of [left, right]) {
      expect(joins).toBeGreaterThan(0);
      expect(joins).toBeLessThan(JOINS / 2);
    }
    expect(joinsAfter([splat(0, 0), splat(2, 0, { at: 1 })])).toEqual([0, 0]);
  });

  it('have no edge left once there is paint all around', () => {
    const ring = Array.from({ length: 6 }, (_, i) =>
      splat(0.4 * Math.cos(i), 0.4 * Math.sin(i), { at: i + 1, radius: 0.7 }),
    );
    expect(joinsAfter([splat(0, 0), ...ring])[0]).toBe(JOINS);
  });

  it('do not join if they are on different pieces, or face different ways', () => {
    const side = { normal: vec3(1, 0, 0), direction: vec3(-1, 0, 0) };
    expect(joinsAfter([splat(0, 0), splat(0.4, 0, { at: 1, layer: -1 })])).toEqual([0, 0]);
    expect(joinsAfter([splat(0, 0), splat(0.4, 0, { at: 1, ...side })])).toEqual([0, 0]);
  });
});

it('survives more splats than it can store, and paint outside its bounds', () => {
  const store = new SplatStore({ min: vec3(-50, 0, -25), max: vec3(50, 2, 25) });
  for (let i = 0; i < MAX_SPLATS + 10; i++) {
    store.add(splat((i % 200) / 2 - 50, Math.floor(i / 200) / 2 - 20, { radius: 0.05 }));
  }
  store.add(splat(500, 500));
  expect(store.total).toBeGreaterThan(MAX_SPLATS);
});

it('reports what changed exactly once', () => {
  const store = new SplatStore(bounds);
  store.add(splat(0, 0));
  const dirty = store.takeDirty();
  expect(dirty.splats).toEqual([{ start: 0, count: FLOATS_PER_SPLAT }]);
  expect(dirty.cells.length).toBeGreaterThan(0);
  expect(store.takeDirty()).toEqual({ splats: [], cells: [], lists: [] });
});
