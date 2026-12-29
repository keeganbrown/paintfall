import {
  type BufferGeometry,
  Color,
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { distanceBetween, length, smoothstep, type Vec3 } from '../../core/math.ts';
import type { Paintball } from '../../core/paint/paintball.ts';
import type { Particles } from '../../core/show/particles.ts';
import { paintColor } from '../palette.ts';

const CAPACITY = 288;
const BALL_RADIUS = 0.052;
/** Radii of tail per metre per second. */
const STRETCH = 0.17;
const MAX_STRETCH = 4.2;
const DROPLET_STRETCH = 0.3;
/** Metres over which a ball drawn leaving the muzzle joins the path it is really on. */
const JOINS_PATH_WITHIN = 5;
/** It leaves the narrow muzzle at this share of its full size, and has filled out after this far. */
const SQUEEZED = 0.3;
const FILLS_OUT_WITHIN = 1.6;

const vertexShader = /* glsl */ `
attribute vec4 place;
attribute vec4 motion;
attribute vec3 hue;

varying vec3 vColor;
varying vec3 vNormalWorld;
varying vec3 vToEye;

void main() {
  vec3 ahead = motion.xyz;
  vec3 side = normalize(cross(ahead, abs(ahead.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  mat3 heading = mat3(side, cross(side, ahead), -ahead);

  // Only what is behind the middle is drawn out into a tail.
  float tail = max(position.z, 0.0);
  float stretch = motion.w;
  vec3 local = vec3(position.xy, position.z + tail * stretch);
  vec3 bent = vec3(normal.xy, normal.z / (1.0 + step(0.001, tail) * stretch));

  vec3 world = place.xyz + heading * local * place.w;
  vColor = hue;
  vNormalWorld = heading * bent;
  vToEye = cameraPosition - world;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
varying vec3 vColor;
varying vec3 vNormalWorld;
varying vec3 vToEye;

void main() {
  vec3 normal = normalize(vNormalWorld);
  vec3 toEye = normalize(vToEye);
  float sky = 0.5 + 0.5 * normal.y;
  float glint = smoothstep(0.86, 0.95, reflect(-toEye, normal).y);
  gl_FragColor = vec4(vColor * mix(0.7, 1.05, sky) + 0.4 * glint, 1.0);
  #include <colorspace_fragment>
}
`;

/** Every bit of paint in the air, balls and droplets alike, in one call. */
export class BlobsView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  /** Position, and radius. */
  readonly #place = new Float32Array(CAPACITY * 4);
  /** Direction of travel, and length of tail in radii. */
  readonly #motion = new Float32Array(CAPACITY * 4);
  readonly #hues = new Float32Array(CAPACITY * 3);
  readonly #attributes: readonly InstancedBufferAttribute[];
  readonly #color = new Color();
  #count = 0;

  constructor() {
    const geometry = new InstancedBufferGeometry();
    const blob = createBlob();
    geometry.setIndex(blob.getIndex());
    geometry.setAttribute('position', blob.getAttribute('position'));
    geometry.setAttribute('normal', blob.getAttribute('normal'));
    const place = new InstancedBufferAttribute(this.#place, 4);
    const motion = new InstancedBufferAttribute(this.#motion, 4);
    const hue = new InstancedBufferAttribute(this.#hues, 3);
    this.#attributes = [place, motion, hue];
    for (const attribute of this.#attributes) attribute.setUsage(DynamicDrawUsage);
    geometry.setAttribute('place', place);
    geometry.setAttribute('motion', motion);
    geometry.setAttribute('hue', hue);
    this.mesh = new Mesh(geometry, new ShaderMaterial({ vertexShader, fragmentShader }));
    this.mesh.frustumCulled = false;
  }

  /**
   * The rules fire paint from the middle of the hand at `source`. `muzzle` is where it should seem to
   * come from, so balls are drawn setting off from there and easing onto their true path.
   */
  update(balls: readonly Paintball[], droplets: Particles, source: Vec3, muzzle: Vec3): void {
    this.#count = 0;
    for (const { position, velocity, hue } of balls) {
      const flown = distanceBetween(position, source);
      const off = 1 - smoothstep(0, JOINS_PATH_WITHIN, flown);
      const full = SQUEEZED + (1 - SQUEEZED) * smoothstep(0, FILLS_OUT_WITHIN, flown);
      this.#add(
        position.x + (muzzle.x - source.x) * off,
        position.y + (muzzle.y - source.y) * off,
        position.z + (muzzle.z - source.z) * off,
        BALL_RADIUS * full,
        velocity,
        STRETCH,
        hue,
      );
    }
    const { positions, velocities, sizes, ages, hues } = droplets;
    for (let i = 0; i < droplets.count; i++) {
      this.#velocity.x = velocities[3 * i] as number;
      this.#velocity.y = velocities[3 * i + 1] as number;
      this.#velocity.z = velocities[3 * i + 2] as number;
      const age = ages[i] as number;
      this.#add(
        positions[3 * i] as number,
        positions[3 * i + 1] as number,
        positions[3 * i + 2] as number,
        (sizes[i] as number) * (1 - age * age * age),
        this.#velocity,
        DROPLET_STRETCH,
        hues[i] as number,
      );
    }
    this.mesh.visible = this.#count > 0;
    this.mesh.geometry.instanceCount = this.#count;
    for (const attribute of this.#attributes) attribute.needsUpdate = true;
  }

  /** Reused, so that droplets make no garbage. */
  readonly #velocity = { x: 0, y: 0, z: 0 };

  #add(
    x: number,
    y: number,
    z: number,
    radius: number,
    velocity: Vec3,
    stretch: number,
    hue: number,
  ): void {
    if (this.#count === CAPACITY) return;
    const i = this.#count++;
    const speed = Math.max(length(velocity), 1e-6);
    this.#place[4 * i] = x;
    this.#place[4 * i + 1] = y;
    this.#place[4 * i + 2] = z;
    this.#place[4 * i + 3] = radius;
    this.#motion[4 * i] = velocity.x / speed;
    this.#motion[4 * i + 1] = velocity.y / speed;
    this.#motion[4 * i + 2] = velocity.z / speed;
    this.#motion[4 * i + 3] = Math.min(MAX_STRETCH, stretch * speed);
    paintColor(hue, this.#color).toArray(this.#hues, 3 * i);
  }
}

/** A drop with its tail toward +Z and a couple of beads that have come away from it. Radius 1. */
function createBlob(): BufferGeometry {
  const drop = new SphereGeometry(1, 14, 12).rotateX(Math.PI / 2);
  const places = drop.getAttribute('position');
  for (let i = 0; i < places.count; i++) {
    // Narrows to a point behind.
    const taper = 1 - 0.55 * Math.max(0, places.getZ(i)) ** 2;
    places.setXY(i, places.getX(i) * taper, places.getY(i) * taper);
  }
  const bead = (radius: number, x: number, y: number, z: number): BufferGeometry =>
    new SphereGeometry(radius, 8, 6).scale(1, 1, 0.3).translate(x, y, z);
  return mergeGeometries([drop, bead(0.2, 0.12, 0.05, 1.35), bead(0.12, -0.14, -0.1, 1.7)]);
}
