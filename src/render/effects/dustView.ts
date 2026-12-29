import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import type { Particles } from '../../core/show/particles.ts';

const vertexShader = /* glsl */ `
attribute vec3 place;
attribute float size;
attribute float age;
attribute float strength;

varying vec2 vAt;
varying float vStrength;
varying float vHeight;

/** Metres; as deep as the biggest pieces. Dust close by keeps behind the player's own hands. */
const float CLEARANCE = 9.0;
const float MAX_SHARE = 0.45;

void main() {
  vAt = position.xy * 2.0;
  // Bursts out, then hangs and thins.
  float grown = size * (0.4 + 0.6 * sqrt(age));
  vec4 view = viewMatrix * vec4(place, 1.0);
  // Billows upward, with only the foot of it below ground.
  vec2 corner = (position.xy + vec2(0.0, 0.22)) * grown * vec2(1.5, 0.85);
  view.xy += corner;
  vHeight = corner.y;
  vStrength = strength * smoothstep(0.0, 0.06, age) * pow(1.0 - age, 1.6);
  gl_Position = projectionMatrix * view;
  // Judged as if nearer than it is, or what has just landed would show as a gap in its own dust.
  vec4 nearer = projectionMatrix * vec4(view.xy, view.z + min(CLEARANCE, -view.z * MAX_SHARE), 1.0);
  gl_Position.z = nearer.z / nearer.w * gl_Position.w;
}
`;

const fragmentShader = /* glsl */ `
varying vec2 vAt;
varying float vStrength;
varying float vHeight;

void main() {
  float puff = pow(max(0.0, 1.0 - dot(vAt, vAt)), 2.0);
  // Gone by the time it meets the ground, or the cut would draw the ground's own shape.
  float clear = smoothstep(0.0, 0.35, vHeight);
  gl_FragColor = vec4(vec3(0.36), 0.36 * puff * clear * vStrength);
  #include <colorspace_fragment>
}
`;

/** Soft puffs of pale dust, in one call. */
export class DustView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly #particles: Particles;
  readonly #attributes: readonly InstancedBufferAttribute[];

  constructor(particles: Particles) {
    this.#particles = particles;
    const quad = new PlaneGeometry(1, 1);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(quad.getIndex());
    geometry.setAttribute('position', quad.getAttribute('position'));
    const { positions, sizes, ages, strengths } = particles;
    const share = (name: string, values: Float32Array, width: number): InstancedBufferAttribute => {
      const attribute = new InstancedBufferAttribute(values, width).setUsage(DynamicDrawUsage);
      geometry.setAttribute(name, attribute);
      return attribute;
    };
    this.#attributes = [
      share('place', positions, 3),
      share('size', sizes, 1),
      share('age', ages, 1),
      share('strength', strengths, 1),
    ];
    const material = new ShaderMaterial({
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    });
    this.mesh = new Mesh(geometry, material);
    this.mesh.frustumCulled = false;
  }

  update(): void {
    this.mesh.visible = this.#particles.count > 0;
    if (!this.mesh.visible) return;
    this.mesh.geometry.instanceCount = this.#particles.count;
    for (const attribute of this.#attributes) attribute.needsUpdate = true;
  }
}
