import { AT_REST, kick, type Spring, type Springiness, stepSpring } from '../spring.ts';

/** The ground shaking as something heavy lands nearby. For flat screens only. */
export type Tremor = Readonly<{ lift: Spring; lean: Spring }>;

export const CALM: Tremor = { lift: AT_REST, lean: AT_REST };

const LIFT: Springiness = { rate: 46, damping: 0.16 };
const LEAN: Springiness = { rate: 33, damping: 0.18 };
/** Metres and radians, at the strongest. */
const MAX_LIFT = 0.022;
const MAX_LEAN = 0.0065;

/** `strength` is from 0 to 1. `side` is -1 or 1: which way it leans first. */
export const shake = ({ lift, lean }: Tremor, strength: number, side: number): Tremor => ({
  lift: kick({ ...lift, speed: 0 }, -MAX_LIFT * strength, LIFT),
  lean: kick({ ...lean, speed: 0 }, side * MAX_LEAN * strength, LEAN),
});

export const stepTremor = ({ lift, lean }: Tremor, dt: number): Tremor => ({
  lift: stepSpring(lift, 0, LIFT, dt),
  lean: stepSpring(lean, 0, LEAN, dt),
});
