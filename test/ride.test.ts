import { describe, expect, it } from 'vitest';
import { Game } from '../src/core/game.ts';
import { type BodyInput, RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { spawnPlayer } from '../src/core/player/player.ts';
import { Ride } from '../src/core/ride.ts';

const DT = 1 / 60;
const WALKING: BodyInput = { ...RESTING_INPUT, move: { x: 0, y: 1 } };

function take(ride: Ride, game: Game, input: BodyInput, seconds: number): Set<string> {
  const felt = new Set<string>();
  for (let t = 0; t < seconds; t += DT) {
    const { player, level } = game;
    game.step(input, DT);
    for (const { type } of ride.step({ player, level }, game, input, DT)) felt.add(type);
  }
  return felt;
}

describe('what it is like to be carried along', () => {
  it('has footfalls and a narrower view while walking, and neither while standing', () => {
    const [game, ride] = [new Game(1, 1), new Ride()];
    expect(take(ride, game, RESTING_INPUT, 1)).not.toContain('footfall');
    expect(ride.narrowing.closed).toBe(0);
    expect(take(ride, game, WALKING, 1.5)).toContain('footfall');
    expect(ride.narrowing.closed).toBeGreaterThan(0.1);
  });

  it('opens the view up at once in a new level, and does not lurch there', () => {
    const [game, ride] = [new Game(1, 1), new Ride()];
    take(ride, game, WALKING, 1.5);
    const elsewhere = new Game(2, 3);
    ride.step({ player: spawnPlayer(game.level.spawn), level: game.level }, elsewhere, WALKING, DT);
    expect(ride.narrowing.closed).toBeLessThan(0.05);
    expect(ride.footing).toBe(0);
  });
});
