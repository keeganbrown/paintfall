import type { HandInput } from '../player/bodyInput.ts';
import { ease, type Spring, type Springiness, stepSpring } from '../spring.ts';

/** How far the trigger is shown to be pulled: 0 is at rest and 1 is all the way. */
export type TriggerPull = Spring;

/** Per second. Quick enough that a tap is seen, and only just enough to smooth out a jittery hand. */
const SQUEEZING = 45;
/** It springs back against the finger, and settles. */
const LETTING_GO: Springiness = { rate: 26, damping: 0.8 };

/** Follows the player's own finger where the device can tell where that is. */
export function stepTriggerPull(pull: TriggerPull, hand: HandInput, dt: number): TriggerPull {
  const target = hand.pull ?? (hand.trigger ? 1 : 0);
  if (target > pull.value) return { value: ease(pull.value, target, SQUEEZING, dt), speed: 0 };
  const next = stepSpring(pull, target, LETTING_GO, dt);
  return next.value < 0 ? { value: 0, speed: 0 } : next;
}
