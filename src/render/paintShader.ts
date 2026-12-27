import { SLOTS_PER_CELL, SPLAT_REACH, TEXTURE_WIDTH } from '../core/paint/splatStore.ts';

/** GLSL needs a decimal point on whole-number floats. */
const float = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const paintVertexShader = /* glsl */ `
in float piece;

/** Per piece: lift, stir, and whether it is there at all. */
uniform highp sampler2D uPieces;

/** Where this point is when its piece is fully risen, which is how paint is recorded. */
out vec3 vRest;
out vec3 vNormal;
out float vHeight;
out float vStir;

void main() {
  vec4 state = texelFetch(uPieces, ivec2(int(piece + 0.5), 0), 0);
  vRest = position;
  vNormal = normal;
  vHeight = position.y + state.x;
  vStir = state.y;
  // A piece that is gone collapses to a single point off screen.
  gl_Position = state.z > 0.5
    ? projectionMatrix * modelViewMatrix * vec4(position.x, vHeight, position.z, 1.0)
    : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

/**
 * Pure white, except where there is paint, or where a piece of the world is on the move. Each pixel
 * looks up the splats listed for its cell and takes the newest that covers it. Being measured in
 * space rather than along surfaces, splats wrap around corners.
 */
export const paintFragmentShader = /* glsl */ `
precision highp float;
precision highp int;
precision highp usampler2D;

in vec3 vRest;
in vec3 vNormal;
in float vHeight;
in float vStir;
out vec4 fragColor;

uniform usampler2D uCells;
uniform highp sampler2D uSplats;
uniform sampler2D uPalette;
uniform vec3 uGridOrigin;
uniform ivec3 uGridSize;
uniform float uCellSize;
uniform float uReveal;
uniform float uTime;

const int WIDTH = ${TEXTURE_WIDTH};
const int TEXELS_PER_CELL = ${SLOTS_PER_CELL / 4};
const float REACH = ${float(SPLAT_REACH)};
/** Surfaces facing further away than this from a splat are the far side of a thin wall. */
const float MIN_FACING = -0.3;
const vec3 LIGHT = vec3(0.38, 0.82, 0.43);
/** Bands of shade that run up rising pieces and down sinking ones. */
const float BANDS_PER_METRE = 1.4;
const float BAND_SPEED = 1.8;

ivec2 texelAt(int i) { return ivec2(i % WIDTH, i / WIDTH); }

float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(
    mix(mix(hash(i + e.xxx), hash(i + e.yxx), f.x), mix(hash(i + e.xyx), hash(i + e.yyx), f.x), f.y),
    mix(mix(hash(i + e.xxy), hash(i + e.yxy), f.x), mix(hash(i + e.xyy), hash(i + e.yyy), f.x), f.y),
    f.z
  );
}

void main() {
  vec3 color = vec3(1.0);
  vec3 normal = normalize(vNormal);
  float light = 0.55 + 0.45 * (0.5 + 0.5 * dot(normal, LIGHT));
  float pixel = length(fwidth(vRest));

  // Look up the cell just in front of the surface, so faces on a cell boundary do not flicker.
  ivec3 cell = ivec3(floor((vRest + normal * 0.01 - uGridOrigin) / uCellSize));
  cell = clamp(cell, ivec3(0), uGridSize - 1);
  int start = (cell.x + uGridSize.x * (cell.y + uGridSize.y * cell.z)) * TEXELS_PER_CELL;

  bool isEmpty = texelFetch(uCells, texelAt(start), 0).x == 0u;
  if (!isEmpty) {
    float ragged = noise(vRest * 5.0) * 0.65 + noise(vRest * 17.0) * 0.35;
    float drip = noise(vec3(vRest.x * 9.0, 0.0, vRest.z * 9.0));

    for (int i = 0; i < TEXELS_PER_CELL * 4; i++) {
      uint id = texelFetch(uCells, texelAt(start + i / 4), 0)[i % 4];
      if (id == 0u) break;
      int splat = int(id - 1u) * 2;
      vec4 shape = texelFetch(uSplats, texelAt(splat), 0);
      vec3 offset = vRest - shape.xyz;
      float radius = shape.w;
      if (dot(offset, offset) > radius * radius * REACH * REACH) continue;
      vec4 facing = texelFetch(uSplats, texelAt(splat + 1), 0);
      if (dot(normal, facing.xyz) < MIN_FACING) continue;

      // Paint on walls runs downward.
      float wall = 1.0 - abs(facing.y);
      if (offset.y < 0.0) offset.y /= 1.0 + (REACH - 1.0) * wall * smoothstep(0.35, 0.75, drip);

      float edge = radius * (0.68 + 0.32 * smoothstep(0.2, 0.75, ragged));
      float dist = length(offset);
      float coverage = 1.0 - smoothstep(edge - pixel, edge, dist);
      vec3 paint = textureLod(uPalette, vec2(facing.w, 0.5), 0.0).rgb;
      float rim = 1.0 - 0.18 * smoothstep(0.82, 1.0, dist / edge);
      color = mix(color, paint * light * rim, coverage);
    }
  }

  if (vStir != 0.0) {
    float travel = vHeight - sign(vStir) * BAND_SPEED * uTime;
    float band = smoothstep(0.55, 1.0, fract(-sign(vStir) * travel * BANDS_PER_METRE));
    // Far away the bands are finer than a pixel, and would shimmer.
    band *= 1.0 - smoothstep(0.15, 0.5, fwidth(vHeight) * BANDS_PER_METRE);
    float shade = mix(0.5, 0.86, (light - 0.55) / 0.45) - 0.2 * band;
    color *= mix(1.0, shade, abs(vStir));
  }

  // Debug view for developers and agents: shades the unpainted world too.
  color = mix(color, min(color, vec3(light * light)), uReveal);

  fragColor = vec4(color, 1.0);
  fragColor = linearToOutputTexel(fragColor);
}
`;
