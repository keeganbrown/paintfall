import { Color, ShaderMaterial, Vector2 } from 'three';
import { DRAW_IN_FRONT, STUDIO } from '../inkMaterial.ts';
import { INK } from '../palette.ts';

const vertexShader = /* glsl */ `
uniform float uInFront;
varying vec3 vWorld;
varying vec3 vMiddle;
varying float vScale;

void main() {
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vMiddle = modelMatrix[3].xyz;
  vScale = length(modelMatrix[0].xyz);
  gl_Position = projectionMatrix * viewMatrix * world;
  ${DRAW_IN_FRONT}
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uInk;
uniform vec3 uPaint;
uniform vec2 uLean;
uniform float uHeight;
uniform float uRadius;
varying vec3 vWorld;
varying vec3 vMiddle;
varying float vScale;

/** Radius of the hollow inside the glass, as a share of the outside. */
const float HOLLOW = 0.885;
/** Less than real glass, which would show little but its own edges. */
const float BENDS_LIGHT = 1.0 / 1.05;

${STUDIO}

/** How far below the surface of the paint a point is. Paint stays level however the gun is held. */
float depthAt(vec3 p) { return uHeight + dot(uLean, p.xz) - p.y; }

vec3 paintLit(float day) { return uPaint * mix(0.42 * sqrt(uPaint) + 0.08, vec3(1.0), day); }

/** A soft-edged rectangle of light. */
float lightbox(vec2 at, vec2 halfSize) {
  vec2 past = abs(at) - halfSize;
  float gap = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - 0.04;
  return 1.0 - smoothstep(-0.025, 0.025, gap);
}

void main() {
  // The bulb is a true sphere, traced here rather than modelled. Everything is in shares of its radius.
  float radius = uRadius * vScale;
  vec3 eye = (cameraPosition - vMiddle) / radius;
  vec3 ray = normalize(vWorld - cameraPosition);
  float closest = dot(eye, ray);
  float aside = sqrt(max(dot(eye, eye) - closest * closest, 0.0));
  float pixel = fwidth(aside);
  float coverage = 1.0 - smoothstep(1.0 - pixel, 1.0, aside);

  vec3 glass = eye + ray * (-closest - sqrt(max(1.0 - aside * aside, 0.0)));
  float facing = clamp(-dot(glass, ray), 0.0, 1.0);
  vec3 within = refract(ray, glass, BENDS_LIGHT);
  float toMiddle = dot(glass, within);
  float hollow = toMiddle * toMiddle - 1.0 + HOLLOW * HOLLOW;

  // Bare glass: nearly nothing in the middle, and darker toward the edge, where there is more of it.
  vec3 color = uInk;
  float alpha = 0.035 + 0.3 * pow(1.0 - facing, 2.5);

  vec3 inner = glass + within * (-toMiddle - sqrt(max(hollow, 0.0)));
  float depth = depthAt(inner);
  float soft = fwidth(depth) + 1e-4;
  float below = smoothstep(-soft, soft, depth);

  // Down through the empty part, onto the top of the paint.
  float fall = min(within.y - dot(uLean, within.xz), -1e-3);
  vec3 top = inner + within * (depth / fall);
  float across = length(top) / HOLLOW;
  float edge = fwidth(across) + 1e-4;
  float lands = (1.0 - smoothstep(1.0 - edge, 1.0, across)) * step(fall, -2e-3);
  // It climbs a little where it meets the glass, and that rim is what catches the light.
  float climb = smoothstep(0.86, 0.985, across);
  vec3 upward = normalize(vec3(-uLean.x, 1.0, -uLean.y) - 0.55 * climb * vec3(top.x, 0.0, top.z));
  float sheen = 0.14 + 0.3 * studio(reflect(within, upward).y, 0.12) + 0.36 * climb * climb;
  vec3 pool = mix(paintLit(0.86 + 0.14 * climb), vec3(1.0), clamp(sheen, 0.0, 0.85));
  color = mix(color, pool, lands);
  alpha = mix(alpha, 1.0, lands);

  // The side of the paint, seen through the wall: lighter near its surface, and glowing low down on
  // the side away from the light, as light gathers there.
  float day = 0.52 + 0.3 * inner.y + 0.22 * smoothstep(0.5, 0.0, depth);
  day += 0.3 * smoothstep(0.35, 1.0, -inner.y) * facing;
  vec3 side = paintLit(clamp(day, 0.0, 1.0)) * mix(0.72, 1.0, smoothstep(0.0, 0.5, facing));
  float line = smoothstep(0.075, 0.03, depth) * (1.0 - smoothstep(0.0, 6.0, soft / 0.03));
  color = mix(color, mix(side, vec3(1.0), 0.42 * line), below);
  alpha = mix(alpha, 1.0, below);

  // Past the edge of the hollow there is only the wall, which carries some of the paint's colour
  // round with it. A dark line, bent light from outside, marks where one ends and the other begins.
  float rim = HOLLOW / BENDS_LIGHT;
  float inWall = smoothstep(rim - pixel, rim + pixel, aside);
  float tinted = smoothstep(-0.03, 0.12, depthAt(glass));
  float outer = smoothstep(0.955, 1.0, aside);
  color = mix(color, mix(uInk, uPaint, 0.75 * tinted * (1.0 - outer)), inWall);
  alpha = mix(alpha, mix(0.1, 0.42, tinted) + 0.4 * outer, inWall);
  float seam = 0.3 * smoothstep(0.03 + 2.0 * pixel, 0.0, abs(aside - rim));
  color = mix(color, uInk, seam);
  alpha = max(alpha, seam);

  // Softboxes, on the shoulder of the glass: a tall one with a bar across it, and a faint slim one
  // opposite. They follow the curve of the sphere, which is what makes it look round.
  vec3 sideways = normalize(cross(ray, vec3(0.0, 1.0, 0.0)) + vec3(1e-4));
  vec3 over = cross(sideways, ray);
  float turn = atan(dot(glass, sideways), -dot(glass, ray));
  float rise = asin(clamp(dot(glass, over), -1.0, 1.0));
  float box = lightbox(vec2(turn + 0.62, rise - 0.42), vec2(0.13, 0.3));
  box *= 1.0 - 0.85 * (1.0 - smoothstep(0.012, 0.03, abs(rise - 0.5)));
  float slim = lightbox(vec2(turn - 0.95, rise + 0.12), vec2(0.035, 0.42));
  float glint = clamp(0.88 * box + 0.4 * slim, 0.0, 1.0);
  color = mix(color, vec3(1.0), glint);
  alpha = max(alpha, glint);

  // Not sooner, as everything above compares neighbouring pixels.
  if (coverage <= 0.0) discard;
  gl_FragColor = vec4(color, alpha * coverage);
  #include <colorspace_fragment>
}
`;

/** A glass bulb of paint, drawn on any mesh that covers it. */
export class HopperMaterial extends ShaderMaterial {
  readonly #uniforms;

  constructor(radius: number) {
    const uniforms = {
      uInk: { value: INK },
      uPaint: { value: new Color() },
      uLean: { value: new Vector2() },
      uHeight: { value: 0 },
      uRadius: { value: radius },
      uInFront: { value: 0 },
    };
    super({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: false });
    this.#uniforms = uniforms;
  }

  /** `level` is how full it is, from 0 to 1, and the leans are how steeply its surface slopes. */
  fill(paint: Color, level: number, leanX: number, leanZ: number): void {
    this.#uniforms.uPaint.value.copy(paint);
    this.#uniforms.uLean.value.set(leanX, leanZ);
    this.#uniforms.uHeight.value = 0.885 * (2 * level - 1);
  }

  /** See `InkMaterial.isInFront`. */
  set isInFront(on: boolean) {
    this.#uniforms.uInFront.value = on ? 1 : 0;
  }
}
