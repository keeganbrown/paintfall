import { Color, DoubleSide, Group, Mesh, ShaderMaterial, SphereGeometry, Vector2 } from 'three';
import type { Hopper } from '../core/show/hopper.ts';
import {
  createGunBody,
  createTrigger,
  HOPPER_AT,
  HOPPER_RADIUS,
  placeTrigger,
} from './gunGeometry.ts';
import { DRAW_IN_FRONT, InkMaterial } from './inkMaterial.ts';
import { INK } from './palette.ts';

const LACQUER_GLOSS = 1;
const GLASS = 0.0022;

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
  readonly #trigger = new Mesh(createTrigger(), this.#body);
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
    this.group.add(new Mesh(createGunBody(), this.#body), this.#trigger, ...bulb);
  }

  fill(paint: Color, { level, leanX, leanZ }: Hopper): void {
    this.#body.paint.copy(paint);
    this.#hopper.uPaint.value.copy(paint);
    this.#hopper.uSurface.value.copy(paint).lerp(WHITE, SURFACE_TINT);
    this.#hopper.uLean.value.set(leanX.value, leanZ.value);
    this.#hopper.uHeight.value = (HOPPER_RADIUS - GLASS) * (2 * level - 1);
  }

  /** How far the trigger is pulled, from 0 to 1. */
  set pull(amount: number) {
    placeTrigger(this.#trigger, amount);
  }

  set danger(amount: number) {
    this.#body.danger = amount;
  }

  set isInFront(on: boolean) {
    this.#body.isInFront = on;
    this.#hopper.uInFront.value = on ? 1 : 0;
  }
}
