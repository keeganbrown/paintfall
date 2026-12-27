import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector3,
} from 'three';
import type { HandName } from '../core/player/bodyInput.ts';
import { INK } from './palette.ts';

const ALONG = 28;
const ACROSS = 10;

const vertexShader = /* glsl */ `
/** 0 for the left wing and 1 for the right. */
attribute float wing;

uniform vec3 uShoulder[2];
uniform vec3 uWrist[2];
uniform vec3 uHip[2];
uniform vec3 uBow;
uniform float uOpen;
uniform float uTime;
uniform float uSpeed;

/** From shoulder to wrist, and from the leading edge back to the hem. */
varying vec2 vAt;
varying float vFacing;

/** Where a bit of cloth hangs. */
vec3 hang(vec2 at, int side) {
  vec3 shoulder = uShoulder[side];
  vec3 wrist = uWrist[side];
  vec3 hip = uHip[side];
  vec3 arm = mix(shoulder, wrist, at.x) + uBow * uOpen * sin(3.14159 * at.x);
  // The hem is cut in a curve, up toward the armpit, so that it never hides what is below.
  vec3 hem = mix(hip, wrist, at.x) + (shoulder - hip) * 0.16 * sin(3.14159 * at.x);
  vec3 cloth = mix(arm, hem, at.y * uOpen);

  // Air fills it from below, and runs down it in ripples that grow toward the hem.
  vec3 up = normalize(cross(wrist - shoulder, hip - shoulder)) * (side == 0 ? 1.0 : -1.0);
  float belly = sin(3.14159 * at.x) * sin(3.14159 * min(1.0, at.y * 0.8));
  float ripple = sin(at.y * 9.0 - uTime * 17.0 + at.x * 5.0) * 0.6
    + sin(at.y * 5.0 - uTime * 11.0 - at.x * 9.0) * 0.4;
  float loose = at.y * at.y * sin(3.14159 * at.x);
  return cloth + up * uOpen * (0.075 * belly + 0.016 * uSpeed * ripple * loose);
}

void main() {
  int side = int(wing + 0.5);
  vAt = position.xy;
  vec3 here = hang(vAt, side);
  vec3 along = hang(vAt + vec2(0.02, 0.0), side) - here;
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
varying float vFacing;

/** A line of stitching this far from here, about as wide as "width". */
float seam(float gap, float width) {
  float soft = fwidth(gap);
  return 1.0 - smoothstep(width - soft, width + soft, abs(gap));
}

void main() {
  // Cloth is darker where it is seen edge on, which is what shows its folds.
  float cloth = mix(0.44, 0.17, smoothstep(0.0, 0.85, vFacing));
  float ribs = max(seam(vAt.x - 0.36, 0.004), seam(vAt.x - 0.68, 0.004)) * 0.22;
  float edge = seam(vAt.y, 0.035) * 0.75;
  float hem = seam(1.0 - vAt.y, 0.012) * 0.35;
  float alpha = max(max(cloth + ribs, edge), cloth + hem);
  // Fades toward the body, which is not there to sew it to.
  alpha *= smoothstep(0.0, 0.2, vAt.x) * smoothstep(0.0, 0.25, uOpen);
  gl_FragColor = vec4(uInk, alpha);
  #include <colorspace_fragment>
}
`;

type Corners = Readonly<{ shoulder: Vector3; wrist: Vector3; hip: Vector3 }>;

/** Cloth between the arms and the body, for gliding. Both wings are drawn in one call. */
export class WingsView {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  readonly #uniforms = {
    uInk: { value: INK },
    uShoulder: { value: [new Vector3(), new Vector3()] },
    uWrist: { value: [new Vector3(), new Vector3()] },
    uHip: { value: [new Vector3(), new Vector3()] },
    uBow: { value: new Vector3() },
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

  /** The points a wing hangs from, to be set each frame. */
  cornersOf(hand: HandName): Corners {
    const side = hand === 'left' ? 0 : 1;
    const { uShoulder, uWrist, uHip } = this.#uniforms;
    return {
      shoulder: uShoulder.value[side] as Vector3,
      wrist: uWrist.value[side] as Vector3,
      hip: uHip.value[side] as Vector3,
    };
  }

  /** How far, and which way, the leading edge curves out ahead of a straight arm. */
  get bow(): Vector3 {
    return this.#uniforms.uBow.value;
  }

  /** `open` is from 0 (rolled up against the arm) to 1; `speed` is from 0 to 1 at a full glide. */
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
        places.push(i / ALONG, j / ACROSS, 0);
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
