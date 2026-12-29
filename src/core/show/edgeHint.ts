import { clamp, conjugate, dot, length, type Quat, rotate, sub, type Vec3 } from '../math.ts';

/** Someone, and how much they can see: half the width and height of their view, one metre away. */
export type Onlooker = Readonly<{
  eyes: Vec3;
  facing: Quat;
  halfWidth: number;
  halfHeight: number;
}>;

/** Something flying, and whether it has a clear way to them. */
type Flying = Readonly<{ at: Vec3; velocity: Vec3; isComing: boolean }>;

/** Where round the edge of the view to point, anticlockwise from the right, and from 0 to 1 how badly. */
export type Hint = Readonly<{ angle: number; urgency: number }>;

/** Seconds away from which something is worth knowing about. */
const SOON = 1.7;

/** Whatever will reach someone soonest, of all that they cannot see. */
export function findUnseen(
  flying: readonly Flying[],
  { eyes, facing, halfWidth, halfHeight }: Onlooker,
): Hint | null {
  let soonest = SOON;
  let hint: Hint | null = null;
  for (const { at, velocity, isComing } of flying) {
    if (!isComing) continue;
    const offset = sub(at, eyes);
    const far = Math.max(length(offset), 1e-6);
    const closing = -dot(offset, velocity) / far;
    if (closing <= 0 || far / closing >= soonest) continue;
    const { x, y, z } = rotate(conjugate(facing), offset);
    const isInView = z < 0 && Math.abs(x) < -z * halfWidth && Math.abs(y) < -z * halfHeight;
    if (isInView) continue;
    soonest = far / closing;
    hint = {
      angle: Math.atan2(y / halfHeight, x / halfWidth),
      urgency: clamp(1 - soonest / SOON, 0, 1),
    };
  }
  return hint;
}
