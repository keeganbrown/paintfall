import {
  DoubleSide,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import { length, smoothstep, type Vec3 } from '../../core/math.ts';
import { GLIDE_SPEED, WALK_SPEED } from '../../core/player/tuning.ts';
import { createRng } from '../../core/rng.ts';
import { ease } from '../../core/spring.ts';

const STREAKS = 100;
const SEED = 7;
/** Streaks fill a cube this wide, centred on the head, and wrap around as it moves. */
const RANGE = 16;
const MIN_SPEED = WALK_SPEED;
const FULL_SPEED = GLIDE_SPEED;
const SHOWN_WHEN_RUNNING = 0.45;
/** Per second: how quickly streaks gather, and how quickly they turn as the player does. */
const GATHERING = 3.5;
const TURNING = 7;
const POINTS_ALONG = 8;

const vertexShader = /* glsl */ `
/** Along the streak, from 0 at the front to 1, and which edge of it, -1 or 1. */
attribute vec2 at;
attribute vec4 anchor;

uniform vec3 uHead;
uniform vec3 uVelocity;
uniform float uStrength;

varying float vStrength;
varying vec2 vAt;

const float RANGE = ${RANGE.toFixed(1)};

void main() {
  // The copy of this streak, out of an endless grid of them, that is nearest the head.
  vec3 middle = anchor.xyz + RANGE * round((uHead - anchor.xyz) / RANGE);
  float speed = max(length(uVelocity), 0.001);
  vec3 ahead = uVelocity / speed;
  vec3 fromHead = middle - uHead;

  // Never near the player's line of flight, where it would cross their hands or where they are going.
  float aside = length(fromHead - ahead * dot(fromHead, ahead));
  float clear = smoothstep(1.0, 2.6, aside);
  // Nor near the edge of the cube, where it would be seen to jump across.
  vec3 gap = abs(fromHead) / (0.5 * RANGE);
  float inside = 1.0 - smoothstep(0.6, 0.95, max(gap.x, max(gap.y, gap.z)));

  float span = speed * mix(0.12, 0.26, anchor.w);
  vec3 place = middle + ahead * span * (0.5 - at.x);
  vec3 toEye = cameraPosition - place;
  vec3 across = normalize(cross(ahead, toEye));
  // Wider further off, so that it stays about as wide on the screen, and tapered like a brushstroke.
  float taper = sin(3.14159 * pow(at.x, 0.7));
  float width = (0.002 + 0.0034 * length(toEye)) * mix(0.7, 1.3, anchor.w) * taper;
  vStrength = uStrength * clear * inside * mix(0.45, 1.0, anchor.w);
  vAt = at;
  gl_Position = projectionMatrix * viewMatrix * vec4(place + across * at.y * width, 1.0);
}
`;

const fragmentShader = /* glsl */ `
varying float vStrength;
varying vec2 vAt;

void main() {
  // Soft at its edges as well as its ends: a breath of air, not a scratch.
  float across = 1.0 - vAt.y * vAt.y;
  float ends = smoothstep(0.0, 0.35, vAt.x) * (1.0 - smoothstep(0.45, 1.0, vAt.x));
  gl_FragColor = vec4(vec3(0.2, 0.2, 0.24), 0.4 * ends * across * across * vStrength);
  #include <colorspace_fragment>
}
`;

/**
 * Streaks of air rushing past. In a blank white world nothing else shows that you are moving, so
 * without these running and gliding feel like standing still.
 */
export class WindView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly #uniforms = {
    uHead: { value: new Vector3() },
    uVelocity: { value: new Vector3() },
    uStrength: { value: 0 },
  };

  constructor() {
    const material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: this.#uniforms,
      transparent: true,
      depthWrite: false,
      side: DoubleSide,
    });
    this.mesh = new Mesh(createStreaks(), material);
    this.mesh.frustumCulled = false;
  }

  update(head: Vec3, velocity: Vec3, isClimbing: boolean, dt: number): void {
    const { uHead, uVelocity, uStrength } = this.#uniforms;
    const speed = isClimbing ? 0 : length(velocity);
    const wanted =
      SHOWN_WHEN_RUNNING * smoothstep(MIN_SPEED, MIN_SPEED + 3, speed) +
      (1 - SHOWN_WHEN_RUNNING) * smoothstep(MIN_SPEED + 3, FULL_SPEED, speed);
    uStrength.value = ease(uStrength.value, wanted, GATHERING, dt);
    this.mesh.visible = uStrength.value > 0.01;
    uHead.value.set(head.x, head.y, head.z);
    // As the player stops, streaks fade where they are rather than shrinking away.
    if (wanted === 0) return;
    const turn = ease(1, 0, TURNING, dt);
    const { x, y, z } = uVelocity.value;
    uVelocity.value.set(
      velocity.x + (x - velocity.x) * turn,
      velocity.y + (y - velocity.y) * turn,
      velocity.z + (z - velocity.z) * turn,
    );
  }
}

function createStreaks(): InstancedBufferGeometry {
  const at: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < POINTS_ALONG; i++) {
    at.push(i / (POINTS_ALONG - 1), -1, i / (POINTS_ALONG - 1), 1);
    if (i > 0) indices.push(2 * i - 2, 2 * i - 1, 2 * i, 2 * i, 2 * i - 1, 2 * i + 1);
  }
  const rng = createRng(SEED);
  const anchors = Float32Array.from({ length: STREAKS * 4 }, (_, i) =>
    i % 4 === 3 ? rng.next() : rng.range(0, RANGE),
  );
  const geometry = new InstancedBufferGeometry();
  geometry.instanceCount = STREAKS;
  geometry.setAttribute('at', new Float32BufferAttribute(at, 2));
  geometry.setAttribute('anchor', new InstancedBufferAttribute(anchors, 4));
  geometry.setIndex(indices);
  return geometry;
}
