import { smoothstep, type Vec3 } from '../math.ts';
import type { MutableVec } from '../swarm/mutableVec.ts';

/** Metres to each side, and radians a second. */
const WIDTH = 0.5;
const RATE = 7.5;
/** It straightens out over these distances from the player, so that near by it is seen where it is. */
const STRAIGHT_BY = 5;
const WEAVES_FROM = 16;

type Weaving = Readonly<{ number: number; at: Vec3; velocity: Vec3 }>;

/**
 * Where something flying at the player is drawn: circling a little about its path while it is far off, so
 * that it can be told from a speck even when it is coming straight at them.
 */
export function weave(
  { number, at, velocity }: Weaving,
  redness: number,
  head: Vec3,
  time: number,
  out: MutableVec,
): void {
  const gap = Math.hypot(at.x - head.x, at.y - head.y, at.z - head.z);
  const width = WIDTH * redness * smoothstep(STRAIGHT_BY, WEAVES_FROM, gap);
  const speed = Math.max(Math.hypot(velocity.x, velocity.y, velocity.z), 1e-6);
  const [x, y, z] = [velocity.x / speed, velocity.y / speed, velocity.z / speed];
  // Two directions square to the way it is going: one level, and the other above it.
  const level = Math.max(Math.hypot(x, z), 1e-6);
  const angle = RATE * time + 2.4 * number;
  const [across, over] = [width * Math.cos(angle), width * Math.sin(angle)];
  out.x = at.x + (across * z) / level - (over * x * y) / level;
  out.y = at.y + over * level;
  out.z = at.z - (across * x) / level - (over * z * y) / level;
}
