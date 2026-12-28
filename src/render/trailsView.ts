import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  GLSL3,
  Mesh,
  ShaderMaterial,
} from 'three';
import { Trails } from '../core/show/trails.ts';
import type { Hunter } from '../core/world/hunter.ts';
import { MOST_HUNTERS } from '../core/world/swarm.ts';
import { LARGER_FAR_OFF } from './huntersView.ts';
import { INK_RED } from './palette.ts';

/** Room for those of hunters that have just burst, as well. */
const CAPACITY = MOST_HUNTERS + 12;
const POINTS = 16;
const SECONDS = 0.6;
/** How red one must be to leave a trail. */
const SHOWS_AT = 0.4;

const vertexShader = /* glsl */ `
/** Where a point on the line is, and how thick it is there. */
in vec4 place;
/** Which way it goes there. */
in vec3 along;
/** Which side of the line, -1 or 1, and how far down it, from 0 to 1. */
in vec2 edge;

const float WIDTH = 0.045;

void main() {
  vec3 toEye = cameraPosition - place.xyz;
  vec3 across = cross(along, toEye);
  across /= max(length(across), 1e-6);
  float far = length(toEye);
  float width = WIDTH * place.w * smoothstep(0.0, 0.1, edge.y) * ${LARGER_FAR_OFF};
  gl_Position = projectionMatrix * viewMatrix * vec4(place.xyz + across * edge.x * width, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision mediump float;
uniform vec3 uRed;
out vec4 fragColor;
void main() { fragColor = linearToOutputTexel(vec4(uRed, 1.0)); }
`;

/** Thin red lines behind the hunters, drawn as if with a pen that is being lifted. One call. */
export class TrailsView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #trails = new Trails(CAPACITY, POINTS, SECONDS);
  readonly #place = shared(4);
  readonly #along = shared(3);
  /** Those that have turned red. Kept, so that nothing is thrown away. */
  readonly #red: Hunter[] = [];

  constructor() {
    const geometry = new BufferGeometry()
      .setAttribute('place', this.#place)
      .setAttribute('along', this.#along)
      .setAttribute('edge', new Float32BufferAttribute(createEdges(), 2))
      .setIndex(createIndices());
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader,
        fragmentShader,
        uniforms: { uRed: { value: INK_RED } },
        side: DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
  }

  update(hunters: readonly Hunter[], time: number): void {
    this.#red.length = 0;
    for (const hunter of hunters) if (hunter.rednessAt(time) > SHOWS_AT) this.#red.push(hunter);
    this.#trails.follow(this.#red, time);
    const { count, places } = this.#trails;
    for (let i = 0; i < count * POINTS; i++) this.#write(i, places);
    this.mesh.visible = count > 0;
    this.mesh.geometry.setDrawRange(0, 6 * (POINTS - 1) * count);
    this.#place.needsUpdate = true;
    this.#along.needsUpdate = true;
  }

  clear(): void {
    this.#trails.clear();
  }

  /** Every point is there twice, once for each side of the line. */
  #write(point: number, places: Float32Array): void {
    const at = (index: number, axis: number): number => places[4 * index + axis] as number;
    // Which way the line goes there, judged from the point before it, or for the first, the one after.
    const newer = point % POINTS === 0 ? point : point - 1;
    const x = at(newer, 0) - at(newer + 1, 0);
    const y = at(newer, 1) - at(newer + 1, 1);
    const z = at(newer, 2) - at(newer + 1, 2);
    for (let corner = 2 * point; corner < 2 * point + 2; corner++) {
      this.#place.setXYZW(corner, at(point, 0), at(point, 1), at(point, 2), at(point, 3));
      this.#along.setXYZ(corner, x, y, z);
    }
  }
}

const CORNERS = 2 * CAPACITY * POINTS;
const shared = (width: number): BufferAttribute =>
  new BufferAttribute(new Float32Array(width * CORNERS), width).setUsage(DynamicDrawUsage);

const createEdges = (): number[] =>
  Array.from({ length: CORNERS }, (_, corner) => {
    const point = Math.floor(corner / 2) % POINTS;
    return [corner % 2 === 0 ? -1 : 1, point / (POINTS - 1)];
  }).flat();

function createIndices(): number[] {
  const indices: number[] = [];
  for (let trail = 0; trail < CAPACITY; trail++) {
    for (let point = 0; point < POINTS - 1; point++) {
      const a = 2 * (trail * POINTS + point);
      indices.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
    }
  }
  return indices;
}
