import { describe, expect, it } from 'vitest';
import { FORWARD, scale, UP, vec3 } from '../src/core/math.ts';
import { loopsDistance } from '../src/core/terrain/outlines.ts';
import { type Solid, solidBounds, solidDistance } from '../src/core/terrain/solids.ts';
import { createSurface, MAX_DISTANCE, raycast } from '../src/core/terrain/surface.ts';

const box: Solid = { kind: 'box', center: vec3(0, 1, 0), half: vec3(2, 1, 1), yaw: 0 };

describe('solidDistance', () => {
  it('measures boxes outside, at corners, and inside', () => {
    expect(solidDistance(box, vec3(0, 5, 0))).toBeCloseTo(3);
    expect(solidDistance(box, vec3(5, 6, 0))).toBeCloseTo(5);
    expect(solidDistance(box, vec3(0, 1.5, 0))).toBeCloseTo(-0.5);
  });

  it('respects box yaw', () => {
    expect(solidDistance({ ...box, yaw: Math.PI / 2 }, vec3(0, 1, 3))).toBeCloseTo(1);
  });

  it('measures cylinders and spheres', () => {
    const cylinder: Solid = { kind: 'cylinder', center: vec3(0, 0, 0), radius: 1, halfHeight: 2 };
    expect(solidDistance(cylinder, vec3(3, 0, 0))).toBeCloseTo(2);
    expect(solidDistance(cylinder, vec3(0, 3, 0))).toBeCloseTo(1);
    expect(solidDistance({ kind: 'sphere', center: vec3(1, 0, 0), radius: 1 }, vec3(4, 0, 0))).toBe(
      2,
    );
  });
});

it('an outline with the same corner twice is still measured', () => {
  const corners = [
    { x: 0, z: 0 },
    { x: 2, z: 0 },
    { x: 2, z: 0 },
    { x: 0, z: 2 },
  ];
  expect(loopsDistance(3, 0, [corners])).toBeCloseTo(1);
  expect(loopsDistance(0.5, 0.5, [corners])).toBeCloseTo(-0.5);
});

it('solidBounds encloses a rotated box', () => {
  const { min, max } = solidBounds({ ...box, yaw: Math.PI / 2 });
  expect(min.x).toBeCloseTo(-1);
  expect(max.z).toBeCloseTo(2);
});

describe('createSurface', () => {
  const surface = createSurface([box, { kind: 'sphere', center: vec3(20, 0, 0), radius: 1 }]);

  it('returns the nearest solid and caps far distances', () => {
    expect(surface.distance(vec3(21.5, 0, 0))).toBeCloseTo(0.5);
    expect(surface.distance(vec3(0, 50, 0))).toBe(MAX_DISTANCE);
    expect(surface.distance(vec3(500, 0, 500))).toBe(MAX_DISTANCE);
  });

  it('has outward normals that turn smoothly around an edge', () => {
    expect(surface.normal(vec3(0, 2.2, 0)).y).toBeCloseTo(1);
    const corner = surface.normal(vec3(2.3, 2.3, 0));
    expect(corner.x).toBeCloseTo(Math.SQRT1_2);
    expect(corner.y).toBeCloseTo(Math.SQRT1_2);
  });

  it('raycasts from far away', () => {
    expect(raycast(surface, vec3(0, 1, 30), FORWARD, 100)).toBeCloseTo(29, 1);
    expect(raycast(surface, vec3(0, 40, 0), scale(UP, -1), 100)).toBeCloseTo(38, 1);
    expect(raycast(surface, vec3(0, 1, 30), FORWARD, 10)).toBeNull();
    expect(raycast(surface, vec3(0, 1, 30), UP, 100)).toBeNull();
  });
});
