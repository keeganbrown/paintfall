import { describe, expect, it } from 'vitest';
import { type Vec3, vec3 } from '../src/core/math.ts';
import { type FlatControls, FlatPilot, IDLE_CONTROLS } from '../src/core/pilot/flatPilot.ts';
import { type Player, spawnPlayer, stepPlayer } from '../src/core/player/player.ts';
import { STEP_HEIGHT } from '../src/core/player/tuning.ts';
import type { Solid } from '../src/core/terrain/solids.ts';
import { Terrain } from '../src/core/terrain/surface.ts';

const DT = 1 / 60;
const QUARTER_TURN = Math.PI / 2;
const floor: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(40, 1, 40) };

/** A block across the way ahead, which is -z, with its near face 3 m from the middle. */
const block = (height: number): Solid => ({
  kind: 'box',
  center: vec3(0, height / 2, -5),
  half: vec3(20, height / 2, 2),
});
const WALL = new Terrain([floor, block(8)]);
const AT_WALL = vec3(0, 0, -2.6);

/** Someone whose climbing is left to the game, as on a phone. */
class Walker {
  player: Player;
  readonly #pilot = new FlatPilot();
  readonly #terrain: Terrain;

  constructor(terrain: Terrain, from: Vec3) {
    this.#terrain = terrain;
    this.player = spawnPlayer(from);
  }

  go(controls: Partial<FlatControls>, seconds: number): Player {
    for (let t = 0; t < seconds; t += DT) {
      const wanted = { ...IDLE_CONTROLS, autoClimb: true, ...controls };
      const input = this.#pilot.pose(wanted, this.player, this.#terrain, DT);
      this.player = stepPlayer(this.player, input, this.#terrain, DT);
    }
    return this.player;
  }
}

describe('taking hold', () => {
  it('climbs a wall that is walked into, and stands on top', () => {
    const walker = new Walker(WALL, vec3(0, 0, 0));
    expect(walker.go({ moveY: 1 }, 2).mode).toBe('climbing');
    const { mode, origin } = walker.go({ moveY: 1 }, 3.5);
    expect(mode).toBe('grounded');
    expect(origin.y).toBeCloseTo(8, 1);
  });

  it('climbs at a gentle push too', () => {
    const walker = new Walker(WALL, AT_WALL);
    walker.go({ moveY: 0.3 }, 1.5);
    expect(walker.player.mode).toBe('climbing');
    expect(walker.player.origin.y).toBeGreaterThan(1);
  });

  it('leaves someone alone who is only standing by a wall, or walking along it', () => {
    expect(new Walker(WALL, AT_WALL).go({}, 0.5).mode).toBe('grounded');
    expect(new Walker(WALL, AT_WALL).go({ moveX: 1 }, 0.5).mode).toBe('grounded');
    expect(new Walker(WALL, AT_WALL).go({ moveY: 1, yaw: 1 }, 0.5).mode).toBe('grounded');
    expect(new Walker(WALL, AT_WALL).go({ moveY: -1 }, 0.5).mode).toBe('grounded');
  });

  it('does not climb what is not in front of the player', () => {
    const walker = new Walker(WALL, AT_WALL);
    expect(walker.go({ moveX: 1, yaw: QUARTER_TURN }, 0.5).mode).toBe('grounded');
  });

  it('walks up a step, rather than climbing it', () => {
    const walker = new Walker(new Terrain([floor, block(STEP_HEIGHT)]), vec3(0, 0, -2));
    for (let i = 0; i < 90; i++) expect(walker.go({ moveY: 1 }, DT).mode).not.toBe('climbing');
    expect(walker.player.origin.y).toBeCloseTo(STEP_HEIGHT, 1);
  });

  it('catches a wall that is flown into, without a thumb on the stick', () => {
    const walker = new Walker(WALL, vec3(0, 5, 3));
    walker.player = { ...walker.player, mode: 'airborne', velocity: vec3(0, -1, 0) };
    expect(walker.go({ glide: true, jump: true }, 1.5).mode).toBe('climbing');
  });

  it('does nothing unless asked for', () => {
    const walker = new Walker(WALL, vec3(0, 0, 0));
    expect(walker.go({ autoClimb: false, moveY: 1 }, 2).mode).toBe('grounded');
  });
});

describe('on the wall', () => {
  const climbed = (): Walker => {
    const walker = new Walker(WALL, AT_WALL);
    walker.go({ moveY: 1 }, 2);
    expect(walker.player.origin.y).toBeGreaterThan(2);
    return walker;
  };

  it('hangs on when the stick is let go, whichever way the player then looks', () => {
    const walker = climbed();
    const { y } = walker.player.origin;
    for (const yaw of [0, QUARTER_TURN, 2 * QUARTER_TURN]) walker.go({ yaw, fire: true }, 1);
    expect(walker.player.mode).toBe('climbing');
    expect(walker.player.origin.y).toBeCloseTo(y, 1);
  });

  it('goes the way the stick points, as seen by the player', () => {
    const walker = climbed();
    const { x, y } = walker.player.origin;
    walker.go({ moveY: 1, yaw: -QUARTER_TURN }, 1);
    expect(walker.player.origin.x).toBeGreaterThan(x + 1);
    expect(walker.player.origin.y).toBeCloseTo(y, 1);
    walker.go({ moveX: -1 }, 1);
    expect(walker.player.origin.x).toBeCloseTo(x, 0);
    expect(walker.player.mode).toBe('climbing');
  });

  it('leans out round whatever sticks out overhead', () => {
    const lip: Solid = { kind: 'box', center: vec3(0, 4, -2.8), half: vec3(20, 0.2, 0.2) };
    const walker = new Walker(new Terrain([floor, block(8), lip]), AT_WALL);
    let highest = 0;
    for (let t = 0; t < 7; t += DT) {
      highest = Math.max(highest, walker.go({ moveY: 1 }, DT).origin.y);
    }
    expect(highest).toBeCloseTo(8, 1);
  });

  it('climbs down when the stick is pulled back, and stands on reaching the ground', () => {
    const walker = climbed();
    walker.go({ moveY: -1 }, 0.5);
    expect(walker.player.mode).toBe('climbing');
    let lowest = 0;
    for (let i = 0; i < 180; i++) {
      lowest = Math.min(lowest, walker.go({ moveY: -1 }, DT).origin.y);
    }
    expect(walker.player.mode).toBe('grounded');
    expect(lowest).toBeGreaterThan(-0.1);
  });

  it('lets someone turn and walk away who never meant to climb', () => {
    const walker = new Walker(WALL, AT_WALL);
    walker.go({ moveY: 1 }, 0.05);
    expect(walker.player.mode).toBe('climbing');
    const { mode, origin } = walker.go({ moveY: 1, yaw: 1.3 * QUARTER_TURN }, 1);
    expect(mode).toBe('grounded');
    expect(origin.z).toBeGreaterThan(AT_WALL.z + 0.5);
  });

  it('lets go at a press of jump, and does not catch hold again until it is released', () => {
    const walker = climbed();
    walker.go({ jump: true, glide: true, moveY: 1 }, 0.5);
    expect(walker.player.mode).not.toBe('climbing');
    expect(walker.go({ moveY: 1 }, 0.1).mode).toBe('climbing');
  });

  it('glides away from a wall while jump is held', () => {
    const walker = climbed();
    walker.go({ yaw: Math.PI }, 0.2);
    const { origin, mode } = walker.go({ yaw: Math.PI, jump: true, glide: true }, 1);
    expect(mode).toBe('gliding');
    expect(origin.z).toBeGreaterThan(0);
  });

  it('keeps hold if jump was already held when the wall was caught', () => {
    const walker = new Walker(WALL, vec3(0, 5, 3));
    walker.player = { ...walker.player, mode: 'airborne', velocity: vec3(0, -1, 0) };
    walker.go({ glide: true, jump: true }, 1.5);
    expect(walker.go({ glide: true, jump: true }, 1).mode).toBe('climbing');
    expect(walker.go({}, 1).mode).toBe('climbing');
  });
});
