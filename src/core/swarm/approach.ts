import type { Vec3 } from '../math.ts';
import type { MutableVec } from './mutableVec.ts';

/** Where one is to come in from: a compass heading, and how many metres off it can be seen from there. */
export type Approach = Readonly<{ side: number; reach: number }>;

/** Metres up, for each metre off, that they are seen coming from. */
const RISE = 0.17;
/** Radians to either side of straight ahead within which they are sure to be seen. */
const EASILY_SEEN = 0.6;

/** Where one that comes in from `side` is seen to come from: `reach` metres off, and a little above. */
export function swoopFrom(head: Vec3, side: number, reach: number, out: MutableVec): MutableVec {
  out.x = head.x - reach * Math.sin(side);
  out.y = head.y + reach * RISE;
  out.z = head.z - reach * Math.cos(side);
  return out;
}

/** Moves a heading round by up to `most`, toward where someone facing along `facing` would see it. */
export function keptInView(heading: number, facing: number, most: number): number {
  const off = heading - facing - 2 * Math.PI * Math.round((heading - facing) / (2 * Math.PI));
  const beyond = Math.abs(off) - EASILY_SEEN;
  return beyond <= 0 ? heading : heading - Math.sign(off) * Math.min(beyond, most);
}
