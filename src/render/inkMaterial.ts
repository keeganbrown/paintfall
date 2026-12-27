import { Color, ShaderMaterial } from 'three';
import { INK } from './palette.ts';
import { NEVER_DIPPED } from './tube.ts';

/** Lit up when the player is standing in the shadow of something about to land on them. */
const DANGER = new Color(0xd01808);

/**
 * GLSL that squeezes a vertex up against the near plane if `uInFront` is 1, keeping its order among
 * others treated the same, so that nothing the player walks into can cover it.
 */
export const DRAW_IN_FRONT =
  'gl_Position.z = mix(gl_Position.z, gl_Position.z * 0.3 - gl_Position.w * 0.7, uInFront);';

const vertexShader = /* glsl */ `
#include <skinning_pars_vertex>

/** How far from the fingertip or muzzle: 0 at the very tip, 1 where dipping could last reach. */
attribute float dip;
uniform float uInFront;

varying float vDip;
varying vec3 vPlace;
varying vec3 vNormalWorld;
varying vec3 vToEye;

void main() {
  vec3 objectNormal = normal;
  vec3 transformed = position;
  #include <skinbase_vertex>
  #include <skinnormal_vertex>
  #include <skinning_vertex>

  vec4 world = modelMatrix * vec4(transformed, 1.0);
  vDip = dip;
  vPlace = position;
  vNormalWorld = mat3(modelMatrix) * objectNormal;
  vToEye = cameraPosition - world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  ${DRAW_IN_FRONT}
}
`;

const fragmentShader = /* glsl */ `
const float NEVER_DIPPED = ${NEVER_DIPPED.toFixed(1)};
uniform vec3 uInk;
uniform vec3 uPaint;
uniform vec3 uDangerColor;
uniform float uDipped;
uniform float uDanger;
uniform float uGloss;

varying float vDip;
varying vec3 vPlace;
varying vec3 vNormalWorld;
varying vec3 vToEye;

void main() {
  vec3 normal = normalize(vNormalWorld);
  vec3 toEye = normalize(vToEye);
  // The only light there is comes from an all-white world, most of it from above.
  float sky = 0.5 + 0.5 * normal.y;
  float edge = pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 3.0);
  float glint = smoothstep(0.72, 0.98, reflect(-toEye, normal).y);

  vec3 ink = uInk * mix(0.55, 1.7, sky * sky);
  ink += vec3(0.93, 0.95, 1.0) * mix(0.075, 0.2, uGloss) * edge * mix(0.25, 1.0, sky);
  ink += mix(0.012, 0.16, uGloss) * glint;
  // Past where paint could reach is where light cannot.
  ink *= 1.0 - 0.85 * clamp(vDip - NEVER_DIPPED, 0.0, 1.0);
  ink = mix(ink, uDangerColor * (0.35 + 0.65 * sky), uDanger * 0.85);

  vec3 paint = uPaint * mix(0.62, 1.05, sky) + 0.45 * smoothstep(0.86, 0.97, reflect(-toEye, normal).y);

  // Paint creeps up a little unevenly, as it does on anything dipped in it.
  float waterline = uDipped + 0.035 * sin(vPlace.x * 900.0) + 0.025 * sin(vPlace.y * 700.0);
  float soft = fwidth(vDip) + 1e-4;
  float wet = smoothstep(-soft, soft, waterline - vDip) * step(0.001, uDipped);

  gl_FragColor = vec4(mix(ink, paint, wet), 1.0);
  #include <colorspace_fragment>
}
`;

export type InkOptions = Readonly<{
  color?: Color;
  /** 0 is cloth, 1 is lacquer. */
  gloss: number;
}>;

/** Near-black cloth or lacquer, lit by the white void, that can be dipped in paint. */
export class InkMaterial extends ShaderMaterial {
  readonly #uniforms;

  constructor({ color = INK, gloss }: InkOptions) {
    const uniforms = {
      uInk: { value: color },
      uPaint: { value: new Color() },
      uDangerColor: { value: DANGER },
      uDipped: { value: 0 },
      uDanger: { value: 0 },
      uGloss: { value: gloss },
      uInFront: { value: 0 },
    };
    super({ vertexShader, fragmentShader, uniforms });
    this.#uniforms = uniforms;
  }

  get paint(): Color {
    return this.#uniforms.uPaint.value;
  }

  /** How far up from the tip it is covered in paint, from 0 to 1. */
  set dipped(share: number) {
    this.#uniforms.uDipped.value = share;
  }

  /** Reddens from 0 to 1 as something comes down on the player. */
  set danger(amount: number) {
    this.#uniforms.uDanger.value = amount;
  }

  /** Whether to draw it over the world whatever the distance. Never in VR, where eyes would object. */
  set isInFront(on: boolean) {
    this.#uniforms.uInFront.value = on ? 1 : 0;
  }
}
