import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  GLSL3,
  Mesh,
  ShaderMaterial,
} from 'three';
import { PATCH_POINTS, PATCH_RINGS, PATCH_SPOKES, PatchLayer } from '../core/show/groundPatch.ts';
import type { Terrain } from '../core/world/surface.ts';
import { BLAST_RADIUS, type Dart } from '../core/world/swarm.ts';
import { DARTS_DRAWN, NEVER, placeOf } from './dartsView.ts';
import { DANGER_RED } from './palette.ts';

const vertexShader = /* glsl */ `
/** Which way this point is from the middle of its mark, times how far, in radii of its patch. */
in vec2 offset;
/** When its dart was let loose, and how many seconds that is in the air. */
in vec2 flight;

out vec2 vOffset;
flat out float vFlown;
flat out float vSplashed;

uniform float uTime;

/** Patches are this much bigger than the marks on them. */
const float OVERSIZE = ${(1 / Math.cos(Math.PI / PATCH_SPOKES)).toFixed(4)};
const float AFTERGLOW = 0.36;
/** Drawn as if this much nearer the eye, as it cuts across the corners of steps. */
const float LIFT = 0.25;
const float MAX_SHARE = 0.25;

void main() {
  float age = uTime - flight.x;
  vOffset = offset * OVERSIZE;
  vFlown = age / flight.y;
  vSplashed = (age - flight.y) / AFTERGLOW;
  vec4 view = viewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  vec4 nearer = projectionMatrix * vec4(view.xy, view.z + min(LIFT, -view.z * MAX_SHARE), 1.0);
  gl_Position.z = nearer.z / nearer.w * gl_Position.w;
  if (vFlown < 0.0 || vSplashed > 1.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision highp float;
in vec2 vOffset;
flat in float vFlown;
flat in float vSplashed;
out vec4 fragColor;

uniform vec3 uRed;

/** How far a mark hides the paint under it. */
const float VEIL = 0.45;

/** A line round the middle, with edges as soft as \`blur\`. */
float line(float out_, float radius, float width, float blur) {
  return 1.0 - smoothstep(width, width + blur, abs(out_ - radius));
}

void main() {
  float reach = length(vOffset);
  float pixel = fwidth(reach);
  if (reach > 1.0) discard;

  // Its edge is as far as the blast will reach, and its middle is where the dart will hit. Both sharpen
  // as a shadow does while what casts it comes down.
  float near = clamp(vFlown, 0.0, 1.0);
  float blur = mix(0.5, 0.015, near) + pixel;
  float zone = 0.05 + 0.13 * near * near;
  float edge = line(reach, 0.965, 0.022 * near, blur) * mix(0.1, 0.75, near * near);
  float heart = (1.0 - smoothstep(0.0, blur, reach - 0.26 * near)) * mix(0.3, 0.95, near);
  float red = max(edge, heart);
  float shown = smoothstep(0.0, 0.2, vFlown);
  if (vSplashed > 0.0) {
    // Then the blast runs out to the edge, thinning as it goes, and the rest fades after it. Nothing
    // this large and red may vanish in one frame, or many of them would flicker.
    float left = 1.0 - vSplashed;
    float radius = 0.965 * (1.0 - left * left * left);
    red = max(edge * left * left, line(reach, radius, 0.05 * left, 0.03 + pixel) * left);
    shown = left * left;
  }

  // The red lies on a milky veil, which cannot be seen on white, and lifts it clear of any paint.
  vec3 veil = mix(vec3(1.0), uRed, zone / VEIL);
  float under = VEIL * shown * (1.0 - smoothstep(1.0 - pixel, 1.0, reach));
  red *= vSplashed > 0.0 ? 1.0 : shown;
  float amount = under + red * (1.0 - under);
  vec3 color = (veil * under * (1.0 - red) + uRed * red) / max(amount, 1e-4);
  fragColor = linearToOutputTexel(vec4(color, amount));
}
`;

/** Enough to keep up with the swarm at its worst: half a mark a frame. */
const SPOKES_PER_FRAME = PATCH_SPOKES / 2;
/** Seconds after a dart is let loose. */
const LAID_WITHIN = 0.12;

type Unfinished = Readonly<{ dart: Dart; layer: PatchLayer }>;

/** So that the straight edges of a patch stay outside the round edge of its mark. */
const PATCH_RADIUS = BLAST_RADIUS / Math.cos(Math.PI / PATCH_SPOKES);

/**
 * Where the swarm's darts are going to burst, and how far the blast will reach. Marks follow whatever
 * they are on, which is felt for once, when a dart is let loose. One draw call.
 */
export class MarksView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #places = new Float32BufferAttribute(3 * PATCH_POINTS * DARTS_DRAWN, 3);
  readonly #offsets = new Float32BufferAttribute(2 * PATCH_POINTS * DARTS_DRAWN, 2);
  readonly #flights = new Float32BufferAttribute(2 * PATCH_POINTS * DARTS_DRAWN, 2);
  readonly #unfinished: Unfinished[] = [];
  readonly #points = {
    places: this.#places.array as Float32Array,
    offsets: this.#offsets.array as Float32Array,
  };
  readonly #uniforms = { uTime: { value: 0 }, uRed: { value: DANGER_RED } };

  constructor() {
    const geometry = new BufferGeometry()
      .setAttribute('position', this.#places)
      .setAttribute('offset', this.#offsets)
      .setAttribute('flight', this.#flights)
      .setIndex(indicesOf(DARTS_DRAWN));
    this.mesh = new Mesh(
      geometry,
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader,
        fragmentShader,
        uniforms: this.#uniforms,
        transparent: true,
        depthWrite: false,
        side: DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.clear();
  }

  add(dart: Dart, terrain: Terrain): void {
    const first = placeOf(dart) * PATCH_POINTS;
    const spot = { at: dart.at, normal: dart.normal, radius: PATCH_RADIUS };
    this.#unfinished.push({ dart, layer: new PatchLayer(terrain, spot, this.#points, first) });
  }

  /**
   * Does a little of the feeling about each frame, which nobody sees, as marks take a while to show. Any
   * that ought to be showing by now, because frames are few, are finished at once.
   */
  #layMore(time: number): void {
    for (let i = 0; ; i++) {
      const [next] = this.#unfinished;
      if (!next) return;
      const { dart, layer } = next;
      if (i >= SPOKES_PER_FRAME && time < dart.loosedAt + LAID_WITHIN) return;
      layer.layNextSpoke();
      if (!layer.isDone) continue;
      this.#unfinished.shift();
      this.#show(dart);
    }
  }

  #show(dart: Dart): void {
    const first = placeOf(dart) * PATCH_POINTS;
    for (let i = first; i < first + PATCH_POINTS; i++) {
      this.#flights.setXY(i, dart.loosedAt, dart.flightTime);
    }
    for (const attribute of [this.#places, this.#offsets, this.#flights]) {
      attribute.addUpdateRange(first * attribute.itemSize, PATCH_POINTS * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }

  clear(): void {
    this.#unfinished.length = 0;
    for (let i = 0; i < this.#flights.count; i++) this.#flights.setXY(i, NEVER, 1);
    this.#flights.clearUpdateRanges();
    this.#flights.needsUpdate = true;
  }

  update(time: number): void {
    this.#layMore(time);
    this.#uniforms.uTime.value = time;
  }
}

/** Triangles joining the points of each patch. */
function indicesOf(patches: number): number[] {
  const indices: number[] = [];
  for (let patch = 0; patch < patches; patch++) {
    const first = patch * PATCH_POINTS;
    const point = (ring: number, spoke: number): number =>
      ring < 0 ? first : first + 1 + ring * PATCH_SPOKES + (spoke % PATCH_SPOKES);
    PATCH_RINGS.forEach((_, ring) => {
      for (let spoke = 0; spoke < PATCH_SPOKES; spoke++) {
        const [a, b] = [point(ring - 1, spoke), point(ring - 1, spoke + 1)];
        const [c, d] = [point(ring, spoke), point(ring, spoke + 1)];
        indices.push(a, c, d);
        if (ring > 0) indices.push(a, d, b);
      }
    });
  }
  return indices;
}
