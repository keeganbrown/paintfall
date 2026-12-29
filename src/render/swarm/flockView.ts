import {
  CircleGeometry,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import { FLOCK_LUCK, FLOCK_SHADER, FLOCK_SIZE } from '../../core/swarm/flock.ts';
import type { Hunter } from '../../core/swarm/hunter.ts';
import { NEVER, REFILL, type Swarm } from '../../core/swarm/swarm.ts';
import { FLOCK_GREY } from '../palette.ts';
import { SPECK_LARGER } from './huntersView.ts';

const vertexShader = /* glsl */ `
in vec4 luck;
/** When the last speck to have this place left it. */
in float leftAt;

uniform float uTime;
uniform float uGathered;
uniform vec3 uMiddle;

const float SPECK = 0.12;
${FLOCK_SHADER}

void main() {
  vec3 place = placeInFlock(luck, uTime, uMiddle);
  vec4 view = viewMatrix * vec4(place, 1.0);
  vec2 course = (viewMatrix * vec4(placeInFlock(luck, uTime + 0.05, uMiddle) - place, 0.0)).xy;
  vec2 along = normalize(course + vec2(1e-5, 0.0));
  float since = uTime - leftAt;
  float size = SPECK * gathered(luck, uGathered);
  size *= smoothstep(${REFILL.after.toFixed(1)}, ${(REFILL.after + REFILL.over).toFixed(1)}, since);
  float far = length(view.xyz);
  vec2 corner = position.x * along * 2.8 + position.y * vec2(-along.y, along.x);
  gl_Position = projectionMatrix * (view + vec4(corner * size * ${SPECK_LARGER}, 0.0, 0.0));
}
`;

const fragmentShader = /* glsl */ `
precision mediump float;
uniform vec3 uGrey;
out vec4 fragColor;
void main() { fragColor = linearToOutputTexel(vec4(uGrey, 1.0)); }
`;

/** Grey specks wheeling high overhead. Those that have peeled off to hunt are drawn by `HuntersView`. */
export class FlockView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly #leftAt = new InstancedBufferAttribute(new Float32Array(FLOCK_SIZE).fill(NEVER), 1);
  readonly #uniforms = {
    uTime: { value: 0 },
    uGathered: { value: 0 },
    uMiddle: { value: new Vector3() },
    uGrey: { value: FLOCK_GREY },
  };

  constructor() {
    const speck = new CircleGeometry(1, 6);
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(speck.getIndex());
    geometry.setAttribute('position', speck.getAttribute('position'));
    geometry.setAttribute('luck', new InstancedBufferAttribute(FLOCK_LUCK, 4));
    geometry.setAttribute('leftAt', this.#leftAt);
    geometry.instanceCount = FLOCK_SIZE;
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

  /** Leaves a gap where one has left. */
  lose({ speck }: Hunter, age: number): void {
    this.#leftAt.setX(speck, age);
    this.#leftAt.addUpdateRange(speck, 1);
    this.#leftAt.needsUpdate = true;
  }

  clear(): void {
    this.#leftAt.array.fill(NEVER);
    this.#leftAt.clearUpdateRanges();
    this.#leftAt.needsUpdate = true;
  }

  update({ age, gathered, middle }: Swarm): void {
    this.#uniforms.uTime.value = age;
    this.#uniforms.uGathered.value = gathered;
    this.#uniforms.uMiddle.value.set(middle.x, middle.y, middle.z);
  }
}
