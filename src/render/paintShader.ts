import { SLOTS_PER_CELL, SPLAT_REACH, TEXTURE_WIDTH } from '../core/paint/splatStore.ts';
import { MAX_CASTER_SOLIDS, MAX_CASTERS } from './shadowUniforms.ts';

/** GLSL needs a decimal point on whole-number floats. */
const float = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const paintVertexShader = /* glsl */ `
in float piece;

/**
 * Two rows per piece. First: where it comes to rest, and how far above that it is.
 * Second: how grey it is, how much paint is older than it, and whether it has appeared yet.
 */
uniform highp sampler2D uPieces;

/** Where this point is once its piece has landed, which is how paint is recorded. */
out vec3 vRest;
out vec3 vNormal;
out float vGrey;
out float vPaintBefore;

void main() {
  int column = int(piece + 0.5);
  vec4 place = texelFetch(uPieces, ivec2(column, 0), 0);
  vec4 look = texelFetch(uPieces, ivec2(column, 1), 0);
  vRest = position + place.xyz;
  vNormal = normal;
  vGrey = look.x;
  vPaintBefore = look.y;
  // A piece that has yet to appear collapses to a single point off screen.
  gl_Position = look.z > 0.5
    ? projectionMatrix * modelViewMatrix * vec4(vRest + vec3(0.0, place.w, 0.0), 1.0)
    : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

/**
 * Pure white, except for paint, pieces that are falling, and the shadows of those pieces. Each pixel
 * looks up the splats listed for its cell and takes the newest that covers it. Being measured in
 * space rather than along surfaces, splats wrap around corners.
 */
export const paintFragmentShader = /* glsl */ `
precision highp float;
precision highp int;
precision highp usampler2D;

in vec3 vRest;
in vec3 vNormal;
in float vGrey;
in float vPaintBefore;
out vec4 fragColor;

uniform usampler2D uCells;
uniform highp sampler2D uSplats;
uniform sampler2D uPalette;
uniform vec3 uGridOrigin;
uniform ivec3 uGridSize;
uniform float uCellSize;
uniform float uReveal;

uniform int uCasterCount;
uniform vec4 uCasterBounds[${MAX_CASTERS}];
uniform vec4 uCasterLook[${MAX_CASTERS}];
uniform vec4 uSolidPlace[${MAX_CASTER_SOLIDS}];
uniform vec4 uSolidShape[${MAX_CASTER_SOLIDS}];

const int WIDTH = ${TEXTURE_WIDTH};
const int TEXELS_PER_CELL = ${SLOTS_PER_CELL / 4};
const float REACH = ${float(SPLAT_REACH)};
/** Surfaces facing further away than this from a splat are the far side of a thin wall. */
const float MIN_FACING = -0.3;
/** A flat, very light grey. */
const vec3 MOVING = vec3(0.76);
/** Overhead, but tilted a touch so that walls facing different ways can be told apart. */
const vec3 LIGHT = vec3(0.25, 0.95, 0.19);
const vec3 SHADOW = vec3(0.02, 0.02, 0.03);
/** The shadow the player is standing in. */
const vec3 DANGER = vec3(0.75, 0.03, 0.02);
/** Shadows only fall where someone would be hit: up to about head height below where it lands. */
const float SAFE_BELOW = 1.5;
const float CLEAR_BELOW = 2.2;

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

/** Distance, across the map, to part of a ring. Matches sectorDistance in the core. */
float ringOutline(vec2 p, float outer, float inner, float halfAngle) {
  float around = max(length(p) - outer, inner - length(p));
  float past = abs(p.x) * cos(halfAngle) + p.y * sin(halfAngle);
  float along = abs(p.x) * sin(halfAngle) - p.y * cos(halfAngle);
  float beside = max(max(inner - along, along - outer), 0.0);
  return past > 0.0 ? length(vec2(past, beside)) : around;
}

/** Signed distance, across the map, from a point to a footprint's outline. */
float outline(vec2 p, vec4 place, vec4 shape) {
  p -= place.xy;
  if (shape.w > 0.5 && shape.w < 1.5) return length(p) - shape.x;
  float c = cos(shape.z);
  float s = sin(shape.z);
  p = mat2(c, s, -s, c) * p;
  if (shape.w > 1.5) return ringOutline(p, shape.x, shape.y, shape.w - 2.0);
  vec2 gap = abs(p) - shape.xy;
  return length(max(gap, 0.0)) + min(max(gap.x, gap.y), 0.0);
}

/** Darkens whatever is right under a falling piece, and reddens it if the player is there too. */
vec3 shadowed(vec3 color, vec3 p, vec3 normal) {
  float facing = smoothstep(0.0, 0.3, normal.y);
  if (facing == 0.0) return color;
  for (int i = 0; i < uCasterCount; i++) {
    vec2 fromMiddle = p.xz - uCasterBounds[i].xy;
    float radius = uCasterBounds[i].z;
    if (dot(fromMiddle, fromMiddle) > radius * radius) continue;

    // The outline of all its parts together, so that there are no seams where they meet.
    float gap = 1e3;
    float softness = 1.0;
    int end = int(uCasterLook[i].y + 0.5);
    for (int j = int(uCasterLook[i].x + 0.5); j < end; j++) {
      vec4 place = uSolidPlace[j];
      float tooFarBelow = smoothstep(SAFE_BELOW, CLEAR_BELOW, place.z - p.y);
      softness = place.w;
      gap = min(gap, max(outline(p.xz, place, uSolidShape[j]), 0.0) + softness * tooFarBelow);
    }
    float shade = 1.0 - smoothstep(0.0, softness, gap);
    vec3 tint = mix(SHADOW, DANGER, uCasterLook[i].w);
    color = mix(color, tint, shade * facing * uCasterLook[i].z);
  }
  return color;
}

void main() {
  vec3 color = mix(vec3(1.0), MOVING, vGrey);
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
      if (float(id) <= vPaintBefore) continue;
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

  // Only what is standing still is shaded: falling pieces are where the shadows come from.
  if (vGrey == 0.0) color = shadowed(color, vRest, normal);

  // Debug view for developers and agents: shades the unpainted world too.
  color = mix(color, min(color, vec3(light * light)), uReveal);

  fragColor = vec4(color, 1.0);
  fragColor = linearToOutputTexel(fragColor);
}
`;
