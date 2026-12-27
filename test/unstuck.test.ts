import { describe, expect, it } from 'vitest';
import { type Vec3, vec3 } from '../src/core/math.ts';
import { type BodyInput, RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { headPosition, type Player, spawnPlayer, stepPlayer } from '../src/core/player/player.ts';
import { block } from '../src/core/world/masonry.ts';
import type { Shape } from '../src/core/world/placement.ts';
import { createSurface, type Surface } from '../src/core/world/surface.ts';

const DT = 1 / 72;
const floor = block(vec3(0, -2, 0), 20, 2, 20);
const world = (...solids: Shape): Surface => createSurface([floor, ...solids]);

/** Standing in a room, with their head this far from its middle. */
const standing = (x: number, z: number, eyes = 1.6): BodyInput => ({
  ...RESTING_INPUT,
  head: { ...RESTING_INPUT.head, position: vec3(x, eyes, z) },
});

function run(
  player: Player,
  seconds: number,
  surface: Surface,
  input: (t: number) => BodyInput,
): Player {
  let now = player;
  for (let t = 0; t < seconds; t += DT) now = stepPlayer(now, input(t), surface, DT);
  return now;
}

/** Of 16 directions, those that a player can walk more than `metres` in. */
function waysOut(player: Player, input: BodyInput, surface: Surface, metres = 2.5): number {
  const from = headPosition(player, input);
  return Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8).filter((angle) => {
    const move = { x: Math.sin(angle), y: Math.cos(angle) };
    const end = headPosition(
      run(player, 2, surface, () => ({ ...input, move })),
      input,
    );
    return Math.hypot(end.x - from.x, end.z - from.z) > metres;
  }).length;
}

describe('a player in a headset who ducks in under something and then stands up', () => {
  const slab = block(vec3(0, 1.3, 0), 1.5, 0.8, 1.5);
  const surface = world(slab);
  const duckedIn = run(spawnPlayer(vec3(0, 0, 2.5)), 2, surface, (t) =>
    standing(0, -2.2 * Math.min(1, t), 0.9),
  );
  const stoodUp = run(duckedIn, 3, surface, (t) => standing(0, -2.2, 0.9 + 0.7 * Math.min(1, t)));

  it('stays where they are, rather than rising through it', () => {
    expect(headPosition(stoodUp, standing(0, -2.2)).z).toBeCloseTo(0.3, 0);
    expect(stoodUp.origin.y).toBeLessThan(0.1);
    expect(stoodUp.origin.y).toBeGreaterThan(-0.1);
  });

  it('can walk out in any direction', () => {
    expect(waysOut(stoodUp, standing(0, -2.2), surface)).toBe(16);
  });
});

describe('a head that jumps', () => {
  const wall = block(vec3(0, 0, -0.5), 3, 3, 0.12);
  const surface = world(wall);
  const isOnNearSide = (head: Vec3): boolean => head.z > -0.38;

  it.each([0.5, 0.9, 1.4])('%f m in one frame does not end up beyond a wall', (jump) => {
    const start = run(spawnPlayer(vec3(0, 0, 0)), 0.1, surface, () => RESTING_INPUT);
    const input = standing(0, -jump);
    const end = run(start, 0.5, surface, () => input);
    expect(isOnNearSide(headPosition(end, input))).toBe(true);
  });

  it('does not end up beyond it while climbing either', () => {
    const hands = {
      ...RESTING_INPUT.hands,
      right: { ...RESTING_INPUT.hands.right, position: vec3(0.2, 1.8, -0.35), grip: true },
    };
    const start = run(spawnPlayer(vec3(0, 0, 0)), 0.3, surface, () => ({
      ...RESTING_INPUT,
      hands,
    }));
    expect(start.mode).toBe('climbing');
    const leaning = { ...standing(0, -0.9), hands };
    const end = run(start, 0.5, surface, () => leaning);
    expect(isOnNearSide(headPosition(end, leaning))).toBe(true);
  });
});
