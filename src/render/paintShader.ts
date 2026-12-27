import { SLOTS_PER_CELL, SPLAT_REACH, TEXTURE_WIDTH } from '../core/paint/splatStore.ts';
import { LIGHT_SLOPE } from '../core/world/light.ts';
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
uniform vec3 uExit;

uniform int uCasterCount;
uniform vec4 uCasterBounds[${MAX_CASTERS}];
uniform vec4 uCasterLight[${MAX_CASTERS}];
uniform vec3 uCasterRange[${MAX_CASTERS}];
uniform vec4 uSolidCenter[${MAX_CASTER_SOLIDS}];
uniform vec4 uSolidShape[${MAX_CASTER_SOLIDS}];

const int WIDTH = ${TEXTURE_WIDTH};
const int TEXELS_PER_CELL = ${SLOTS_PER_CELL / 4};
const float REACH = ${float(SPLAT_REACH)};
/** Surfaces facing further away than this from a splat are the far side of a thin wall. */
const float MIN_FACING = -0.3;
/** A flat, very light grey. */
const vec3 MOVING = vec3(0.76);
const float LIGHT_SLOPE = ${float(LIGHT_SLOPE)};
const int CYLINDER = 1;
const int SPHERE = 2;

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

/** The light shines from the exit, but from higher in the sky. */
vec3 towardLight(vec3 p) {
  vec2 heading = uExit.xz - p.xz;
  heading /= max(length(heading), 0.001);
  return normalize(vec3(heading.x, LIGHT_SLOPE, heading.y));
}

/** Where a ray is inside a sphere, or an endless upright cylinder if y is left out. */
vec2 roundSpan(float a, float b, float c) {
  float inside = b * b - a * c;
  if (inside <= 0.0) return vec2(0.0);
  float root = sqrt(inside);
  return vec2(-b - root, -b + root) / a;
}

vec2 slabSpan(float from, float direction, float half_) {
  float inverse = 1.0 / (abs(direction) < 1e-5 ? 1e-5 : direction);
  float a = (-half_ - from) * inverse;
  float b = (half_ - from) * inverse;
  return vec2(min(a, b), max(a, b));
}

vec2 overlap(vec2 a, vec2 b) { return vec2(max(a.x, b.x), min(a.y, b.y)); }

/** How much of a solid a ray passes through, in metres. */
float thickness(vec3 from, vec3 ray, vec4 center, vec4 shape) {
  int kind = int(center.w + 0.5);
  vec3 p = from - center.xyz;
  vec2 span;
  if (kind == SPHERE) {
    span = roundSpan(1.0, dot(p, ray), dot(p, p) - shape.x * shape.x);
  } else if (kind == CYLINDER) {
    float a = dot(ray.xz, ray.xz);
    span = roundSpan(a, dot(p.xz, ray.xz), dot(p.xz, p.xz) - shape.x * shape.x);
    span = overlap(span, slabSpan(p.y, ray.y, shape.y));
  } else {
    float c = cos(shape.w);
    float s = sin(shape.w);
    mat2 unturn = mat2(c, s, -s, c);
    vec2 q = unturn * p.xz;
    vec2 d = unturn * ray.xz;
    span = slabSpan(p.y, ray.y, shape.y);
    span = overlap(span, slabSpan(q.x, d.x, shape.x));
    span = overlap(span, slabSpan(q.y, d.y, shape.z));
  }
  return max(0.0, span.y - max(span.x, 0.0));
}

/** Light left after the shadows of falling pieces. */
float unshadowed(vec3 p, vec3 normal) {
  float left = 1.0;
  for (int i = 0; i < uCasterCount; i++) {
    vec3 ray = uCasterLight[i].xyz;
    float facing = smoothstep(0.0, 0.2, dot(normal, ray));
    if (facing == 0.0) continue;
    vec3 toCaster = uCasterBounds[i].xyz - p;
    float along = dot(toCaster, ray);
    float radius = uCasterBounds[i].w;
    if (along < -radius || dot(toCaster, toCaster) - along * along > radius * radius) continue;

    float through = 0.0;
    int end = int(uCasterRange[i].y + 0.5);
    for (int j = int(uCasterRange[i].x + 0.5); j < end; j++) {
      through += thickness(p, ray, uSolidCenter[j], uSolidShape[j]);
    }
    left *= 1.0 - uCasterLight[i].w * facing * smoothstep(0.0, uCasterRange[i].z, through);
  }
  return left;
}

void main() {
  vec3 color = mix(vec3(1.0), MOVING, vGrey);
  vec3 normal = normalize(vNormal);
  float light = 0.55 + 0.45 * (0.5 + 0.5 * dot(normal, towardLight(vRest)));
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
  if (vGrey == 0.0) color *= unshadowed(vRest, normal);

  // Debug view for developers and agents: shades the unpainted world too.
  color = mix(color, min(color, vec3(light * light)), uReveal);

  fragColor = vec4(color, 1.0);
  fragColor = linearToOutputTexel(fragColor);
}
`;
