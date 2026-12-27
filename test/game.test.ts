import { describe, expect, it } from 'vitest';
import { Game, type GameEvent } from '../src/core/game.ts';
import { fromYawPitch, vec3 } from '../src/core/math.ts';
import { flyPaintball } from '../src/core/paint/paintball.ts';
import { Autopilot } from '../src/core/pilot/autopilot.ts';
import { type FlatControls, FlatPilot, IDLE_CONTROLS } from '../src/core/pilot/flatPilot.ts';
import { type BodyInput, RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { headPosition } from '../src/core/player/player.ts';
import { createRng } from '../src/core/rng.ts';
import { createSurface } from '../src/core/world/surface.ts';

const DT = 1 / 60;

function run(game: Game, seconds: number, input: BodyInput): GameEvent[] {
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds; t += DT) events.push(...game.step(input, DT));
  return events;
}

const count = (events: GameEvent[], type: GameEvent['type']): number =>
  events.filter((e) => e.type === type).length;

const firing = (hand: 'left' | 'right'): BodyInput => ({
  ...RESTING_INPUT,
  hands: {
    ...RESTING_INPUT.hands,
    [hand]: { ...RESTING_INPUT.hands[hand], aim: fromYawPitch(0, -0.6), trigger: true },
  },
});

describe('painting', () => {
  it('fires while the trigger is held and splats what it hits', () => {
    const game = new Game(1);
    const events = run(game, 1, firing('right'));
    expect(count(events, 'fired')).toBeGreaterThan(5);
    expect(count(events, 'splatted')).toBeGreaterThan(4);
    expect(game.paint.total).toBeGreaterThan(0);
  });

  it('moves the gun to whichever hand pulls its trigger', () => {
    const game = new Game(1);
    expect(game.gunHand).toBe('right');
    const events = run(game, 0.1, firing('left'));
    expect(game.gunHand).toBe('left');
    expect(count(events, 'fired')).toBe(1);
  });

  it('does not shoot through thin walls', () => {
    const wall = createSurface([
      { kind: 'box', center: vec3(0, 0, -1), half: vec3(5, 5, 0.02), yaw: 0 },
    ]);
    const ball = { position: vec3(0, 0, 0), velocity: vec3(0, 0, -200), hue: 0, splatRadius: 1 };
    const flight = flyPaintball(ball, wall, 1 / 30);
    expect(flight.hit && flight.position.z).toBeCloseTo(-0.98, 1);
    expect(flight.hit && flight.normal.z).toBeCloseTo(1);
  });
});

function play(game: Game, controls: (t: number) => FlatControls, seconds: number): GameEvent[] {
  const pilot = new FlatPilot();
  const events: GameEvent[] = [];
  for (let t = 0; t < seconds; t += DT) {
    events.push(...game.step(pilot.pose(controls(t), game.player, game.surface, DT), DT));
  }
  return events;
}

/** Faces away from the exit, walks off the back of the first island, and drops. */
function jumpToTheirDoom(game: Game): GameEvent[] {
  const walk = play(game, () => ({ ...IDLE_CONTROLS, yaw: Math.PI, moveY: 1 }), 2.5);
  return [...walk, ...play(game, () => IDLE_CONTROLS, 3)];
}

describe('the later, faster levels', () => {
  it('never trap or lose track of a player blundering about in them', () => {
    for (const seed of [1, 2, 3, 4]) {
      const game = new Game(seed, 9);
      const rng = createRng(seed);
      const pilot = new FlatPilot();
      let controls: FlatControls = IDLE_CONTROLS;
      let buriedFor = 0;
      for (let frame = 0; frame < 90 / DT; frame++) {
        if (frame % 60 === 0) {
          controls = {
            ...IDLE_CONTROLS,
            yaw: rng.range(-Math.PI, Math.PI),
            moveY: rng.int(0, 1),
            run: rng.next() < 0.3,
            climb: rng.next() < 0.5,
            glide: rng.next() < 0.5,
            jump: rng.next() < 0.3,
          };
        }
        const input = pilot.pose(controls, game.player, game.surface, DT);
        game.step(input, DT);
        const { x, y, z } = game.player.origin;
        expect(Number.isFinite(x + y + z)).toBe(true);
        expect(game.surface.isInsidePermanent(headPosition(game.player, input))).toBe(false);
        const isBuried = game.surface.distance(headPosition(game.player, input)) < 0;
        buriedFor = isBuried ? buriedFor + DT : 0;
        expect(buriedFor, `seed ${seed} at ${game.time}`).toBeLessThan(1);
      }
    }
  });
});

describe('falling off the world', () => {
  it('kills the player and starts again from level 1, unpainted', () => {
    const game = new Game(1, 3);
    play(game, () => ({ ...IDLE_CONTROLS, pitch: -1, fire: true }), 0.5);
    expect(game.paint.total).toBeGreaterThan(0);
    const events = jumpToTheirDoom(game);
    expect(count(events, 'died')).toBe(1);
    expect(count(events, 'levelStarted')).toBe(1);
    expect(game.level.number).toBe(1);
    expect(game.paint.total).toBe(0);
    expect(game.player.mode).toBe('grounded');
    expect(game.journey).toEqual({ cleared: 0, metres: 0, furthest: 3, fellOn: 3 });
  });

  it('grows darker the further the player falls, then clears', () => {
    const game = new Game(1);
    expect(game.doom).toBe(0);
    let darkest = 0;
    const pilot = new FlatPilot();
    while (game.journey.fellOn === null && game.time < 10) {
      const controls = { ...IDLE_CONTROLS, yaw: Math.PI, moveY: 1 };
      game.step(pilot.pose(controls, game.player, game.surface, DT), DT);
      if (game.journey.fellOn === null) {
        expect(game.doom).toBeGreaterThanOrEqual(darkest);
        darkest = game.doom;
      }
    }
    expect(darkest).toBeGreaterThan(0.9);
    play(game, () => IDLE_CONTROLS, 2);
    expect(game.doom).toBe(0);
  });
});

describe('finishing levels', () => {
  // Seeds 134 and 159 have slabs overhanging a launch tower, which must be climbed around.
  // Seed 325 has a pillar capped by a slab, which must be let go of.
  const seeds = [...Array.from({ length: 24 }, (_, seed) => seed), 134, 159, 325];
  const cases = [
    ...seeds.map((seed) => ({ seed, number: 1 + (seed % 5) })),
    // A slab sinks onto the player here while they are up against a tower.
    { seed: 318, number: 9 },
  ];

  it.each(cases)('seed $seed level $number can be completed', ({ seed, number }) => {
    const game = new Game(seed, number);
    const pilot = new FlatPilot();
    const autopilot = new Autopilot();
    const modes = new Set<string>();
    const limit = 240;
    while (game.level.number === number && game.time < limit) {
      const controls = autopilot.steer(game.level, game.player, game.surface, DT);
      const input = pilot.pose(controls, game.player, game.surface, DT);
      game.step(input, DT);
      expect(game.surface.isInsidePermanent(headPosition(game.player, input))).toBe(false);
      modes.add(game.player.mode);
    }
    expect(game.level.number, `stuck at ${JSON.stringify(game.player.origin)}`).toBe(number + 1);
    expect(game.journey).toMatchObject({ cleared: 1, furthest: number + 1, fellOn: null });
    expect(game.journey.metres).toBeGreaterThan(50);
    expect(modes).toContain('climbing');
    expect(modes).toContain('gliding');
  });
});
