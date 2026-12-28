import { Color, ShaderMaterial } from 'three';
import { INK } from './palette.ts';

/** Lit up when the player is standing in the shadow of something about to land on them. */
const DANGER = new Color(0xd01808);

/** Metres between one groove and the next, where `trim` goes up by one. */
export const GROOVE_SPACING = 0.008;

/**
 * GLSL that squeezes a vertex up against the near plane if `uInFront` is 1, keeping its order among
 * others treated the same, so that nothing the player walks into can cover it.
 */
export const DRAW_IN_FRONT =
  'gl_Position.z = mix(gl_Position.z, gl_Position.z * 0.3 - gl_Position.w * 0.7, uInFront);';

/**
 * GLSL for an imagined studio around the player, as black things in a plain white room have nothing
 * to show their shape by. It depends only on height, so it looks the same whichever way they face:
 * a broad soft light overhead, a thin bright line at the horizon, and a little light off the floor.
 */
export const STUDIO = /* glsl */ `
/** What is seen reflected from this height, from -1 to 1. "blur" is 0 for a mirror. */
float studio(float height, float blur) {
  float overhead = smoothstep(0.52 - 0.5 * blur, 0.62 + 0.5 * blur, height);
  overhead *= 0.62 + 0.38 * smoothstep(0.5, 1.0, height);
  float line = exp(-pow((height - 0.16) / (0.055 + 0.4 * blur), 2.0)) * mix(0.34, 0.1, blur);
  float floorLight = 0.16 * smoothstep(-0.1, -0.95, height);
  return overhead + line + floorLight;
}
`;

const vertexShader = /* glsl */ `
#include <skinning_pars_vertex>

/** How far from the fingertip or muzzle: 0 at the very tip, 1 where dipping could last reach. */
attribute float dip;
/**
 * Where grooves are (there is one at every whole number), gloss from cloth to lacquer, how much light
 * gets there, and how much paler than ink it is.
 */
attribute vec4 trim;
uniform float uInFront;

varying float vDip;
varying vec4 vTrim;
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
  vTrim = trim;
  vPlace = position;
  vNormalWorld = mat3(modelMatrix) * objectNormal;
  vToEye = cameraPosition - world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  ${DRAW_IN_FRONT}
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uInk;
uniform vec3 uPaint;
uniform vec3 uDangerColor;
uniform float uDipped;
uniform float uDipLength;
uniform float uDanger;

varying float vDip;
varying vec4 vTrim;
varying vec3 vPlace;
varying vec3 vNormalWorld;
varying vec3 vToEye;

const float GROOVE_SPACING = ${GROOVE_SPACING};
/** Half the width of a groove, and of the thick lip where paint ends. Metres. */
const float GROOVE = 0.00062;
const float LIP = 0.0027;

${STUDIO}

float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = p - i;
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(
    mix(mix(hash(i + e.xxx), hash(i + e.yxx), f.x), mix(hash(i + e.xyx), hash(i + e.yyx), f.x), f.y),
    mix(mix(hash(i + e.xxy), hash(i + e.yxy), f.x), mix(hash(i + e.xyy), hash(i + e.yyy), f.x), f.y),
    f.z
  );
}

/** Leans a normal as if the surface rose by "rise" for every metre that "field" goes up. */
vec3 leaned(vec3 normal, vec3 stepX, vec3 stepY, float field, float rise) {
  vec3 acrossX = cross(stepY, normal);
  vec3 acrossY = cross(normal, stepX);
  float area = dot(stepX, acrossX);
  vec3 slope = sign(area) * (dFdx(field) * acrossX + dFdy(field) * acrossY);
  return normalize(abs(area) * normal - rise * slope);
}

void main() {
  vec3 normal = normalize(vNormalWorld);
  vec3 toEye = normalize(vToEye);
  vec3 stepX = dFdx(-vToEye);
  vec3 stepY = dFdy(-vToEye);
  float pixel = max(length(stepX), length(stepY));
  float gloss = vTrim.y;
  float shade = vTrim.z;

  // Grooves too fine to see are left out, as they would only flicker.
  float fromGroove = (vTrim.x - floor(vTrim.x + 0.5)) * GROOVE_SPACING;
  float isSeen = 1.0 - smoothstep(0.7, 2.0, pixel / GROOVE);
  float inGroove = exp(-pow(fromGroove / GROOVE, 2.0)) * isSeen;
  float steep = 0.75 * inGroove * fromGroove / GROOVE;
  vec3 surface = leaned(normal, stepX, stepY, vTrim.x * GROOVE_SPACING, steep);

  float blur = pow(1.0 - gloss, 1.5);
  // Where cloth folds, it can seem to face away from the eye that sees it.
  float facing = min(abs(dot(surface, toEye)), 1.0);
  float grazing = pow(1.0 - facing, 5.0);
  float mirrored = mix(0.05, 0.2, gloss) * vTrim.w + mix(0.16, 0.55, gloss) * grazing;
  float sky = 0.5 + 0.5 * surface.y;
  // Soft light from above, and some back up off a white floor.
  float light = mix(0.42, 2.1, sky * sky) + 0.4 * (1.0 - sky) * (1.0 - sky);
  // And what the player's own side of the room gives back, without which upright things look flat.
  light *= mix(0.55, 1.5, facing);
  // The nap of cloth catches light at its edges.
  float nap = 0.075 * (1.0 - gloss) * pow(1.0 - facing, 3.0) * (0.35 + 0.65 * sky);
  float open = shade * (1.0 - 0.72 * inGroove);
  vec3 ink = (uInk * vTrim.w * light + nap) * open;
  float alarm = (0.3 + 0.7 * sky) * (0.35 + 0.65 * shade) * (1.0 - 0.5 * inGroove);
  ink = mix(ink, uDangerColor * alarm, uDanger * 0.85);
  ink += vec3(0.96, 0.98, 1.0) * mirrored * studio(reflect(-toEye, surface).y, blur) * open;

  // Paint creeps up unevenly, with a run here and there, and stands thickest at its edge. Whether to
  // look for any must not differ between neighbouring pixels, as slopes are found by comparing them.
  if (uDipped > 0.001) {
    vec3 at = vPlace * 120.0;
    float uneven = noise(at) - 0.5 + 0.22 * (noise(at * 2.1 + 7.0) - 0.5);
    // Less so as it goes, or specks of it would be left behind on the tips.
    uneven *= min(0.0125, 0.4 * uDipLength) * smoothstep(0.0, 0.2, uDipped);
    float under = (uDipped - vDip) * uDipLength + uneven;
    float wet = smoothstep(-0.5 * pixel, 0.5 * pixel, under);
    float up = clamp(under / LIP, 0.0, 1.0);
    // Rises steeply from the edge to the top of a bead, then thins to a coat.
    float rise = 1.3 * (1.0 - smoothstep(0.0, 0.42, up));
    rise -= 0.55 * smoothstep(0.32, 0.6, up) * (1.0 - smoothstep(0.7, 1.0, up));
    rise *= 1.0 - smoothstep(0.35, 1.2, pixel / LIP);
    vec3 film = leaned(normal, stepX, stepY, under, rise);
    float day = clamp(0.45 + 0.55 * film.y, 0.0, 1.0) * mix(0.6, 1.0, shade);
    vec3 paint = uPaint * mix(0.42 * sqrt(uPaint) + 0.08, vec3(1.0), day);
    float bounced = reflect(-toEye, film).y;
    float gleam = 0.62 * smoothstep(0.86, 0.95, bounced) + 0.1 * smoothstep(0.3, 0.9, bounced);
    gleam += 0.3 * pow(1.0 - clamp(dot(film, toEye), 0.0, 1.0), 5.0) * smoothstep(0.0, 0.5, bounced);
    ink = mix(ink, mix(paint, vec3(1.0), clamp(gleam, 0.0, 1.0)), wet);
  }

  gl_FragColor = vec4(ink, 1.0);
  #include <colorspace_fragment>
}
`;

export type InkOptions = Readonly<{
  color?: Color;
  /** Metres from where `dip` is 0 to where it is 1. */
  dipLength?: number;
}>;

/** Near-black cloth, metal or lacquer, lit by the white void, that can be dipped in paint. */
export class InkMaterial extends ShaderMaterial {
  readonly #uniforms;

  constructor({ color = INK, dipLength = 1 }: InkOptions = {}) {
    const uniforms = {
      uInk: { value: color },
      uPaint: { value: new Color() },
      uDangerColor: { value: DANGER },
      uDipped: { value: 0 },
      uDipLength: { value: dipLength },
      uDanger: { value: 0 },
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
