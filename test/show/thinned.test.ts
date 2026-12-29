import { describe, expect, it } from 'vitest';
import { meshOf, type Sculpt } from '../../src/render/body/sculpt.ts';
import { thinned } from '../../src/render/body/thinned.ts';

/** A long pill: flat along its length, and round at its ends. */
const PILL: Sculpt = {
  min: [-0.02, -0.02, -0.05],
  max: [0.02, 0.02, 0.05],
  distance: (x, y, z) => Math.hypot(x, y, z - Math.max(-0.03, Math.min(0.03, z))) - 0.01,
};
const fine = meshOf(PILL, [0.002, 0.002, 0.002]);
const MOST = Math.round(fine.indices.length / 3 / 2);

describe('thinning a mesh', () => {
  const { positions, normals, indices, kept } = thinned(fine, MOST, () => 0);

  it('gets it down to size, keeping only vertices that were there', () => {
    expect(indices.length / 3).toBeLessThanOrEqual(MOST);
    expect(indices.length / 3).toBeGreaterThan(0.9 * MOST);
    expect(positions.length).toBe(normals.length);
    expect(kept.length).toBe(positions.length / 3);
    kept.forEach((from, i) => {
      expect(positions[3 * i]).toBe(fine.positions[3 * from]);
    });
  });

  it('stays closed, and close to the shape it was', () => {
    const edges = new Set<string>();
    for (let t = 0; t < indices.length; t += 3) {
      const corners = indices.slice(t, t + 3);
      corners.forEach((from, k) => {
        const edge = `${from} ${corners[(k + 1) % 3]}`;
        expect(edges.has(edge)).toBe(false);
        edges.add(edge);
      });
      const middle = [0, 1, 2].map(
        (axis) => corners.reduce((sum, i) => sum + (positions[3 * i + axis] as number), 0) / 3,
      ) as [number, number, number];
      expect(Math.abs(PILL.distance(...middle))).toBeLessThan(0.0006);
    }
    for (const edge of edges) expect(edges.has(edge.split(' ').reverse().join(' '))).toBe(true);
  });

  it('leaves alone whatever it is told matters', () => {
    const matters = (a: number, b: number): number =>
      Math.min(fine.positions[3 * a + 2] ?? 0, fine.positions[3 * b + 2] ?? 0) < 0 ? 1 : 0;
    const half = thinned(fine, Math.round(1.4 * MOST), matters);
    const inHalf = (values: Float32Array, side: number): number =>
      values.filter((v, i) => i % 3 === 2 && Math.sign(v) === side).length;
    expect(inHalf(half.positions, -1)).toBe(inHalf(fine.positions, -1));
    expect(inHalf(half.positions, 1)).toBeLessThan(inHalf(fine.positions, 1));
  });
});
