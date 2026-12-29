import { describe, expect, it } from 'vitest';
import { blend, meshOf, type Sculpt } from '../../src/render/body/sculpt.ts';

const RADIUS = 0.02;
const BALL: Sculpt = {
  min: [-0.03, -0.03, -0.03],
  max: [0.03, 0.03, 0.03],
  distance: (x, y, z) => Math.hypot(x, y, z) - RADIUS,
};

describe('meshing a sculpted solid', () => {
  const { positions, normals, indices } = meshOf(BALL, [
    0.004,
    0.003,
    (z) => (z < 0 ? 0.004 : 0.006),
  ]);
  const vertices = Array.from({ length: positions.length / 3 }, (_, i) => i);
  const at = (from: ArrayLike<number>, i: number): number[] =>
    [0, 1, 2].map((axis) => from[3 * i + axis] as number);

  it('puts every vertex on the surface, facing squarely out of it', () => {
    expect(vertices.length).toBeGreaterThan(200);
    for (const i of vertices) {
      const p = at(positions, i);
      expect(Math.hypot(...p)).toBeCloseTo(RADIUS, 5);
      const outward = at(normals, i).reduce((sum, n, k) => sum + n * (p[k] as number), 0);
      expect(outward / RADIUS).toBeCloseTo(1, 3);
    }
  });

  it('leaves no holes, and winds every triangle the right way', () => {
    const edges = new Map<string, number>();
    for (let t = 0; t < indices.length; t += 3) {
      const corners = [indices[t], indices[t + 1], indices[t + 2]] as [number, number, number];
      const [a, b, c] = corners.map((i) => at(positions, i)) as [number[], number[], number[]];
      const u = b.map((v, k) => v - (a[k] as number)) as [number, number, number];
      const v = c.map((w, k) => w - (a[k] as number)) as [number, number, number];
      const face = [
        u[1] * v[2] - u[2] * v[1],
        u[2] * v[0] - u[0] * v[2],
        u[0] * v[1] - u[1] * v[0],
      ];
      expect(face.reduce((sum, n, k) => sum + n * (a[k] as number), 0)).toBeGreaterThan(0);
      corners.forEach((from, k) => {
        const edge = `${from} ${corners[(k + 1) % 3]}`;
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
      });
    }
    for (const [edge, count] of edges) {
      expect(count).toBe(1);
      expect(edges.get(edge.split(' ').reverse().join(' '))).toBe(1);
    }
  });
});

it('blends two shapes into one, only near where they meet', () => {
  expect(blend(0.01, 0.01, 0.008)).toBeLessThan(0.01);
  expect(blend(0.01, 0.05, 0.008)).toBe(0.01);
});
