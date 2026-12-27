import type { CauseOfDeath, Journey } from './levelCard.ts';
import { add, clamp, length, normalize, smoothstep, sub, UP, type Vec3, vec3 } from './math.ts';

/**
 * Ink that closes over the player's view between levels, and is there when the game begins. It hides
 * the moment one world is swapped for the next, and never holds the game up: the next level is already
 * running behind it.
 */
export type Veil = Readonly<{
  /** From 0, nothing, to 1, ink in every direction. */
  closed: number;
  /** The direction, from the eyes, where the light goes last and returns first. */
  light: Vec3;
  /** A band of white along the horizon, squeezed shut: from 1, all there is to see, to 0. */
  slit: number;
}>;

/** What the veil depends on. */
export type Moment = Readonly<{
  journey: Journey;
  levelTime: number;
  /** How far the player has fallen toward their death, from 0 to 1. */
  falling: number;
  exit: Vec3;
  head: Vec3;
}>;

export const CLEAR: Veil = { closed: 0, light: UP, slit: 0 };

/** Eye level in the doorway. */
const DOOR_MIDDLE = vec3(0, 1.4, 0);
/** The ink reaches out this far, in metres, and has all but closed by the threshold. */
const REACH = { from: 3, to: 1.3 };
const CLOSED_AT_THRESHOLD = 0.9;

/** Seconds before it begins to lift, and that it then takes. */
const HOLD: Record<CauseOfDeath | 'door', number> = {
  ...{ door: 0, fell: 0, crushed: 0.2, swarmed: 0.2 },
};
const LIFT = 1.4;
/** Most of the ink is out of view behind the player, so it hurries once it has cleared the new door. */
const LIFT_CURVE = 1.4;

/** Seconds for the light to be squeezed out. A cut to black in one frame is a blow to the eyes in VR. */
const SLIT = 0.11;

export function veilOver({ journey, levelTime, falling, exit, head }: Moment): Veil {
  const toDoor = sub(add(exit, DOOR_MIDDLE), head);
  const light = normalize(toDoor, UP);
  const lifting = afterArrival(journey, levelTime);
  if (lifting > 0) return { closed: lifting, light, slit: slitAt(journey, levelTime) };
  // Slowly at first, so that the player sees the ink coming up to meet them.
  if (falling > 0) return { closed: falling ** 2, light: UP, slit: 0 };
  const distance = length(toDoor);
  const closing = CLOSED_AT_THRESHOLD * smoothstep(REACH.from, REACH.to, distance);
  return closing > 0 ? { closed: closing, light, slit: 0 } : CLEAR;
}

/** How closed the veil still is, this long after the player was put at the start of a level. */
function afterArrival({ death }: Journey, levelTime: number): number {
  const lifted = (levelTime - HOLD[death?.cause ?? 'door']) / LIFT;
  return 1 - clamp(lifted, 0, 1) ** LIFT_CURVE;
}

function slitAt({ death }: Journey, levelTime: number): number {
  const isSudden = death !== null && death.cause !== 'fell';
  return isSudden ? 1 - smoothstep(0, SLIT, levelTime) : 0;
}
