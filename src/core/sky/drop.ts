import { clamp, type Vec3 } from '../math.ts';
import { footprintDistance, footprintsOf } from '../terrain/footprint.ts';
import type { Solid } from '../terrain/solids.ts';

/** A piece of the world that has fallen from the sky, or is on its way down. */
export type Drop = Readonly<{
  /** Pieces are numbered from one, in the order they fall, which is also the order they land. */
  number: number;
  /** Which of the level's shapes it is. Those are not used up in order. */
  shape: number;
  /** Where its base comes to rest. */
  at: Vec3;
  /** Its parts, where they will be once it has landed. */
  solids: readonly Solid[];
  /** Level time when it began to fall. */
  startedAt: number;
  fallTime: number;
}>;

/** High enough to look up and see it coming. */
const FALL_HEIGHT = 70;
/** High enough that there is time to get out from under, even at a walk. */
export const SHADOW_HEIGHT = 50;
const MAX_SHADOW = 0.5;
/** Room a body needs beside something that is landing. */
export const BODY_CLEARANCE = 0.35;

/** Close enough to a falling piece to be hit by it. */
export const HIT_MARGIN = 0.1;

/** How far a piece still has to fall. It picks up speed on the way, and ends at exactly zero. */
export function heightOf({ startedAt, fallTime }: Drop, time: number): number {
  const t = clamp((time - startedAt) / fallTime, 0, 1);
  return FALL_HEIGHT * (1 - (t + t * t) / 2);
}

/** How dark the shadow under a piece is: nothing at first, growing to `darkest` as it lands. */
export const shadowStrength = (height: number, darkest = MAX_SHADOW): number =>
  darkest * clamp(1 - height / SHADOW_HEIGHT, 0, 1);

/** Whether solids coming straight down to where they are would hit someone whose head is at `head`. */
export const endangers = (
  solids: readonly Solid[],
  head: Vec3,
  clearance = BODY_CLEARANCE,
): boolean =>
  footprintsOf(solids).some(
    (footprint) =>
      footprint.bottom < head.y + HIT_MARGIN &&
      footprintDistance(footprint, head.x, head.z) < clearance,
  );
