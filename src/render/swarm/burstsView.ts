import {
  type BufferGeometry,
  CircleGeometry,
  Color,
  Float32BufferAttribute,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { addScaled, normalize, sub, UP, type Vec3 } from '../../core/math.ts';
import { type Burst, NEVER } from '../../core/swarm/swarm.ts';
import { INK_RED, paintColor } from '../palette.ts';

/** More than ever burst within the time that one lasts. */
const CAPACITY = 32;
const DROPLETS = 14;

const vertexShader = /* glsl */ `
/** Counting up from 1. */
in float part;
/** Where it burst, and when. */
in vec4 source;
/** Which way it is thrown, mostly. */
in vec3 facing;
in vec3 color;

out vec3 vNormalWorld;
out vec3 vToEye;
out vec3 vColor;

uniform float uTime;

const float LASTS = 0.45;
const float GRAVITY = 9.8;
const float DROPLET = 0.045;
/** Droplets coming at the eyes are gone before they get there. */
const float TOO_NEAR = 0.7;
const float CLEAR = 1.5;

vec4 randoms(float seed) {
  vec4 p = fract(vec4(seed) * vec4(0.1031, 0.1030, 0.0973, 0.1099));
  p += dot(p, p.wzxy + 33.33);
  return fract((p.xxyz + p.yzzw) * p.zywx);
}

void main() {
  float age = uTime - source.w;
  vec4 luck = randoms(part * 17.0 + dot(source.xz, vec2(3.7, 9.1)));
  float life = LASTS * (0.6 + 0.4 * luck.x);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (age < 0.0 || age >= life) return;

  // Evenly round, but not neatly, so that they make a crown rather than a clump.
  float angle = (part + 0.8 * luck.y) * ${((2 * Math.PI) / DROPLETS).toFixed(4)};
  vec3 side = normalize(cross(facing, abs(facing.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 outward = side * cos(angle) + cross(side, facing) * sin(angle);
  vec3 velocity = outward * (1.8 + 2.8 * luck.z) + facing * (1.2 + 3.2 * luck.w);
  vec3 middle = source.xyz + velocity * age;
  middle.y -= 0.5 * GRAVITY * age * age;
  velocity.y -= GRAVITY * age;
  float spent = age / life;
  float size = DROPLET * (0.45 + 0.9 * luck.x * luck.x) * (1.0 - spent * spent * spent);
  size *= smoothstep(TOO_NEAR, CLEAR, distance(cameraPosition, middle));

  // Too small and brief to be worth more than a flat shape turned to the eye, with a ball's normals.
  vec3 toEye = normalize(cameraPosition - middle);
  vec3 along = normalize(velocity - toEye * dot(velocity, toEye) + vec3(1e-5, 0.0, 0.0));
  mat3 turn = mat3(along, cross(toEye, along), toEye);
  vec3 world = middle + turn * position * size;
  vNormalWorld = turn * normal;
  vToEye = cameraPosition - world;
  vColor = color;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
in vec3 vNormalWorld;
in vec3 vToEye;
in vec3 vColor;
out vec4 fragColor;

void main() {
  vec3 normal = normalize(vNormalWorld);
  float glint = smoothstep(0.8, 0.96, reflect(-normalize(vToEye), normal).y);
  vec3 wet = vColor * mix(0.55, 1.05, 0.5 + 0.5 * normal.y) + 0.35 * glint;
  fragColor = linearToOutputTexel(vec4(wet, 1.0));
}
`;

/**
 * What hunters burst into: droplets of red ink, or of whatever paint hit them. In one call, and worked
 * out from where and when each burst, so that nothing is sent to the GPU but that, once.
 */
export class BurstsView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly #source = new InstancedBufferAttribute(new Float32Array(4 * CAPACITY), 4);
  readonly #facing = new InstancedBufferAttribute(new Float32Array(3 * CAPACITY), 3);
  readonly #colors = new InstancedBufferAttribute(new Float32Array(3 * CAPACITY), 3);
  readonly #uniforms = { uTime: { value: 0 } };
  readonly #color = new Color();
  #next = 0;

  constructor() {
    const droplets = createDroplets();
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(droplets.getIndex());
    for (const name of ['position', 'normal', 'part']) {
      geometry.setAttribute(name, droplets.getAttribute(name));
    }
    geometry.setAttribute('source', this.#source);
    geometry.setAttribute('facing', this.#facing);
    geometry.setAttribute('color', this.#colors);
    geometry.instanceCount = CAPACITY;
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

  /** `head` is where the player is, who it is thrown away from. */
  add({ at, course, hue }: Burst, time: number, head: Vec3): void {
    const back = normalize(course, UP);
    const facing = normalize(addScaled(normalize(sub(at, head), UP), back, -0.5), UP);
    this.#source.setXYZW(this.#next, at.x, at.y, at.z, time);
    this.#facing.setXYZ(this.#next, facing.x, facing.y, facing.z);
    const { r, g, b } = hue === null ? INK_RED : paintColor(hue, this.#color);
    this.#colors.setXYZ(this.#next, r, g, b);
    for (const attribute of [this.#source, this.#facing, this.#colors])
      attribute.needsUpdate = true;
    this.#next = (this.#next + 1) % CAPACITY;
  }

  clear(): void {
    for (let i = 0; i < CAPACITY; i++) this.#source.setW(i, NEVER);
    this.#source.needsUpdate = true;
  }

  update(time: number): void {
    this.#uniforms.uTime.value = time;
  }
}

/** All the droplets of one burst, with their tails toward -X. */
function createDroplets(): BufferGeometry {
  const droplet = new CircleGeometry(1, 11);
  const places = droplet.getAttribute('position');
  const normals = droplet.getAttribute('normal');
  droplet.deleteAttribute('uv');
  for (let i = 0; i < places.count; i++) {
    const [x, y] = [places.getX(i), places.getY(i)];
    // The middle faces the eye, and the rim away from it.
    normals.setXYZ(i, x, y, i === 0 ? 1 : 0.1);
    // Narrows to a point behind.
    if (x < 0) places.setXY(i, x * 2.6, y * (1 + x) ** 0.5);
  }
  return mergeGeometries(
    Array.from({ length: DROPLETS }, (_, i) => {
      const part = new Float32Array(places.count).fill(i + 1);
      return droplet.clone().setAttribute('part', new Float32BufferAttribute(part, 1));
    }),
  );
}
