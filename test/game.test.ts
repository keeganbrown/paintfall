import { describe, expect, it } from 'vitest';
import { Game, type GameEvent } from '../src/core/game.ts';
import {
  distanceBetween,
  dot,
  FORWARD,
  fromYawPitch,
  horizontal,
  normalize,
  rotateY,
  sub,
  vec3,
} from '../src/core/math.ts';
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

describe('the falling sky', () => {
  it('kills whoever a piece lands on, and says so', () => {
    const causes = new Set<string>();
    for (let seed = 0; seed < 12 && !causes.has('crushed'); seed++) {
      const game = new Game(seed, 9);
      // Loiter in the middle of the first island.
      const walk = { ...IDLE_CONTROLS, moveY: 1 };
      play(game, () => walk, 2.5);
      for (const event of play(game, () => IDLE_CONTROLS, 90)) {
        if (event.type !== 'died') continue;
        causes.add(event.cause);
        expect(event.level).toBe(9);
        break;
      }
      if (causes.has('crushed')) {
        expect(game.journey.death).toEqual({ level: 9, cause: 'crushed' });
        expect(game.level.number).toBe(1);
      }
    }
    expect([...causes]).toEqual(['crushed']);
  });

  it('never traps or loses track of a player blundering about beneath it', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const game = new Game(seed, 9);
      const rng = createRng(seed);
      const pilot = new FlatPilot();
      let controls: FlatControls = IDLE_CONTROLS;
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
        const depth = game.surface.distance(headPosition(game.player, input));
        expect(depth, `seed ${seed} at ${game.time}`).toBeGreaterThan(0);
      }
    }
  });
});

const ofType = <T extends GameEvent['type']>(events: GameEvent[], type: T) =>
  events.filter((e): e is Extract<GameEvent, { type: T }> => e.type === type);

describe('announcing what happens', () => {
  it('describes each splat well enough to draw it', () => {
    const game = new Game(1);
    const [splat] = ofType(run(game, 1, firing('right')), 'splatted');
    expect(splat?.normal.y).toBeCloseTo(1);
    expect(splat?.radius).toBeGreaterThan(0.4);
    expect(splat?.hue).toBeGreaterThanOrEqual(0);
  });

  it('reports a jump once, then the landing and how hard it was', () => {
    const game = new Game(1);
    expect(play(game, () => IDLE_CONTROLS, 0.5)).toEqual([]);
    const events = play(game, () => ({ ...IDLE_CONTROLS, jump: true }), 1.5);
    expect(events.map((e) => e.type)).toEqual(['jumped', 'landed']);
    expect(ofType(events, 'landed')[0]?.speed).toBeCloseTo(4.2, 0);
  });

  it('reports each piece as it touches down', () => {
    const game = new Game(1);
    const landings = ofType(
      play(game, () => IDLE_CONTROLS, 25),
      'pieceLanded',
    );
    expect(landings.length).toBeGreaterThan(1);
    const settled = game.sky.drops.filter((drop) => !game.sky.falling.includes(drop));
    expect(landings.map((e) => e.drop)).toEqual(settled);
  });

  it('reports wings opening, being thrown, and reaching the door', () => {
    const game = new Game(1);
    const pilot = new FlatPilot();
    const autopilot = new Autopilot();
    const events: GameEvent[] = [];
    while (game.level.number === 1 && game.time < 240) {
      const input = pilot.pose(autopilot.steer(game, DT), game.player, game.surface, DT);
      events.push(...game.step(input, DT));
    }
    expect(count(events, 'glideStarted')).toBeGreaterThan(0);
    expect(count(events, 'thrown')).toBeGreaterThan(0);
    expect(events.slice(-2).map((e) => e.type)).toEqual(['levelCleared', 'levelStarted']);
  });
});

describe('the start of a level', () => {
  it.each([0, 2, Math.PI, -1.2])('faces the door, though the player looks %f away', (yaw) => {
    const game = new Game(1);
    const head = { position: vec3(0.4, 1.7, -0.3), orientation: fromYawPitch(yaw, 0.2) };
    const input = { ...RESTING_INPUT, head, move: { x: 0, y: 1 } };
    for (let t = 0; t < 60 && !game.journey.death; t += DT) game.step(input, DT);
    expect(game.journey.death).not.toBeNull();
    const { player, level } = game;
    const eye = headPosition(player, input);
    const ahead = rotateY(FORWARD, player.yaw + yaw);
    const toDoor = normalize(horizontal(sub(level.exit, eye)));
    expect(dot(ahead, toDoor)).toBeCloseTo(1);
    expect(distanceBetween(horizontal(eye), horizontal(level.spawn))).toBeCloseTo(0);
    expect(player.origin.y).toBeCloseTo(level.spawn.y);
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
    expect(game.journey).toEqual({
      cleared: 0,
      metres: 0,
      furthest: 3,
      death: { level: 3, cause: 'fell' },
    });
  });

  it('grows darker the further the player falls, then clears', () => {
    const game = new Game(1);
    expect(game.doom).toBe(0);
    let darkest = 0;
    const pilot = new FlatPilot();
    while (game.journey.death === null && game.time < 10) {
      const controls = { ...IDLE_CONTROLS, yaw: Math.PI, moveY: 1 };
      game.step(pilot.pose(controls, game.player, game.surface, DT), DT);
      if (game.journey.death === null) {
        expect(game.doom).toBeGreaterThanOrEqual(darkest);
        darkest = game.doom;
      }
    }
    expect(darkest).toBeGreaterThan(0.9);
    play(game, () => IDLE_CONTROLS, 2);
    expect(game.doom).toBe(0);
  });
});

type Attempt = Readonly<{ game: Game; modes: ReadonlySet<string> }>;

/** Lets the autopilot loose on a level after `delay` seconds, until it gets out, dies or gives up. */
function attempt(seed: number, number: number, delay: number): Attempt {
  const game = new Game(seed, number);
  const pilot = new FlatPilot();
  const autopilot = new Autopilot();
  const modes = new Set<string>();
  play(game, () => IDLE_CONTROLS, delay);
  while (game.level.number === number && game.time < 240) {
    const input = pilot.pose(autopilot.steer(game, DT), game.player, game.surface, DT);
    game.step(input, DT);
    expect(game.surface.distance(headPosition(game.player, input))).toBeGreaterThan(0);
    modes.add(game.player.mode);
  }
  return { game, modes };
}

describe('finishing levels', () => {
  // Seeds 134 and 159 have slabs overhanging a launch tower, which must be climbed around.
  // Seed 325 has a pillar capped by a slab, which must be let go of.
  const seeds = [...Array.from({ length: 24 }, (_, seed) => seed), 134, 159, 325];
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
