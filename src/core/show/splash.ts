import {
  add,
  addScaled,
  cross,
  FORWARD,
  normalize,
  type Quat,
  rotate,
  scale,
  UP,
  type Vec3,
} from '../math.ts';
import type { Rng } from '../rng.ts';
import type { Particle } from './particles.ts';

const SPLASH_DROPLETS = 9;
/** Metres clear of the surface, so that droplets do not start half buried in it. */
const SPLASH_LIFT = 0.04;
const MUZZLE_DROPLETS = 2;

/** Droplets thrown off a surface by paint landing on it. */
export function splash(
  {
    position,
    normal,
    radius,
    hue,
  }: Readonly<{
    position: Vec3;
    normal: Vec3;
    radius: number;
    hue: number;
  }>,
  rng: Rng,
): Particle[] {
  const across = normalize(cross(normal, Math.abs(normal.y) < 0.9 ? UP : FORWARD));
  const around = cross(normal, across);
  return Array.from({ length: SPLASH_DROPLETS }, (_, i) => {
    // Evenly round the splat, but not neatly, so that they make a crown rather than a clump.
    const angle = ((i + rng.range(0, 0.9)) / SPLASH_DROPLETS) * 2 * Math.PI;
    const outward = add(scale(across, Math.cos(angle)), scale(around, Math.sin(angle)));
    const thrown = add(scale(normal, rng.range(1.4, 3.4)), scale(outward, rng.range(0.6, 2)));
    return {
      position: addScaled(
        addScaled(position, normal, SPLASH_LIFT),
        outward,
        radius * rng.range(0.1, 0.4),
      ),
      velocity: thrown,
      // Mostly specks, and one or two fat drops.
      size: radius * (0.02 + 0.055 * rng.next() ** 3),
      life: rng.range(0.28, 0.5),
      hue,
    };
  });
}

/** The drop or two that escape as the gun fires. `carried` is how fast the shooter is moving. */
export const muzzleDroplets = (
  muzzle: Readonly<{ position: Vec3; aim: Quat }>,
  carried: Vec3,
  hue: number,
  rng: Rng,
): Particle[] =>
  Array.from({ length: MUZZLE_DROPLETS }, () => {
    const direction = { x: rng.range(-0.3, 0.3), y: rng.range(0, 0.4), z: -1 };
    return {
      position: muzzle.position,
      velocity: addScaled(carried, rotate(muzzle.aim, direction), rng.range(1.6, 3)),
      size: rng.range(0.005, 0.009),
      life: rng.range(0.2, 0.34),
      hue,
    };
  });
