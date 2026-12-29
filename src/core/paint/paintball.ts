import { addScaled, length, normalize, scale, type Vec3, vec3 } from '../math.ts';
import { GRAVITY } from '../player/tuning.ts';
import { raycast, type Surface } from '../terrain/surface.ts';

export type Paintball = Readonly<{
  position: Vec3;
  velocity: Vec3;
  hue: number;
  /** Radius of the splat it will leave. */
  splatRadius: number;
}>;

export const MUZZLE_SPEED = 26;

export type Flight =
  Readonly<{ hit: false; ball: Paintball }> | Readonly<{ hit: true; position: Vec3; normal: Vec3 }>;

/** Advances a paintball, sweeping its path so that it cannot pass through thin walls. */
export function flyPaintball(ball: Paintball, surface: Surface, dt: number): Flight {
  const velocity = addScaled(ball.velocity, vec3(0, -GRAVITY, 0), dt);
  const speed = length(velocity);
  const direction = normalize(velocity);
  const travelled = raycast(surface, ball.position, direction, speed * dt);
  if (travelled !== null) {
    const position = addScaled(ball.position, direction, travelled);
    return { hit: true, position, normal: surface.normal(position) };
  }
  return {
    hit: false,
    ball: { ...ball, velocity, position: addScaled(ball.position, scale(velocity, dt), 1) },
  };
}
