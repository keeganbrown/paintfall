import { clamp, type Vec3 } from '../math.ts';

/**
 * A place or a movement that is written to in place. It is for what is worked out dozens of times in
 * every step, where new vectors would keep the garbage collector busy. Everywhere else, use those in
 * `math.ts`, which never change.
 */
export type MutableVec = { x: number; y: number; z: number };

export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
export const length = ({ x, y, z }: Vec3): number => Math.hypot(x, y, z);

export function copy(from: Vec3, to: MutableVec): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}

export function scaleTo(v: MutableVec, size: number): void {
  const by = size / Math.max(length(v), 1e-6);
  v.x *= by;
  v.y *= by;
  v.z *= by;
}
export const normalize = (v: MutableVec): void => scaleTo(v, 1);

/** Turns `v` toward a unit vector by at most `angle`, keeping its length. */
export function turnToward(v: MutableVec, toward: Vec3, angle: number): void {
  const size = Math.max(length(v), 1e-6);
  const [x, y, z] = [v.x / size, v.y / size, v.z / size];
  const cos = clamp(x * toward.x + y * toward.y + z * toward.z, -1, 1);
  const between = Math.acos(cos);
  if (between <= angle) {
    v.x = toward.x * size;
    v.y = toward.y * size;
    v.z = toward.z * size;
    return;
  }
  // The part of the way there that is square to where it is going now.
  side.x = toward.x - x * cos;
  side.y = toward.y - y * cos;
  side.z = toward.z - z * cos;
  if (length(side) < 1e-6) {
    // Dead behind, so any way round will do.
    side.x = -z;
    side.y = 0.3;
    side.z = x;
  }
  normalize(side);
  const [c, s] = [Math.cos(angle), Math.sin(angle)];
  v.x = (x * c + side.x * s) * size;
  v.y = (y * c + side.y * s) * size;
  v.z = (z * c + side.z * s) * size;
}

const side: MutableVec = { x: 0, y: 0, z: 0 };
