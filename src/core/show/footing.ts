import { clamp } from '../math.ts';
import type { Player } from '../player/player.ts';

/**
 * How far above the player their view is drawn, in metres. Steps lift and drop the player at once,
 * which in a headset is a lurch, so the view follows more gently. The game itself never sees it.
 */
export type Footing = number;

export const LEVEL: Footing = 0;

/** How quickly the view catches up, per second. */
const CATCHES_UP = 14;
/** About one step up. Any further behind, and the player's hands would seem to be somewhere else. */
const MOST = 0.35;

/** `before` and `after` are the player either side of one step of the game. */
export function easeFooting(footing: Footing, before: Player, after: Player, dt: number): Footing {
  const behind = clamp(footing - joltBetween(before, after, dt), -MOST, MOST);
  return behind * Math.exp(-CATCHES_UP * dt);
}

/** How much higher the player suddenly is, beyond what their own fall or climb accounts for. */
function joltBetween(before: Player, after: Player, dt: number): number {
  if (after.mode !== 'grounded') return 0;
  const rise = after.origin.y - before.origin.y;
  const isDropping = before.mode === 'airborne' || before.mode === 'gliding';
  // Landing stops a fall partway through a step, which is no surprise.
  if (isDropping && rise < 0) return Math.min(0, rise - before.velocity.y * dt);
  return rise;
}
