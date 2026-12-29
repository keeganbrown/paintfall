import { describe, expect, it } from 'vitest';
import { buildLaunchTower, buildSummit, type Landmark } from '../src/core/level/landmarks.ts';
import { buildKind, type Kind } from '../src/core/level/pieces.ts';
import type { Shape } from '../src/core/level/placement.ts';
import { type Vec3, vec3, ZERO } from '../src/core/math.ts';
import { type FlatControls, FlatPilot, IDLE_CONTROLS } from '../src/core/pilot/flatPilot.ts';
import { spawnPlayer, stepPlayer } from '../src/core/player/player.ts';
import { createRng } from '../src/core/rng.ts';
import { mergeBounds, type Solid, solidBounds } from '../src/core/terrain/solids.ts';
import { Terrain } from '../src/core/terrain/surface.ts';

const DT = 1 / 60;
const floor: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(80, 1, 80) };

/**
 * Climbing only what is pushed against, as on a phone, must get someone just as far as asking to. But they
 * walk through openings, and past what they meet aslant, so there are fewer pieces they are bound to climb.
 */
const WAYS: { way: string; how: Partial<FlatControls>; kinds: Kind[] }[] = [
  {
    way: 'asking to',
    how: { climb: true },
    kinds: ['turret', 'ziggurat', 'windowWall', 'moonGate', 'cofferedSlab', 'cornice'],
  },
  {
    way: 'pushing against it',
    how: { autoClimb: true },
    kinds: ['turret', 'ziggurat', 'cofferedSlab', 'ribbedDome', 'spiralStair'],
  },
];

/** Walks at a shape from some way off, climbing whatever is met, and says how high that gets someone. */
function heightReached(
  shape: Shape,
  from: Vec3,
  heading: number,
  seconds: number,
  how: Partial<FlatControls>,
): number {
  const terrain = new Terrain([floor, ...shape]);
  const pilot = new FlatPilot();
  let player = spawnPlayer(from, heading);
  let highest = 0;
  for (let t = 0; t < seconds; t += DT) {
    const input = pilot.pose({ ...IDLE_CONTROLS, moveY: 1, ...how }, player, terrain, DT);
    player = stepPlayer(player, input, terrain, DT);
    highest = Math.max(highest, player.origin.y);
  }
  return highest;
}

const approach = (angle: number, distance: number): Vec3 =>
  vec3(distance * Math.sin(angle), 0, distance * Math.cos(angle));

const landmarks: Record<string, Landmark> = {
  'a square launch tower': buildLaunchTower(createRng(1), ZERO, 10, 0),
  'a taller one': buildLaunchTower(createRng(2), ZERO, 13, 0),
  'a round launch tower': buildLaunchTower(createRng(7), ZERO, 9, 0),
  'a square summit': buildSummit(createRng(1), ZERO, 18),
  'a round summit': buildSummit(createRng(7), ZERO, 21),
};

describe.each(WAYS)('by $way', ({ how, kinds }) => {
  describe.each(Object.entries(landmarks))('%s', (_, { structure, top }) => {
    // Not from beyond the prow, where there is no ground to come from.
    it.each([-1.9, -1.4, -0.9, -0.5, 0, 0.3, 0.8, 1.2, 1.7])('can be climbed from %d', (angle) => {
      const reached = heightReached(structure, approach(angle, 14), angle, 30, how);
      expect(reached).toBeGreaterThan(top.y - 0.1);
    });
  });

  describe('pieces worth climbing', () => {
    it.each(kinds)('%s can be climbed by only pushing upward', (kind) => {
      for (const seed of [1, 2, 3]) {
        const shape = buildKind(createRng(seed), kind, 1);
        const { min, max } = mergeBounds(shape.map(solidBounds));
        const distance = Math.max(max.x, -min.x, max.z, -min.z) + 1;
        const reached = heightReached(shape, approach(seed, distance), seed, 15, how);
        expect(reached).toBeGreaterThan(max.y - 0.8);
      }
    });
  });
});

describe('pushing against something awkward', () => {
  /** Where someone gets to by walking at a piece, from one of twelve sides, for 15 seconds. */
  function walkAt(kind: Kind, seed: number, side: number): { heights: number[]; changes: number } {
    const shape = buildKind(createRng(seed), kind, 1);
    const { min, max } = mergeBounds(shape.map(solidBounds));
    const angle = (side * Math.PI) / 6 + 0.1;
    const distance = Math.max(max.x, -min.x, max.z, -min.z) + 1;
    const terrain = new Terrain([floor, ...shape]);
    const pilot = new FlatPilot();
    let player = spawnPlayer(approach(angle, distance), angle);
    const heights: number[] = [];
    let changes = 0;
    for (let t = 0; t < 15; t += DT) {
      const { mode } = player;
      const controls = { ...IDLE_CONTROLS, moveY: 1, autoClimb: true };
      player = stepPlayer(player, pilot.pose(controls, player, terrain, DT), terrain, DT);
      heights.push(player.origin.y);
      if (player.mode !== mode) changes++;
    }
    return { heights, changes };
  }

  it.each<[Kind, number, number]>([
    ['fallenColumn', 1, 2],
    ['fallenColumn', 2, 9],
    ['fallenColumn', 2, 10],
    ['cofferedSlab', 2, 8],
  ])('gets someone up %s %d from side %d', (kind, seed, side) => {
    expect(Math.max(...walkAt(kind, seed, side).heights)).toBeGreaterThan(0.8);
  });

  it.each<[Kind, number, number]>([
    ['bowl', 2, 3],
    ['bowl', 5, 3],
    ['windowWall', 2, 1],
  ])('never drags anyone down, nor grabs and lets go for ever: %s %d', (kind, seed, side) => {
    const { heights, changes } = walkAt(kind, seed, side);
    expect(Math.min(...heights)).toBeGreaterThan(-0.15);
    expect(changes).toBeLessThan(20);
  });
});
