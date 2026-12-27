import { Vector3, Vector4 } from 'three';
import { distanceBetween, type Vec3 } from '../core/math.ts';
import { towardLight } from '../core/world/light.ts';
import { type Drop, heightOf, shadowStrength } from '../core/world/skyfall.ts';
import { type Solid, solidBounds } from '../core/world/solids.ts';

/** Pieces that can cast a shadow at once, and the parts they can have between them. */
export const MAX_CASTERS = 6;
export const MAX_CASTER_SOLIDS = 32;

/** Shadows are sharper the closer the piece is to what it falls on. Metres. */
const SHARPEST_EDGE = 0.15;
const SOFTENING = 0.05;

const KIND: Record<Solid['kind'], number> = { box: 0, cylinder: 1, sphere: 2 };

const vectors = <T>(count: number, create: () => T): T[] => Array.from({ length: count }, create);

/** Tells the paint shader about the pieces near the ground. Each pixel then looks for them. */
export class ShadowUniforms {
  readonly uniforms = {
    uCasterCount: { value: 0 },
    /** Centre and radius of a sphere around each piece. */
    uCasterBounds: { value: vectors(MAX_CASTERS, () => new Vector4()) },
    /** Direction toward the light, and the strength of the shadow. */
    uCasterLight: { value: vectors(MAX_CASTERS, () => new Vector4()) },
    /** First solid, one past the last, and the softness of the edges. */
    uCasterRange: { value: vectors(MAX_CASTERS, () => new Vector3()) },
    /** Centre and kind of each solid. */
    uSolidCenter: { value: vectors(MAX_CASTER_SOLIDS, () => new Vector4()) },
    /** Box: half extents and yaw. Cylinder: radius and half height. Sphere: radius. */
    uSolidShape: { value: vectors(MAX_CASTER_SOLIDS, () => new Vector4()) },
  };

  update(falling: readonly Drop[], time: number, exit: Vec3): void {
    let casters = 0;
    let solids = 0;
    // The first to fall are the nearest to landing, so they are the ones to keep if there are many.
    for (const drop of falling) {
      const height = heightOf(drop, time);
      const strength = shadowStrength(height);
      const last = solids + drop.solids.length;
      if (strength === 0 || casters === MAX_CASTERS || last > MAX_CASTER_SOLIDS) continue;

      const { x, y, z } = drop.at;
      const radius = Math.max(...drop.solids.map((solid) => reachFrom(drop.at, solid)));
      const light = towardLight(drop.at, exit);
      this.uniforms.uCasterBounds.value[casters]?.set(x, y + height, z, radius);
      this.uniforms.uCasterLight.value[casters]?.set(light.x, light.y, light.z, strength);
      const softness = SHARPEST_EDGE + SOFTENING * height;
      this.uniforms.uCasterRange.value[casters]?.set(solids, last, softness);
      for (const solid of drop.solids) this.#describe(solids++, solid, height);
      casters++;
    }
    this.uniforms.uCasterCount.value = casters;
  }

  #describe(index: number, solid: Solid, height: number): void {
    const { x, y, z } = solid.center;
    this.uniforms.uSolidCenter.value[index]?.set(x, y + height, z, KIND[solid.kind]);
    const shape = this.uniforms.uSolidShape.value[index];
    if (solid.kind === 'box') shape?.set(solid.half.x, solid.half.y, solid.half.z, solid.yaw);
    else if (solid.kind === 'cylinder') shape?.set(solid.radius, solid.halfHeight, 0, 0);
    else shape?.set(solid.radius, 0, 0, 0);
  }
}

/** Distance from `p` to the furthest corner of the solid's bounds. */
function reachFrom(p: Vec3, solid: Solid): number {
  const { min, max } = solidBounds(solid);
  const far = (value: number, lo: number, hi: number): number =>
    hi - value > value - lo ? hi : lo;
  return distanceBetween(p, {
    x: far(p.x, min.x, max.x),
    y: far(p.y, min.y, max.y),
    z: far(p.z, min.z, max.z),
  });
}
