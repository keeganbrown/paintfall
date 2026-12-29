import { clamp, type Vec3 } from '../math.ts';
import { AT_REST, ease, type Spring, type Springiness, stepSpring } from '../spring.ts';

/**
 * Paint in the gun's glass hopper. It never really runs out: each shot takes a little, and it wells
 * up again when the trigger is let go. It leans as the gun is moved, and slops back.
 */
export type Hopper = Readonly<{
  /** How full, from 0 to 1. */
  level: number;
  /** Slope of the surface: metres risen per metre along x and z. */
  leanX: Spring;
  leanZ: Spring;
  sinceShot: number;
}>;

export const FULL_HOPPER: Hopper = { level: 0.8, leanX: AT_REST, leanZ: AT_REST, sinceShot: 9 };

const SLOSH: Springiness = { rate: 13, damping: 0.22 };
const LOWEST = 0.3;
const SHOT = 0.035;
const REFILL_DELAY = 0.35;
const REFILL_RATE = 2.2;
/** Lean per metre per second that the gun changes speed by. */
const LEAN_PER_JOLT = 0.9;
const MAX_JOLT = 1.2;
const MAX_LEAN = 0.75;

export const drawShot = (hopper: Hopper): Hopper => ({
  ...hopper,
  level: Math.max(LOWEST, hopper.level - SHOT),
  sinceShot: 0,
});

/** `jolt` is how much the gun's velocity has just changed. Paint piles up behind. */
export function stepHopper(hopper: Hopper, jolt: Vec3, dt: number): Hopper {
  const lean = (spring: Spring, change: number): Spring => {
    const knock = clamp(change, -MAX_JOLT, MAX_JOLT) * LEAN_PER_JOLT * SLOSH.rate;
    const next = stepSpring({ ...spring, speed: spring.speed - knock }, 0, SLOSH, dt);
    return { ...next, value: clamp(next.value, -MAX_LEAN, MAX_LEAN) };
  };
  const sinceShot = hopper.sinceShot + dt;
  const isRefilling = sinceShot > REFILL_DELAY;
  return {
    level: isRefilling ? ease(hopper.level, FULL_HOPPER.level, REFILL_RATE, dt) : hopper.level,
    leanX: lean(hopper.leanX, jolt.x),
    leanZ: lean(hopper.leanZ, jolt.z),
    sinceShot,
  };
}
