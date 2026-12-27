import { describe, expect, it } from 'vitest';
import { dot, length, normalize, UP, vec3 } from '../src/core/math.ts';
import {
  BODY_RADIUS,
  createSplatShape,
  depthInside,
  isUnderBody,
  reachOf,
  SHAPE_REACH,
  smearAxis,
} from '../src/core/paint/splatShape.ts';

const SEEDS = [0, 1, 2, 3, 4, 5, 6, 7];
const ANGLES = Array.from({ length: 180 }, (_, i) => (i / 90) * Math.PI);
const atRadius = (r: number) => ANGLES.map((a) => ({ x: r * Math.cos(a), y: r * Math.sin(a) }));

describe('the shape of a splat', () => {
  it('has a full body, and nothing beyond its reach', () => {
    for (const shape of SEEDS.map(createSplatShape)) {
      for (const { x, y } of atRadius(BODY_RADIUS * 0.98)) {
        expect(depthInside(shape, x, y)).toBeGreaterThan(0);
      }
      for (const { x, y } of atRadius(SHAPE_REACH)) {
        expect(depthInside(shape, x, y)).toBeLessThan(0);
      }
    }
  });

  it('has an uneven edge, differently for each', () => {
    const edges = SEEDS.map((seed) => {
      const shape = createSplatShape(seed);
      return atRadius(0.88).map(({ x, y }) => (depthInside(shape, x, y) > 0 ? 1 : 0));
    });
    for (const edge of edges) {
      const share = edge.filter(Boolean).length / edge.length;
      expect(share).toBeGreaterThan(0.05);
      expect(share).toBeLessThan(0.7);
    }
    expect(new Set(edges.map(String)).size).toBe(SEEDS.length);
  });
});

describe('smearing', () => {
  const thrown = (x: number, y: number) => normalize(vec3(x, y, 0));

  it('is slight when paint lands squarely, and follows its direction when it does not', () => {
    expect(length(smearAxis(UP, thrown(0, -1), 0.3))).toBeCloseTo(1);
    const slanted = smearAxis(UP, thrown(2, -1), 0.3);
    expect(length(slanted)).toBeGreaterThan(1.3);
    expect(normalize(slanted).x).toBeCloseTo(1);
    expect(length(smearAxis(UP, thrown(100, -1), 0.3))).toBeLessThan(2);
  });

  it('stays in the surface', () => {
    for (const normal of [UP, vec3(1, 0, 0), normalize(vec3(1, 2, 3))]) {
      for (const direction of [thrown(0, -1), thrown(1, -1), thrown(-3, -1)]) {
        expect(dot(smearAxis(normal, direction, 0.7), normal)).toBeCloseTo(0);
      }
    }
  });

  it('makes a splat longer and narrower', () => {
    const axis = vec3(1.6, 0, 0);
    const isCovered = (x: number, z: number) => isUnderBody(vec3(x, 0, z), vec3(0, 0, 0), axis, 1);
    expect(isCovered(BODY_RADIUS * 1.2, 0)).toBe(true);
    expect(isCovered(0, BODY_RADIUS * 0.9)).toBe(false);
    expect(reachOf(axis)).toBeGreaterThan(SHAPE_REACH);
  });
});
