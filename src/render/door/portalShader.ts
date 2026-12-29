import { NOISE_PERIOD } from '../noiseTexture.ts';

export const portalVertexShader = /* glsl */ `
out vec3 vPlace;
out vec3 vEye;

void main() {
  vPlace = position;
  vEye = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

/**
 * What is through the door: a passage of still ink, with the white of the next level at the far end,
 * its reflection on the floor, and smoke hanging in between. None of it is there. It is only the sum
 * of what each line of sight would meet, done for each eye, so in a headset it has real depth. It
 * looks the same from both sides.
 */
export const portalFragmentShader = /* glsl */ `
precision highp float;

in vec3 vPlace;
in vec3 vEye;
out vec4 fragColor;

uniform vec3 uInk;
/** See DoorShape: half the width, the spring, and the height of the crown. */
uniform vec3 uOpening;
/** How far left the right-hand arc's centre is, its height, and its radius. */
uniform vec3 uArc;
uniform float uTime;
/** How tall the far doorway looks from here, next to this one. */
uniform float uShare;
/** From 0 to 1: whether the far end keeps its place in the world, or its place in the door. */
uniform float uDepth;
/** From 0 to 1: how much of what is fine enough to shimmer is drawn. */
uniform float uDetail;
/** From 0 to 1 as the player comes close. */
uniform float uNearness;
uniform sampler2D uNoise;

const float NOISE_PERIOD = ${NOISE_PERIOD.toFixed(1)};
const float REFLECTION = 0.5;
/** What the white closes in on from afar: low in the door, so that it stands near the threshold. */
const vec2 STANDS = vec2(0.0, 0.75);
const vec3 SHEEN = vec3(0.03, 0.028, 0.045);
/** Metres into the passage by which its sides are lost in the dark. */
const float DARK_BY = 0.8;

/** How far outside the opening a point is; negative inside it. */
float outside(vec2 p) {
  p.x = abs(p.x);
  float side = p.x - uOpening.x;
  float head = length(p - vec2(-uArc.x, uArc.y)) - uArc.z;
  float body = max(-p.y, side);
  return p.y < uOpening.y ? body : max(body, max(head, p.y - uOpening.z));
}

float doorway(vec2 p) {
  vec2 pixel = fwidth(p);
  return 1.0 - smoothstep(-0.5, 0.5, outside(p) / max(pixel.x, pixel.y));
}

float noise(vec2 p) { return textureLod(uNoise, p / NOISE_PERIOD, 0.0).r; }

/** A sheet of smoke hanging across the passage: thin folds, rising slowly. */
float smoke(vec2 p, float seed) {
  p.y -= uTime * 0.16;
  p.x += 0.35 * sin(p.y * 1.7 + seed + uTime * 0.21);
  float fold = noise(vec2(p.x * 3.4 + seed, p.y * 1.1));
  return smoothstep(0.15, 0.0, abs(fold - 0.5)) * smoothstep(0.35, 0.75, noise(p * 0.9 + seed));
}

void main() {
  vec3 ray = vPlace - vEye;
  ray.z = -abs(ray.z);
  vec2 slope = ray.xy / -ray.z;

  // Where the line of sight would meet the far end, if the passage had no sides.
  vec2 focus = mix(STANDS, vEye.xy, uDepth);
  vec2 end = (vPlace.xy - focus * (1.0 - uShare)) / uShare;
  float white = doorway(end);

  // Slow ripples cross the floor, and stir as the player comes near. The reflection is sharp and still
  // where it meets the far doorway, and loosens and fades on its way here.
  float floorDepth = slope.y < 0.0 ? vPlace.y / -slope.y : 1e3;
  float ripple = sin(floorDepth * 3.1 + uTime * 1.1) + 0.6 * sin(floorDepth * 5.3 - uTime * 0.7);
  float loose = clamp(-end.y / uOpening.z, 0.0, 1.0);
  float stir = uOpening.x * mix(0.06, 0.1, uNearness) * smoothstep(0.0, 0.45, loose);
  vec2 mirrored = vec2(end.x + ripple * stir, -end.y);
  float softness = uOpening.x * mix(0.03, 0.4, loose);
  float reflected = 1.0 - smoothstep(-softness, softness, outside(mirrored));
  white += reflected * REFLECTION * (1.0 - loose) * (1.0 - loose) * uDetail;

  // Two sheets of smoke at different depths, so that they slide across each other.
  float far = uDetail * smoke(vPlace.xy + slope * 2.6, 3.0);
  float near = uDetail * smoke(vPlace.xy + slope * 0.7, 11.0);
  white *= (1.0 - 0.6 * far) * (1.0 - 0.75 * near);

  float sideDepth = max(-outside(vPlace.xy), 0.0) / max(abs(slope.x), 1e-3);
  float wallDepth = min(floorDepth, sideDepth);
  vec3 color = uInk + SHEEN * (0.5 * uDetail * exp(-wallDepth / DARK_BY) + 0.55 * near + 0.35 * far);
  color = mix(color, vec3(1.0), white);
  fragColor = linearToOutputTexel(vec4(color, 1.0));
}
`;
