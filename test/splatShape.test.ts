import { describe, expect, it } from 'vitest';
import {
  distanceBetween,
  dot,
  length,
  normalize,
  scale,
  UP,
  type Vec3,
  vec3,
} from '../src/core/math.ts';
import { ATLAS_SIZE, bakeSplatShapes, SHAPE_COUNT } from '../src/core/paint/splatRelief.ts';
import {
  BODY_RADIUS,
  createSplatShape,
  depthInside,
  isUnderBody,
  reachOf,
  SHAPE_REACH,
  smearAxis,
  unfold,
} from '../src/core/paint/splatShape.ts';
import { createRng } from '../src/core/rng.ts';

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

describe('the pictures of splats that shaders look up', () => {
  const pictures = bakeSplatShapes();
  const FLAT = 128;
  const texelAt = (picture: number, x: number, y: number) => {
    const texel = (v: number) => Math.floor(((v / SHAPE_REACH + 1) / 2) * ATLAS_SIZE);
    const start = 4 * ((picture * ATLAS_SIZE + texel(y)) * ATLAS_SIZE + texel(x));
    const [depth, slopeX, slopeY, thickness] = pictures.subarray(start, start + 4);
    return { depth, slopeX, slopeY, thickness };
  };

  it('are of thick paint in the middle, and of nothing at all around it', () => {
    for (let i = 0; i < SHAPE_COUNT; i++) {
      const middle = texelAt(i, 0, 0);
      expect(middle.depth).toBe(255);
      expect(middle.thickness).toBeGreaterThan(150);
      const corner = texelAt(i, -0.99 * SHAPE_REACH, -0.99 * SHAPE_REACH);
      expect(corner).toEqual({ depth: 1, slopeX: FLAT, slopeY: FLAT, thickness: 0 });
    }
  });

  it('rise inward from the edge', () => {
    const shape = createSplatShape(1);
    const edge = ANGLES.map((_, i) => 0.7 + i * 0.003).find((x) => depthInside(shape, x, 0) < 0.01);
    expect(texelAt(0, (edge as number) - 0.03, 0).slopeX).toBeLessThan(FLAT);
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

describe('unfolding paint that has folded over an edge', () => {
  const OUT = vec3(1, 0, 0);

  it('lays the far side of the edge flat, whether it drops away or stands up', () => {
    // The edge is 1 m from the middle, and the paint is 0.5 m past it.
    const past = vec3(1.5, 0, 0);
    expect(distanceBetween(unfold(vec3(1, -0.5, 0), UP, OUT), past)).toBeCloseTo(0);
    expect(distanceBetween(unfold(vec3(1, 0.5, 0), UP, scale(OUT, -1)), past)).toBeCloseTo(0);
  });

  it('changes nothing on the flat', () => {
    const offset = vec3(0.3, 0, -0.4);
    expect(distanceBetween(unfold(offset, UP, UP), offset)).toBeCloseTo(0);
  });

  it('changes smoothly as a surface curves, even one set back from what the paint hit', () => {
    const offset = vec3(0.3, -0.15, 0.5);
    const at = (degrees: number): Vec3 => {
      const angle = (degrees * Math.PI) / 180;
      return unfold(offset, UP, vec3(Math.sin(angle), Math.cos(angle), 0));
    };
    for (let degrees = -100; degrees < 100; degrees++) {
      expect(distanceBetween(at(degrees), at(degrees + 1))).toBeLessThan(0.01);
    }
  });

  it('brings nothing noticeably nearer to the middle, so that nothing is cut off at its reach', () => {
    const rng = createRng(5);
    const any = (): Vec3 => vec3(rng.range(-1, 1), rng.range(-1, 1), rng.range(-1, 1));
    for (let i = 0; i < 2000; i++) {
      const offset = any();
      const facing = normalize(any());
      const normal = normalize(any());
      if (dot(facing, normal) > 0.99) continue;
      expect(length(unfold(offset, facing, normal))).toBeGreaterThan(0.96 * length(offset));
    }
  });
});
