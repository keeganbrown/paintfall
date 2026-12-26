import {
  cross,
  dot,
  FORWARD,
  horizontal,
  normalize,
  rotateY,
  scale,
  sub,
  UP,
  type Vec3,
  yawOf,
} from '../math.ts';
import type { BodyInput } from './bodyInput.ts';

/** Hands must be spread at least this far apart, as a fraction of eye height (about 1 m standing). */
const MIN_SPAN_PER_EYE_HEIGHT = 0.62;
/** Each hand must be out to its own side, not both off to one side. */
const MIN_SIDE_REACH = 0.3;
/** Hands count as "out" from this far below eye level to this far above it. */
const MAX_BELOW_EYES = 0.75;
const MAX_ABOVE_EYES = 0.4;
/** How strongly tilting the arms steers: radians of heading per radian of arm tilt. */
const BANK_GAIN = 1.4;

/**
 * If the arms are held out like wings, returns the horizontal direction to glide in (tracking
 * space). The glide goes square to the arms, and dipping one hand steers toward it.
 */
export function glideDirection(input: BodyInput): Vec3 | null {
  const { head, hands } = input;
  const left = sub(hands.left.position, head.position);
  const right = sub(hands.right.position, head.position);
  const facing = rotateY(FORWARD, yawOf(head.orientation));
  const facingRight = cross(facing, UP);

  const wingspan = horizontal(sub(right, left));
  const span = Math.hypot(wingspan.x, wingspan.z);
  const atWingHeight = (hand: Vec3): boolean => hand.y > -MAX_BELOW_EYES && hand.y < MAX_ABOVE_EYES;

  const armsOut =
    span > head.position.y * MIN_SPAN_PER_EYE_HEIGHT &&
    dot(right, facingRight) > MIN_SIDE_REACH &&
    dot(left, facingRight) < -MIN_SIDE_REACH &&
    atWingHeight(left) &&
    atWingHeight(right);
  if (!armsOut) return null;

  const squareToArms = cross(UP, normalize(scale(wingspan, 1 / span)));
  const bank = Math.atan2(right.y - left.y, span);
  return rotateY(squareToArms, bank * BANK_GAIN);
}
