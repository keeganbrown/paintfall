import { approach } from '../math.ts';
import { RUN_SPEED } from './tuning.ts';

/**
 * The rhythm of walking, for swaying the view. It is only for show: the game itself never sees it,
 * so it cannot affect aim or climbing.
 */
export type Gait = Readonly<{
  /** Progress through the current step, from 0 to 1. */
  phase: number;
  /** How pronounced the steps are: 0 at rest, 1 at a run. */
  vigour: number;
}>;

export const STANDING: Gait = { phase: 0, vigour: 0 };

/** Longer strides at speed keep a run from turning into a blur of tiny steps. */
const SHORTEST_STEP = 0.8;
const STEP_PER_SPEED = 0.2;
/** Metres the eyes rise in the middle of each step at a run. */
const RISE = 0.045;
/** How quickly steps build up and die away, per second. */
const RESPONSE = 5;

/** `speed` is along the ground, in metres per second; zero when not on it. */
export function stepGait({ phase, vigour }: Gait, speed: number, dt: number): Gait {
  const stepLength = SHORTEST_STEP + STEP_PER_SPEED * speed;
  return {
    phase: (phase + (speed * dt) / stepLength) % 1,
    vigour: approach(vigour, Math.min(1, speed / RUN_SPEED), RESPONSE * dt),
  };
}

/** How far the eyes are above their standing height. */
export const eyeRise = ({ phase, vigour }: Gait): number =>
  RISE * vigour * 0.5 * (1 - Math.cos(2 * Math.PI * phase));
