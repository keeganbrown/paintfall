import { Vector4 } from 'three';
import { type Drop, heightOf, shadowStrength } from '../../core/sky/skyfall.ts';
import { type Footprint, footprintsOf, reachOf } from '../../core/terrain/footprint.ts';

/** Pieces that can cast a shadow at once, and the parts they can have between them. */
export const MAX_CASTERS = 10;
export const MAX_CASTER_SOLIDS = 64;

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

/**
 * What a patch is. Any less than these, and it is part of a ring, and the number is the cosine of half the
 * angle that it goes around by. Angles are sent as sines and cosines, as pixels are slow to work them out.
 */
export const BOX = 2;
export const ROUND = 3;

const vectors = (count: number): Vector4[] => Array.from({ length: count }, () => new Vector4());

/** Tells the paint shader which patches of ground are about to be landed on. */
export class ShadowUniforms {
  readonly uniforms = {
    uCasterCount: { value: 0 },
    /** Per piece: middle (x, z), the radius around it that its shadow stays within, and edge softness. */
    uCasterBounds: { value: vectors(MAX_CASTERS) },
    /** Per piece: first solid, one past the last, strength, and 1 if it is over the player. */
    uCasterLook: { value: vectors(MAX_CASTERS) },
    /** Per solid: middle (x, z), the height its underside comes to rest at, and what it is. */
    uSolidPlace: { value: vectors(MAX_CASTER_SOLIDS) },
    /** Per solid: half width and half length (or outer and inner radius), and cosine and sine of yaw. */
    uSolidShape: { value: vectors(MAX_CASTER_SOLIDS) },
  };

  /** `threat` is the piece that will hit the player if they stay where they are. */
  update(falling: readonly Drop[], time: number, threat: Drop | null): void {
    let casters = 0;
    let solids = 0;
    // The piece that matters most goes first, so that it is never the one there is no room for.
    const inOrder = threat ? [threat, ...falling.filter((drop) => drop !== threat)] : falling;
    for (const drop of inOrder) {
      const height = heightOf(drop, time);
      const strength = shadowStrength(height);
      const footprints = footprintsOf(drop.solids);
      const last = solids + footprints.length;
      if (strength === 0 || casters === MAX_CASTERS || last > MAX_CASTER_SOLIDS) continue;

      const softness = SHARPEST_EDGE + SOFTENING * height;
      const furthest = Math.max(...footprints.map((part) => extentFrom(drop.at, part)));
      const radius = furthest + softness + FAR_SOFTENING;
      const isThreat = drop === threat;
      const alarm = MIN_ALARM + (MAX_ALARM - MIN_ALARM) * shadowStrength(height, 1);
      this.uniforms.uCasterBounds.value[casters]?.set(drop.at.x, drop.at.z, radius, softness);
      this.uniforms.uCasterLook.value[casters]?.set(
        solids,
        last,
        isThreat ? alarm : strength,
        isThreat ? 1 : 0,
      );
      for (const part of footprints) this.#describe(solids++, part);
      casters++;
    }
    this.uniforms.uCasterCount.value = casters;
  }

  #describe(index: number, footprint: Footprint): void {
    const { x, z, bottom, yaw } = footprint;
    const place = this.uniforms.uSolidPlace.value[index];
    const shape = this.uniforms.uSolidShape.value[index];
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    switch (footprint.kind) {
      case 'rect':
        place?.set(x, z, bottom, BOX);
        shape?.set(footprint.halfX, footprint.halfZ, cos, sin);
        break;
      case 'disc':
        place?.set(x, z, bottom, ROUND);
        shape?.set(footprint.radius, footprint.radius, cos, sin);
        break;
      case 'sector':
        place?.set(x, z, bottom, Math.cos(footprint.halfAngle));
        shape?.set(footprint.outer, footprint.inner, cos, sin);
    }
  }
}

/** Distance across the map within which all of a footprint lies. */
const extentFrom = ({ x, z }: { x: number; z: number }, footprint: Footprint): number =>
  Math.hypot(footprint.x - x, footprint.z - z) + reachOf(footprint);
