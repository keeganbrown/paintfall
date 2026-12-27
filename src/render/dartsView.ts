import {
  type BufferGeometry,
  CircleGeometry,
  Float32BufferAttribute,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LatheGeometry,
  Mesh,
  ShaderMaterial,
  Vector2,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { DART_RADIUS, type Dart, MOST_DARTS } from '../core/world/swarm.ts';
import { INK_RED } from './palette.ts';

/** Room for all that can be in the air, and for the bursts of those that have just landed. */
export const DARTS_DRAWN = MOST_DARTS + 32;
/** Each dart always has the same place in every list, so it is only ever written once. */
export const placeOf = ({ number }: Dart): number => number % DARTS_DRAWN;
/** Before any time there is, for places that are empty. */
export const NEVER = -1e6;

/** Lengths in radii of the drop. */
const TAIL = 7;
const DROPLETS = 14;

const vertexShader = /* glsl */ `
/** 0 for the drop itself, and counting up from 1 for the droplets it bursts into. */
in float part;
/** Where it sets off from, and when. */
in vec4 source;
/** Where it bursts, and seconds until then. */
in vec4 target;
in vec3 facing;

out vec3 vNormalWorld;
out vec3 vToEye;

uniform float uTime;

const float RADIUS = ${DART_RADIUS.toFixed(3)};
/** It is drawn this much larger for each metre away, or it would be lost high overhead. */
const float LARGER = 0.012;
/** Seconds for it to swell out of nothing, and to be drawn out into a tail. */
const float SWELLS_IN = 0.3;
const float DRAWN_OUT_IN = 0.6;

const float SPLASH_TIME = 0.42;
const float GRAVITY = 9.8;
const float DROPLET = 0.26;
/** Droplets coming at the eyes are gone before they get there. */
const float TOO_NEAR = 0.7;
const float CLEAR = 1.6;

vec4 randoms(float seed) {
  vec4 p = fract(vec4(seed) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p += dot(p, p.wzxy + 33.33);
  return fract((p.xxyz + p.yzzw) * p.zywx);
}

/** Turns -Z to point along a direction. */
mat3 heading(vec3 ahead) {
  vec3 side = normalize(cross(ahead, abs(ahead.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  return mat3(side, cross(side, ahead), -ahead);
}

void main() {
  float age = uTime - source.w;
  float splashed = age - target.w;
  vec3 middle = target.xyz;
  vec3 ahead = normalize(target.xyz - source.xyz);
  float size = 0.0;
  float drawnOut = 0.0;

  if (part < 0.5) {
    if (age >= 0.0 && splashed < 0.0) {
      middle = mix(source.xyz, target.xyz, age / target.w);
      size = RADIUS * smoothstep(0.0, SWELLS_IN, age);
      size *= 1.0 + LARGER * distance(cameraPosition, middle);
      drawnOut = smoothstep(0.0, DRAWN_OUT_IN, age);
    }
  } else {
    vec4 luck = randoms(part * 17.0 + dot(target.xz, vec2(3.7, 9.1)));
    float life = SPLASH_TIME * (0.6 + 0.4 * luck.x);
    if (splashed >= 0.0 && splashed < life) {
      // Evenly round, but not neatly, so that they make a crown rather than a clump.
      float angle = (part + 0.8 * luck.y) * ${((2 * Math.PI) / DROPLETS).toFixed(4)};
      mat3 surface = heading(facing);
      vec3 outward = surface * vec3(cos(angle), sin(angle), 0.0);
      vec3 velocity = outward * (1.6 + 2.6 * luck.z) + facing * (1.8 + 3.4 * luck.w);
      middle += facing * 0.06 + velocity * splashed;
      middle.y -= 0.5 * GRAVITY * splashed * splashed;
      velocity.y -= GRAVITY * splashed;
      ahead = normalize(velocity);
      float spent = splashed / life;
      size = RADIUS * DROPLET * (0.45 + 0.9 * luck.x * luck.x) * (1.0 - spent * spent * spent);
      size *= smoothstep(TOO_NEAR, CLEAR, distance(cameraPosition, middle));
    }
  }

  mat3 turn;
  vec3 local = position;
  if (part < 0.5) {
    turn = heading(ahead);
    local.z -= max(position.z, 0.0) * (1.0 - drawnOut);
  } else {
    // Too small and brief to be worth more than a flat shape turned to the eye, with a ball's normals.
    vec3 toEye = normalize(cameraPosition - middle);
    vec3 along = normalize(ahead - toEye * dot(ahead, toEye) + vec3(1e-5, 0.0, 0.0));
    turn = mat3(along, cross(toEye, along), toEye);
  }
  vec3 world = middle + turn * local * size;
  vNormalWorld = turn * normal;
  vToEye = cameraPosition - world;
  gl_Position = size > 0.0
    ? projectionMatrix * viewMatrix * vec4(world, 1.0)
    : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
in vec3 vNormalWorld;
in vec3 vToEye;
out vec4 fragColor;

uniform vec3 uRed;

void main() {
  vec3 normal = normalize(vNormalWorld);
  vec3 toEye = normalize(vToEye);
  // Wet, in a white room.
  float sky = 0.5 + 0.5 * normal.y;
  float edge = pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 3.0);
  float glint = smoothstep(0.8, 0.96, reflect(-toEye, normal).y);
  vec3 color = uRed * mix(0.5, 1.05, sky) + 0.06 * edge + 0.35 * glint;
  fragColor = linearToOutputTexel(vec4(color, 1.0));
}
`;

/**
 * The swarm's darts and what they burst into, in one call. The whole flight is worked out from where
 * and when it begins and ends, so nothing is sent to the GPU but that, once.
 */
export class DartsView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly #source = new InstancedBufferAttribute(new Float32Array(4 * DARTS_DRAWN), 4);
  readonly #target = new InstancedBufferAttribute(new Float32Array(4 * DARTS_DRAWN), 4);
  readonly #facing = new InstancedBufferAttribute(new Float32Array(3 * DARTS_DRAWN), 3);
  readonly #uniforms = { uTime: { value: 0 }, uRed: { value: INK_RED } };

  constructor() {
    const parts = createParts();
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(parts.getIndex());
    for (const name of ['position', 'normal', 'part']) {
      geometry.setAttribute(name, parts.getAttribute(name));
    }
    geometry.setAttribute('source', this.#source);
    geometry.setAttribute('target', this.#target);
    geometry.setAttribute('facing', this.#facing);
    geometry.instanceCount = DARTS_DRAWN;
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader,
        fragmentShader,
        uniforms: this.#uniforms,
      }),
    );
    this.mesh.frustumCulled = false;
    this.clear();
  }

  add(dart: Dart): void {
    const { from, at, normal, loosedAt, flightTime } = dart;
    const place = placeOf(dart);
    this.#source.setXYZW(place, from.x, from.y, from.z, loosedAt);
    this.#target.setXYZW(place, at.x, at.y, at.z, flightTime);
    this.#facing.setXYZ(place, normal.x, normal.y, normal.z);
    for (const attribute of [this.#source, this.#target, this.#facing]) {
      attribute.addUpdateRange(place * attribute.itemSize, attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  clear(): void {
    for (let place = 0; place < DARTS_DRAWN; place++) this.#source.setW(place, NEVER);
    this.#source.clearUpdateRanges();
    this.#source.needsUpdate = true;
  }

  update(time: number): void {
    this.#uniforms.uTime.value = time;
  }
}

/** The drop, with its tail toward +Z, and droplets, with theirs toward -X. */
function createParts(): BufferGeometry {
  const droplet = createDroplet();
  const droplets = Array.from({ length: DROPLETS }, (_, i) => numbered(droplet.clone(), i + 1));
  return mergeGeometries([numbered(createDrop(), 0), ...droplets]);
}

function createDroplet(): BufferGeometry {
  const droplet = new CircleGeometry(1, 11);
  const places = droplet.getAttribute('position');
  const normals = droplet.getAttribute('normal');
  for (let i = 0; i < places.count; i++) {
    const [x, y] = [places.getX(i), places.getY(i)];
    // The middle faces the eye, and the rim away from it.
    normals.setXYZ(i, x, y, i === 0 ? 1 : 0.1);
    // Narrows to a point behind.
    if (x < 0) places.setXY(i, x * 2.6, y * (1 + x) ** 0.5);
  }
  return droplet;
}

function createDrop(): BufferGeometry {
  const nose = [0, 0.35, 0.75, 1.15, 1.57].map(
    (angle) => new Vector2(Math.max(Math.sin(angle), 1e-3), -Math.cos(angle)),
  );
  const tail = [0.06, 0.14, 0.26, 0.42, 0.65, 1].map(
    (along) => new Vector2(Math.max((1 - along) ** 2.8, 1e-3), along * TAIL),
  );
  return new LatheGeometry([...nose, ...tail], 10).rotateX(Math.PI / 2);
}

function numbered(geometry: BufferGeometry, part: number): BufferGeometry {
  const { count } = geometry.getAttribute('position');
  geometry.deleteAttribute('uv');
  return geometry.setAttribute(
    'part',
    new Float32BufferAttribute(new Float32Array(count).fill(part), 1),
  );
}
