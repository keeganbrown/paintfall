import { describe, expect, it } from 'vitest';
import { vec3 } from '../src/core/math.ts';
import { type BodyInput, RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { headPosition, type Player, spawnPlayer, stepPlayer } from '../src/core/player/player.ts';
import { RISE_SPEED } from '../src/core/player/tuning.ts';
import { type Piece, pieceStateAt } from '../src/core/world/pieces.ts';
import type { Solid } from '../src/core/world/solids.ts';
import { raycast, Terrain } from '../src/core/world/surface.ts';

const DT = 1 / 72;
const DOWN = vec3(0, -1, 0);
const floor: Solid = { kind: 'box', center: vec3(0, -5, 0), half: vec3(50, 5, 50), yaw: 0 };
const block: Solid = { kind: 'box', center: vec3(0, 2, -4), half: vec3(3, 2, 3), yaw: 0 };
/** Up for 10 s, sinks for 4, gone for 6, rises for 4. */
const piece: Piece = {
  solids: [block],
  depth: 4.1,
  schedule: { up: 10, moving: 4, gone: 6, start: 0 },
};
const SINKING = 12;
const GONE = 17;
const RISING = 22;

describe('the life of a piece', () => {
  it('stands, sinks into the ground, is gone, and rises again', () => {
    expect(pieceStateAt(piece, 5)).toMatchObject({ lift: 0, isPresent: true, motion: 0 });
    expect(pieceStateAt(piece, SINKING)).toMatchObject({ isPresent: true, motion: -1 });
    expect(pieceStateAt(piece, SINKING).lift).toBeCloseTo(-2.05);
    expect(pieceStateAt(piece, GONE)).toMatchObject({ isPresent: false, motion: 0 });
    expect(pieceStateAt(piece, RISING)).toMatchObject({ isPresent: true, motion: 1 });
    expect(pieceStateAt(piece, 24 + 5)).toEqual(pieceStateAt(piece, 5));
  });

  it('gives warning before it starts to sink', () => {
    expect(pieceStateAt(piece, 5).stir).toBe(0);
    expect(pieceStateAt(piece, 9.5)).toMatchObject({ lift: 0, motion: 0 });
    expect(pieceStateAt(piece, 9.5).stir).toBeLessThan(0);
    expect(pieceStateAt(piece, SINKING).stir).toBe(-1);
    expect(pieceStateAt(piece, RISING).stir).toBe(1);
  });

  it('never jumps', () => {
    let last = pieceStateAt(piece, 0).lift;
    for (let t = DT; t < 48; t += DT) {
      const { lift } = pieceStateAt(piece, t);
      expect(Math.abs(lift - last)).toBeLessThan(RISE_SPEED * DT);
      last = lift;
    }
  });
});

it('terrain has pieces only while they are there, wherever they have got to', () => {
  const terrain = new Terrain([floor], [piece]);
  const topAt = (time: number): number => {
    terrain.advance(time);
    return 10 - (raycast(terrain, vec3(0, 10, -4), DOWN, 20) as number);
  };
  expect(topAt(5)).toBeCloseTo(4, 1);
  expect(topAt(SINKING)).toBeCloseTo(1.95, 1);
  expect(topAt(GONE)).toBeCloseTo(0, 1);
  expect(terrain.pieceAt(vec3(0, 0.1, 10))).toBeNull();
  expect(terrain.liftOf(0)).toBeNull();
  terrain.advance(SINKING);
  expect(terrain.pieceAt(vec3(0, 2, -4))).toBe(0);
  expect(terrain.liftOf(0)).toBeCloseTo(-2.05);
  // Paint is remembered by where it is on the piece, so that it moves with it.
  expect(terrain.toRest(vec3(0, 1.5, -1)).y).toBeCloseTo(1.5 + 2.05);
  expect(terrain.toRest(vec3(0, 0, 9))).toEqual(vec3(0, 0, 9));
});

/** Plays from one time to another over terrain that is changing meanwhile. */
function simulate(
  player: Player,
  from: number,
  to: number,
  input: (player: Player) => BodyInput = () => RESTING_INPUT,
): Player {
  const terrain = new Terrain([floor], [piece]);
  terrain.advance(from);
  let current = player;
  for (let t = from + DT; t <= to; t += DT) {
    terrain.advance(t);
    current = stepPlayer(current, input(current), terrain, DT);
  }
  return current;
}

describe('a player on a moving piece', () => {
  it('rides it down to the ground, and up again', () => {
    const onTop = spawnPlayer(vec3(0, 4, -4));
    expect(simulate(onTop, 9, SINKING).origin.y).toBeCloseTo(1.95, 1);
    const down = simulate(onTop, 9, GONE);
    expect(down.origin.y).toBeCloseTo(0, 1);
    expect(down.mode).toBe('grounded');
    expect(simulate(down, GONE, 25).origin.y).toBeCloseTo(4, 1);
  });

  const gripping = (y: number): BodyInput => ({
    ...RESTING_INPUT,
    hands: {
      ...RESTING_INPUT.hands,
      right: { ...RESTING_INPUT.hands.right, position: vec3(0.2, y, -0.45), grip: true },
    },
  });

  it('is carried by whatever they are hanging from', () => {
    const hanging = spawnPlayer(vec3(0, 2, -0.5));
    const end = simulate({ ...hanging, mode: 'airborne' }, 9.9, 11, () => gripping(1.2));
    expect(end.mode).toBe('climbing');
    expect(end.origin.y).toBeCloseTo(2 + pieceStateAt(piece, 11).lift, 1);
  });

  it('is set down on their feet when it sinks away', () => {
    const hanging: Player = { ...spawnPlayer(vec3(0, 2, -0.5)), mode: 'airborne' };
    const end = simulate(hanging, 9.9, GONE, (player) => {
      expect(player.origin.y).toBeGreaterThan(-0.1);
      return gripping(1.2);
    });
    expect(end.mode).toBe('grounded');
    expect(end.gripping.right).toBe(false);
  });

  it('is not trapped by a piece that comes up through them', () => {
    for (const x of [0, 2.9, 3.1, 3.3]) {
      const end = simulate(spawnPlayer(vec3(x, 0, -4)), GONE, 25);
      const head = headPosition(end, RESTING_INPUT);
      const terrain = new Terrain([floor], [piece]);
      terrain.advance(1);
      expect(terrain.distance(head), `standing at x ${x}`).toBeGreaterThan(0.2);
      expect(end.mode).toBe('grounded');
    }
  });
});
