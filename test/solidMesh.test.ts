import { describe, expect, it } from 'vitest';
import {
  add,
  addScaled,
  cross,
  dot,
  length,
  normalize,
  scale,
  sub,
  type Vec3,
  vec3,
} from '../src/core/math.ts';
import { createRng } from '../src/core/rng.ts';
import { solidBottom, solidTop } from '../src/core/terrain/heights.ts';
import { type Solid, STANDING, solidBounds, solidDistance } from '../src/core/terrain/solids.ts';
import { MeshBuilder } from '../src/render/world/solidMesh.ts';

const center = vec3(1, 2, -3);
const arch = { inner: 1.5, outer: 2.2, halfAngle: 1.2, halfHeight: 0.6 };
const gable = {
  loops: [
    [
      { x: -3, z: 0 },
      { x: 3, z: 0 },
      { x: 3, z: -1 },
      { x: 0, z: -3 },
      { x: -1, z: -1.5 },
      { x: -3, z: -1 },
    ],
    [
      { x: 0.5, z: -0.5 },
      { x: 1.5, z: -0.5 },
      { x: 1, z: -1.2 },
    ],
  ],
  halfHeight: 0.4,
};

const solids: Record<string, Solid> = {
  box: { kind: 'box', center, half: vec3(2, 1, 0.5), yaw: 0.4 },
  'bevelled box': { kind: 'box', center, half: vec3(2, 1, 0.5), yaw: 0.4, bevel: 0.1 },
  'leaning box': { kind: 'box', center, half: vec3(1, 2, 0.4), yaw: 2, pitch: 0.5, bevel: 0.05 },
  'tapered box': { kind: 'box', center, half: vec3(2, 1.5, 0.7), yaw: 1, taper: 0.4, bevel: 0.05 },
  'box wider at the top': { kind: 'box', center, half: vec3(1, 1, 0.7), taper: 1.6 },
  pyramid: { kind: 'box', center, half: vec3(1, 1, 1), taper: 0 },
  cylinder: { kind: 'cylinder', center, radius: 1.2, halfHeight: 2 },
  'cylinder on its side': { kind: 'cylinder', center, radius: 0.6, halfHeight: 2, pitch: STANDING },
  cone: { kind: 'cylinder', center, radius: 1.2, halfHeight: 1, taper: 0.3 },
  'fluted column': { kind: 'cylinder', center, radius: 1, halfHeight: 2, flutes: 12, taper: 0.8 },
  sphere: { kind: 'sphere', center, radius: 2 },
  'curved wall': { kind: 'arc', center, yaw: 0.7, ...arch },
  'pie slice': { kind: 'arc', center, yaw: 0.7, ...arch, inner: 0 },
  arch: { kind: 'arc', center, yaw: 0.7, pitch: STANDING, ...arch },
  'most of a ring': { kind: 'arc', center, pitch: STANDING, ...arch, halfAngle: 2.6 },
  ring: { kind: 'arc', center, pitch: STANDING, ...arch, halfAngle: Math.PI },
  prism: { kind: 'prism', center, yaw: 0.3, ...gable },
  'standing prism': { kind: 'prism', center, yaw: 0.3, pitch: STANDING, ...gable },
  'tapered prism': { kind: 'prism', center, ...gable, taper: 0.5 },
  horns: { kind: 'arc', center, pitch: -STANDING, ...arch, halfAngle: 2.2 },
  dome: { kind: 'shell', center, radius: 2, halfThickness: 0.15, halfAngle: Math.PI / 2 },
  'filled dome': {
    ...{ kind: 'shell', center, radius: 2, halfThickness: 0.15 },
    ...{ halfAngle: Math.PI / 2, isFilled: true },
  },
  bowl: { kind: 'shell', center, pitch: Math.PI, radius: 2, halfThickness: 0.15, halfAngle: 1.1 },
  'leaning shell': {
    ...{ kind: 'shell', center, radius: 2, halfThickness: 0.15, halfAngle: 1.8 },
    ...{ yaw: 1, pitch: 1.2 },
  },
};

type Triangle = Readonly<{ corners: [Vec3, Vec3, Vec3]; normal: Vec3; isHollow: boolean }>;

function trianglesOf(solid: Solid): Triangle[] {
  const builder = new MeshBuilder();
  builder.add(solid, 7);
  const { positions, normals, pieces, indices } = builder.finish();
  expect(new Set(pieces)).toEqual(new Set([7]));
  const read = (from: ArrayLike<number>, i: number, stride = 3): Vec3 =>
    vec3(from[stride * i] ?? 0, from[stride * i + 1] ?? 0, from[stride * i + 2] ?? 0);
  return Array.from({ length: indices.length / 3 }, (_, t) => {
    const [a, b, c] = [...indices.subarray(3 * t, 3 * t + 3)] as [number, number, number];
    const normal = [a, b, c].map((i) => read(normals, i, 4)).reduce(add);
    return {
      corners: [read(positions, a), read(positions, b), read(positions, c)],
      normal: normalize(normal),
      isHollow: length(read(normals, a, 4)) < 100,
    };
  });
}

/** How far curved surfaces may stray from their flat faces, and bevels from round. */
const FACET_GAP = 0.05;

describe.each(Object.entries(solids))('%s', (_, solid) => {
  const triangles = trianglesOf(solid);
  const middles = triangles.map(({ corners: [a, b, c] }) => scale(add(add(a, b), c), 1 / 3));

  it('is drawn where it can be touched', () => {
    for (const { corners } of triangles) {
      for (const corner of corners) expect(solidDistance(solid, corner)).toBeCloseTo(0, 1);
    }
    for (const middle of middles)
      expect(Math.abs(solidDistance(solid, middle))).toBeLessThan(FACET_GAP);
  });

  it('is drawn facing outward', () => {
    triangles.forEach(({ corners: [a, b, c], normal, isHollow }, i) => {
      const area = cross(sub(b, a), sub(c, a));
      if (Math.hypot(area.x, area.y, area.z) < 1e-4) return;
      const facing = normalize(area);
      // In the hollow of a flute, normals say which way the column faces instead.
      expect(dot(facing, normal)).toBeGreaterThan(isHollow ? 0.2 : 0.7);
      const middle = middles[i] as Vec3;
      expect(solidDistance(solid, addScaled(middle, facing, 0.06))).toBeGreaterThan(0);
      expect(solidDistance(solid, addScaled(middle, facing, -0.06))).toBeLessThan(0);
    });
  });

  const rng = createRng(5);
  const { min, max } = solidBounds(solid);
  const somewhere = (margin: number): Vec3 =>
    vec3(
      rng.range(min.x - margin, max.x + margin),
      rng.range(min.y - margin, max.y + margin),
      rng.range(min.z - margin, max.z + margin),
    );

  it('has no hole or lump between its corners', () => {
    // Walking the distance field from outside must arrive at a drawn triangle.
    const surface = samplesOf(triangles);
    for (let i = 0; i < 40; i++) {
      const from = somewhere(1.5);
      const nearest = Math.min(
        ...surface.map((p) => Math.hypot(p.x - from.x, p.y - from.y, p.z - from.z)),
      );
      const claimed = Math.abs(solidDistance(solid, from));
      // Never further than it really is, or paint and people would pass through.
      expect(claimed).toBeLessThan(nearest + 0.02);
      // Nor so near that a hand could grip thin air.
      if (claimed < 0.15 && solidDistance(solid, from) > 0) expect(nearest).toBeLessThan(0.4);
    }
  });

  it('is enclosed by its bounds, without much to spare', () => {
    const corners = triangles.flatMap((triangle) => triangle.corners);
    for (const axis of ['x', 'y', 'z'] as const) {
      const values = corners.map((corner) => corner[axis]);
      expect(min[axis]).toBeLessThan(Math.min(...values) + 0.01);
      expect(max[axis]).toBeGreaterThan(Math.max(...values) - 0.01);
      expect(min[axis]).toBeGreaterThan(Math.min(...values) - 1.3);
      expect(max[axis]).toBeLessThan(Math.max(...values) + 1.3);
    }
  });

  it('knows how high its top and underside are', () => {
    // Flutes are left out, being too narrow to matter to what lands on a column.
    const slack = solid.kind === 'cylinder' && solid.flutes ? 0.15 : FACET_GAP;
    for (let i = 0; i < 60; i++) {
      const { x, z } = somewhere(0.2);
      const [top, bottom] = [solidTop(solid, x, z), solidBottom(solid, x, z)];
      // Right at the edge, one may be felt and the other missed.
      if ((top === null) !== (bottom === null)) continue;
      if (top === null || bottom === null) {
        for (let y = min.y; y < max.y; y += 0.1) {
          expect(solidDistance(solid, vec3(x, y, z))).toBeGreaterThan(-0.05);
        }
        continue;
      }
      expect(Math.abs(solidDistance(solid, vec3(x, top, z)))).toBeLessThan(slack);
      expect(Math.abs(solidDistance(solid, vec3(x, bottom, z)))).toBeLessThan(slack);
      for (let y = top + 0.03; y < max.y; y += 0.1) {
        expect(solidDistance(solid, vec3(x, y, z))).toBeGreaterThan(0);
      }
      for (let y = bottom - 0.03; y > min.y; y -= 0.1) {
        expect(solidDistance(solid, vec3(x, y, z))).toBeGreaterThan(0);
      }
    }
  });
});

/** Points spread over a mesh, about 0.15 m apart. */
function samplesOf(triangles: readonly Triangle[]): Vec3[] {
  return triangles.flatMap(({ corners: [a, b, c] }) => {
    const [u, v] = [sub(b, a), sub(c, a)];
    const longest = Math.max(Math.hypot(u.x, u.y, u.z), Math.hypot(v.x, v.y, v.z));
    const steps = Math.max(1, Math.ceil(longest / 0.15));
    const points: Vec3[] = [];
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps - i; j++) {
        points.push(addScaled(addScaled(a, u, i / steps), v, j / steps));
      }
    }
    return points;
  });
}

describe('curved walls laid on one another', () => {
  const course = (halfAngle: number, yaw: number, level: number): Solid => ({
    ...{ kind: 'arc', center: vec3(0, level + 0.5, 0), inner: 2, outer: 2.6 },
    ...{ halfAngle, yaw, halfHeight: 0.5 },
  });

  /** How far out a wall's outer face is, in some direction on the map, along the edge at `height`. */
  function reachAt(solid: Solid, height: number, angle: number): number {
    const [dx, dz] = [Math.sin(angle), -Math.cos(angle)];
    const crossings = trianglesOf(solid).flatMap(({ corners }) =>
      corners.flatMap((p, i) => {
        const q = corners[(i + 1) % 3] as Vec3;
        if (Math.abs(p.y - height) > 1e-4 || Math.abs(q.y - height) > 1e-4) return [];
        // Where the ray from the middle crosses this edge of the triangle.
        const [ex, ez] = [q.x - p.x, q.z - p.z];
        const across = dx * ez - dz * ex;
        if (Math.abs(across) < 1e-9) return [];
        const along = (p.z * dx - p.x * dz) / -across;
        const out = (p.x * ez - p.z * ex) / across;
        return along > -1e-6 && along < 1 + 1e-6 && out > 0 ? [out] : [];
      }),
    );
    return Math.max(...crossings);
  }

  it('share exactly the same corners, apart from at their ends', () => {
    // A wall from a real level.
    const halfHeight = 0.4313513796866154;
    const height = 2 * halfHeight;
    const [below, above] = [
      { halfAngle: 1.2721949175000191, y: 0.4313513796866154 },
      { halfAngle: 1.0972681163437665, y: 1.2940541390598463 },
    ].map(({ halfAngle, y }) => {
      const center = vec3(-7.248182640813076, y, -3.9604380016723275);
      const wall = { ...course(halfAngle, 4.736851805805274, 0), center, halfHeight };
      const corners = trianglesOf(wall as Solid).flatMap((triangle) => triangle.corners);
      const isOnJoint = ({ y }: Vec3): boolean => Math.abs(y - height) < 1e-3;
      return new Set(corners.filter(isOnJoint).map(({ x, y, z }) => `${x} ${y} ${z}`));
    }) as [Set<string>, Set<string>];
    // All but the four at its ends, where the one below carries on.
    expect([...above].filter((corner) => !below.has(corner))).toHaveLength(4);
    expect(above.size).toBeGreaterThan(12);
  });

  it.each([
    { upper: 0.7, yaw: 0.4 },
    { upper: 0.53, yaw: 0.4 },
    { upper: 0.9, yaw: 0.55 },
  ])('meet without a ledge between them ($upper, turned $yaw)', ({ upper, yaw }) => {
    const [below, above] = [course(1.3, 0.4, 0), course(upper, yaw, 1)];
    for (let share = -0.99; share < 1; share += 0.037) {
      const angle = share * upper - yaw;
      const ledge = reachAt(below, 1, angle) - reachAt(above, 1, angle);
      expect(Math.abs(ledge)).toBeLessThan(1e-4);
    }
  });
});
