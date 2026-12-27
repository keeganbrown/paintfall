import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game.ts';
import { Autopilot } from '../src/core/pilot/autopilot.ts';
import { FlatPilot, IDLE_CONTROLS } from '../src/core/pilot/flatPilot.ts';
import { headPosition } from '../src/core/player/player.ts';

const DT = 1 / 60;

type Attempt = Readonly<{ game: Game; modes: ReadonlySet<string> }>;

/** Lets the autopilot loose on a level after `delay` seconds, until it gets out, dies or gives up. */
function attempt(seed: number, number: number, delay: number): Attempt {
  const game = new Game(seed, number);
  const pilot = new FlatPilot();
  const autopilot = new Autopilot();
  const modes = new Set<string>();
  while (game.time < delay) {
    game.step(pilot.pose(IDLE_CONTROLS, game.player, game.surface, DT), DT);
  }
  const { level } = game;
  while (game.level === level && game.time < 240) {
    const input = pilot.pose(autopilot.steer(game, DT), game.player, game.surface, DT);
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

  it.each(cases)('seed $seed level $number can be completed', ({ seed, number }) => {
    // Being crushed is bad luck, not proof of a dead end, so set off again at another moment.
    let { game, modes } = attempt(seed, number, 0);
    for (let delay = 1; delay <= 4 && game.journey.death; delay++) {
      ({ game, modes } = attempt(seed, number, delay));
    }
    expect(game.journey).toMatchObject({ cleared: 1, furthest: number + 1, death: null });
    expect(game.journey.metres).toBeGreaterThan(50);
    expect(modes).toContain('climbing');
    expect(modes).toContain('gliding');
  });
});
