import { expect, it } from 'vitest';
import { scale, UP, vec3 } from '../src/core/math.ts';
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
  radius: 0.5,
  hue: 0.25,
  ...extra,
});

it('finds a splat from every cell it reaches into, and no others', () => {
  const store = new SplatStore(bounds);
  const edge = store.gridOrigin.x + 3 * CELL_SIZE;
  store.add(splat(edge, 0));
  expect(store.splatsNear(vec3(edge - 0.1, 0, 0))).toHaveLength(1);
  expect(store.splatsNear(vec3(edge + 0.1, 0, 0))).toHaveLength(1);
  expect(store.splatsNear(vec3(edge + CELL_SIZE + 0.1, 0, 0))).toHaveLength(0);
});

it('pools repeated paint into one growing splat, but not onto the far side of a wall', () => {
  const store = new SplatStore(bounds);
  store.add(splat(0, 0));
  store.add(splat(0.05, 0, { hue: 0.75 }));
  expect(store.total).toBe(1);
  const [pool] = store.splatsNear(vec3(0, 0, 0));
  expect(pool?.radius).toBeGreaterThan(0.5);
  expect(pool?.hue).toBe(0.75);
  store.add(splat(0, 0, { normal: scale(UP, -1) }));
  expect(store.total).toBe(2);
});

it('drops the oldest paint from a full cell and keeps the newest last', () => {
  const store = new SplatStore(bounds);
  const count = SLOTS_PER_CELL + 4;
  for (let i = 0; i < count; i++)
    store.add(splat(0.02 + i * 0.045, 0.5, { radius: 0.1, hue: i / 64 }));
  const hues = store.splatsNear(vec3(0.5, 0, 0.5)).map((s) => s.hue * 64);
  expect(hues).toHaveLength(SLOTS_PER_CELL);
  expect(hues.at(-1)).toBe(count - 1);
  expect(hues[0]).toBe(4);
});

it('survives more splats than it can store, and paint outside its bounds', () => {
  const store = new SplatStore(bounds);
  for (let i = 0; i < MAX_SPLATS + 10; i++) {
    store.add(splat(((i * 7) % 200) / 10 - 10, Math.floor(i / 200) * 0.24 - 10, { radius: 0.05 }));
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
  expect(store.takeDirty()).toEqual({ splats: [], cells: [] });
});
