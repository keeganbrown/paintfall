import {
  add,
  addScaled,
  cross,
  distanceBetween,
  dot,
  FORWARD,
  fromYawPitch,
  length,
  normalize,
  rotate,
  rotateY,
  scale,
  sub,
  UP,
  type Vec3,
  vec3,
  ZERO,
} from '../math.ts';
import { type BodyInput, type HandInput, type HandName, sideOf } from '../player/bodyInput.ts';
import type { Player } from '../player/player.ts';
import { GRAB_REACH } from '../player/tuning.ts';
import { raycast, type Surface } from '../terrain/surface.ts';
import { CHEST_HEIGHT, Cling, clingingWish, upwardWish, wayRound } from './cling.ts';
import { aimAt, Marksman } from './marksman.ts';

/** What someone at a flat screen can express with a keyboard and mouse. */
export type FlatControls = Readonly<{
  /** Look direction, relative to the player's rig. */
  yaw: number;
  pitch: number;
  /** Strafe right and move forward, each in [-1, 1]. */
  moveX: number;
  moveY: number;
  run: boolean;
  jump: boolean;
  fire: boolean;
  /** Hold on to whatever is within reach. */
  climb: boolean;
  /** Hold on whenever it seems to be wanted, for those with no button to say so. See `Cling`. */
  autoClimb: boolean;
  glide: boolean;
}>;

export const IDLE_CONTROLS: FlatControls = {
  yaw: 0,
  pitch: 0,
  moveX: 0,
  moveY: 0,
  run: false,
  jump: false,
  fire: false,
  climb: false,
  autoClimb: false,
  glide: false,
};

const EYE_HEIGHT = 1.6;
const HAND_REST = vec3(0.24, -0.27, -0.5);
const WING_HALF_SPAN = 0.75;
const WING_DROP = 0.15;
const WING_DIP = 0.2;

const CLIMB_SPEED = 1.8;
const ARM_REACH = 0.9;
const CHEST_STANDOFF = 0.45;
const STANDOFF_GAIN = 4;
/** Reach for a new hold once the current one is this far from the chest's nearest surface. */
const HOLD_LENGTH = 0.45;
const HAND_SPACING = 0.18;
/** Hands reach above the chest, where the player can see them. */
const REACH_UP = 0.25;
/** Surfaces flatter than this are for standing on. */
const STANDABLE_SLOPE = 0.7;

const otherHand = (hand: HandName): HandName => (hand === 'left' ? 'right' : 'left');

/**
 * Plays the VR game from a flat screen by puppeteering a virtual body: hands reach for walls and
 * haul on them hand over hand, and arms spread to glide. The game cannot tell it from a headset.
 */
export class FlatPilot {
  #nextHand: HandName = 'right';
  readonly #marksman = new Marksman();
  readonly #cling = new Cling();

  /** `surface` is what can be held on to, and `targets` everything that paint can hit. */
  pose(
    controls: FlatControls,
    player: Player,
    surface: Surface,
    dt: number,
    targets: Surface = surface,
  ): BodyInput {
    const look = fromYawPitch(controls.yaw, controls.pitch);
    const head = { position: vec3(0, EYE_HEIGHT, 0), orientation: look };

    const resting = (hand: HandName): HandInput => {
      const offset = vec3(sideOf(hand) * HAND_REST.x, HAND_REST.y, HAND_REST.z);
      return {
        position: add(head.position, rotate(look, offset)),
        aim: look,
        grip: false,
        trigger: false,
      };
    };
    let hands = { left: resting('left'), right: resting('right') };

    const heading = rotateY(FORWARD, player.yaw + controls.yaw);
    const wantsHold =
      controls.climb ||
      (controls.autoClimb && this.#cling.wantsHold(controls, heading, player, surface));
    const climbing = wantsHold ? this.#climbHands(controls, heading, player, surface, dt) : {};
    const isClimbing = climbing.left !== undefined || climbing.right !== undefined;
    if (isClimbing) {
      for (const hand of ['left', 'right'] as const) {
        const position = climbing[hand];
        if (position) hands = { ...hands, [hand]: { ...hands[hand], position, grip: true } };
      }
    } else if (controls.glide) {
      const wing = (hand: HandName): HandInput => {
        const side = sideOf(hand);
        const dip = -side * controls.moveX * WING_DIP;
        const offset = vec3(side * WING_HALF_SPAN, dip - WING_DROP, 0);
        return {
          ...hands[hand],
          position: add(head.position, rotateY(offset, controls.yaw)),
        };
      };
      hands = { left: wing('left'), right: wing('right') };
    }

    const target = this.#marksman.look(head.position, look, player, targets, dt);
    const aimed = (hand: HandInput): HandInput => ({
      ...hand,
      aim: aimAt(target, hand.position, look, player, dt),
    });
    hands = { left: aimed(hands.left), right: aimed(hands.right) };

    if (controls.fire) {
      // Shoot with a hand that is not busy holding on.
      const shooter: HandName = hands.right.grip && !hands.left.grip ? 'left' : 'right';
      hands = { ...hands, [shooter]: { ...hands[shooter], trigger: true } };
    }

    return {
      head,
      hands,
      move: isClimbing ? { x: 0, y: 0 } : { x: controls.moveX, y: controls.moveY },
      turn: 0,
      jump: controls.jump && !isClimbing,
      run: controls.run,
    };
  }

  /** Tracking-space positions for the hands that should be gripping, if any can. */
  #climbHands(
    controls: FlatControls,
    heading: Vec3,
    player: Player,
    surface: Surface,
    dt: number,
  ): Partial<Record<HandName, Vec3>> {
    const chest = add(player.origin, vec3(0, CHEST_HEIGHT, 0));
    const gap = surface.distance(chest);
    if (gap > ARM_REACH) return {};
    const normal = surface.normal(chest);
    const canStand =
      normal.y > STANDABLE_SLOPE && raycast(surface, chest, scale(UP, -1), ARM_REACH) !== null;
    if (canStand) return {};

    const toTracking = (p: Vec3): Vec3 => rotateY(sub(p, player.origin), -player.yaw);
    const contact = addScaled(chest, normal, -gap);
    const reachFor = (hand: HandName): Vec3 => {
      const along = normalize(cross(normal, UP), cross(heading, UP));
      const upSurface = normalize(addScaled(UP, normal, -normal.y));
      const above = addScaled(contact, upSurface, REACH_UP);
      const beside = addScaled(above, along, -sideOf(hand) * HAND_SPACING);
      const onSurface = addScaled(beside, surface.normal(beside), -surface.distance(beside));
      // Around an edge that may be thin air, but the nearest spot is always there to be held.
      return toTracking(surface.distance(onSurface) < GRAB_REACH ? onSurface : contact);
    };

    const { hold } = player;
    if (!hold) return { [this.#nextHand]: reachFor(this.#nextHand) };

    const wish = controls.climb
      ? upwardWish(controls, heading, normal)
      : clingingWish(controls, heading, player, surface);
    const around = controls.climb ? null : wayRound(wish, player, surface);
    const velocity = around ? scale(around, CLIMB_SPEED) : climbVelocity(wish, normal, gap);
    const holding = toTracking(addScaled(hold.anchor, velocity, -dt));
    this.#nextHand = otherHand(hold.hand);
    const needsNewHold = distanceBetween(hold.anchor, contact) > HOLD_LENGTH;
    return needsNewHold
      ? { [hold.hand]: holding, [this.#nextHand]: reachFor(this.#nextHand) }
      : { [hold.hand]: holding };
  }
}

/** Moves along the surface: up walls, over ledges, and across ceilings. */
function climbVelocity(wish: Vec3, normal: Vec3, gap: number): Vec3 {
  const alongSurface = addScaled(wish, normal, -dot(wish, normal));
  const direction = length(wish) > 0 ? normalize(alongSurface) : ZERO;
  const keepClose = scale(normal, (CHEST_STANDOFF - gap) * STANDOFF_GAIN);
  return add(scale(direction, CLIMB_SPEED), keepClose);
}
