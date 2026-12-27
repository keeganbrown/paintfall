import {
  BackSide,
  BoxGeometry,
  CubeCamera,
  type CubeTexture,
  GLSL3,
  Mesh,
  ShaderMaterial,
  WebGLCubeRenderTarget,
  type WebGLRenderer,
} from 'three';

/**
 * Draws a pattern once, in every direction, to be looked up from then on. `shader` is GLSL that
 * defines `float shadeAt(vec3 direction)`, giving values from 0 to 1.
 */
export function paintAllRound(renderer: WebGLRenderer, size: number, shader: string): CubeTexture {
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    side: BackSide,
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
      ${shader}
      void main() {
        fragColor = vec4(vec3(shadeAt(normalize(vDirection))), 1.0);
      }
    `,
  });
  const room = new Mesh(new BoxGeometry(2, 2, 2), material);
  const target = new WebGLCubeRenderTarget(size, { depthBuffer: false });
  new CubeCamera(0.1, 10, target).update(renderer, room);
  room.geometry.dispose();
  material.dispose();
  return target.texture;
}
