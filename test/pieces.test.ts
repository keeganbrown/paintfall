import { describe, expect, it } from 'vitest';
import { buildKind, FAMILIES, KINDS, type Kind } from '../src/core/level/pieces.ts';
import { findRest, type Shape } from '../src/core/level/placement.ts';
import { type Vec3, vec3 } from '../src/core/math.ts';
import { RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { spawnPlayer, stepPlayer } from '../src/core/player/player.ts';
import { createRng } from '../src/core/rng.ts';
import { endangers, HIT_MARGIN } from '../src/core/sky/skyfall.ts';
import { footprintDistance, footprintsOf } from '../src/core/terrain/footprint.ts';
import { solidBottom } from '../src/core/terrain/heights.ts';
import { mergeBounds, type Solid, solidBounds } from '../src/core/terrain/solids.ts';
import { Cluster, Terrain } from '../src/core/terrain/surface.ts';
import { MAX_CASTER_SOLIDS } from '../src/render/world/shadowUniforms.ts';
import { MeshBuilder } from '../src/render/world/solidMesh.ts';

const floor: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(30, 1, 30) };
const HEAD_HEIGHT = 1.6;
/** Where a body can be hit, as in the game. */
const BODY_HEIGHTS = [0.15, 0.6, 1];

/** Small, large and enormous, each turned some way. */
const examplesOf = (kind: Kind): Shape[] =>
  [0.72, 1, 1.4, 2.1].map((size, i) => buildKind(createRng(31 * i + 7), kind, size));

/** Height of the lowest part of a shape over a spot, or infinity if there is none. */
const undersideOf = (shape: Shape, x: number, z: number): number =>
  Math.min(...shape.map((solid) => solidBottom(solid, x, z) ?? Number.POSITIVE_INFINITY));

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
      const undersideAt = (x: number, z: number): number => undersideOf(shape, x, z);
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

  it('gives warning to everyone it would hit, whatever their height', () => {
    const rng = createRng(9);
    for (const shape of examples.slice(0, 2)) {
      const { min, max } = mergeBounds(shape.map(solidBounds));
      const body = new Cluster(shape);
      for (let i = 0; i < 60; i++) {
        const [x, z] = [rng.range(min.x - 0.3, max.x + 0.3), rng.range(min.z - 0.3, max.z + 0.3)];
        const eyes = rng.range(1.3, 2);
        // Either standing on any ledge, or with eyes a hair below where the underside comes to rest.
        const underside = undersideOf(shape, x, z);
        const isClose = i % 2 === 0 && underside < max.y;
        const feet = isClose ? underside - 0.06 - eyes : rng.range(0, 3);
        const isHit = BODY_HEIGHTS.some((share) => {
          for (let fallen = 0; fallen < max.y + 1; fallen += 0.05) {
            const p = vec3(x, feet + share * eyes - fallen, z);
            if (body.distance(p, HIT_MARGIN) < HIT_MARGIN) return true;
          }
          return false;
        });
        if (isHit) expect(endangers(shape, vec3(x, feet + eyes, z))).toBe(true);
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
/** Nobody shut in on the ground gets out by going higher than this. */
const HIGH_ENOUGH = 3.5;

/** Floods the air around a shape with bodies, and returns somewhere that none of them could get to. */
function sealedRoom(shape: Shape): string | null {
  const body = new Cluster([...shape, floor]);
  const { min, max } = mergeBounds(shape.map(solidBounds));
  const count = (lo: number, hi: number): number => Math.ceil((hi - lo) / STEP) + 3;
  const highest = Math.min(max.y, HIGH_ENOUGH);
  const [nx, ny, nz] = [count(min.x, max.x), count(0, highest), count(min.z, max.z)];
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

it('no kind has an outline with an edge of no length', () => {
  // Nothing can be measured from one, nor can it face any way.
  for (const kind of KINDS) {
    for (let seed = 0; seed < 150; seed++) {
      const loops = buildKind(createRng(seed), kind, 0.6 + (seed % 7) * 0.2).flatMap((solid) =>
        solid.kind === 'prism' ? solid.loops : [],
      );
      for (const loop of loops) {
        loop.forEach((from, i) => {
          const to = loop[(i + 1) % loop.length] ?? from;
          expect(Math.hypot(to.x - from.x, to.z - from.z), `${kind} ${seed}`).toBeGreaterThan(1e-4);
        });
      }
    }
  }
});
