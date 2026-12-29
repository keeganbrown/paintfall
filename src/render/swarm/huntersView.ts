import {
  DynamicDrawUsage,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LatheGeometry,
  Mesh,
  ShaderMaterial,
  Vector2,
} from 'three';
import type { Vec3 } from '../../core/math.ts';
import { HUNTER_RADIUS } from '../../core/swarm/hunter.ts';
import type { MutableVec } from '../../core/swarm/mutableVec.ts';
import { MOST_HUNTERS } from '../../core/swarm/swarm.ts';
import { FLOCK_GREY, INK_RED } from '../palette.ts';

/** Length of the tail, in radii of the drop. */
const TAIL = 5;
/** GLSL for how much larger than life things are drawn, given how far off they are in metres. */
export const SPECK_LARGER = '(1.0 + 0.012 * far)';
export const HUNTER_LARGER = '(1.0 + 0.05 * far)';

/** One of them as it is drawn. */
export type Seen = { number: number; at: MutableVec; velocity: Vec3; redness: number };

const vertexShader = /* glsl */ `
in vec3 place;
in vec3 course;
in float redness;

out vec3 vNormalWorld;
out vec3 vToEye;
out float vRedness;

const float RADIUS = ${HUNTER_RADIUS.toFixed(3)};
/** As big as a speck of the flock, at first. */
const float SPECK = 0.12;

void main() {
  vec3 side = normalize(cross(course, abs(course.y) < 0.95 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  mat3 heading = mat3(side, cross(side, course), -course);
  float far = distance(cameraPosition, place);
  float grown = smoothstep(0.0, 0.8, redness);
  vec3 local = position;
  // At first it is as long as it is wide twice over, like the rest. Then it is drawn out into a drop.
  local.z -= max(position.z, 0.0) * mix(0.55, 0.0, grown);
  vec3 world = place + heading * local * mix(SPECK, RADIUS, grown) * mix(${SPECK_LARGER}, ${HUNTER_LARGER}, grown);
  vNormalWorld = heading * normal;
  vToEye = cameraPosition - world;
  vRedness = redness;
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
in vec3 vNormalWorld;
in vec3 vToEye;
in float vRedness;
out vec4 fragColor;

uniform vec3 uRed;
uniform vec3 uGrey;

void main() {
  vec3 normal = normalize(vNormalWorld);
  vec3 toEye = normalize(vToEye);
  // Wet, in a white room.
  float sky = 0.5 + 0.5 * normal.y;
  float edge = pow(1.0 - clamp(dot(normal, toEye), 0.0, 1.0), 3.0);
  float glint = smoothstep(0.8, 0.96, reflect(-toEye, normal).y);
  vec3 wet = uRed * mix(0.5, 1.05, sky) + 0.06 * edge + 0.35 * glint;
  fragColor = linearToOutputTexel(vec4(mix(uGrey, wet, smoothstep(0.1, 0.9, vRedness)), 1.0));
}
`;

/** Those that have left the flock, in one call. */
export class HuntersView {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  readonly #place = shared(3);
  readonly #course = shared(3);
  readonly #redness = shared(1);

  constructor() {
    const drop = createDrop();
    const geometry = new InstancedBufferGeometry();
    geometry.setIndex(drop.getIndex());
    geometry.setAttribute('position', drop.getAttribute('position'));
    geometry.setAttribute('normal', drop.getAttribute('normal'));
    geometry.setAttribute('place', this.#place);
    geometry.setAttribute('course', this.#course);
    geometry.setAttribute('redness', this.#redness);
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader,
        fragmentShader,
        uniforms: { uRed: { value: INK_RED }, uGrey: { value: FLOCK_GREY } },
      }),
    );
    this.mesh.frustumCulled = false;
  }

  update(seen: readonly Seen[]): void {
    seen.forEach(({ at, velocity: v, redness }, i) => {
      const speed = Math.max(Math.hypot(v.x, v.y, v.z), 1e-6);
      this.#place.setXYZ(i, at.x, at.y, at.z);
      this.#course.setXYZ(i, v.x / speed, v.y / speed, v.z / speed);
      this.#redness.setX(i, redness);
    });
    this.mesh.visible = seen.length > 0;
    this.mesh.geometry.instanceCount = seen.length;
    for (const attribute of [this.#place, this.#course, this.#redness])
      attribute.needsUpdate = true;
  }
}

const shared = (width: number): InstancedBufferAttribute =>
  new InstancedBufferAttribute(new Float32Array(width * MOST_HUNTERS), width).setUsage(
    DynamicDrawUsage,
  );

/** With its tail toward +Z. */
function createDrop(): LatheGeometry {
  const nose = [0, 0.35, 0.75, 1.15, 1.57].map(
    (angle) => new Vector2(Math.max(Math.sin(angle), 1e-3), -Math.cos(angle)),
  );
  const tail = [0.06, 0.14, 0.26, 0.42, 0.65, 1].map(
    (along) => new Vector2(Math.max((1 - along) ** 2.4, 1e-3), along * TAIL),
  );
  return new LatheGeometry([...nose, ...tail], 16).rotateX(Math.PI / 2) as LatheGeometry;
}
