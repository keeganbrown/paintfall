import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game.ts';
import { generateLevel } from '../src/core/level/level.ts';
import { distanceBetween } from '../src/core/math.ts';
import { Autopilot } from '../src/core/pilot/autopilot.ts';
import { type FlatControls, FlatPilot, IDLE_CONTROLS } from '../src/core/pilot/flatPilot.ts';
import { headPosition, type Player, spawnPlayer, stepPlayer } from '../src/core/player/player.ts';
import { Terrain } from '../src/core/terrain/surface.ts';

const DT = 1 / 60;

type Attempt = Readonly<{ game: Game; modes: ReadonlySet<string> }>;
type Style = (wanted: FlatControls, player: Player) => FlatControls;

const withKeys: Style = (wanted) => wanted;
/** Without a way to ask to climb, but only to push against things, and to press jump to let go of them. */
const withThumbs: Style = (wanted, { hold }) => ({
  ...wanted,
  climb: false,
  autoClimb: true,
  jump: hold !== null && !wanted.climb,
});

/** Lets the autopilot loose on a level after `delay` seconds, until it gets out, dies or gives up. */
function attempt(seed: number, number: number, delay: number, style: Style): Attempt {
  const game = new Game(seed, number);
  const pilot = new FlatPilot();
  const autopilot = new Autopilot();
  const modes = new Set<string>();
  while (game.time < delay) {
    game.step(pilot.pose(IDLE_CONTROLS, game.player, game.surface, DT), DT);
  }
  const { level } = game;
  while (game.level === level && game.time < 240) {
    const controls = style(autopilot.steer(game, DT), game.player);
    const input = pilot.pose(controls, game.player, game.surface, DT);
    game.step(input, DT);
    expect(game.surface.distance(headPosition(game.player, input))).toBeGreaterThan(0);
    modes.add(game.player.mode);
  }
  return { game, modes };
}

describe('finishing levels', () => {
  // In the last three, fallen pieces wall in a launch tower, so that the way up has to be searched for.
  const seeds = [...Array.from({ length: 17 }, (_, seed) => seed), 113, 273, 298];
  const cases = seeds.map((seed) => ({ seed, number: 1 + (seed % 5) }));

  function finish(seed: number, number: number, style: Style): void {
    // Being crushed is bad luck, not proof of a dead end, so set off again at another moment.
    let { game, modes } = attempt(seed, number, 0, style);
    for (let delay = 1; delay <= 4 && game.journey.death; delay++) {
      ({ game, modes } = attempt(seed, number, delay, style));
    }
    expect(game.journey).toMatchObject({ cleared: 1, furthest: number + 1, death: null });
    expect(game.journey.metres).toBeGreaterThan(50);
    expect(modes).toContain('climbing');
    expect(modes).toContain('gliding');
  }

  it.each(cases)('seed $seed level $number can be completed', ({ seed, number }) => {
    finish(seed, number, withKeys);
  });

  it.each(cases.slice(0, 10))('seed $seed level $number, on a phone', ({ seed, number }) => {
    finish(seed, number, withThumbs);
  });
});

describe('levels that are nearly impossible', () => {
  const cases = Array.from({ length: 16 }, (_, seed) => ({ seed, number: 20 + 5 * (seed % 7) }));

  // Hardly anyone survives these, so this is only about the way: chasms, towers and islands.
  it.each(cases)('seed $seed level $number has a way to the door', ({ seed, number }) => {
    const level = generateLevel(seed, number);
    const terrain = new Terrain(level.solids);
    const pilot = new FlatPilot();
    const autopilot = new Autopilot();
    let player = spawnPlayer(level.spawn);
    let time = 0;
    while (distanceBetween(player.origin, level.exit) > 1.5 && time < 240) {
      time += DT;
      const calm = {
        level,
        player,
        surface: terrain,
        levelTime: time,
        sky: { terrain, threatTo: () => null },
        swarm: { isLoose: false, flying: [] },
      } as unknown as Game;
      player = stepPlayer(
        player,
        pilot.pose(autopilot.steer(calm, DT), player, terrain, DT),
        terrain,
        DT,
      );
      if (player.origin.y < level.killY) expect.fail(`fell at ${time}`);
    }
    expect(time).toBeLessThan(240);
  });
});
