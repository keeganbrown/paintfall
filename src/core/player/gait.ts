import { approach } from '../math.ts';
import type { HandName } from './bodyInput.ts';
import { RUN_SPEED } from './tuning.ts';

/**
 * The rhythm of walking, for swaying the view and sounding footsteps. It is only for show: the game
 * itself never sees it, so it cannot affect aim or climbing.
 */
export type Gait = Readonly<{
  /** Progress through the current step, from 0 to 1. The eyes are lowest at either end. */
  phase: number;
  /** How pronounced the steps are: 0 at rest, 1 at a run. */
  vigour: number;
  /** The foot that came down last. */
  foot: Side;
}>;

type Side = HandName;

export const STANDING: Gait = { phase: 0, vigour: 0, foot: 'right' };

/** Longer strides at speed keep a run from turning into a blur of tiny steps. */
const SHORTEST_STEP = 0.8;
const STEP_PER_SPEED = 0.2;
/** Metres the eyes rise in the middle of each step at a run. */
const RISE = 0.045;
/** How quickly steps build up and die away, per second. */
const RESPONSE = 5;

/** `speed` is along the ground, in metres per second; zero when not on it. */
export function stepGait({ phase, vigour, foot }: Gait, speed: number, dt: number): Gait {
  const stepLength = SHORTEST_STEP + STEP_PER_SPEED * speed;
  const progress = phase + (speed * dt) / stepLength;
  return {
    phase: progress % 1,
    vigour: approach(vigour, Math.min(1, speed / RUN_SPEED), RESPONSE * dt),
    foot: progress < 1 ? foot : otherSide(foot),
  };
}

/** How far the eyes are above their standing height. */
export const eyeRise = ({ phase, vigour }: Gait): number =>
  RISE * vigour * 0.5 * (1 - Math.cos(2 * Math.PI * phase));

/** A foot meeting the ground, more firmly the higher its `vigour`. */
export type Footfall = Readonly<{ foot: Side; vigour: number }>;

/** The foot that came down between two moments, if one did. */
export const footfall = (before: Gait, { foot, vigour }: Gait): Footfall | null =>
  foot === before.foot ? null : { foot, vigour };

const otherSide = (side: Side): Side => (side === 'left' ? 'right' : 'left');
