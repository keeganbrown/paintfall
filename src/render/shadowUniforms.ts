import { Vector4 } from 'three';
import { distanceBetween, type Vec3, vec3 } from '../core/math.ts';
import { type Drop, heightOf, shadowStrength } from '../core/world/skyfall.ts';
import { type Solid, solidBounds } from '../core/world/solids.ts';

/** Pieces that can cast a shadow at once, and the parts they can have between them. */
export const MAX_CASTERS = 10;
export const MAX_CASTER_SOLIDS = 48;

/**
 * Shadows grow sharper as the piece comes down, so that nothing sticks out from under it to vanish
 * when it lands. Metres from full shade to none.
 */
const SHARPEST_EDGE = 0.01;
const SOFTENING = 0.014;
/** Far off, where a pixel covers a lot of ground, the shader softens edges by up to this much more. */
const FAR_SOFTENING = 0.5;
/** The shadow over the player is never fainter than this, and ends up nearly solid. */
const MIN_ALARM = 0.45;
const MAX_ALARM = 0.97;

const BOX = 0;
const ROUND = 1;

const vectors = (count: number): Vector4[] => Array.from({ length: count }, () => new Vector4());

/** Tells the paint shader which patches of ground are about to be landed on. */
export class ShadowUniforms {
  readonly uniforms = {
    uCasterCount: { value: 0 },
    /** Per piece: middle (x, z), and the radius around it that its shadow stays within. */
    uCasterBounds: { value: vectors(MAX_CASTERS) },
    /** Per piece: first solid, one past the last, strength, and 1 if it is over the player. */
    uCasterLook: { value: vectors(MAX_CASTERS) },
    /** Per solid: middle (x, z), the height its underside comes to rest at, and edge softness. */
    uSolidPlace: { value: vectors(MAX_CASTER_SOLIDS) },
    /** Per solid: half width and half length (or radius twice), yaw, and whether it is round. */
    uSolidShape: { value: vectors(MAX_CASTER_SOLIDS) },
  };

  /** `threat` is the piece that will hit the player if they stay where they are. */
  update(falling: readonly Drop[], time: number, threat: Drop | null): void {
    let casters = 0;
    let solids = 0;
    for (const drop of falling) {
      const height = heightOf(drop, time);
      const strength = shadowStrength(height);
      const last = solids + drop.solids.length;
      if (strength === 0 || casters === MAX_CASTERS || last > MAX_CASTER_SOLIDS) continue;

      const softness = SHARPEST_EDGE + SOFTENING * height;
      const furthest = Math.max(...drop.solids.map((solid) => reachFrom(drop.at, solid)));
      const radius = furthest + softness + FAR_SOFTENING;
      const isThreat = drop === threat;
      const alarm = MIN_ALARM + (MAX_ALARM - MIN_ALARM) * shadowStrength(height, 1);
      this.uniforms.uCasterBounds.value[casters]?.set(drop.at.x, drop.at.z, radius, 0);
      this.uniforms.uCasterLook.value[casters]?.set(
        solids,
        last,
        isThreat ? alarm : strength,
        isThreat ? 1 : 0,
      );
      for (const solid of drop.solids) this.#describe(solids++, solid, softness);
      casters++;
    }
    this.uniforms.uCasterCount.value = casters;
  }

  #describe(index: number, solid: Solid, softness: number): void {
    const { x, z } = solid.center;
    const underside = solidBounds(solid).min.y;
    this.uniforms.uSolidPlace.value[index]?.set(x, z, underside, softness);
    const shape = this.uniforms.uSolidShape.value[index];
    if (solid.kind === 'box') shape?.set(solid.half.x, solid.half.z, solid.yaw, BOX);
    else shape?.set(solid.radius, solid.radius, 0, ROUND);
  }
}

/** Distance across the map from `p` to the furthest corner of the solid's bounds. */
function reachFrom(p: Vec3, solid: Solid): number {
  const { min, max } = solidBounds(solid);
  const far = (value: number, lo: number, hi: number): number =>
    hi - value > value - lo ? hi : lo;
  return distanceBetween(
    vec3(p.x, 0, p.z),
    vec3(far(p.x, min.x, max.x), 0, far(p.z, min.z, max.z)),
  );
}
