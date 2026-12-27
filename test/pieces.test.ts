import { describe, expect, it } from 'vitest';
import { type Vec3, vec3 } from '../src/core/math.ts';
import { RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { spawnPlayer, stepPlayer } from '../src/core/player/player.ts';
import { createRng } from '../src/core/rng.ts';
import { footprintDistance, footprintsOf } from '../src/core/world/footprint.ts';
import { solidBottom } from '../src/core/world/heights.ts';
import { buildKind, FAMILIES, KINDS, type Kind } from '../src/core/world/pieces.ts';
import { findRest, type Shape } from '../src/core/world/placement.ts';
import { endangers } from '../src/core/world/skyfall.ts';
import { mergeBounds, type Solid, solidBounds } from '../src/core/world/solids.ts';
import { Cluster, Terrain } from '../src/core/world/surface.ts';
import { MAX_CASTER_SOLIDS } from '../src/render/shadowUniforms.ts';
import { MeshBuilder } from '../src/render/solidMesh.ts';

const floor: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(30, 1, 30) };
const HEAD_HEIGHT = 1.6;

/** Small, large and enormous, each turned some way. */
const examplesOf = (kind: Kind): Shape[] =>
  [0.72, 1, 1.4, 2.2].map((size, i) => buildKind(createRng(31 * i + 7), kind, size));

describe.each(KINDS)('%s', (kind) => {
  const examples = examplesOf(kind);

  it('stands steadily on level ground', () => {
    for (const shape of examples) {
      const rest = findRest(shape, 0, 0, new Terrain([floor]));
      expect(rest?.isSteady).toBe(true);
      expect(rest?.height).toBeCloseTo(0, 1);
    }
  });

  it('casts a shadow under all of itself, and nowhere that is safe', () => {
    for (const shape of examples) {
      const footprints = footprintsOf(shape);
      const { min, max } = mergeBounds(shape.map(solidBounds));
      const undersideAt = (x: number, z: number): number =>
        Math.min(...shape.map((solid) => solidBottom(solid, x, z) ?? Number.POSITIVE_INFINITY));
      const shadeAt = (x: number, z: number, margin: number): number =>
        Math.min(
          Number.POSITIVE_INFINITY,
          ...footprints
            .filter((footprint) => footprintDistance(footprint, x, z) < margin)
            .map(({ bottom }) => bottom),
        );
      for (let x = min.x - 1; x < max.x + 1; x += 0.23) {
        for (let z = min.z - 1; z < max.z + 1; z += 0.23) {
          const underside = undersideAt(x, z);
          if (underside < HEAD_HEIGHT) {
            // A hair's breadth outside is within reach of the clearance that warnings allow for.
            expect(shadeAt(x, z, 0.16)).toBeLessThan(underside + 0.1);
          } else if (shadeAt(x, z, 0) < HEAD_HEIGHT) {
            const nearby = [-0.5, 0, 0.5].flatMap((dx) =>
              [-0.5, 0, 0.5].map((dz) => undersideAt(x + dx, z + dz)),
            );
            expect(Math.min(...nearby)).toBeLessThan(HEAD_HEIGHT + 0.9);
          }
        }
      }
    }
  });

  it('always leaves room for the shadows of others', () => {
    for (const shape of examples) {
      expect(footprintsOf(shape).length).toBeLessThanOrEqual(MAX_CASTER_SOLIDS / 2);
    }
  });

  it('has no hollow that a person could be shut in', () => {
    for (const shape of examples) expect(sealedRoom(shape)).toBeNull();
  });

  it('is cheap enough to draw by the hundred', () => {
    for (const shape of examples) {
      const builder = new MeshBuilder();
      for (const solid of shape) builder.add(solid, 0);
      expect(builder.indexCount / 3).toBeLessThan(4500);
    }
  });
});

const BODY = 0.25;
const STEP = 0.3;

/** Floods the air around a shape with bodies, and returns somewhere that none of them could get to. */
function sealedRoom(shape: Shape): string | null {
  const body = new Cluster([...shape, floor]);
  const { min, max } = mergeBounds(shape.map(solidBounds));
  const count = (lo: number, hi: number): number => Math.ceil((hi - lo) / STEP) + 3;
  const [nx, ny, nz] = [count(min.x, max.x), count(0, max.y), count(min.z, max.z)];
  const isFree = (i: number, j: number, k: number): boolean => {
    const p = vec3(min.x + (i - 1) * STEP, 0.3 + j * STEP, min.z + (k - 1) * STEP);
    return body.distance(p, 1) > BODY;
  };
  const key = (i: number, j: number, k: number): number => i + nx * (j + ny * k);
  const reached = new Set([key(0, ny - 1, 0)]);
  const queue: [number, number, number][] = [[0, ny - 1, 0]];
  for (let next = queue.pop(); next; next = queue.pop()) {
    const [i, j, k] = next;
    for (const [di, dj, dk] of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ] as const) {
      const [a, b, c] = [i + di, j + dj, k + dk];
      const isInside = a >= 0 && b >= 0 && c >= 0 && a < nx && b < ny && c < nz;
      if (!isInside || reached.has(key(a, b, c)) || !isFree(a, b, c)) continue;
      reached.add(key(a, b, c));
      queue.push([a, b, c]);
    }
  }
  for (let i = 0; i < nx; i++) {
    for (let k = 0; k < nz; k++) {
      if (!isFree(i, 0, k) || reached.has(key(i, 0, k))) continue;
      const [x, z] = [min.x + (i - 1) * STEP, min.z + (k - 1) * STEP];
      // Whoever was under a low part of it did not live to be shut in.
      if (!endangers(shape, vec3(x, HEAD_HEIGHT, z), 0)) return `${x},${z}`;
    }
  }
  return null;
}

describe('stairs', () => {
  const DT = 1 / 60;

  /** Walks until told to stop, turning to whatever heading `steer` says. Returns every height reached. */
  function walk(shape: Shape, from: Vec3, seconds: number, steer: (at: Vec3) => number): number[] {
    const terrain = new Terrain([floor, ...shape]);
    let player = spawnPlayer(from);
    const heights: number[] = [];
    for (let t = 0; t < seconds; t += DT) {
      const input = { ...RESTING_INPUT, move: { x: 0, y: 1 } };
      player = stepPlayer({ ...player, yaw: steer(player.origin) }, input, terrain, DT);
      heights.push(player.origin.y);
    }
    return heights;
  }

  it.each([1, 2, 3])('go straight up to a landing on foot (%i)', (seed) => {
    const stair = FAMILIES.stairs(createRng(seed), 1);
    const { max } = mergeBounds(stair.filter(({ kind }) => kind === 'box').map(solidBounds));
    const landing = Math.max(
      ...stair.filter(({ center }) => center.x === 0).map((s) => solidBounds(s).max.y),
    );
    const heights = walk(stair, vec3(0, 0, max.z + 2), 6, () => 0);
    expect(Math.max(...heights)).toBeCloseTo(landing, 1);
  });

  it.each([1, 2, 3, 4])('wind up around a pillar on foot (%i)', (seed) => {
    const stair = FAMILIES.spiralStair(createRng(seed), 1.2);
    const wedges = stair.filter((solid) => solid.kind === 'arc');
    const [first, second] = wedges as [Solid, Solid];
    const hand = Math.sign((second.yaw ?? 0) - (first.yaw ?? 0));
    const radius = 0.68 * (first.kind === 'arc' ? first.outer : 0);
    // Yaw turns left, so walking around to the left keeps the pillar on that side.
    const angle = (first.yaw ?? 0) - hand * 0.5;
    const start = vec3(-radius * Math.sin(angle), 0, -radius * Math.cos(angle));
    const heights = walk(stair, start, 5, ({ x, z }) => {
      const around = Math.atan2(-x, -z);
      const drift = Math.hypot(x, z) - radius;
      return around + hand * (Math.PI / 2 + drift);
    });
    const top = Math.max(...wedges.map((wedge) => solidBounds(wedge).max.y));
    expect(Math.max(...heights)).toBeCloseTo(top, 1);
  });
});
