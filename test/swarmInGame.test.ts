import { describe, expect, it } from 'vitest';
import { Game, type GameEvent } from '../src/core/game.ts';
import { add, vec3 } from '../src/core/math.ts';
import { Autopilot } from '../src/core/pilot/autopilot.ts';
import { FlatPilot } from '../src/core/pilot/flatPilot.ts';
import { type BodyInput, RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { generateLevel } from '../src/core/world/level.ts';
import { Skyfall } from '../src/core/world/skyfall.ts';

const DT = 1 / 60;

function stepUntil(
  game: Game,
  seconds: number,
  isOver: (events: GameEvent[]) => boolean,
  input: (game: Game) => BodyInput = () => RESTING_INPUT,
): GameEvent[] {
  const events: GameEvent[] = [];
  const end = game.time + seconds;
  while (game.time < end && !isOver(events)) events.push(...game.step(input(game), DT));
  return events;
}
const died = (events: GameEvent[]) => events.find((event) => event.type === 'died');
const typesIn = (events: GameEvent[]) => new Set(events.map(({ type }) => type));

describe('when the sky runs out', () => {
  it('lets the swarm loose once the last piece has landed, and not a moment before', () => {
    const level = generateLevel(3, 1);
    const [first] = level.shapes;
    const brief = { ...level, shapes: first ? [first] : [] };
    const game = new Game(3, 1, () => brief);
    const events = stepUntil(game, 30, (so) => so.some(({ type }) => type === 'swarmBegan'));
    expect(game.swarm.isLoose).toBe(true);
    const order = events.map(({ type }) => type);
    expect(order.indexOf('pieceLanded')).toBeGreaterThan(-1);
    expect(order.indexOf('swarmBegan')).toBeGreaterThan(order.indexOf('pieceLanded'));
    expect(game.sky.isSpent).toBe(true);
  });

  it('gives up on pieces there is no more room for', () => {
    // Nothing at all fits on level 14 of this world after the first six minutes.
    const level = generateLevel(1, 14);
    const sky = new Skyfall(level);
    let time = 0;
    const wait = (): void => {
      time += 1 / 30;
      sky.advance(time, someoneAt(level.spawn));
    };
    while (!sky.isSpent && time < 500) wait();
    expect(sky.isSpent).toBe(true);
    const { length } = sky.drops;
    for (let i = 0; i < 300; i++) wait();
    expect(sky.drops).toHaveLength(length);
  });

  it('kills whoever stands still, says how, and is gone from the next level', () => {
    const game = new Game(2, 3);
    game.skipToSwarm(RESTING_INPUT);
    const events = stepUntil(game, 120, (so) => died(so) !== undefined);
    expect(died(events)).toMatchObject({ level: 3, cause: 'swarmed' });
    expect(typesIn(events)).toContain('dartLoosed');
    expect(typesIn(events)).toContain('dartBurst');
    expect(game.journey.death?.cause).toBe('swarmed');
    expect(game.swarm.isLoose).toBe(false);
    expect(game.swarm.flying).toEqual([]);
  });

  it('can be skipped to, without leaving the player inside anything', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const level = generateLevel(seed, 8);
      const spawn = add(level.spawn, vec3(6, 0, -10));
      const game = new Game(seed, 8, () => ({ ...level, spawn }));
      game.skipToSwarm(RESTING_INPUT, 60);
      expect(game.sky.isSpent).toBe(true);
      game.step(RESTING_INPUT, DT);
      const { x, y, z } = game.player.origin;
      expect(game.surface.distance(vec3(x, y + 1.6, z))).toBeGreaterThan(0.1);
      expect(game.swarm.intensity).toBeGreaterThan(0.4);
      expect(game.swarm.flying).toEqual([]);
    }
  });

  it('can be outrun', () => {
    let doors = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const game = new Game(seed, 1);
      game.skipToSwarm(RESTING_INPUT);
      const [pilot, autopilot] = [new FlatPilot(), new Autopilot()];
      const events = stepUntil(
        game,
        120,
        (so) => so.some(({ type }) => type === 'died' || type === 'levelCleared'),
        (now) => pilot.pose(autopilot.steer(now, DT), now.player, now.surface, DT),
      );
      if (typesIn(events).has('levelCleared')) doors++;
    }
    expect(doors).toBeGreaterThanOrEqual(5);
  });
});

const someoneAt = (origin: Parameters<typeof add>[0]) => ({ origin, velocity: vec3(0, 0, 0) });
