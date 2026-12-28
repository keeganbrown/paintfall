import { clamp, smoothstep } from './math.ts';
import { GLIDE_SPEED, SNAP_TURN } from './player/tuning.ts';
import { ease } from './show/spring.ts';

/**
 * In a headset, seeing the world slide past while standing still makes some people ill, and what they
 * see out of the corner of the eye is the worst of it. This closes the edges of the view while the
 * game is moving the player, and never while they are moving themselves.
 */
export const COMFORTS = ['off', 'light', 'strong'] as const;
export type Comfort = (typeof COMFORTS)[number];

export const parseComfort = (text: string | null | undefined): Comfort =>
  COMFORTS.find((comfort) => comfort === text) ?? 'off';

/** What the game, and not the player's own body, is doing to the view. */
export type Motion = Readonly<{
  /** Metres per second. */
  speed: number;
  isClimbing: boolean;
  /** Radians turned since the last step. */
  turned: number;
}>;

export type Narrowing = Readonly<{
  /** From 0, the whole view, to 1, as narrow as it gets. */
  closed: number;
  /** What is left of the blink for a snap turn: how strong it is, and for how many more seconds. */
  blink: Readonly<{ closed: number; seconds: number }>;
}>;

export const OPEN: Narrowing = { closed: 0, blink: { closed: 0, seconds: 0 } };

/** Less than 1, so that even a walk is worth narrowing for. */
const SPEED_CURVE = 0.6;
/** Most people are at ease when the world moves with their own hands. */
const CLIMBING_SHARE = 0.35;
const BLINK = { closed: 0.75, seconds: 0.12 };
/** Per second. Quick enough to be there as the movement begins, and slow enough to go unnoticed. */
const CLOSING = 22;
const OPENING = 7;
/** Too little to see. */
const NOTHING = 0.004;

export function stepNarrowing({ closed, blink }: Narrowing, motion: Motion, dt: number): Narrowing {
  const { speed, isClimbing, turned } = motion;
  const turn = Math.min(1, Math.abs(turned) / SNAP_TURN);
  const seconds = turn > 0 ? BLINK.seconds : Math.max(0, blink.seconds - dt);
  const blinking = {
    closed: seconds > 0 ? Math.max(turn * BLINK.closed, blink.closed) : 0,
    seconds,
  };
  const rushing = clamp(speed / GLIDE_SPEED, 0, 1) ** SPEED_CURVE;
  const target = Math.max(rushing * (isClimbing ? CLIMBING_SHARE : 1), blinking.closed);
  const next = ease(closed, target, target > closed ? CLOSING : OPENING, dt);
  return { closed: target === 0 && next < NOTHING ? 0 : next, blink: blinking };
}

/** Degrees from the middle of the view. Beyond the first, no headset shows anything. */
const WIDEST = 62;
const NARROWEST: Record<Exclude<Comfort, 'off'>, number> = { light: 42, strong: 30 };
/** How much of the narrowing is given up so that a warning can be seen. */
const YIELDS_TO_DANGER = 0.5;
/** How far ink may have closed between levels before it is left to do the job. */
const YIELDS_TO_INK = 0.5;

/** How far from the middle the view stays clear, in degrees, or null if there is nothing to draw. */
export function apertureOf(
  comfort: Comfort,
  { closed, danger, veiled }: Readonly<{ closed: number; danger: number; veiled: number }>,
): number | null {
  if (comfort === 'off') return null;
  const yielded = (1 - YIELDS_TO_DANGER * danger) * (1 - smoothstep(0, YIELDS_TO_INK, veiled));
  const shown = closed * yielded;
  return shown <= NOTHING ? null : WIDEST + (NARROWEST[comfort] - WIDEST) * shown;
}
