import {
  type BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  TorusGeometry,
  Vector2,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FIST_PITCH } from '../core/show/handPlacement.ts';
import type { Hopper } from '../core/show/hopper.ts';
import { DRAW_IN_FRONT, InkMaterial } from './inkMaterial.ts';
import { INK } from './palette.ts';
import { NEVER_DIPPED, type Ring, ring, tube } from './tube.ts';

/**
 * The paint gun, modelled on an airbrush: a slim lacquered barrel with a glass bulb of paint on top.
 * The origin is where the hand holds it, and it points along -Z. Metres.
 */

/** Height of the barrel above the hand. */
const BARREL_Y = 0.048;
const MUZZLE_Z = -0.196;
/** The tip is always wet, for this many metres. */
const WET_TIP = 0.011;
const LACQUER_GLOSS = 1;
const SIDES = 28;

const HOPPER_AT = new Vector3(0, BARREL_Y + 0.048, -0.034);
const HOPPER_RADIUS = 0.0245;
const GLASS = 0.0022;

export const MUZZLE = new Vector3(0, BARREL_Y, MUZZLE_Z);

/** Half-widths along the barrel, from the back of the gun to the muzzle. */
const PROFILE: readonly (readonly [z: number, radius: number])[] = [
  [0.056, 0.0001],
  [0.0555, 0.0045],
  [0.053, 0.0082],
  [0.046, 0.0122],
  [0.034, 0.0152],
  [0.014, 0.0172],
  [-0.01, 0.0176],
  [-0.035, 0.0168],
  [-0.06, 0.0148],
  [-0.082, 0.0121],
  [-0.096, 0.0103],
  [-0.0965, 0.0118],
  [-0.099, 0.0125],
  [-0.104, 0.0125],
  [-0.1065, 0.0118],
  [-0.107, 0.0092],
  [-0.13, 0.0078],
  [-0.16, 0.0064],
  [-0.183, 0.0058],
  [-0.1845, 0.0072],
  [-0.187, 0.0079],
  [-0.192, 0.0077],
  [-0.1955, 0.0066],
  [MUZZLE_Z, 0.0054],
  [-0.1945, 0.0044],
  [-0.186, 0.004],
  [-0.186, 0.0001],
];

const barrel = (): BufferGeometry =>
  tube(
    PROFILE.map(([z, radius]): Ring => ({ ...ring(z, radius), dip: (z - MUZZLE_Z) / WET_TIP })),
    SIDES,
  ).translate(0, BARREL_Y, 0);

/** Leans to sit square in the fist, and swells toward the heel. */
const handle = (): BufferGeometry =>
  tube(
    [
      ring(0.042, 0.0095, 0.0175, 0.005),
      ring(0.03, 0.0102, 0.0172, 0.0045),
      ring(0.015, 0.0112, 0.0174, 0.004),
      ring(-0.012, 0.0118, 0.018, 0.0035),
      ring(-0.035, 0.0114, 0.0182, 0.0028),
      ring(-0.045, 0.0116, 0.019, 0.0018),
      ring(-0.052, 0.012, 0.0198, 0.001),
      ring(-0.0555, 0.0114, 0.019, 0.001),
      ring(-0.0575, 0.009, 0.0155, 0.001),
      ring(-0.058, 0.0001, 0.0001, 0.001),
    ],
    SIDES,
  )
    // Upright, with its front (-Z) edge toward the fingers.
    .rotateX(-Math.PI / 2)
    .rotateX(FIST_PITCH);

const TRIGGER_AT = new Vector3(0, 0.018, -0.045);

const trigger = (): BufferGeometry =>
  inInk(new TorusGeometry(0.022, 0.0026, 10, 14, 1.15))
    .rotateZ(-0.55)
    .rotateY(Math.PI / 2)
    .translate(0, TRIGGER_AT.y + 0.001, TRIGGER_AT.z + 0.0235);

const guard = (): BufferGeometry =>
  inInk(new TorusGeometry(0.0195, 0.0021, 10, 30, Math.PI * 1.12))
    .rotateZ(Math.PI * 0.98)
    .rotateY(Math.PI / 2)
    .scale(1, 1, 1.15)
    .translate(0, TRIGGER_AT.y + 0.012, TRIGGER_AT.z - 0.001);

/** What holds the bulb: a neck below, and a cap above. */
function hopperFittings(): BufferGeometry[] {
  const { y, z } = HOPPER_AT;
  const neck = tube(
    [
      ring(0.012, 0.0086),
      ring(0.007, 0.0094),
      ring(0.004, 0.0122),
      ring(0.0015, 0.0125),
      ring(0, 0.0115),
    ],
    SIDES,
  );
  const cap = tube(
    [
      ring(0.0005, 0.0001),
      ring(0, 0.0118),
      ring(-0.0012, 0.013),
      ring(-0.0042, 0.0128),
      ring(-0.0058, 0.0104),
      ring(-0.0064, 0.0048),
      ring(-0.0092, 0.004),
      ring(-0.0112, 0.0046),
      ring(-0.013, 0.0034),
      ring(-0.0135, 0.0001),
    ],
    SIDES,
  );
  return [
    neck.rotateX(-Math.PI / 2).translate(0, BARREL_Y + 0.0145, z),
    cap.rotateX(-Math.PI / 2).translate(0, y + HOPPER_RADIUS - 0.0035, z),
  ];
}

/** Gives a stock shape what the ink material expects. */
function inInk(geometry: BufferGeometry): BufferGeometry {
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute(
    'dip',
    new Float32BufferAttribute(new Float32Array(count).fill(NEVER_DIPPED), 1),
  );
  return geometry;
}

function createBody(): BufferGeometry {
  const parts = [barrel(), handle(), trigger(), guard(), ...hopperFittings()];
  for (const part of parts) {
    for (const name of ['uv', 'skinIndex', 'skinWeight']) part.deleteAttribute(name);
  }
  return mergeGeometries(parts);
}

const hopperVertexShader = /* glsl */ `
uniform float uInFront;
varying vec3 vOffset;
varying vec3 vNormalWorld;
varying vec3 vToEye;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  // Paint stays level however the gun is held, so all of this is worked out in world space.
  vOffset = world.xyz - modelMatrix[3].xyz;
  vNormalWorld = mat3(modelMatrix) * normal;
  vToEye = cameraPosition - world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  ${DRAW_IN_FRONT}
}
`;

const paintFragmentShader = /* glsl */ `
uniform vec3 uPaint;
uniform vec3 uSurface;
uniform vec2 uLean;
uniform float uHeight;
varying vec3 vOffset;
varying vec3 vNormalWorld;
varying vec3 vToEye;

void main() {
  if (vOffset.y > uHeight + dot(uLean, vOffset.xz)) discard;
  vec3 normal = normalize(vNormalWorld);
  float edge = 1.0 - clamp(dot(normal, normalize(vToEye)), 0.0, 1.0);
  // Seen from inside, the far wall stands in for the paint's surface.
  vec3 color = gl_FrontFacing ? uPaint * mix(1.0, 0.68, edge * edge) : uSurface;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

const glassFragmentShader = /* glsl */ `
uniform vec3 uInk;
varying vec3 vNormalWorld;
varying vec3 vToEye;

void main() {
  vec3 normal = normalize(vNormalWorld);
  vec3 toEye = normalize(vToEye);
  float edge = 1.0 - clamp(dot(normal, toEye), 0.0, 1.0);
  float glint = smoothstep(0.88, 0.93, dot(reflect(-toEye, normal), normalize(vec3(-0.35, 0.9, 0.2))));
  float rim = 0.03 + 0.5 * pow(edge, 3.0);
  gl_FragColor = vec4(mix(uInk, vec3(1.0), glint), max(rim, 0.85 * glint));
  #include <colorspace_fragment>
}
`;

const WHITE = new Color(0xffffff);
/** The top of the paint catches more light than its sides. */
const SURFACE_TINT = 0.35;

export class GunView {
  readonly group = new Group();
  readonly #body = new InkMaterial({ gloss: LACQUER_GLOSS });
  readonly #hopper = {
    uInk: { value: INK },
    uPaint: { value: new Color() },
    uSurface: { value: new Color() },
    uLean: { value: new Vector2() },
    uHeight: { value: 0 },
    uInFront: { value: 0 },
  };

  constructor() {
    this.#body.dipped = 1;
    const paint = new ShaderMaterial({
      vertexShader: hopperVertexShader,
      fragmentShader: paintFragmentShader,
      side: DoubleSide,
      uniforms: this.#hopper,
    });
    const glass = new ShaderMaterial({
      vertexShader: hopperVertexShader,
      fragmentShader: glassFragmentShader,
      transparent: true,
      depthWrite: false,
      uniforms: this.#hopper,
    });
    const bulb = [
      new Mesh(new SphereGeometry(HOPPER_RADIUS - GLASS, 28, 20), paint),
      new Mesh(new SphereGeometry(HOPPER_RADIUS, 28, 20), glass),
    ];
    for (const part of bulb) part.position.copy(HOPPER_AT);
    this.group.add(new Mesh(createBody(), this.#body), ...bulb);
  }

  fill(paint: Color, { level, leanX, leanZ }: Hopper): void {
    this.#body.paint.copy(paint);
    this.#hopper.uPaint.value.copy(paint);
    this.#hopper.uSurface.value.copy(paint).lerp(WHITE, SURFACE_TINT);
    this.#hopper.uLean.value.set(leanX.value, leanZ.value);
    this.#hopper.uHeight.value = (HOPPER_RADIUS - GLASS) * (2 * level - 1);
  }

  set danger(amount: number) {
    this.#body.danger = amount;
  }

  set isInFront(on: boolean) {
    this.#body.isInFront = on;
    this.#hopper.uInFront.value = on ? 1 : 0;
  }
}
