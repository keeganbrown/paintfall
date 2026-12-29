import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  GLSL3,
  Mesh,
  ShaderMaterial,
} from 'three';
import { NOISE_PERIOD, sharedNoise } from '../noiseTexture.ts';
import { INK } from '../palette.ts';

/** One sheet behind another, so that they slide across each other and have some depth. */
const SHEETS = 2;
const SEGMENTS = 48;
const HEIGHT = 58;

/** Kept from level to level, so that its shader is compiled only once. */
const material = createSmokeMaterial();

/** Ink rising from the door like smoke: it curls, spreads and thins as it climbs. One draw call. */
export class SmokeView {
  readonly mesh = new Mesh(createSheets(), material);

  /** `width` is that of whatever the smoke is rising from. */
  constructor(width: number) {
    const { uWidth } = material.uniforms;
    if (uWidth) uWidth.value = width;
    // The shader moves the sheets, so three.js cannot judge whether they are in view.
    this.mesh.frustumCulled = false;
  }

  /** `scale` is how much larger than life its source is being drawn. */
  update(time: number, scale: number): void {
    const { uTime, uScale } = material.uniforms;
    if (uTime) uTime.value = time;
    if (uScale) uScale.value = scale;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

/** Each vertex is only an address: how far across its sheet, how far up it, and which sheet. */
function createSheets(): BufferGeometry {
  const addresses: number[] = [];
  const indices: number[] = [];
  for (let sheet = 0; sheet < SHEETS; sheet++) {
    for (let segment = 0; segment <= SEGMENTS; segment++) {
      // Closer together near the door, where the plume changes shape fastest.
      const height = (segment / SEGMENTS) ** 2.4;
      const first = addresses.length / 3;
      addresses.push(-1, height, sheet, 1, height, sheet);
      if (segment < SEGMENTS) {
        indices.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
      }
    }
  }
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(addresses, 3))
    .setIndex(indices);
}

function createSmokeMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uInk: { value: INK },
      uTime: { value: 0 },
      uWidth: { value: 1 },
      uScale: { value: 1 },
      uNoise: { value: sharedNoise },
    },
    vertexShader: /* glsl */ `
      /** Place in the plume, in half-widths of it, so that curls grow as the plume does. */
      out vec2 vPlace;
      out float vDensity;
      flat out float vSheet;

      uniform float uTime;
      uniform float uWidth;
      uniform float uScale;

      const float HEIGHT = ${HEIGHT.toFixed(1)};
      /** The plume's half-width is FOOT at the bottom, and spreads by this power of the height. */
      const float FOOT = 0.15;
      const float NARROW = 0.9;
      const float SPREAD = 0.78;
      /** Half-widths of the plume that it rises each second: slow and close at the foot, faster above. */
      const float RISE = 2.4;
      /** It is drawn wider for each metre away, or it would be lost from the start of a long level. */
      const float WIDER = 0.012;
      /** Room at the sides for wisps to stray into. */
      const float ROOM = 1.8;

      void main() {
        float height = position.y * HEIGHT;
        vec3 middle = (modelMatrix * vec4(0.0, height, 0.0, 1.0)).xyz;
        vec3 toEye = cameraPosition - middle;
        float size = 1.0 + WIDER * length(toEye.xz);
        float climbed = 1.0 + height / (NARROW * size);
        float halfWidth = FOOT * size * pow(climbed, SPREAD);
        // It leaves from all along the top of the door, and draws in before it spreads.
        halfWidth += 0.14 * uWidth * uScale * exp(-height / (0.8 * uScale));

        vec3 across = normalize(cross(vec3(0.0, 1.0, 0.0), toEye) + vec3(1e-5, 0.0, 0.0));
        vec3 toward = cross(across, vec3(0.0, 1.0, 0.0));
        middle += across * position.x * halfWidth * ROOM + toward * position.z * halfWidth * 0.5;

        float along = NARROW / (FOOT * (1.0 - SPREAD)) * pow(climbed, 1.0 - SPREAD);
        vPlace = vec2(position.x * ROOM, along - RISE * uTime);
        vSheet = position.z;
        vDensity = 0.8 * pow(climbed, -0.36) * pow(1.0 - position.y, 1.5) * smoothstep(0.0, 0.12, height / uScale);
        gl_Position = projectionMatrix * viewMatrix * vec4(middle, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec2 vPlace;
      in float vDensity;
      flat in float vSheet;
      out vec4 fragColor;
      uniform vec3 uInk;
      uniform sampler2D uNoise;

      const float NOISE_PERIOD = ${NOISE_PERIOD.toFixed(1)};

      float noise(vec2 p) { return textureLod(uNoise, p / NOISE_PERIOD, 0.0).r; }

      void main() {
        vec2 p = vPlace + vec2(0.0, vSheet * 37.0);
        // Slow bends carry the whole plume from side to side, and quicker ones curl it.
        p.x += 1.5 * (noise(vec2(2.7, p.y * 0.23)) - 0.5);
        // Clear air, which is most of the sheet: no wisp strays this far.
        if (abs(p.x) > 1.65) discard;
        vec2 bent = p + 1.3 * vec2(noise(p * 0.45 + 5.3), noise(p * 0.45 + 1.9)) - 0.65;
        float body = 1.0 - smoothstep(0.15, 1.05, abs(bent.x));
        // Folds in a sheet: long ones along the way it rises, and finer ones within them.
        float fold = abs(noise(vec2(bent.x * 1.3 + 3.1, bent.y * 0.3)) - 0.5);
        float crease = abs(noise(vec2(bent.x * 3.1, bent.y * 0.7 + 4.7)) - 0.5);
        float wisps = 0.26 + 0.5 * smoothstep(0.34, 0.0, fold) + 0.24 * smoothstep(0.3, 0.0, crease);
        // From far off the wisps are finer than a pixel, and only their average is left.
        wisps = mix(wisps, 0.55, smoothstep(0.12, 0.5, fwidth(vPlace.y)));
        fragColor = linearToOutputTexel(vec4(uInk, vDensity * body * wisps));
      }
    `,
  });
}
