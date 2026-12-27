import {
  CircleGeometry,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import { clamp, type Vec3 } from '../core/math.ts';
import { createRng } from '../core/rng.ts';
import { ease } from '../core/show/spring.ts';
import { prefersReducedMotion } from './motionPreference.ts';

const SPECKS = 1800;
const STREAMS = 5;
const SEED = 23;

/** Seconds for the first of them to gather, and the share of them that have by then. */
const GATHERS_IN = 5;
const FIRST_SHARE = 0.45;
/** Per second: how closely the flock keeps after the player. */
const FOLLOWS = 0.6;
/** Share of its usual speed at which it wheels, for players who would rather things kept still. */
const PACE = prefersReducedMotion ? 0.2 : 1;

const vertexShader = /* glsl */ `
in vec4 luck;

uniform float uTime;
uniform float uGathered;
uniform vec3 uMiddle;

const float STREAMS = ${STREAMS.toFixed(1)};
const float SPECK = 0.12;
const float TAU = 6.2831853;

/**
 * Where a speck is. They keep to a few long streams, which wheel round overhead at different heights and
 * rise and fold as they go, like starlings.
 */
vec3 placeAt(float time) {
  float stream = floor(luck.x * STREAMS);
  float side = fract(luck.x * STREAMS) - 0.5;
  // Bunched toward the middle of the stream, and drawn out along it.
  float along = (luck.y - 0.5) * (1.0 + 0.8 * luck.w);
  float across = (luck.z - 0.5) * abs(side) * 2.0;
  float bulge = 1.0 - along * along;
  float radius = 26.0 + 11.0 * stream;
  float angle = stream * 2.4 + along * 2.6 + time * 5.5 / radius;
  float out_ = radius + 16.0 * across * bulge + 6.0 * sin(2.0 * angle + 0.4 * time + stream);
  float height = 27.0 + 4.0 * stream + 9.0 * side * bulge
    + 6.0 * sin(1.7 * along + 0.55 * time + 2.0 * stream) + 3.0 * sin(3.0 * angle - 0.3 * time);
  return uMiddle + vec3(out_ * cos(angle), height, out_ * sin(angle));
}

void main() {
  vec3 place = placeAt(uTime);
  vec4 view = viewMatrix * vec4(place, 1.0);
  vec2 course = (viewMatrix * vec4(placeAt(uTime + 0.05) - place, 0.0)).xy;
  vec2 along = normalize(course + vec2(1e-5, 0.0));
  float size = SPECK * (0.6 + 0.8 * luck.z) * smoothstep(luck.w, luck.w + 0.08, uGathered * 1.08);
  vec2 corner = position.x * along * 2.8 + position.y * vec2(-along.y, along.x);
  gl_Position = projectionMatrix * (view + vec4(corner * size * (1.0 + 0.01 * length(view.xyz)), 0.0, 0.0));
}
`;

const fragmentShader = /* glsl */ `
precision mediump float;
out vec4 fragColor;
void main() { fragColor = linearToOutputTexel(vec4(vec3(0.42), 1.0)); }
`;

/** Grey specks wheeling high overhead, from which the darts come. There are more as it gets worse. */
export class FlockView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly #uniforms = {
    uTime: { value: 0 },
    uGathered: { value: 0 },
    uMiddle: { value: new Vector3() },
  };

  constructor() {
    const rng = createRng(SEED);
    const speck = new CircleGeometry(1, 6);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(speck.getIndex());
    geometry.setAttribute('position', speck.getAttribute('position'));
    const luck = Float32Array.from({ length: 4 * SPECKS }, () => rng.next());
    geometry.setAttribute('luck', new InstancedBufferAttribute(luck, 4));
    geometry.instanceCount = SPECKS;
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
    // Behind everything, so that it costs nothing where something hides it.
    this.mesh.renderOrder = 2;
  }

  /** Puts it over the player, for when it first appears. */
  centre({ x, y, z }: Vec3): void {
    this.#uniforms.uMiddle.value.set(x, y, z);
  }

  /** `seconds` is since the swarm began, and `dt` since the last frame. */
  update(seconds: number, intensity: number, eyes: Vec3, dt: number): void {
    const { uTime, uGathered, uMiddle } = this.#uniforms;
    const first = FIRST_SHARE * clamp(seconds / GATHERS_IN, 0, 1);
    uTime.value = seconds * PACE;
    uGathered.value = first + (1 - FIRST_SHARE) * intensity;
    const { value: middle } = uMiddle;
    middle.x = ease(middle.x, eyes.x, FOLLOWS, dt);
    middle.y = ease(middle.y, eyes.y, FOLLOWS, dt);
    middle.z = ease(middle.z, eyes.z, FOLLOWS, dt);
  }
}
