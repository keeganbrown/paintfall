import {
  BackSide,
  type CubeTexture,
  GLSL3,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type WebGLRenderer,
} from 'three';
import type { Vec3 } from '../../core/math.ts';
import type { Veil } from '../../core/veil.ts';
import { prefersReducedMotion } from '../motionPreference.ts';
import { paintAllRound } from '../paintAllRound.ts';
import { INK } from '../palette.ts';

const RADIUS = 1;
/** Over the world and the player's hands, but under the level text. */
const RENDER_ORDER = 10;
/** Pixels along each side of the cube that the ink's fingers are kept on. */
const FINGERS_SIZE = 512;

/**
 * Draws the ink that closes over the view between levels. Its shape belongs to the world, not to the
 * head, so looking around while it is up feels like looking around.
 */
export class VeilView {
  readonly mesh: Mesh<SphereGeometry, ShaderMaterial>;

  constructor(renderer: WebGLRenderer) {
    this.mesh = new Mesh(new SphereGeometry(RADIUS, 48, 32), createMaterial());
    this.drawFingers(renderer);
    this.mesh.renderOrder = RENDER_ORDER;
    this.mesh.frustumCulled = false;
  }

  /**
   * The fingers are far too slow to work out for a whole view, but they never change. This is needed
   * once, and again if the GPU forgets everything.
   */
  drawFingers(renderer: WebGLRenderer): void {
    const { uFingers } = this.mesh.material.uniforms;
    if (uFingers) uFingers.value = paintAllRound(renderer, FINGERS_SIZE, fingersShader);
  }

  update({ closed, light, slit }: Veil, head: Vec3): void {
    this.mesh.visible = closed > 0;
    if (!this.mesh.visible) return;
    this.mesh.position.set(head.x, head.y, head.z);
    const { uClosed, uLight, uSlit } = this.mesh.material.uniforms;
    if (uClosed) uClosed.value = closed;
    if (uLight) uLight.value.set(light.x, light.y, light.z);
    if (uSlit) uSlit.value = slit;
  }
}

const fingersShader = /* glsl */ `
float hash(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(
    mix(mix(hash(i + e.xxx), hash(i + e.yxx), f.x), mix(hash(i + e.xyx), hash(i + e.yyx), f.x), f.y),
    mix(mix(hash(i + e.xxy), hash(i + e.yxy), f.x), mix(hash(i + e.xyy), hash(i + e.yyy), f.x), f.y),
    f.z
  );
}

/** From 0 to 1: ink spreading in water, in fingers that split into finer ones. */
float shadeAt(vec3 p) {
  vec3 bent = p * 3.0 + 1.6 * vec3(noise(p * 2.3 + 7.0), noise(p * 2.3 + 19.0), noise(p * 2.3 + 31.0));
  float fingers = 1.0 - abs(2.0 * noise(bent * 1.6) - 1.0);
  float fine = 1.0 - abs(2.0 * noise(bent * 5.0) - 1.0);
  return fingers * 0.7 + fine * 0.3;
}
`;

function createMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    side: BackSide,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    // Without motion, the ink simply darkens and clears everywhere at once.
    defines: prefersReducedMotion ? { EVENLY: '' } : {},
    uniforms: {
      uInk: { value: INK },
      uClosed: { value: 0 },
      uLight: { value: new Vector3(0, 1, 0) },
      uSlit: { value: 0 },
      uFingers: { value: null as CubeTexture | null },
    },
    vertexShader: /* glsl */ `
      out vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vDirection;
      out vec4 fragColor;
      uniform vec3 uInk;
      uniform float uClosed;
      uniform vec3 uLight;
      uniform float uSlit;
      uniform samplerCube uFingers;

      /** How far, in radians, the edge of the ink feathers ahead of itself and trails behind. */
      const float FEATHER = 0.42;
      const float SOFT = 0.05;
      /** Far enough round for the ink to be out of sight behind the player when it is fully open. */
      const float OPEN = 3.1416 + FEATHER;

      void main() {
        vec3 direction = normalize(vDirection);
        #ifdef EVENLY
          float ink = uClosed;
        #else
          float away = acos(clamp(dot(direction, uLight), -1.0, 1.0));
          float edge = mix(OPEN, -FEATHER - SOFT, uClosed);
          // Only the edge has fingers; the rest is plainly inside or outside.
          float ahead = away - edge;
          float ink = step(0.0, ahead);
          if (abs(ahead) < FEATHER + SOFT) {
            float depth = ahead + FEATHER * (2.0 * textureLod(uFingers, direction, 0.0).r - 1.0);
            float wash = 0.4 * smoothstep(-FEATHER, FEATHER, depth) * smoothstep(-FEATHER, 0.0, ahead);
            ink = max(wash, smoothstep(-SOFT, SOFT, depth));
          }
        #endif
        #ifdef EVENLY
          vec3 color = mix(uInk, vec3(1.0), uSlit);
        #else
          // The white is a band round the horizon, as tall as the slit has left it.
          float height = abs(direction.y);
          float soft = fwidth(height);
          vec3 color = mix(vec3(1.0), uInk, smoothstep(-soft, 0.0, height - uSlit * (1.0 + soft)));
        #endif
        fragColor = linearToOutputTexel(vec4(color, ink));
      }
    `,
  });
}
