/** Something that is pulled back to rest, for motion that has weight. Only for show. */
export type Spring = Readonly<{ value: number; speed: number }>;

/**
 * `rate` is how quickly it moves, in radians per second. `damping` of 1 settles without overshooting;
 * less than that wobbles.
 */
export type Springiness = Readonly<{ rate: number; damping: number }>;

export const AT_REST: Spring = { value: 0, speed: 0 };

/** Exact however long the step, so a slow frame cannot make it fly apart. */
export function stepSpring(
  { value, speed }: Spring,
  target: number,
  { rate, damping }: Springiness,
  dt: number,
): Spring {
  const gap = value - target;
  const fade = Math.exp(-damping * rate * dt);
  if (damping >= 1) {
    const drive = speed + rate * gap;
    return {
      value: target + (gap + drive * dt) * fade,
      speed: (speed - rate * drive * dt) * fade,
    };
  }
  const ringing = rate * Math.sqrt(1 - damping * damping);
  const drive = (speed + damping * rate * gap) / ringing;
  const cos = Math.cos(ringing * dt);
  const sin = Math.sin(ringing * dt);
  return {
    value: target + (gap * cos + drive * sin) * fade,
    speed: (speed * cos - (damping * rate * drive + ringing * gap) * sin) * fade,
  };
}

/** Knocks a spring so that, from rest, it would travel `distance` before turning back. */
export function kick(spring: Spring, distance: number, { rate, damping }: Springiness): Spring {
  const ringing = Math.sqrt(Math.max(0, 1 - damping * damping));
  const delay = ringing < 1e-6 ? 1 : Math.atan2(ringing, damping) / ringing;
  return { ...spring, speed: spring.speed + distance * rate * Math.exp(damping * delay) };
}

/** Moves `value` most of the way to `target` at a rate per second that does not depend on frame rate. */
export const ease = (value: number, target: number, rate: number, dt: number): number =>
  target + (value - target) * Math.exp(-rate * dt);

/** Close to `value` when small, but never beyond `limit`. */
export const softLimit = (value: number, limit: number): number => limit * Math.tanh(value / limit);

export const smoothstep = (from: number, to: number, value: number): number => {
  const t = Math.min(1, Math.max(0, (value - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
