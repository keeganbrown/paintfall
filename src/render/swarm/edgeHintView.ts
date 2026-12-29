import {
  BufferGeometry,
  Float32BufferAttribute,
  GLSL3,
  Mesh,
  ShaderMaterial,
  Vector2,
} from 'three';
import { findUnseen, type Hint, type Onlooker } from '../../core/show/edgeHint.ts';
import { ease } from '../../core/spring.ts';
import type { Hunter } from '../../core/swarm/hunter.ts';
import { INK_RED } from '../palette.ts';

const SEGMENTS = 24;
/** Metres in front of the eyes. */
const AHEAD = 1.6;
/** Drawn over the world, so that nothing the player has their face against can hide it. */
const RENDER_ORDER = 19;
/** Per second: how quickly it shows and goes, and swings round. It must never flicker. */
const RATE = { shows: 9, goes: 4, turns: 12 };
const BARELY = 0.01;

const vertexShader = /* glsl */ `
/** Half the width and height of what can be seen, one metre away. */
uniform vec2 uEdge;
uniform float uAngle;
uniform float uUrgency;

const float SWEEP = 0.34;
const float THINNEST = 0.012;
const float THICKEST = 0.045;

/** 'position' is how far along the stroke, from -1 to 1, and which edge of it, 0 or 1. */
void main() {
  float angle = uAngle + position.x * SWEEP * (0.7 + 0.5 * uUrgency);
  // Like a brush stroke: fattest in the middle, and inward from the edge.
  float body = 1.0 - position.x * position.x;
  float inward = position.y * mix(THINNEST, THICKEST, uUrgency) * body;
  vec2 outward = vec2(cos(angle), sin(angle));
  vec2 place = outward * uEdge - outward * inward;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vec3(place, -1.0) * ${AHEAD.toFixed(1)}, 1.0);
}
`;

const fragmentShader = /* glsl */ `
precision mediump float;
uniform vec3 uRed;
uniform float uShown;
out vec4 fragColor;
void main() { fragColor = linearToOutputTexel(vec4(uRed, 0.85 * uShown)); }
`;

/** A stroke of red at the edge of the view, on the side that something unseen is coming from. */
export class EdgeHintView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #uniforms = {
    uEdge: { value: new Vector2(1, 1) },
    uAngle: { value: 0 },
    uUrgency: { value: 0 },
    uShown: { value: 0 },
    uRed: { value: INK_RED },
  };

  constructor() {
    this.mesh = new Mesh(
      createStroke(),
      new ShaderMaterial({
        glslVersion: GLSL3,
        vertexShader,
        fragmentShader,
        uniforms: this.#uniforms,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = RENDER_ORDER;
  }

  update(hunters: readonly Hunter[], onlooker: Onlooker, dt: number): void {
    const hint = findUnseen(hunters, onlooker);
    this.#show(hint, dt);
    const { eyes, facing } = onlooker;
    this.#uniforms.uEdge.value.set(onlooker.halfWidth, onlooker.halfHeight);
    this.mesh.position.set(eyes.x, eyes.y, eyes.z);
    this.mesh.quaternion.set(facing.x, facing.y, facing.z, facing.w);
  }

  #show(hint: Hint | null, dt: number): void {
    const { uAngle, uShown, uUrgency } = this.#uniforms;
    if (hint) {
      // It appears where it is needed, but swings round from there rather than jump.
      const off = hint.angle - uAngle.value;
      const turn = off - 2 * Math.PI * Math.round(off / (2 * Math.PI));
      const isNew = uShown.value < BARELY;
      uAngle.value += isNew ? turn : turn * (1 - ease(1, 0, RATE.turns, dt));
      uUrgency.value = ease(uUrgency.value, hint.urgency, RATE.turns, dt);
    }
    uShown.value = ease(uShown.value, hint ? 1 : 0, hint ? RATE.shows : RATE.goes, dt);
    this.mesh.visible = uShown.value >= BARELY;
  }
}

/** Points in pairs, one on each edge of the stroke. */
function createStroke(): BufferGeometry {
  const places: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    const along = (2 * i) / SEGMENTS - 1;
    places.push(along, 0, 0, along, 1, 0);
    if (i < SEGMENTS) indices.push(2 * i, 2 * i + 2, 2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 3);
  }
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(places, 3))
    .setIndex(indices);
}
