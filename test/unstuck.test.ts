import { describe, expect, it } from 'vitest';
import { Game, type GameEvent } from '../src/core/game.ts';
import { type Vec3, vec3 } from '../src/core/math.ts';
import { type BodyInput, RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { headPosition, type Player, spawnPlayer, stepPlayer } from '../src/core/player/player.ts';
import { Lookout, nearestSafeSpot, RESCUE } from '../src/core/player/rescue.ts';
import { BODY_RADIUS } from '../src/core/player/tuning.ts';
import { generateLevel, type Level } from '../src/core/world/level.ts';
import { block } from '../src/core/world/masonry.ts';
import { flutedDistance } from '../src/core/world/outlines.ts';
import type { Shape } from '../src/core/world/placement.ts';
import { isShutIn, WayToSky } from '../src/core/world/shutIn.ts';
import { Skyfall } from '../src/core/world/skyfall.ts';
import { Terrain } from '../src/core/world/surface.ts';

const DT = 1 / 72;
const floor = block(vec3(0, -2, 0), 20, 2, 20);
const terrainOf = (...solids: Shape): Terrain => new Terrain([floor, ...solids]);

/** Standing in a room, with their head this far from its middle. */
const standing = (x: number, z: number, eyes = 1.6): BodyInput => ({
  ...RESTING_INPUT,
  head: { ...RESTING_INPUT.head, position: vec3(x, eyes, z) },
});

function run(
  player: Player,
  seconds: number,
  surface: Terrain,
  input: (t: number) => BodyInput,
): Player {
  let now = player;
  for (let t = 0; t < seconds; t += DT) now = stepPlayer(now, input(t), surface, DT);
  return now;
}

/** Of 16 directions, those that a player can walk more than `metres` in. */
function waysOut(player: Player, input: BodyInput, surface: Terrain, metres = 2.5): number {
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
  const surface = terrainOf(slab);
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

it('a fluted column feels further away the further back someone stands', () => {
  // Any dip on the way out would be a ledge in the air that could hold them.
  for (const flutes of [8, 12, 20]) {
    for (let angle = 0; angle < 2 * Math.PI; angle += 0.013) {
      let [furthest, deepestDip] = [Number.NEGATIVE_INFINITY, 0];
      for (let out = 0.8; out < 2.5; out += 0.005) {
        const gap = flutedDistance(out * Math.cos(angle), out * Math.sin(angle), 1, flutes);
        furthest = Math.max(furthest, gap);
        deepestDip = Math.max(deepestDip, furthest - gap);
      }
      expect(deepestDip, `${flutes} flutes, at ${angle}`).toBeLessThanOrEqual(1e-9);
    }
  }
});

describe('a head that jumps', () => {
  const wall = block(vec3(0, 0, -0.5), 3, 3, 0.12);
  const surface = terrainOf(wall);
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

it('nobody is lost for good where something cannot be measured', () => {
  const good = terrainOf();
  const broken = { distance: () => Number.NaN, normal: () => vec3(Number.NaN, 0, 0) };
  const walking = { ...RESTING_INPUT, move: { x: 0, y: 1 } };
  const before = spawnPlayer(vec3(1, 0, 2));
  const during = stepPlayer(before, walking, broken, DT);
  expect(during.origin).toEqual(before.origin);
  expect(run(during, 1, good, () => walking).origin.z).toBeLessThan(-1);
});

describe('being shut in', () => {
  const HEAD = vec3(0, 1.6, 0);
  /** A room 3 m across with walls all around, and a roof with a hole this wide. */
  const room = (hole: number): Shape => [
    block(vec3(0, 0, -1.7), 2, 2.5, 0.2),
    block(vec3(0, 0, 1.7), 2, 2.5, 0.2),
    block(vec3(-1.7, 0, 0), 0.2, 2.5, 1.9),
    block(vec3(1.7, 0, 0), 0.2, 2.5, 1.9),
    ...[-1, 1].map((side) => block(vec3(side * (hole / 2 + 1), 2.5, 0), 1, 0.3, 2)),
  ];

  it('is having no way to the sky', () => {
    expect(isShutIn(terrainOf(...room(0)), HEAD, BODY_RADIUS)).toBe(true);
    expect(isShutIn(terrainOf(...room(0.3)), HEAD, BODY_RADIUS)).toBe(true);
    expect(isShutIn(terrainOf(...room(0.9)), HEAD, BODY_RADIUS)).toBe(false);
    expect(isShutIn(terrainOf(), HEAD, BODY_RADIUS)).toBe(false);
  });

  it('is not being under a roof with open sides', () => {
    const roof = block(vec3(0, 2.2, 0), 4, 0.3, 4);
    expect(isShutIn(terrainOf(roof), HEAD, BODY_RADIUS)).toBe(false);
  });

  it('can be found out a little at a time', () => {
    const search = new WayToSky(terrainOf(...room(0)), HEAD, BODY_RADIUS);
    let frames = 0;
    let answer = search.search(50);
    while (answer === null) {
      frames++;
      answer = search.search(50);
    }
    expect(answer).toBe(false);
    expect(frames).toBeGreaterThan(5);
  });
});

describe('looking out for someone who is trapped', () => {
  const pushing: BodyInput = { ...RESTING_INPUT, move: { x: 0, y: 1 } };

  /** Seconds until they are found to be trapped, or null if they never are. */
  function foundAfter(
    surface: Terrain,
    input: (t: number) => BodyInput,
    seconds: number,
    start = spawnPlayer(vec3(0, 0, 0)),
  ): number | null {
    const lookout = new Lookout();
    let player = start;
    for (let t = 0; t < seconds; t += DT) {
      player = stepPlayer(player, input(t), surface, DT);
      if (lookout.step(surface, player, input(t), DT)) return t;
    }
    return null;
  }
  /** Four walls so close that there is no room to move, and a lid. */
  const cell = [
    ...[-1, 1].flatMap((side) => [
      block(vec3(side * 0.6, 0, 0), 0.2, 2.6, 1),
      block(vec3(0, 0, side * 0.6), 1, 2.6, 0.2),
    ]),
    block(vec3(0, 2.6, 0), 1, 0.3, 1),
  ];

  it('notices that they keep trying and there is no way out', () => {
    const found = foundAfter(terrainOf(...cell), () => pushing, 15);
    expect(found).toBeGreaterThan(0.9);
    expect(found).toBeLessThan(8);
  });

  it('notices in a room big enough to walk about in, but not until they try to leave', () => {
    const walls = [-1, 1].flatMap((side) => [
      block(vec3(side * 2, 0, 0), 0.2, 2.6, 2.2),
      block(vec3(0, 0, side * 2), 2.2, 2.6, 0.2),
    ]);
    const room = terrainOf(...walls, block(vec3(0, 2.6, 0), 2.4, 0.3, 2.4));
    expect(foundAfter(room, () => RESTING_INPUT, 10)).toBeNull();
    expect(foundAfter(room, () => pushing, 10)).toBeLessThan(6);
  });

  it('leaves alone someone who leans on a wall, rests, or hangs from a ledge', () => {
    const wall = terrainOf(block(vec3(0, 0, -0.8), 4, 4, 0.4));
    expect(foundAfter(wall, () => pushing, 30)).toBeNull();
    expect(foundAfter(wall, () => RESTING_INPUT, 30)).toBeNull();
    const hands = {
      ...RESTING_INPUT.hands,
      right: { ...RESTING_INPUT.hands.right, position: vec3(0.2, 1.8, -0.35), grip: true },
    };
    expect(foundAfter(wall, () => ({ ...RESTING_INPUT, hands }), 30)).toBeNull();
  });

  it('leaves someone in a pit to climb out, unless they cannot find how for a good while', () => {
    const shaft = terrainOf(...cell.slice(0, 4));
    const found = foundAfter(shaft, () => pushing, 40);
    expect(found).toBeGreaterThan(14);
  });
});

describe('someone who is held fast where they ought to be able to walk', () => {
  const terrain = new Terrain([floor]);
  const player = spawnPlayer(vec3(0, 0, 0));
  const pushing = (angle: number): BodyInput => ({
    ...RESTING_INPUT,
    move: { x: Math.sin(angle), y: Math.cos(angle) },
  });
  /** Pushes the stick for half a second each way, getting nowhere. */
  const helpedAfter = (angles: readonly number[]): number | null => {
    const lookout = new Lookout();
    let time = 0;
    for (const angle of angles) {
      for (let t = 0; t < 0.5; t += DT) {
        time += DT;
        if (lookout.step(terrain, player, pushing(angle), DT)) return time;
      }
    }
    return null;
  };

  it('is helped once they have tried most directions, though there seems to be a way', () => {
    const allRound = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 4);
    expect(helpedAfter(allRound)).toBeLessThan(5);
  });

  it('is not someone pushing into a wall or a corner', () => {
    const corner = Array.from({ length: 40 }, (_, i) => ((i % 3) * Math.PI) / 4);
    expect(helpedAfter(corner)).toBeNull();
  });
});

describe('somewhere safe to be put down', () => {
  const scene = (terrain: Terrain) => ({
    terrain,
    goal: vec3(0, 0, -100),
    isInDanger: () => false,
  });
  const HEAD = vec3(0, 1.6, 0);

  it('is close by, on open ground, and no further from the door', () => {
    const terrain = terrainOf(block(vec3(0, 0, 0), 1.5, 3, 1.5));
    const spot = nearestSafeSpot(HEAD, 1.6, scene(terrain));
    expect(spot?.y).toBeCloseTo(0);
    expect(spot?.z).toBeLessThan(0.1);
    expect(Math.hypot(spot?.x ?? 99, spot?.z ?? 99)).toBeLessThan(4);
    expect(terrain.distance(vec3(spot?.x ?? 0, 1.6, spot?.z ?? 0))).toBeGreaterThan(0.5);
  });

  it('is as close by for someone sitting or crouching', () => {
    const terrain = new Terrain([floor, block(vec3(0, 0, 0), 1.5, 3, 1.5)]);
    for (const eyes of [0.7, 1, 1.25, 1.6, 1.9]) {
      const spot = nearestSafeSpot(vec3(0, eyes, 0), eyes, scene(terrain));
      expect(Math.hypot(spot?.x ?? 99, spot?.z ?? 99), `eyes at ${eyes}`).toBeLessThan(4);
    }
  });

  it('is never where something is about to land, nor over an edge', () => {
    const terrain = new Terrain([
      block(vec3(0, -2, 0), 5, 2, 5),
      block(vec3(0, 0, 0), 1.5, 3, 1.5),
    ]);
    const isInDanger = (eyes: Vec3): boolean => eyes.z < 1;
    const spot = nearestSafeSpot(HEAD, 1.6, { ...scene(terrain), isInDanger });
    expect(spot?.z).toBeGreaterThanOrEqual(1);
    expect(Math.abs(spot?.x ?? 99)).toBeLessThan(5);
  });
});

it('no piece lands so as to shut in someone standing between walls', () => {
  // A shaft just wide enough to stand in, that any slab to come down on it would close.
  const base = generateLevel(1, 9);
  const walls = [-1, 1].flatMap((side) => [
    block(vec3(side * 1.1, 0, -12), 0.2, 3, 1.3),
    block(vec3(0, 0, -12 + side * 1.1), 1.3, 3, 0.2),
  ]);
  const lid = [block(vec3(0, 0, 0), 2, 0.4, 2)];
  const level: Level = {
    ...base,
    solids: [floor, ...walls],
    shapes: base.shapes.map(() => lid),
    islands: [{ center: vec3(0, 0, -12), halfWidth: 14, halfLength: 12 }],
    route: [vec3(0, 0, -200)],
    spawn: vec3(100, 0, 100),
  };
  const sky = new Skyfall(level);
  const player = { origin: vec3(0, 0, -12), velocity: vec3(0, 0, 0) };
  for (let t = 0; t < 60; t += DT) sky.advance(t, player);
  expect(sky.drops.length).toBeGreaterThan(20);
  expect(isShutIn(sky.terrain, vec3(0, 1.6, -12), BODY_RADIUS)).toBe(false);
});

describe('a game in which the player is trapped', () => {
  const base = generateLevel(1, 1);
  const { x, z } = base.spawn;
  const cell = [-1, 1].flatMap((side) => [
    block(vec3(x + side * 0.7, 0, z), 0.2, 2.6, 0.9),
    block(vec3(x, 0, z + side * 0.7), 0.9, 2.6, 0.2),
  ]);
  const lid = block(vec3(x, 2.6, z), 0.9, 0.3, 0.9);
  const level: Level = { ...base, solids: [...base.solids, ...cell, lid], shapes: [] };
  const walking: BodyInput = { ...RESTING_INPUT, move: { x: 0, y: 1 } };

  /** Plays until they are free, or for `seconds`. */
  function play(game: Game, input: BodyInput, seconds: number): GameEvent[] {
    const events: GameEvent[] = [];
    for (let t = 0; t < seconds; t += DT) events.push(...game.step(input, DT));
    return events;
  }

  it('puts them down just outside, once, behind closed ink', () => {
    const game = new Game(1, 1, () => level);
    const before = headPosition(game.player, RESTING_INPUT);
    let rescues = 0;
    let movedAt: number | null = null;
    for (let t = 0; t < 12 && movedAt === null; t += DT) {
      const { origin } = game.player;
      rescues += game.step(walking, DT).filter(({ type }) => type === 'rescued').length;
      const leap = Math.hypot(game.player.origin.x - origin.x, game.player.origin.z - origin.z);
      if (leap > 0.5) movedAt = game.rescueTime;
    }
    expect(rescues).toBe(1);
    expect(movedAt).toBeCloseTo(RESCUE.closing, 1);
    const after = headPosition(game.player, RESTING_INPUT);
    expect(isShutIn(game.surface, after, BODY_RADIUS)).toBe(false);
    expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(4);
    expect(play(game, RESTING_INPUT, 2).map(({ type }) => type)).not.toContain('rescued');
    expect(game.rescueTime).toBeNull();
  });

  it('leaves them be while they are only standing there', () => {
    const game = new Game(1, 1, () => level);
    const events = play(game, RESTING_INPUT, 20);
    expect(events.filter(({ type }) => type === 'rescued')).toEqual([]);
  });
});
