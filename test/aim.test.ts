import { describe, expect, it } from 'vitest';
import {
  add,
  addScaled,
  distanceBetween,
  FORWARD,
  rotate,
  rotateY,
  scale,
  type Vec3,
  vec3,
  ZERO,
} from '../src/core/math.ts';
import { flyPaintball, MUZZLE_SPEED, type Paintball } from '../src/core/paint/paintball.ts';
import { type FlatControls, FlatPilot, IDLE_CONTROLS } from '../src/core/pilot/flatPilot.ts';
import { type Player, spawnPlayer, toWorld } from '../src/core/player/player.ts';
import type { Solid } from '../src/core/terrain/solids.ts';
import { createSurface, raycast, type Surface } from '../src/core/terrain/surface.ts';

const DT = 1 / 72;
const EYE = 1.6;
/** Every splat covers at least this much. */
const SPLAT_RADIUS = 0.5;

const FLOOR: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(80, 1, 80), yaw: 0 };
const wallAt = (z: number): Solid => ({
  kind: 'box',
  center: vec3(0, 0, -z - 1),
  half: vec3(30, 30, 1),
  yaw: 0,
});

const looking = (yaw: number, pitch: number): FlatControls => ({ ...IDLE_CONTROLS, yaw, pitch });

/** Points the way a player would, long enough to settle, then fires and follows the ball. */
function shoot(
  surface: Surface,
  controls: FlatControls,
  player: Player = spawnPlayer(ZERO),
): { landed: Vec3 | null; wanted: Vec3 | null } {
  const pilot = new FlatPilot();
  let input = pilot.pose(controls, player, surface, DT);
  for (let t = 0; t < 0.5; t += DT) input = pilot.pose(controls, player, surface, DT);

  const inWorld = (v: Vec3): Vec3 => rotateY(v, player.yaw);
  const { position, aim } = input.hands.right;
  const muzzle = scale(inWorld(rotate(aim, FORWARD)), MUZZLE_SPEED);
  let ball: Paintball = {
    // The rules move the player before they fire the gun.
    position: addScaled(toWorld(player, position), player.velocity, DT),
    velocity: add(muzzle, player.velocity),
    hue: 0,
    splatRadius: SPLAT_RADIUS,
  };
  let landed: Vec3 | null = null;
  for (let t = 0; t < 4 && !landed; t += DT) {
    const flight = flyPaintball(ball, surface, DT);
    if (flight.hit) landed = flight.position;
    else ball = flight.ball;
  }

  const eye = add(player.origin, vec3(0, EYE, 0));
  const gaze = inWorld(rotate(input.head.orientation, FORWARD));
  const sight = raycast(surface, eye, gaze, 200);
  return { landed, wanted: sight === null ? null : addScaled(eye, gaze, sight) };
}

function expectOnTarget({ landed, wanted }: ReturnType<typeof shoot>, within = 0.2): void {
  expect(landed).not.toBeNull();
  expect(wanted).not.toBeNull();
  expect(distanceBetween(landed as Vec3, wanted as Vec3)).toBeLessThan(within);
}

describe('paint shot on a flat screen lands on the crosshair', () => {
  it.each([-1.2, -0.8, -0.35, -0.14, -0.08])('on the floor, looking %f radians up', (pitch) => {
    // Seen at a glancing angle, a small miss up the view is a long way along the floor.
    expectOnTarget(shoot(createSurface([FLOOR]), looking(0.4, pitch)), pitch > -0.2 ? 0.8 : 0.2);
  });

  it.each([1.5, 4, 12, 30])('on a wall %i m away', (distance) => {
    expectOnTarget(shoot(createSurface([wallAt(distance)]), looking(0, 0.1)), 0.35);
  });

  it('whichever way the player is turned', () => {
    const player = { ...spawnPlayer(ZERO, 2), yaw: 2 };
    expectOnTarget(shoot(createSurface([FLOOR]), looking(-1.1, -0.3), player));
  });

  it('while running, falling and gliding', () => {
    for (const velocity of [vec3(6.5, 0, 0), vec3(0, -8, -4), vec3(9, -1.8, -9)]) {
      const player: Player = { ...spawnPlayer(vec3(0, 9, 0)), velocity, mode: 'airborne' };
      expectOnTarget(shoot(createSurface([FLOOR]), looking(0, -0.7), player), 0.35);
    }
  });
});

describe('the aim', () => {
  const SKY = createSurface([]);
  const pitchOf = (surface: Surface, controls: FlatControls): number => {
    const { aim } = new FlatPilot().pose(controls, spawnPlayer(ZERO), surface, DT).hands.right;
    return Math.asin(rotate(aim, FORWARD).y);
  };

  it('stays close to where the player looks when there is nothing there', () => {
    const lifted = pitchOf(SKY, looking(0, 0)) - 0;
    expect(lifted).toBeGreaterThan(0);
    expect(lifted).toBeLessThan(0.2);
  });

  it('does not twitch as the crosshair passes the edge of something', () => {
    const surface = createSurface([
      { kind: 'box', center: vec3(-5, 0, -4), half: vec3(5, 20, 1), yaw: 0 },
    ]);
    const pilot = new FlatPilot();
    let last: Vec3 | null = null;
    for (let yaw = 0.3; yaw > -0.3; yaw -= 0.005) {
      const { hands } = pilot.pose(looking(yaw, 0), spawnPlayer(ZERO), surface, DT);
      const now = rotate(hands.right.aim, FORWARD);
      if (last) expect(distanceBetween(now, last)).toBeLessThan(0.03);
      last = now;
    }
  });

  it('is never lost, however close the wall or steep the view', () => {
    for (const surface of [createSurface([wallAt(0.4)]), createSurface([FLOOR]), SKY]) {
      for (const pitch of [-1.56, -0.5, 0, 0.5, 1.56]) {
        const { aim } = new FlatPilot().pose(looking(1, pitch), spawnPlayer(ZERO), surface, DT)
          .hands.right;
        const ahead = rotate(aim, FORWARD);
        const gaze = rotate(
          new FlatPilot().pose(looking(1, pitch), spawnPlayer(ZERO), SKY, DT).head.orientation,
          FORWARD,
        );
        expect(ahead.x * gaze.x + ahead.y * gaze.y + ahead.z * gaze.z).toBeGreaterThan(0.85);
      }
    }
  });
});
