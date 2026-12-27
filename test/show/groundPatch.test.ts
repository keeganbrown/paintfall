import { describe, expect, it } from 'vitest';
import { distanceBetween, normalize, UP, type Vec3, vec3, ZERO } from '../../src/core/math.ts';
import { PATCH_POINTS, PatchLayer, type PatchPoints } from '../../src/core/show/groundPatch.ts';
import type { Solid } from '../../src/core/world/solids.ts';
import { createSurface, type Terrain } from '../../src/core/world/surface.ts';

const RADIUS = 1.2;
const FLOOR: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(50, 1, 50) };

type Point = Readonly<{ place: Vec3; out: number }>;

/** Lays a patch second in a pair, as they share arrays. */
function lay(terrain: Terrain, at = ZERO, normal = UP): Point[] {
  const patch: PatchPoints = {
    places: new Float32Array(2 * PATCH_POINTS * 3),
    offsets: new Float32Array(2 * PATCH_POINTS * 2),
  };
  const layer = new PatchLayer(terrain, { at, normal, radius: RADIUS }, patch, PATCH_POINTS);
  while (!layer.isDone) layer.layNextSpoke();
  expect(patch.places.subarray(0, 3 * PATCH_POINTS).every((v) => v === 0)).toBe(true);
  return Array.from({ length: PATCH_POINTS }, (_, i) => {
    const [x = 0, y = 0, z = 0] = patch.places.subarray(3 * (PATCH_POINTS + i));
    const [u = 0, v = 0] = patch.offsets.subarray(2 * (PATCH_POINTS + i));
    return { place: vec3(x, y, z), out: Math.hypot(u, v) };
  });
}

const furthest = (points: Point[]): number => Math.max(...points.map(({ out }) => out));

describe('a mark on the ground', () => {
  it('is a disc of the right size on a floor', () => {
    const points = lay(createSurface([FLOOR]));
    expect(points[0]).toEqual({ place: ZERO, out: 0 });
    expect(points.filter(({ out }) => Math.abs(out - 1) < 1e-3).length).toBeGreaterThan(8);
    for (const { place } of points) expect(place.y).toBeCloseTo(0, 2);
  });

  it('knows how far each point really is from the middle', () => {
    const step: Solid = { kind: 'box', center: vec3(1.4, 0.15, 0), half: vec3(1, 0.15, 5) };
    for (const { place, out } of lay(createSurface([FLOOR, step]))) {
      expect(out).toBeCloseTo(distanceBetween(place, ZERO) / RADIUS, 2);
    }
  });

  it('goes up and down steps', () => {
    const step: Solid = { kind: 'box', center: vec3(1.4, 0.15, 0), half: vec3(1, 0.15, 5) };
    const terrain = createSurface([FLOOR, step]);
    const points = lay(terrain);
    for (const { place } of points) expect(Math.abs(terrain.distance(place))).toBeLessThan(0.02);
    expect(points.some(({ place }) => place.y > 0.29)).toBe(true);
    expect(points.some(({ place }) => place.y < 0.01)).toBe(true);
  });

  it('stops at the edge of a drop, rather than hang in the air', () => {
    const top: Solid = { kind: 'box', center: vec3(-4.5, -5, 0), half: vec3(5, 5, 5) };
    const points = lay(createSurface([top]));
    for (const { place } of points) {
      expect(place.x).toBeLessThan(0.54);
      expect(place.y).toBeGreaterThan(-0.05);
    }
    expect(Math.max(...points.map(({ place }) => place.x))).toBeGreaterThan(0.4);
    expect(furthest(points)).toBeCloseTo(1);
  });

  it('stops at a wall, and does not climb onto what is overhead', () => {
    const wall: Solid = { kind: 'box', center: vec3(1.6, 2, 0), half: vec3(1, 2, 5) };
    const lintel: Solid = { kind: 'box', center: vec3(-1, 0.75, 0), half: vec3(0.6, 0.1, 5) };
    const points = lay(createSurface([FLOOR, wall, lintel]));
    for (const { place } of points) {
      expect(place.x).toBeLessThan(0.62);
      expect(place.y).toBeLessThan(0.1);
    }
  });

  it('lies along a slope', () => {
    const slope: Solid = {
      ...{ kind: 'box', center: vec3(0, 0, 0), half: vec3(5, 1, 5) },
      pitch: 0.5,
    };
    const terrain = createSurface([slope]);
    const normal = normalize(vec3(0, Math.cos(0.5), Math.sin(0.5)));
    const points = lay(terrain, normal, normal);
    for (const { place } of points) expect(Math.abs(terrain.distance(place))).toBeLessThan(0.02);
    expect(furthest(points)).toBeCloseTo(1);
  });
});
