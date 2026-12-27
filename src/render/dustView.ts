import {
  DynamicDrawUsage,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import type { Particles } from '../core/show/particles.ts';

const vertexShader = /* glsl */ `
attribute vec3 place;
attribute float size;
attribute float age;
attribute float strength;

varying vec2 vAt;
varying float vStrength;
varying float vHeight;

void main() {
  vAt = position.xy * 2.0;
  // Bursts out, then hangs and thins.
  float grown = size * (0.35 + 0.65 * sqrt(age));
  vec4 view = viewMatrix * vec4(place, 1.0);
  view.xy += position.xy * grown * vec2(1.5, 0.75);
  vHeight = position.y * grown * 0.75;
  vStrength = strength * smoothstep(0.0, 0.08, age) * (1.0 - age) * (1.0 - age);
  gl_Position = projectionMatrix * view;
}
`;

const fragmentShader = /* glsl */ `
varying vec2 vAt;
varying float vStrength;
varying float vHeight;

void main() {
  float puff = pow(max(0.0, 1.0 - dot(vAt, vAt)), 2.0);
  // Gone by the time it meets the ground, or the cut would draw the ground's own shape.
  float clear = smoothstep(0.0, 0.16, vHeight);
  gl_FragColor = vec4(vec3(0.36), 0.4 * puff * clear * vStrength);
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
