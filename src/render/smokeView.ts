import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  GLSL3,
  Mesh,
  ShaderMaterial,
} from 'three';
import { INK } from './palette.ts';

const STRANDS = 4;
const SEGMENTS = 140;
const HEIGHT = 74;

/** Kept from level to level, so that its shader is compiled only once. */
const material = createSmokeMaterial();

/** Ink rising like smoke off a snuffed candle: a few thin, twisting ribbons in a single draw call. */
export class SmokeView {
  readonly mesh = new Mesh(createRibbons(), material);

  /** `width` is that of whatever the smoke is rising from. */
  constructor(width: number) {
    const { uWidth } = material.uniforms;
    if (uWidth) uWidth.value = width;
    // The shader moves the ribbons, so three.js cannot judge whether they are in view.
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

/** Each vertex is only an address: how far across its ribbon, how far up it, and which ribbon. */
function createRibbons(): BufferGeometry {
  const addresses: number[] = [];
  const indices: number[] = [];
  for (let strand = 0; strand < STRANDS; strand++) {
    for (let segment = 0; segment <= SEGMENTS; segment++) {
      // Closer together near the door, where the player can see each bend.
      const height = (segment / SEGMENTS) ** 2.2;
      const first = addresses.length / 3;
      addresses.push(-1, height, strand, 1, height, strand);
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
    },
    vertexShader: /* glsl */ `
      out float vAcross;
      out float vDensity;

      uniform float uTime;
      uniform float uWidth;
      uniform float uScale;

      const float HEIGHT = ${HEIGHT.toFixed(1)};
      /** Metres per second. */
      const float RISE = 1.1;
      /** Never thinner than this many metres for each metre away, so it can be found from anywhere. */
      const float MIN_SLIMNESS = 0.0032;

      vec3 drift(float height, float strand) {
        float rising = height - RISE * uTime;
        float loose = smoothstep(0.0, 9.0, height);
        vec2 curl = vec2(sin(rising * 0.62 + strand * 2.1), cos(rising * 0.47 + strand * 1.7));
        vec2 sway = vec2(sin(rising * 0.13 + strand * 0.5), cos(rising * 0.11 + strand * 0.4));
        vec2 offset = curl * loose * (0.1 + 0.012 * height) + sway * loose * 0.045 * height;
        // Wisps leave from here and there along the top of the door, and find each other as they rise.
        float place = fract(strand * 0.618 + 0.45) - 0.5;
        float gathered = (0.5 + 1.3 * fract(strand * 0.381)) * uScale;
        float lag = exp(-height / gathered);
        offset += lag * (1.0 - lag) * 0.35 * vec2(sin(rising * 3.1 + strand * 4.0), cos(rising * 2.3 + strand));
        offset.x += place * uWidth * uScale * lag;
        return vec3(offset.x, height, offset.y);
      }

      void main() {
        float up = position.y;
        float strand = position.z;
        float height = up * HEIGHT;
        vec3 middle = (modelMatrix * vec4(drift(height, strand), 1.0)).xyz;
        vec3 above = (modelMatrix * vec4(drift(height + 0.1, strand), 1.0)).xyz;
        vec3 toEye = cameraPosition - middle;

        // A ribbon that turns as it climbs is broad and pale, then narrow and dark.
        float turn = abs(sin((height - RISE * uTime) * 0.33 + strand * 2.4));
        float spread = 0.12 + 0.88 * smoothstep(0.0, 12.0, height);
        float halfWidth = mix(0.035, 0.3, turn) * spread;
        float leastWidth = length(toEye) * MIN_SLIMNESS;
        halfWidth = max(halfWidth, leastWidth);

        vec3 across = normalize(cross(above - middle, toEye) + vec3(1e-5, 0.0, 0.0));
        middle += across * position.x * halfWidth;
        vAcross = position.x;
        float fade = pow(1.0 - up, 1.4) * smoothstep(0.0, 0.006, up);
        // One wisp carries most of the ink, and the others keep it company.
        float weight = strand < 0.5 ? 1.0 : 0.5;
        vDensity = mix(0.95, 0.4, turn) * weight * fade;
        gl_Position = projectionMatrix * viewMatrix * vec4(middle, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in float vAcross;
      in float vDensity;
      out vec4 fragColor;
      uniform vec3 uInk;

      void main() {
        float body = 1.0 - vAcross * vAcross;
        fragColor = linearToOutputTexel(vec4(uInk, vDensity * body * body));
      }
    `,
  });
}
