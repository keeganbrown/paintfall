import { normalize, UP, type Vec3, vec3 } from '../math.ts';

/**
 * How steeply the light comes down: metres of height per horizontal metre. The exit is really much
 * lower in the sky than this, but shadows that long would land nowhere near what casts them.
 */
export const LIGHT_SLOPE = 1.7;

/** Unit direction toward the light, which shines from the exit. The paint shader does the same. */
export function towardLight(from: Vec3, exit: Vec3): Vec3 {
  const heading = normalize(vec3(exit.x - from.x, 0, exit.z - from.z));
  return normalize(vec3(heading.x, LIGHT_SLOPE, heading.z), UP);
}
