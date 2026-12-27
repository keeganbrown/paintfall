import {
  add,
  addScaled,
  FORWARD,
  facing,
  length,
  normalize,
  type Quat,
  rotate,
  rotateY,
  scale,
  sub,
  UP,
  type Vec3,
} from '../math.ts';
import { MUZZLE_SPEED } from '../paint/paintball.ts';
import { type Player, toWorld } from '../player/player.ts';
import { GRAVITY } from '../player/tuning.ts';
import { type Spring, type Springiness, stepSpring } from '../show/spring.ts';
import { raycast, type Surface } from '../world/surface.ts';

/** As far as paint can be lobbed without the gun pointing well away from the target. */
const REACH = 45;
/** How far off to aim when nothing is in reach. */
const NOTHING_AT = 20;
/** Any nearer, and the hand would have to twist round to point at it. */
const NEAREST = 1.5;
/** Swings over to something nearer or further away, rather than twitching as an edge goes by. */
const ADAPTING: Springiness = { rate: 26, damping: 1 };
/** The time of flight settles well within this many guesses. */
const GUESSES = 6;

/**
 * Points a hand so that its paint lands on the crosshair, as someone in a headset does by eye. Paint
 * leaves from the hand rather than the eyes, falls on the way, and carries the player's own speed.
 */
export class Marksman {
  /** The logarithm of how far off to aim, as halfway between near and far should look it. */
  #farness: Spring | null = null;

  /** Finds what is under the crosshair. `eye` and `gaze` are in tracking space. */
  look(eye: Vec3, gaze: Quat, player: Player, targets: Surface, dt: number): Vec3 {
    const direction = rotate(gaze, FORWARD);
    const hit = raycast(targets, toWorld(player, eye), rotateY(direction, player.yaw), REACH);
    const distance = Math.max(NEAREST, hit ?? NOTHING_AT);
    const farness = Math.log(distance);
    this.#farness = stepSpring(
      this.#farness ?? { value: farness, speed: 0 },
      farness,
      ADAPTING,
      dt,
    );
    return addScaled(eye, direction, Math.exp(this.#farness.value));
  }
}

/** Which way to point a gun at `hand` to hit `target`. Everything is in tracking space. */
export function aimAt(target: Vec3, hand: Vec3, gaze: Quat, player: Player, dt: number): Quat {
  const carried = rotateY(player.velocity, -player.yaw);
  // The rules move the player before they fire the gun.
  const path = sub(target, addScaled(hand, carried, dt));
  let time = length(path) / MUZZLE_SPEED;
  let throwing = path;
  for (let i = 0; i < GUESSES; i++) {
    const unaided = addScaled(path, carried, -time);
    throwing = add(unaided, scale(UP, (GRAVITY * time * time) / 2));
    time = length(throwing) / MUZZLE_SPEED;
  }
  return facing(normalize(throwing, rotate(gaze, FORWARD)), rotate(gaze, UP));
}
