import { BufferGeometry, Color, Float32BufferAttribute, Mesh, ShaderMaterial } from 'three';

/** Over the world and the hands, but under the ink between levels and anything there is to read. */
const RENDER_ORDER = 9;
const SEGMENTS = 64;
/** Degrees from the middle of the view: beyond the corners of any headset's. */
const EDGE = 74;
/** Degrees over which the clear part gives way. */
const SOFTNESS = 18;
/** Between white and ink, so that neither starting nor stopping is a flash. */
const SHADE = new Color(0x7b7985);
const DANGER = new Color(0xb01208);
const OPACITY = 0.94;

/**
 * The edges of the view closing in, for people whom moving makes ill. It is the one thing fixed to the
 * player's head, which is the point of it: something at the edge of sight that keeps still. Each eye
 * has its own, around its own middle, so that the two agree as if it were very far away.
 */
export class ComfortView {
  readonly mesh = new Mesh(createRing(), createMaterial());

  constructor() {
    this.mesh.renderOrder = RENDER_ORDER;
    // The shader puts it in front of each eye, so three.js cannot judge whether it is in view.
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  /** `aperture` is how many degrees around the middle stay clear; `danger` goes from 0 to 1. */
  update(aperture: number | null, danger: number): void {
    this.mesh.visible = aperture !== null;
    if (aperture === null) return;
    const { uAperture, uShade } = this.mesh.material.uniforms;
    if (uAperture) uAperture.value = (aperture * Math.PI) / 180;
    // It hides the edges of a red shadow, so it takes up the warning itself.
    uShade?.value.lerpColors(SHADE, DANGER, danger);
  }
}

/** Each vertex is only an address: which way from the middle, and 0 or 1 for the inner or outer edge. */
function createRing(): BufferGeometry {
  const addresses: number[] = [];
  const indices: number[] = [];
  for (let segment = 0; segment <= SEGMENTS; segment++) {
    const angle = (segment / SEGMENTS) * 2 * Math.PI;
    const first = segment * 2;
    for (const edge of [0, 1]) addresses.push(Math.cos(angle), Math.sin(angle), edge);
    if (segment < SEGMENTS) {
      indices.push(first, first + 1, first + 2, first + 2, first + 1, first + 3);
    }
  }
  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(addresses, 3))
    .setIndex(indices);
}

function createMaterial(): ShaderMaterial {
  const degrees = (angle: number): string => ((angle * Math.PI) / 180).toFixed(5);
  return new ShaderMaterial({
    transparent: true,
    depthTest: false,
    depthWrite: false,
    uniforms: { uAperture: { value: 0 }, uShade: { value: new Color() } },
    vertexShader: /* glsl */ `
      /** Distance from the middle of the view, a metre ahead of the eye. */
      varying vec2 vPlace;
      uniform float uAperture;

      void main() {
        // The hole in the ring is all that need not be drawn, which is most of the view.
        float inner = max(uAperture - ${degrees(SOFTNESS / 2)}, 0.0);
        vPlace = position.xy * tan(mix(inner, ${degrees(EDGE)}, position.z));
        gl_Position = projectionMatrix * vec4(vPlace, -1.0, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec2 vPlace;
      uniform float uAperture;
      uniform vec3 uShade;

      const float HALF = ${degrees(SOFTNESS / 2)};

      void main() {
        float angle = atan(length(vPlace));
        float closed = smoothstep(uAperture - HALF, uAperture + HALF, angle);
        gl_FragColor = vec4(uShade, closed * ${OPACITY});
        #include <colorspace_fragment>
      }
    `,
  });
}
