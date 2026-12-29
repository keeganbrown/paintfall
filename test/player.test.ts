import { describe, expect, it } from 'vitest';
import { LIP, RISER, block as slabAt } from '../src/core/level/masonry.ts';
import { addScaled, fromYawPitch, type Vec3, vec3 } from '../src/core/math.ts';
import {
  type BodyInput,
  type HandInput,
  type HandName,
  RESTING_INPUT,
} from '../src/core/player/bodyInput.ts';
import { type Player, spawnPlayer, stepPlayer, toWorld } from '../src/core/player/player.ts';
import { GLIDE_RATIO, GLIDE_SPEED, RUN_SPEED, WALK_SPEED } from '../src/core/player/tuning.ts';
import type { Solid } from '../src/core/terrain/solids.ts';
import { createSurface } from '../src/core/terrain/surface.ts';

const DT = 1 / 72;
const floor: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(50, 1, 50), yaw: 0 };
/** A 4 m tall block whose near face is at z = -1. */
const block: Solid = { kind: 'box', center: vec3(0, 2, -4), half: vec3(3, 2, 3), yaw: 0 };

const withHand = (input: BodyInput, name: HandName, change: Partial<HandInput>): BodyInput => ({
  ...input,
  hands: { ...input.hands, [name]: { ...input.hands[name], ...change } },
});

const armsOut = (dip = 0): BodyInput =>
  withHand(withHand(RESTING_INPUT, 'left', { position: vec3(-0.75, 1.4 + dip, 0) }), 'right', {
    position: vec3(0.75, 1.4 - dip, 0),
  });

function simulate(
  player: Player,
  seconds: number,
  solids: Solid[],
  input: BodyInput | ((t: number) => BodyInput),
  dt = DT,
): Player {
  const surface = createSurface(solids);
  let current = player;
  const frames = Math.round(seconds / dt);
  for (let i = 0; i < frames; i++) {
    const frame = typeof input === 'function' ? input(i * dt) : input;
    current = stepPlayer(current, frame, surface, dt);
  }
  return current;
}

const walking: BodyInput = { ...RESTING_INPUT, move: { x: 0, y: 1 } };

describe('a step with no headroom above it', () => {
  // A pedestal: a plinth low enough to step onto, under a cap at about eye level.
  const half = 0.62;
  const height = 1.2;
  const shaft = 2 * RISER;
  const pedestal: Solid[] = [
    slabAt(vec3(0, 0, 0), half + 0.3, RISER, half + 0.3),
    slabAt(vec3(0, RISER, 0), half, height + shaft - RISER, half),
    slabAt(vec3(0, height + shaft, 0), half + LIP, 0.22, half + LIP),
  ];

  it.each([1.45, 1.6, 1.75])('does not shake a player pressed against it, eyes at %f m', (eyes) => {
    const head = { ...RESTING_INPUT.head, position: vec3(0, eyes, 0) };
    const surface = createSurface([floor, ...pedestal]);
    for (let turn = 0; turn < 24; turn++) {
      const yaw = (turn * Math.PI) / 12 + 0.05;
      let player = spawnPlayer(vec3(2 * Math.sin(yaw), 0, 2 * Math.cos(yaw)), yaw);
      let changes = 0;
      let lastRise = 0;
      for (let i = 0; i < 2 / DT; i++) {
        const { y } = player.origin;
        player = stepPlayer(player, { ...walking, head }, surface, DT);
        const rise = player.origin.y - y;
        if (Math.abs(rise) < 0.004) continue;
        if (rise * lastRise < 0) changes++;
        lastRise = rise;
      }
      // Once up and once down is only clipping a corner on the way past.
      expect(changes, `changes of direction, turn ${turn}`).toBeLessThanOrEqual(2);
    }
  });
});

describe('a player who has leaned in under something low, over a step', () => {
  const step = slabAt(vec3(0, 0, 0), 1.2, RISER, 1.2);
  const cap = slabAt(vec3(0, 1.75, 0), 1.2, 0.4, 1.2);
  const surface = createSurface([floor, step, cap]);
  /** Their feet stay on the floor beside the step while their head goes in over it. */
  const leaning = (lean: number): BodyInput => ({
    ...RESTING_INPUT,
    head: { ...RESTING_INPUT.head, position: vec3(0, 1.48, -lean) },
  });
  let player = spawnPlayer(vec3(0, 0, 1.7));
  for (let i = 0; i < 60; i++) {
    player = stepPlayer(player, leaning(0.9 * Math.min(1, i / 40)), surface, DT);
  }

  it.each([
    ['back', 0, -1],
    ['left', -1, 0],
    ['right', 1, 0],
  ])('can still walk %s', (_, x, y) => {
    let after = player;
    for (let t = 0; t < 1; t += DT) {
      after = stepPlayer(after, { ...leaning(0.9), move: { x, y } }, surface, DT);
    }
    const { origin } = after;
    expect(Math.hypot(origin.x - player.origin.x, origin.z - player.origin.z)).toBeGreaterThan(
      0.9 * WALK_SPEED,
    );
  });
});

describe('walking into something low', () => {
  const ledge = (height: number): Solid[] => [floor, slabAt(vec3(0, 0, -3), 3, height, 2)];
  const walkAt = (height: number): Player =>
    simulate(spawnPlayer(vec3(0, 0, 0)), 1, ledge(height), walking);

  it.each([0.3, 0.5, 0.7, 0.85])('steps up onto it if it is %f m high', (height) => {
    const { origin, mode } = walkAt(height);
    expect(origin.y).toBeCloseTo(height, 1);
    expect(origin.z).toBeLessThan(-2);
    expect(mode).toBe('grounded');
  });

  it.each([1, 1.3])('has to climb it if it is %f m high', (height) => {
    const { origin } = walkAt(height);
    expect(origin.y).toBeCloseTo(0);
    expect(origin.z).toBeGreaterThan(-1);
  });
});

describe('walking', () => {
  it.each([1 / 120, 1 / 72, 1 / 20])('covers ground at walk speed with dt %f', (dt) => {
    const end = simulate(spawnPlayer(vec3(0, 0, 10)), 2, [floor], walking, dt);
    expect(end.origin.z).toBeCloseTo(10 - 2 * WALK_SPEED, 0);
    expect(end.origin.y).toBeCloseTo(0);
    expect(end.mode).toBe('grounded');
  });

  it('goes where the head faces', () => {
    const head = { ...RESTING_INPUT.head, orientation: fromYawPitch(Math.PI / 2, -0.5) };
    const end = simulate(spawnPlayer(vec3(0, 0, 0)), 1, [floor], { ...walking, head });
    expect(end.origin.x).toBeCloseTo(-WALK_SPEED, 0);
    expect(end.origin.z).toBeCloseTo(0);
  });

  it('is stopped by walls', () => {
    const end = simulate(spawnPlayer(vec3(0, 0, 2)), 3, [floor, block], walking);
    expect(end.origin.z).toBeGreaterThan(-1);
    expect(end.origin.y).toBeCloseTo(0);
  });

  it('steps up onto low obstacles', () => {
    const step: Solid = { kind: 'box', center: vec3(0, 0, -4), half: vec3(3, 0.3, 3), yaw: 0 };
    const end = simulate(spawnPlayer(vec3(0, 0, 2)), 1.6, [floor, step], walking);
    expect(end.origin.y).toBeCloseTo(0.3);
  });

  it('falls off edges and lands', () => {
    const end = simulate(spawnPlayer(vec3(0, 4, -4)), 3, [floor, block], walking);
    expect(end.origin.y).toBeCloseTo(0);
    expect(end.origin.z).toBeLessThan(-7);
  });
});

describe('running', () => {
  const running: BodyInput = { ...walking, run: true };

  it('covers ground faster than walking', () => {
    const end = simulate(spawnPlayer(vec3(0, 0, 10)), 2, [floor], running);
    expect(end.origin.z).toBeCloseTo(10 - 2 * RUN_SPEED, 0);
    expect(RUN_SPEED).toBeGreaterThan(WALK_SPEED * 1.5);
    expect(end.mode).toBe('grounded');
  });

  it('carries its speed into a jump', () => {
    const start = simulate(spawnPlayer(vec3(0, 0, 10)), 0.5, [floor], running);
    const leap = simulate(start, 0.4, [floor], { ...running, jump: true });
    expect(leap.mode).toBe('airborne');
    expect(start.origin.z - leap.origin.z).toBeCloseTo(0.4 * RUN_SPEED, 1);
  });

  it('is still stopped by walls', () => {
    const end = simulate(spawnPlayer(vec3(0, 0, 2)), 3, [floor, block], running, 1 / 20);
    expect(end.origin.z).toBeGreaterThan(-1);
  });
});

it('jumps once per press and comes back down', () => {
  const jumping = { ...RESTING_INPUT, jump: true };
  const rising = simulate(spawnPlayer(vec3(0, 0, 0)), 0.3, [floor], jumping);
  expect(rising.origin.y).toBeGreaterThan(0.5);
  const landed = simulate(rising, 2, [floor], jumping);
  expect(landed.origin.y).toBeCloseTo(0);
  expect(landed.mode).toBe('grounded');
});

describe('turning', () => {
  it('snaps once per push and keeps the head in place', () => {
    const head = { ...RESTING_INPUT.head, position: vec3(1, 1.6, 1) };
    const start = spawnPlayer(vec3(0, 0, 0));
    const end = simulate(start, 0.5, [floor], { ...RESTING_INPUT, head, turn: 1 });
    expect(end.yaw).toBeCloseTo(-Math.PI / 6);
    expect(toWorld(end, head.position).x).toBeCloseTo(1);
    expect(toWorld(end, head.position).z).toBeCloseTo(1);
  });
});

describe('climbing', () => {
  const atWall = spawnPlayer(vec3(0, 0, -0.5));
  const gripAt = (position: Vec3): BodyInput =>
    withHand(RESTING_INPUT, 'right', { position, grip: true });
  const onWall = vec3(0.2, 1.8, -0.45);

  it('hangs from a gripped surface without falling', () => {
    const lifted = simulate(atWall, 1, [floor, block], (t) =>
      gripAt(addScaled(onWall, vec3(0, -1, 0), t)),
    );
    expect(lifted.mode).toBe('climbing');
    expect(lifted.origin.y).toBeCloseTo(1, 1);
    const later = simulate(lifted, 2, [floor, block], gripAt(vec3(0.2, 0.8, -0.45)));
    expect(later.origin.y).toBeCloseTo(1, 1);
  });

  it('does nothing when gripping thin air', () => {
    const end = simulate(atWall, 1, [floor, block], (t) => gripAt(vec3(0.2, 1.8 - t, 0.3)));
    expect(end.mode).toBe('grounded');
    expect(end.origin.y).toBeCloseTo(0);
  });

  it('hands over between hands without jumping', () => {
    const both = withHand(gripAt(vec3(0.2, 0.8, -0.45)), 'left', {
      position: vec3(-0.2, 1.8, -0.45),
      grip: true,
    });
    const lifted = simulate(atWall, 1, [floor, block], (t) =>
      gripAt(addScaled(onWall, vec3(0, -1, 0), t)),
    );
    const held = simulate(lifted, 0.2, [floor, block], both);
    const swapped = simulate(
      held,
      0.2,
      [floor, block],
      withHand(both, 'right', { grip: false, position: vec3(0.2, 1.1, -0.3) }),
    );
    expect(swapped.hold?.hand).toBe('left');
    expect(swapped.origin.y).toBeCloseTo(lifted.origin.y, 1);
  });

  /** Pulls down at `speed` for 0.2 s, stops for `pause` seconds, lets go, and flies up. */
  const throwHeight = (speed: number, pause = 0, dt = DT): number => {
    const pull = 0.2;
    const wall: Solid = { ...block, center: vec3(0, 20, -4), half: vec3(3, 20, 3) };
    const pulled = simulate(
      atWall,
      pull + pause,
      [floor, wall],
      (t) => gripAt(addScaled(onWall, vec3(0, -1, 0), Math.min(t, pull) * speed)),
      dt,
    );
    let flying = simulate(pulled, dt, [floor, wall], RESTING_INPUT, dt);
    while (flying.velocity.y > 0) flying = simulate(flying, dt, [floor, wall], RESTING_INPUT, dt);
    return flying.origin.y - pulled.origin.y;
  };

  it('throws the player well up the wall when they pull hard and let go', () => {
    expect(throwHeight(3)).toBeGreaterThan(0.9);
    expect(throwHeight(4)).toBeGreaterThan(1.6);
    expect(throwHeight(40)).toBeLessThan(3.5);
  });

  it('barely lifts a player who climbs gently', () => {
    expect(throwHeight(0.8)).toBeLessThan(0.15);
  });

  it('forgives letting go a moment after the pull, but not much later', () => {
    expect(throwHeight(4, 0.05)).toBeGreaterThan(throwHeight(4) * 0.4);
    expect(throwHeight(4, 0.6)).toBeLessThan(0.1);
  });

  it('throws as far at any frame rate', () => {
    expect(throwHeight(4, 0, 1 / 120)).toBeCloseTo(throwHeight(4, 0, 1 / 60), 0);
  });

  it('forgets how fast the player was falling when they catch hold', () => {
    const falling: Player = { ...atWall, origin: vec3(0, 2, -0.5), velocity: vec3(0, -9, 0) };
    const caught = simulate({ ...falling, mode: 'airborne' }, DT, [floor, block], gripAt(onWall));
    expect(caught.mode).toBe('climbing');
    expect(simulate(caught, DT, [floor, block], RESTING_INPUT).velocity.y).toBeGreaterThan(-1);
  });

  it('stands the player up after they pull themselves over a ledge', () => {
    // Head and hands are above the 4 m top, but the feet are still 1 m below it.
    const overLedge: Player = { ...spawnPlayer(vec3(0, 3, -1.5)), mode: 'climbing' };
    const end = simulate(overLedge, 1, [floor, block], RESTING_INPUT);
    expect(end.origin.y).toBeCloseTo(4);
    expect(end.mode).toBe('grounded');
  });
});

describe('gliding', () => {
  const high: Player = { ...spawnPlayer(vec3(0, 40, 40)), mode: 'airborne' };

  it('turns a fall into forward flight when the arms are out', () => {
    const end = simulate(high, 6, [floor], armsOut());
    expect(end.mode).toBe('gliding');
    const travelled = 40 - end.origin.z;
    const dropped = 40 - end.origin.y;
    expect(travelled / dropped).toBeGreaterThan(GLIDE_RATIO * 0.7);
  });

  it('is by far the fastest way to travel', () => {
    const cruising = simulate(high, 3, [floor], armsOut());
    const later = simulate(cruising, 1, [floor], armsOut());
    expect(cruising.origin.z - later.origin.z).toBeCloseTo(GLIDE_SPEED, 0);
    expect(GLIDE_SPEED).toBeGreaterThanOrEqual(2 * RUN_SPEED);
  });

  it('does not engage with arms relaxed, or while standing', () => {
    expect(simulate(high, 1, [floor], RESTING_INPUT).mode).toBe('airborne');
    expect(simulate(spawnPlayer(vec3(0, 0, 0)), 1, [floor], armsOut()).mode).toBe('grounded');
  });

  it('steers toward the dipped hand', () => {
    expect(simulate(high, 3, [floor], armsOut(0.2)).origin.x).toBeGreaterThan(3);
    expect(simulate(high, 3, [floor], armsOut(-0.2)).origin.x).toBeLessThan(-3);
  });

  describe('out of a throw', () => {
    /** Lets go of a hold, high up, while pulling themselves along at `pull`. */
    const lettingGo = (pull: Vec3): Player => ({
      ...high,
      mode: 'climbing',
      velocity: pull,
      hold: { hand: 'right', anchor: high.origin },
      gripping: { left: false, right: true },
    });

    it('begins as soon as the arms are out, without waiting for the top', () => {
      const thrown = simulate(lettingGo(vec3(0, 5, 0)), 0.1, [floor], RESTING_INPUT);
      expect(thrown.velocity.y).toBeGreaterThan(5);
      expect(simulate(thrown, DT, [floor], armsOut()).mode).toBe('gliding');
      const later = simulate(thrown, 0.5, [floor], armsOut());
      expect(later.mode).toBe('gliding');
      expect(later.velocity.y).toBeLessThan(0);
      expect(later.velocity.z).toBeLessThan(-5);
    });

    it.each([
      ['backward', vec3(0, 2, 4)],
      ['sideways', vec3(4, 2, 0)],
    ])('goes where the wings point, even if thrown %s', (_, pull) => {
      const { velocity } = simulate(lettingGo(pull), 0.4, [floor], armsOut());
      expect(velocity.z).toBeLessThan(-2);
      expect(Math.abs(velocity.x)).toBeLessThan(0.01);
    });

    it('keeps the speed of a throw that is already going the right way', () => {
      let flying = simulate(lettingGo(vec3(0, 2, -4)), DT, [floor], armsOut());
      for (let i = 0; i < 30; i++) {
        const before = flying.velocity.z;
        flying = simulate(flying, DT, [floor], armsOut());
        expect(flying.velocity.z).toBeLessThan(before);
      }
    });

    it('is no different from any other glide once it is under way', () => {
      const banked = (start: Player): number => {
        const cruising = simulate(start, 3, [floor], armsOut());
        return simulate(cruising, 0.3, [floor], armsOut(0.3)).velocity.x;
      };
      expect(banked(lettingGo(vec3(0, 4, 3)))).toBeCloseTo(banked(high), 1);
    });
  });

  it('does not cut a jump short, as one button does both on a flat screen', () => {
    const peak = (input: BodyInput): number => {
      let player = spawnPlayer(vec3(0, 0, 0));
      do player = simulate(player, DT, [floor], { ...input, jump: true });
      while (player.velocity.y > 0);
      return player.origin.y;
    };
    expect(peak(armsOut())).toBeCloseTo(peak(RESTING_INPUT));
  });

  it('falls again when the arms drop', () => {
    const gliding = simulate(high, 2, [floor], armsOut());
    const dropped = simulate(gliding, 1, [floor], RESTING_INPUT);
    expect(dropped.mode).toBe('airborne');
    expect(dropped.velocity.y).toBeLessThan(-8);
  });
});
