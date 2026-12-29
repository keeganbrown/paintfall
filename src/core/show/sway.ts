import { clamp, type Vec3 } from '../math.ts';
import type { Gait } from '../player/gait.ts';
import type { MovementMode } from '../player/player.ts';
import { AT_REST, kick, type Spring, type Springiness, softLimit, stepSpring } from '../spring.ts';

/**
 * How a flat-screen player's arms move with the rest of them: trailing behind as they turn, swinging
 * as they run, floating up as they fall. Headset players do this for themselves. Only for show: the
 * rules use where the hands are said to be, not where they are drawn.
 */
export type Sway = Readonly<{
  look: Readonly<{ yaw: number; pitch: number }>;
  /** Radians by which the hands trail behind the view. */
  yawLag: Spring;
  pitchLag: Spring;
  /** Metres by which the hands are pushed right by moving sideways. */
  drift: Spring;
  /** From -1 (pushing off) through 0 (feet on the ground) to 1 (falling fast). */
  float: Spring;
  /** Metres by which landing has knocked the hands down. */
  dip: Spring;
  /** Progress through a pair of steps, from 0 to 1. */
  stride: number;
  vigour: number;
}>;

export const STILL: Sway = {
  look: { yaw: 0, pitch: 0 },
  yawLag: AT_REST,
  pitchLag: AT_REST,
  drift: AT_REST,
  float: AT_REST,
  dip: AT_REST,
  stride: 0,
  vigour: 0,
};

const LAG: Springiness = { rate: 13, damping: 0.85 };
const DRIFT: Springiness = { rate: 9, damping: 0.8 };
const FLOAT: Springiness = { rate: 8, damping: 0.8 };
const DIP: Springiness = { rate: 13, damping: 0.75 };

/** Turning any faster than this makes no more difference, so hands never leave the view. */
const MAX_LAG = 0.5;
const LAG_SHARE = 0.4;
const MAX_LAG_SHOWN = 0.11;
/** Metres sideways per metre per second. */
const DRIFT_PER_SPEED = -0.006;
/** Falling at this speed holds the arms as high as they go. */
const FULL_FLOAT_SPEED = 9;
const PUSH_OFF = -0.4;
/** Metres the hands dip on landing, per metre per second. */
const DIP_PER_SPEED = 0.011;
const MAX_DIP = 0.09;

export type Movement = Readonly<{
  look: Readonly<{ yaw: number; pitch: number }>;
  /** Metres per second: to the right of where the player is looking, and upward. */
  rightward: number;
  upward: number;
  mode: MovementMode;
  gait: Gait;
}>;

export function stepSway(sway: Sway, movement: Movement, dt: number): Sway {
  const { look, rightward, upward, mode, gait } = movement;
  const trail = (lag: Spring, turned: number): Spring =>
    stepSpring({ ...lag, value: clamp(lag.value - turned, -MAX_LAG, MAX_LAG) }, 0, LAG, dt);
  const floating = mode === 'airborne' ? clamp(-upward / FULL_FLOAT_SPEED, PUSH_OFF, 1) : 0;
  return {
    look,
    yawLag: trail(sway.yawLag, wrapAngle(look.yaw - sway.look.yaw)),
    pitchLag: trail(sway.pitchLag, look.pitch - sway.look.pitch),
    drift: stepSpring(sway.drift, rightward * DRIFT_PER_SPEED, DRIFT, dt),
    float: stepSpring(sway.float, floating, FLOAT, dt),
    dip: stepSpring(sway.dip, 0, DIP, dt),
    stride: followGait(sway.stride, gait.phase),
    vigour: gait.vigour,
  };
}

export const landHard = (sway: Sway, speed: number): Sway => ({
  ...sway,
  dip: kick(sway.dip, Math.min(MAX_DIP, speed * DIP_PER_SPEED), DIP),
});

/** Radians by which to draw the hands trailing, which is less in a narrow view, to keep them in it. */
export const shownLag = ({ value }: Spring, halfWidth: number): number =>
  Math.min(1, halfWidth) * softLimit(value * LAG_SHARE, MAX_LAG_SHOWN);

const ROUNDING = 1e-6;

/** Counts steps in pairs, since arms swing once for every two. */
function followGait(stride: number, phase: number): number {
  const isSecondStep = stride >= 0.5;
  const hasStepped = phase < ((stride * 2) % 1) - ROUNDING;
  return (phase + (isSecondStep !== hasStepped ? 1 : 0)) / 2;
}

const wrapAngle = (angle: number): number =>
  angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

/** Metres that an arm swings forward and back at a run, and rises at the front of its swing. */
const SWING_REACH = 0.055;
const SWING_RISE = 0.028;
/** The hands sink a little as the body rises over each step, as if they had weight. */
const SWING_WEIGHT = 0.014;

/** Where running takes a hand from where it would be at rest. `side` is -1 for left, 1 for right. */
export function armSwing({ stride, vigour }: Sway, side: number): Vec3 {
  const swing = side * Math.sin(2 * Math.PI * stride) * vigour;
  const weight = SWING_WEIGHT * vigour * 0.5 * (1 - Math.cos(4 * Math.PI * stride));
  return {
    x: -side * 0.35 * SWING_REACH * swing,
    y: SWING_RISE * swing - weight,
    z: -SWING_REACH * swing,
  };
}
