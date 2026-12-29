import { JOINS } from '../../core/paint/joins.ts';
import { DRIP_REACH, DRIP_STEEPNESS, LOOKUP_LIFT } from '../../core/paint/mark.ts';
import { ATLAS_SIZE, DEPTH_RANGE, SHAPE_COUNT, SLOPE_RANGE } from '../../core/paint/splatRelief.ts';
import { SHAPE_REACH } from '../../core/paint/splatShape.ts';
import {
  FLOATS_PER_SPLAT,
  SLOTS_PER_CELL,
  SPREAD_TIME,
  TEXTURE_WIDTH,
} from '../../core/paint/splatStore.ts';
import { BOX, MAX_CASTER_SOLIDS, MAX_CASTERS, ROUND } from './shadowUniforms.ts';

/** GLSL needs a decimal point on whole-number floats. */
const float = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const paintVertexShader = /* glsl */ `
in float piece;

/**
 * Two rows per piece. First: where it comes to rest, and how far above that it is.
 * Second: how grey it is, whether it has appeared yet, and its number.
 */
uniform highp sampler2D uPieces;

/** Where this point is once its piece has landed, which is how paint is recorded. */
out vec3 vRest;
out vec3 vNormal;
/** How far above there it is now. */
out float vHeight;
out float vGrey;
/** The number of the piece that this is part of. See Layer. */
out float vPiece;

void main() {
  int column = int(piece + 0.5);
  vec4 place = texelFetch(uPieces, ivec2(column, 0), 0);
  vec4 look = texelFetch(uPieces, ivec2(column, 1), 0);
  vRest = position + place.xyz;
  vNormal = normal;
  vHeight = place.w;
  vGrey = look.x;
  vPiece = look.z;
  // A piece that has yet to appear collapses to a single point off screen.
  gl_Position = look.y > 0.5
    ? projectionMatrix * modelViewMatrix * vec4(vRest + vec3(0.0, vHeight, 0.0), 1.0)
    : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

/**
 * Pure white, except for paint, pieces that are falling, and the shadows of those pieces. Each pixel
 * goes through the splats listed for its cell from the newest down, until it is covered.
 */
export const paintFragmentShader = /* glsl */ `
precision highp float;
precision highp int;
precision highp usampler2D;
precision mediump sampler2DArray;

in vec3 vRest;
in vec3 vNormal;
in float vHeight;
in float vGrey;
in float vPiece;
out vec4 fragColor;

/** For each cell, the number of its list of splats, or zero if it has none. */
uniform usampler2D uCells;
uniform usampler2D uLists;
uniform highp sampler2D uSplats;
uniform sampler2DArray uShapes;
uniform sampler2D uPalette;
uniform float uTime;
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
const int WIDTH_BITS = ${Math.log2(TEXTURE_WIDTH)};
const int SLOTS = ${SLOTS_PER_CELL};
const int TEXELS_PER_SPLAT = ${FLOATS_PER_SPLAT / 4};
const float LOOKUP_LIFT = ${float(LOOKUP_LIFT)};

const float ATLAS_SIZE = ${float(ATLAS_SIZE)};
const int SHAPE_COUNT = ${SHAPE_COUNT};
const float SHAPE_REACH = ${float(SHAPE_REACH)};
const float DEPTH_RANGE = ${float(DEPTH_RANGE)};
const float SLOPE_RANGE = ${float(SLOPE_RANGE)};

/**
 * Paint that wraps around something thin gives out between facing this far away from where it hit, and
 * this far. Whatever faces further away is the other side of a wall.
 */
const float WRAPS_FROM = 0.05;
const float WRAPS_TO = -0.4;
/** Flutes begin to blur together once a pixel covers this many metres. */
const float FLUTES_FADE = 0.012;
/** Seconds for paint to spread out once it hits. */
const float SPREAD_TIME = ${float(SPREAD_TIME)};
/** How gradually, in metres, a pool changes from its old colour to that of what has hit it. */
const float POOL_BLEND = 0.1;
/**
 * Splats run together like the wet paint they are: this is how near, in radii, edges have to be to join,
 * and over how much their surfaces level out.
 */
const float MERGE = 0.06;
/** Colours melt into each other this far to either side of an edge, give or take, but less for drips. */
const float MELT = 0.004;
const float DRIP_MELT = 0.003;
const float UNEVEN = 0.03;
/** How much of the relief of each splat still shows where they have run together. */
const float TRACE = 0.45;
/** Lips are over, and paint is level, this far inside. */
const float LEVEL = 0.21;
/** Places around a splat for which the store says whether it has joined another there. */
const float JOINS = ${float(JOINS)};
/** Seconds for a lip to level out once it has. */
const float JOIN_TIME = 0.4;
/** Once this little is left to cover, nobody can tell what is underneath. */
const float COVERED = 0.01;

/** Only surfaces this steep have drips. The rest is in radii: at most one starts in each spacing. */
const float DRIP_STEEPNESS = ${float(DRIP_STEEPNESS)};
const float DRIP_REACH = ${float(DRIP_REACH)};
const float DRIP_SPACING = 0.22;
const float DRIP_SHARE = 0.55;
const float DRIP_WIDTH = 0.026;
const float DRIP_TOP = 0.45;
const float DRIP_SHORTEST = 0.8;
const float DRIP_SPAN = 0.66;
/** How soon a step in or out stops them. */
const float DRIP_GAP = 2.5;
/** How smoothly they leave the splat. */
const float DRIP_WEBBING = 0.05;
/** Slopes this level stop them. On anything steeper they run on. */
const float FLOOR = 0.95;
/** How many times wider they spread where they meet a floor, once this much more has run down. */
const float PUDDLE = 2.6;
const float PUDDLE_DEPTH = 0.08;
/** Further to the side than this, a column would have curved away from where the puddle would be. */
const float PUDDLE_SPAN = 0.33;
/** Seconds for them to run all the way down. */
const float DRIP_TIME = 1.6;

/** A flat, very light grey. */
const vec3 MOVING = vec3(0.76);
/** Overhead, but tilted so that walls facing different ways can be told apart. */
const vec3 LIGHT = vec3(0.25, 0.95, 0.19);
/** Where the sheen on wet paint comes from. */
const vec3 KEY = normalize(vec3(0.35, 0.85, 0.4));
const vec3 SHADOW = vec3(0.02, 0.02, 0.03);
/** The shadow the player is standing in. */
const vec3 DANGER = vec3(0.75, 0.03, 0.02);
/** Shadows only fall where someone would be hit: up to a tall person's height below where it lands. */
const float BOX = ${float(BOX)};
const float ROUND = ${float(ROUND)};
const float SAFE_BELOW = 1.9;
const float CLEAR_BELOW = 2.4;

/** Shifts and masks, because dividing is slow and this is done a great deal. */
ivec2 texelAt(int i) { return ivec2(i & (WIDTH - 1), i >> WIDTH_BITS); }

/** Undoes signedByte() in the atlas. */
vec3 signed(vec3 stored) { return (stored * 255.0 - 128.0) / 127.0; }

/** Quick to start and slow to settle, like anything heavy and wet. */
float settle(float t) {
  float left = 1.0 - clamp(t, 0.0, 1.0);
  return 1.0 - left * left * left;
}

vec3 randoms(vec2 seed) {
  vec3 p = fract(seed.xyx * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yzz) * p.zyx);
}

vec3 paintOf(float hue) { return textureLod(uPalette, vec2(hue, 0.5), 0.0).rgb; }

/**
 * How much of a surface a pixel covers, in metres, given how far apart its neighbours across and down
 * are: the average of its longer and shorter sides.
 */
float pixelSize(vec3 stepX, vec3 stepY) { return sqrt(length(stepX) * length(stepY)); }

/** What one splat is like where a pixel looks at it. Lengths are in splat radii. */
struct Film {
  /** How far inside its edge the pixel is; negative outside it. */
  float depth;
  vec3 lean;
  /** How far its colour melts into others at the edge. */
  float melt;
  /** How much of its lip has levelled out, where it has joined others. */
  float flatness;
};

/** All the paint found on a pixel so far, run together. */
struct Pool {
  Film film;
  /** Colour, already multiplied by how much of it is settled, and that amount. */
  vec4 paint;
  /** What the lean would be if each splat lay whole on top of the last, multiplied likewise. */
  vec3 trace;
};

/** How far a splat has joined others at a place around it, given a bit for each. */
float joined(vec2 place, uint joins) {
  float turn = atan(place.y, place.x) * (0.5 / 3.14159265) * JOINS + JOINS;
  uint next = uint(turn);
  vec2 ends = vec2((uvec2(joins) >> (uvec2(next, next + 1u) % uint(JOINS))) & 1u);
  return mix(ends.x, ends.y, smoothstep(0.0, 1.0, fract(turn)));
}

/** Looks up a splat's shape at a place given in radii along and across it. */
Film splatShape(int id, vec2 place, vec3 along, vec3 across, float pixel) {
  vec2 at = place / (2.0 * SHAPE_REACH) + 0.5;
  float blur = log2(max(pixel * ATLAS_SIZE / (2.0 * SHAPE_REACH), 1.0));
  vec4 shape = textureLod(uShapes, vec3(at, float(id & (SHAPE_COUNT - 1))), blur);
  vec3 relief = signed(shape.xyz);
  vec3 lean = -SLOPE_RANGE * (relief.y * along + relief.z * across);
  return Film(relief.x * DEPTH_RANGE, lean, MELT, 0.0);
}

/**
 * Lets paint on a wall run straight down. The place is given as (across, down, out from the wall), in
 * radii. Where a run meets the floor, it gathers there. Runs end within the splat's reach, or they would
 * be cut off.
 */
void addDrip(inout Film film, vec3 at, float turn, bool isFloor, vec3 side, vec3 down, float id, float age) {
  if (abs(at.x) > DRIP_SPAN) return;
  float column = floor(at.x / DRIP_SPACING);
  vec3 luck = randoms(vec2(id, column + 9.0));
  if (luck.x > DRIP_SHARE) return;

  float middle = (column + 0.3 + 0.4 * luck.y) * DRIP_SPACING;
  float thin = DRIP_WIDTH * (0.8 + 0.6 * luck.y);
  float bead = thin * 1.7;
  // Nor do they get far on something else altogether, that only happens to face the same way.
  float setBack = at.z * (1.0 + DRIP_GAP * max(turn, 0.0));
  float aside = middle * middle + setBack * setBack;
  float longest = sqrt(max(DRIP_REACH * DRIP_REACH - aside, 0.0)) - 1.5 * bead;
  float furthest = min(mix(DRIP_SHORTEST, DRIP_REACH, luck.z * luck.z), longest);
  float tip = mix(DRIP_TOP, furthest, settle(age / DRIP_TIME - 0.2 * luck.x));
  float width = mix(thin, bead, smoothstep(tip - 5.0 * bead, tip, at.y));
  vec2 fromSpine = vec2(at.x - middle, at.y - clamp(at.y, DRIP_TOP, tip));
  if (isFloor) {
    if (abs(middle) > PUDDLE_SPAN) return;
    width = PUDDLE * bead * smoothstep(0.0, PUDDLE_DEPTH, tip - at.y) + 1e-4;
    fromSpine.y = at.z;
  }
  float depth = width - length(fromSpine);

  float share = smoothstep(-DRIP_WEBBING, DRIP_WEBBING, depth - film.depth);
  film.depth = mix(film.depth, depth, share) + DRIP_WEBBING * share * (1.0 - share);
  film.lean = mix(film.lean, (fromSpine.x * side + fromSpine.y * down) / width, share);
  film.melt = mix(film.melt, DRIP_MELT, share);
}

/** Whether paint in a layer is on the piece that this pixel is part of. Matches isOn in the core. */
bool isOn(float layer) {
  return layer < 0.0 ? abs(vPiece + layer) < 0.5 : vPiece < layer + 0.5;
}

/** Finds the point on a flat splat that ends up here. Matches unfold in the core, which says more. */
vec3 unfold(vec3 offset, vec3 facing, vec3 normal, float turn) {
  float height = dot(offset, facing);
  vec3 flatOffset = offset - facing * height;
  vec3 outward = normal - facing * turn;
  vec3 over = -outward * height;
  float across = dot(flatOffset, flatOffset);
  float inward = max(-dot(over, flatOffset), 0.0) / max(across, 1e-6);
  vec3 onward = over + flatOffset * (1.0 + 2.0 * inward);
  float further = mix(length(offset) - sqrt(across), abs(height), length(outward));
  return flatOffset + onward * (further / max(length(onward), 1e-6));
}

/** Turns a direction along a splat by as much as the surface here is turned from where it hit. */
vec3 foldedLean(vec3 lean, vec3 facing, vec3 normal, float turn) {
  return lean - (facing + normal) * (dot(lean, normal) / (1.0 + turn));
}

/**
 * Adds one splat to a pixel, underneath whatever is already there. See SplatStore for its layout.
 *
 * A splat folds over edges like paper. Once it is unfolded, everything about it can be measured on the
 * flat, and only the way it leans has to be folded back.
 */
void lay(inout Pool pool, int id, vec3 normal, float pixel, float uneven) {
  int texel = (id - 1) * TEXELS_PER_SPLAT;
  vec4 place = texelFetch(uSplats, texelAt(texel), 0);
  vec3 offset = vRest - place.xyz;
  float distanceSquared = dot(offset, offset);
  if (distanceSquared > place.w * place.w) return;
  vec4 front = texelFetch(uSplats, texelAt(texel + 1), 0);
  float layer = floor(front.w);
  if (!isOn(layer)) return;
  vec3 facing = front.xyz;
  float turn = dot(normal, facing);
  if (turn < WRAPS_TO) return;
  vec4 smear = texelFetch(uSplats, texelAt(texel + 2), 0);
  vec4 past = texelFetch(uSplats, texelAt(texel + 3), 0);
  float spread = settle((uTime - past.z) / SPREAD_TIME);
  float radius = mix(past.x, smear.w, spread);
  bool isUnderDrips =
    abs(facing.y) < DRIP_STEEPNESS && offset.y < -DRIP_STEEPNESS * DRIP_TOP * radius;
  float stretch = length(smear.xyz);
  vec2 size = radius * vec2(sqrt(stretch), inversesqrt(stretch));
  bool isInReach = distanceSquared < SHAPE_REACH * SHAPE_REACH * size.x * size.x;
  if (!isInReach && !isUnderDrips) return;

  Film film = Film(-DEPTH_RANGE, vec3(0.0), MELT, 0.0);
  if (isInReach) {
    vec3 along = smear.xyz / stretch;
    vec3 across = cross(facing, along);
    vec3 flatOffset = unfold(offset, facing, normal, turn);
    vec2 place = vec2(dot(flatOffset, along), dot(flatOffset, across)) / size;
    film = splatShape(id, place, along, across, pixel / radius);
    if (film.depth > 0.0 && film.depth < LEVEL) {
      vec4 joins = texelFetch(uSplats, texelAt(texel + 4), 0);
      float since = smoothstep(0.0, JOIN_TIME, uTime - joins.z);
      float share = mix(joined(place, uint(joins.y)), joined(place, uint(joins.x)), since);
      film.flatness = share * (1.0 - smoothstep(0.7 * LEVEL, LEVEL, film.depth));
    }
  }
  if (isUnderDrips) {
    vec3 side = normalize(vec3(facing.z, 0.0, -facing.x));
    vec3 down = cross(side, facing);
    bool isFloor = normal.y > FLOOR;
    float height = dot(offset, facing);
    // Drips follow a surface around, but whatever is only set back or stands out they run straight over.
    vec3 around = isFloor ? offset : offset - (normal - facing * turn) * height;
    vec3 at = vec3(dot(around, side), dot(around, down), height) / radius;
    addDrip(film, at, turn, isFloor, side, down, float(id), uTime - past.w);
  }

  film.depth -= 2.0 * DEPTH_RANGE * (1.0 - smoothstep(WRAPS_TO, WRAPS_FROM, turn));
  float edge = clamp(pixel / radius, 1e-4, DEPTH_RANGE);
  if (film.depth < -max(edge, MERGE)) return;
  film.lean = foldedLean(film.lean, facing, normal, turn);
  vec3 paint = paintOf(front.w - layer);
  // Fresh paint that has hit old paint spreads out through it.
  float fresh = smoothstep(0.0, POOL_BLEND, 2.0 * spread * radius - sqrt(distanceSquared));
  if (fresh < 1.0) paint = mix(paintOf(past.y), paint, fresh);

  // The newest paint is on top, but nothing has a hard edge except the pool as a whole.
  float melt = max(film.melt, edge);
  float settled = smoothstep(-melt, melt, film.depth + uneven * film.melt / MELT) + 1e-3;
  settled *= 1.0 - pool.paint.a;
  pool.paint += vec4(paint, 1.0) * settled;
  pool.trace += film.lean * settled;

  // A smooth union: whichever is deeper here has more of a say in how the surface lies.
  float share = clamp(0.5 + 0.5 * (film.depth - pool.film.depth) / MERGE, 0.0, 1.0);
  pool.film.depth = mix(pool.film.depth, film.depth, share) + MERGE * share * (1.0 - share);
  pool.film.lean = mix(pool.film.lean, film.lean * (1.0 - film.flatness), share);
  pool.film.melt = edge;
}

/**
 * Which way a surface faces where a pixel sees it. In the hollows of flutes, which have short normals,
 * the triangle itself has to be asked. Far away they are too fine to see, and would only flicker.
 */
vec3 lightNormal(vec3 broad, vec3 stepX, vec3 stepY, float pixel) {
  if (dot(vNormal, vNormal) > 0.5) return broad;
  vec3 facet = normalize(cross(stepX, stepY));
  if (dot(facet, broad) < 0.0) facet = -facet;
  return normalize(mix(facet, broad, smoothstep(FLUTES_FADE, 4.0 * FLUTES_FADE, pixel)));
}

/** Thick wet paint, in a white room lit from above. */
vec3 lit(vec3 paint, vec3 normal, vec3 lean) {
  vec3 surface = normalize(normal + lean);
  vec3 eye = normalize(cameraPosition - vRest - vec3(0.0, vHeight, 0.0));
  float light = max(0.45 + 0.55 * dot(mix(normal, surface, 0.5), LIGHT), 0.0);
  vec3 color = paint * mix(0.42 * sqrt(paint) + 0.08, vec3(1.0), light);

  vec3 bounced = reflect(-eye, surface);
  float grazing = 1.0 - clamp(dot(eye, surface), 0.0, 1.0);
  float toKey = dot(bounced, KEY);
  // One soft lamp: a crisp reflection of it, and a wide faint glow around that. Broad flat paint would
  // be bleached by the first, which belongs on lips and beads.
  float crisp = mix(0.15, 0.5, clamp(3.0 * length(lean), 0.0, 1.0));
  float key = crisp * smoothstep(0.94, 1.0, toKey) + 0.12 * smoothstep(0.45, 0.95, toKey);
  // White walls show most where paint is seen at a glancing angle.
  float room = grazing * grazing * grazing * grazing * grazing * smoothstep(0.0, 0.5, bounced.y);
  return mix(color, vec3(1.0), clamp(key + 0.18 * room, 0.0, 1.0));
}

/** Distance, across the map, to part of a ring. Matches sectorDistance in the core. */
float ringOutline(vec2 p, float outer, float inner, float cosHalfAngle) {
  float sinHalfAngle = sqrt(1.0 - cosHalfAngle * cosHalfAngle);
  float around = max(length(p) - outer, inner - length(p));
  float past = abs(p.x) * cosHalfAngle + p.y * sinHalfAngle;
  float along = abs(p.x) * sinHalfAngle - p.y * cosHalfAngle;
  float beside = max(max(inner - along, along - outer), 0.0);
  return past > 0.0 ? length(vec2(past, beside)) : around;
}

/** Signed distance, across the map, from a point to a footprint's outline. See ShadowUniforms. */
float outline(vec2 p, vec4 place, vec4 shape) {
  p -= place.xy;
  if (place.w == ROUND) return length(p) - shape.x;
  p = mat2(shape.z, shape.w, -shape.w, shape.z) * p;
  if (place.w < BOX) return ringOutline(p, shape.x, shape.y, place.w);
  vec2 gap = abs(p) - shape.xy;
  return length(max(gap, 0.0)) + min(max(gap.x, gap.y), 0.0);
}

/** Whether anything on its way down is over, or as good as over, a place on the map. */
bool isBelow(int caster, vec2 p) {
  vec2 fromMiddle = p - uCasterBounds[caster].xy;
  float radius = uCasterBounds[caster].z;
  return dot(fromMiddle, fromMiddle) < radius * radius;
}

bool isBelowAny(vec2 p) {
  for (int i = 0; i < uCasterCount; i++) if (isBelow(i, p)) return true;
  return false;
}

/** Darkens whatever is right under a falling piece, and reddens it if the player is there too. */
vec3 shadowed(vec3 color, vec3 p, vec3 normal, float pixel) {
  float facing = smoothstep(0.0, 0.3, normal.y);
  for (int i = 0; i < uCasterCount; i++) {
    if (!isBelow(i, p.xz)) continue;

    // The outline of all its parts together, so that there are no seams where they meet.
    float gap = 1e3;
    float softness = uCasterBounds[i].w + pixel;
    int end = int(uCasterLook[i].y + 0.5);
    for (int j = int(uCasterLook[i].x + 0.5); j < end; j++) {
      vec4 place = uSolidPlace[j];
      float tooFarBelow = smoothstep(SAFE_BELOW, CLEAR_BELOW, place.z - p.y);
      gap = min(gap, max(outline(p.xz, place, uSolidShape[j]), 0.0) + softness * tooFarBelow);
    }
    float shade = 1.0 - smoothstep(0.0, softness, gap);
    vec3 tint = mix(SHADOW, DANGER, uCasterLook[i].w);
    color = mix(color, tint, shade * facing * uCasterLook[i].z);
  }
  return color;
}

void main() {
  // These have to come before any branch.
  vec3 stepX = dFdx(vRest);
  vec3 stepY = dFdy(vRest);

  // Look up the cell just in front of the surface, so faces on a cell boundary do not flicker.
  ivec3 cell = ivec3(floor((vRest + vNormal * LOOKUP_LIFT - uGridOrigin) / uCellSize));
  cell = clamp(cell, ivec3(0), uGridSize - 1);
  int index = cell.x + uGridSize.x * (cell.y + uGridSize.y * cell.z);
  int list = int(texelFetch(uCells, texelAt(index), 0).x);
  // Only what is standing still is shaded: falling pieces are where the shadows come from.
  bool isShaded = vGrey == 0.0 && vNormal.y > 0.0 && isBelowAny(vRest.xz);

  // Most of what is on screen is plain white, so that is settled before anything slow.
  if (list == 0 && vGrey == 0.0 && !isShaded && uReveal == 0.0) {
    fragColor = vec4(1.0);
    return;
  }

  vec3 color = mix(vec3(1.0), MOVING, vGrey);
  vec3 normal = normalize(vNormal);
  float pixel = pixelSize(stepX, stepY);
  vec3 light = lightNormal(normal, stepX, stepY, pixel);

  Pool pool = Pool(Film(-1.0, vec3(0.0), 0.0, 0.0), vec4(0.0), vec3(0.0));
  float uneven = UNEVEN * sin(vRest.x * 9.0 + vRest.y * 5.0) * sin(vRest.z * 8.0 - vRest.y * 6.0);
  uvec4 ids;
  for (int i = 0; i < SLOTS && list > 0; i++) {
    if ((i & 3) == 0) ids = texelFetch(uLists, texelAt((list * SLOTS + i) >> 2), 0);
    uint id = ids[i & 3];
    if (id == 0u || (pool.paint.a > 1.0 - COVERED && pool.film.depth > pool.film.melt)) break;
    lay(pool, int(id), normal, pixel, uneven);
  }
  if (pool.paint.a > 0.0) {
    float edge = pool.film.melt;
    vec3 paint = pool.paint.rgb / pool.paint.a;
    vec3 lean = mix(pool.film.lean, pool.trace / pool.paint.a, TRACE);
    color = mix(color, lit(paint, light, lean), smoothstep(-edge, edge, pool.film.depth));
  }
  if (isShaded) color = shadowed(color, vRest, normal, pixel);

  // Debug view for developers and agents: shades the unpainted world too.
  float shade = 0.775 + 0.225 * dot(light, LIGHT);
  color = mix(color, min(color, vec3(shade * shade)), uReveal);

  fragColor = vec4(color, 1.0);
  fragColor = linearToOutputTexel(fragColor);
}
`;
