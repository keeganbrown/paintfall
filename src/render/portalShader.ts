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
 * What is through the door: a passage of still ink, with the white of the next level at the far end
 * and its reflection on the floor. There is no passage, only this sum of where one would be, done
 * for each eye, so in a headset it has real depth. It looks the same from both sides.
 */
export const portalFragmentShader = /* glsl */ `
precision highp float;

in vec3 vPlace;
in vec3 vEye;
out vec4 fragColor;

uniform vec3 uInk;
uniform vec3 uSheen;
uniform float uHalfWidth;
uniform float uHeight;
uniform float uTime;
/** How tall the far doorway looks from here, next to this one. */
uniform float uShare;
uniform float uVisibility;

const float REFLECTION = 0.5;
/** Metres into the passage by which its sides are lost in the dark. */
const float DARK_BY = 1.6;

/** 1 inside the far doorway, 0 outside, and softened over one pixel of its edge. */
float doorway(vec2 p) {
  float outside = max(abs(p.x) - uHalfWidth, max(-p.y, p.y - uHeight));
  float pixel = fwidth(outside);
  return 1.0 - smoothstep(-pixel, pixel, outside);
}

void main() {
  vec3 ray = vPlace - vEye;
  ray.z = -abs(ray.z);
  float distanceAway = abs(vEye.z);
  float depth = distanceAway * (1.0 - uShare) / uShare;

  // Where the line of sight would meet the far end, if the passage had no sides.
  vec2 end = vPlace.xy + ray.xy * depth / -ray.z;
  float white = doorway(end);

  float floorDepth = ray.y < 0.0 ? vPlace.y * ray.z / ray.y : 1e3;
  float sideDepth = (uHalfWidth - abs(vPlace.x) * sign(ray.x * vPlace.x)) * -ray.z / max(abs(ray.x), 1e-4);
  float wallDepth = min(abs(floorDepth), sideDepth);

  // Slow ripples cross the floor, and the reflection is lost as it nears the player.
  float ripple = sin(floorDepth * 5.0 + uTime * 1.3) + sin(floorDepth * 8.3 - uTime * 0.9);
  vec2 mirrored = vec2(end.x + ripple * 0.09 * uHalfWidth, -end.y);
  float grazing = 1.0 - clamp(mirrored.y / uHeight, 0.0, 1.0);
  white += doorway(mirrored) * REFLECTION * grazing * grazing;

  vec3 color = mix(uInk, uSheen, 0.55 * exp(-wallDepth * 3.0 / DARK_BY));
  color = mix(color, vec3(1.0), white * uVisibility);
  fragColor = linearToOutputTexel(vec4(color, 1.0));
}
`;
