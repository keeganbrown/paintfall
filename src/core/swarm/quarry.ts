import { clamp, type Vec3 } from '../math.ts';
import type { Fury } from './fury.ts';
import { distance, length, type MutableVec } from './mutableVec.ts';

/** Someone being hunted. */
export type Quarry = {
  head: Vec3;
  /** Height of the feet. */
  feet: number;
  velocity: Vec3;
  /** How much of a climb they are making, from 0, standing or hanging still, to 1. */
  climbing: number;
  /** The compass heading that they are looking along. */
  facing: number;
  /** Whether nothing is allowed to touch them for now. */
  isHeld: boolean;
};

/** How far ahead it aims, in seconds, at someone who is moving. */
const FARTHEST_LEAD = 1.1;
/** How far it can misjudge someone, in seconds of their own movement, and what that is for a climber. */
const MISJUDGES = 0.48;
/** Even the best of them is out by this share of that at first. */
const LEAST_ERROR = 0.22;
/**
 * Someone climbing cannot dodge, but is hard to get at against a wall. In metres: how far off they can be
 * at first, how far off they can be however long it goes on, and the least share of that.
 */
const CLIMBERS_LUCK = { atFirst: 3, always: 0.6, least: 0.45 };
/** What someone is aimed at: a share of the way from their feet to their eyes. */
export const HEART = 0.7;

/** Where one that is at `from` aims at someone on the move, written to `out`. `error` is from -1 to 1. */
export function aimAt(
  { head, feet, velocity, climbing }: Quarry,
  error: number,
  from: Vec3,
  { speed, error: share }: Fury,
  out: MutableVec,
): void {
  out.x = head.x;
  out.y = feet + (head.y - feet) * HEART;
  out.z = head.z;
  const lead = Math.min(FARTHEST_LEAD, distance(from, out) / speed);
  out.x += velocity.x * lead;
  out.y += velocity.y * lead;
  out.z += velocity.z * lead;
  // It is out to one side of them, as it sees them, and by more the faster they go.
  const running = length(velocity) * MISJUDGES * share * atLeast(LEAST_ERROR, error);
  const { atFirst, always, least } = CLIMBERS_LUCK;
  const hanging = (always + (atFirst - always) * share) * atLeast(least, error);
  const off = running + (hanging - running) * climbing;
  const [x, z] = [head.x - from.x, head.z - from.z];
  const across = Math.max(Math.hypot(x, z), 1e-6);
  out.x += (off * z) / across;
  out.y += off * 0.2;
  out.z -= (off * x) / across;
}

/** The same way as `error`, which is from -1 to 1, but no nearer to nothing than `least`. */
const atLeast = (least: number, error: number): number =>
  Math.sign(error) * (least + (1 - least) * Math.abs(error));

/** The point of an upright body that is nearest to a place. */
export function nearestOfBody(p: Vec3, { head, feet }: Quarry, out: MutableVec): void {
  out.x = head.x;
  out.y = clamp(p.y, Math.min(feet + KNEES, head.y), head.y);
  out.z = head.z;
}
const KNEES = 0.35;

export function gapToBody(p: Vec3, quarry: Quarry): number {
  nearestOfBody(p, quarry, nearest);
  return distance(p, nearest);
}

const nearest: MutableVec = { x: 0, y: 0, z: 0 };
