import { IDENTITY, type Quat, type Vec3, vec3, ZERO } from '../math.ts';

export type HandName = 'left' | 'right';
export const HAND_NAMES: readonly HandName[] = ['left', 'right'];

/** Which way is outward for a hand: -1 for left, which is toward -x, and 1 for right. */
export const sideOf = (hand: HandName): number => (hand === 'left' ? -1 : 1);

/** A pose in tracking space: relative to the player's floor origin, before rig position and yaw. */
export type Pose = Readonly<{ position: Vec3; orientation: Quat }>;

export type HandInput = Readonly<{
  /** Where the hand is. */
  position: Vec3;
  /** Where the hand points; the gun fires along its -Z. */
  aim: Quat;
  grip: boolean;
  trigger: boolean;
  /**
   * How far the trigger is pulled, from 0 to 1, if the player's device can tell. Only for show: the
   * rules go by `trigger`.
   */
  pull?: number;
}>;

/**
 * One frame of player input, as a VR headset would report it. Every way of playing (headset,
 * keyboard and mouse, scripted agents) is reduced to this, so there is one set of game rules.
 */
export type BodyInput = Readonly<{
  head: Pose;
  hands: Readonly<Record<HandName, HandInput>>;
  /** Walking stick. x is right, y is forward, each in [-1, 1]. */
  move: Readonly<{ x: number; y: number }>;
  /** Turning stick in [-1, 1]; positive turns right. */
  turn: number;
  jump: boolean;
  /** Move at a run rather than a walk. */
  run: boolean;
}>;

const restingHand = (side: number): HandInput => ({
  position: vec3(side * 0.22, 1.1, -0.35),
  aim: IDENTITY,
  grip: false,
  trigger: false,
});

/** Standing still, facing forward, hands relaxed in front. */
export const RESTING_INPUT: BodyInput = {
  head: { position: vec3(0, 1.6, 0), orientation: IDENTITY },
  hands: { left: restingHand(-1), right: restingHand(1) },
  move: { x: ZERO.x, y: ZERO.y },
  turn: 0,
  jump: false,
  run: false,
};
