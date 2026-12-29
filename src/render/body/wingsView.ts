import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { Vec3 } from '../../core/math.ts';
import type { HandName } from '../../core/player/bodyInput.ts';
import { INK } from '../palette.ts';

const ALONG = 40;
const ACROSS = 14;
/** Share of the way from root to tip at which the hand holds the leading edge. */
const HAND_AT = 0.68;

const vertexShader = /* glsl */ `
/** 0 for the left wing and 1 for the right. */
attribute float wing;

uniform vec3 uRoot[2];
uniform vec3 uHand[2];
uniform vec3 uTip[2];
uniform vec3 uAhead;
uniform float uBow;
uniform float uRootChord;
uniform float uOpen;
uniform float uTime;
uniform float uSpeed;

/** From root to tip, and from the leading edge back to the hem. */
varying vec2 vAt;
/** Metres of cloth from the leading edge to the hem here. */
varying float vChord;
varying float vFacing;

const float HAND_AT = ${HAND_AT};
const float PI = 3.14159;

vec3 bend(vec3 a, vec3 b, vec3 c, float t) { return mix(mix(a, b, t), mix(b, c, t), t); }

/** A swept curve from the root, through the hand, and on past it to the tip. */
vec3 leadingEdge(float along, int side) {
  vec3 root = uRoot[side];
  vec3 hand = uHand[side];
  vec3 crest = mix(root, hand, 0.6) + uAhead * uBow;
  if (along < HAND_AT) return bend(root, crest, hand, along / HAND_AT);
  // Sets off from the hand the way the curve before it arrived.
  vec3 onward = hand + (hand - crest) * 0.45;
  return bend(hand, onward, uTip[side], (along - HAND_AT) / (1.0 - HAND_AT));
}

/** Ribs run back from here, and the hem is cut in shallow curves from one to the next. */
float chordAt(float along) {
  float tapered = uRootChord * mix(1.0, 0.24, pow(along, 1.25));
  float betweenRibs = abs(sin(PI * along * 5.0));
  return tapered * (1.0 - 0.13 * betweenRibs) * uOpen;
}

/** Where a bit of cloth hangs. One smooth sheet, near level, so that it never crosses itself. */
vec3 hang(vec2 at, int side) {
  float chord = chordAt(at.x);
  // Air fills it from below, and runs down it in ripples that grow toward the hem.
  float belly = 0.07 * sin(PI * pow(at.y, 0.7)) * uOpen;
  float ripple = sin(at.y * 7.0 - uTime * 15.0 + at.x * 6.0) * 0.6
    + sin(at.y * 4.0 - uTime * 9.0 - at.x * 11.0) * 0.4;
  float loose = at.y * at.y * abs(sin(PI * at.x * 5.0));
  float lift = belly + 0.016 * uSpeed * ripple * loose - 0.1 * chord * at.y;
  return leadingEdge(at.x, side) - uAhead * chord * at.y + vec3(0.0, lift, 0.0);
}

void main() {
  int side = int(wing + 0.5);
  vAt = position.xy;
  vChord = chordAt(vAt.x);
  vec3 here = hang(vAt, side);
  vec3 along = hang(vAt + vec2(0.01, 0.0), side) - here;
  vec3 back = hang(vAt + vec2(0.0, 0.02), side) - here;
  vec4 view = modelViewMatrix * vec4(here, 1.0);
  vec3 normal = normalMatrix * cross(along, back);
  vFacing = abs(dot(normalize(normal), normalize(view.xyz)));
  gl_Position = projectionMatrix * view;
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uInk;
uniform float uOpen;
varying vec2 vAt;
varying float vChord;
varying float vFacing;

/** A line this many metres wide, "gap" metres from here. */
float line(float gap, float width) {
  float soft = max(fwidth(gap), 1e-5);
  return 1.0 - smoothstep(width * 0.5 - soft, width * 0.5 + soft, abs(gap));
}

void main() {
  // Cloth is darker where it is seen edge on, which is what shows its shape.
  float cloth = mix(0.3, 0.12, smoothstep(0.0, 0.7, vFacing));
  float fromRib = abs(fract(vAt.x * 5.0 + 0.5) - 0.5) / 5.0;
  float ribs = line(fromRib, 0.0045) * 0.3 * smoothstep(1.0, 0.75, vAt.y);
  float spar = line(vAt.y * vChord, 0.026) * 0.85;
  float hem = line((1.0 - vAt.y) * vChord, 0.008) * 0.25;
  float alpha = max(cloth + max(ribs, hem), spar);
  // Fades toward the body, which is not there to sew it to.
  alpha *= smoothstep(0.0, 0.16, vAt.x) * smoothstep(0.1, 0.5, uOpen);
  gl_FragColor = vec4(uInk, alpha);
  #include <colorspace_fragment>
}
`;

type Corners = Readonly<{ root: Vector3; hand: Vector3; tip: Vector3 }>;

/** How the wings are cut. Metres. */
export type WingCut = Readonly<{
  /** Which way the player's body faces. */
  ahead: Vec3;
  /** How far the leading edge curves out ahead between the body and the hand. */
  bow: number;
  /** From front to back, beside the body. */
  rootChord: number;
}>;

/** Cloth wings, held out by the hands, for gliding. Both are drawn in one call. */
export class WingsView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #uniforms = {
    uInk: { value: INK },
    uRoot: { value: [new Vector3(), new Vector3()] },
    uHand: { value: [new Vector3(), new Vector3()] },
    uTip: { value: [new Vector3(), new Vector3()] },
    uAhead: { value: new Vector3() },
    uBow: { value: 0 },
    uRootChord: { value: 0 },
    uOpen: { value: 0 },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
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
    this.mesh = new Mesh(createCloth(), material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** The points on a wing's leading edge, to be set each frame. */
  cornersOf(hand: HandName): Corners {
    const side = hand === 'left' ? 0 : 1;
    const { uRoot, uHand, uTip } = this.#uniforms;
    return {
      root: uRoot.value[side] as Vector3,
      hand: uHand.value[side] as Vector3,
      tip: uTip.value[side] as Vector3,
    };
  }

  cut({ ahead, bow, rootChord }: WingCut): void {
    this.#uniforms.uAhead.value.set(ahead.x, ahead.y, ahead.z);
    this.#uniforms.uBow.value = bow;
    this.#uniforms.uRootChord.value = rootChord;
  }

  /** `open` is from 0 (rolled up along the arm) to 1; `speed` is from 0 to 1 at a full glide. */
  update(open: number, speed: number, time: number): void {
    this.mesh.visible = open > 0.01;
    this.#uniforms.uOpen.value = open;
    this.#uniforms.uSpeed.value = speed;
    this.#uniforms.uTime.value = time;
  }
}

/** Two grids of unit square cloth, whose places the shader works out. */
function createCloth(): BufferGeometry {
  const places: number[] = [];
  const wings: number[] = [];
  const indices: number[] = [];
  for (const wing of [0, 1]) {
    const first = wings.length;
    for (let i = 0; i <= ALONG; i++) {
      for (let j = 0; j <= ACROSS; j++) {
        // Closest together at the front, where the cloth curves most.
        places.push(i / ALONG, (j / ACROSS) ** 1.8, 0);
        wings.push(wing);
      }
    }
    for (let i = 0; i < ALONG; i++) {
      for (let j = 0; j < ACROSS; j++) {
        const a = first + i * (ACROSS + 1) + j;
        const b = a + ACROSS + 1;
        indices.push(a, a + 1, b, b, a + 1, b + 1);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(places, 3));
  geometry.setAttribute('wing', new Float32BufferAttribute(wings, 1));
  geometry.setIndex(indices);
  return geometry;
}
