import {
  BoxGeometry,
  type BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  GLSL3,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  ShaderMaterial,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { doorScale, visibilityBeyond, whiteBeyond } from '../core/doorway.ts';
import { distanceBetween, type Vec3 } from '../core/math.ts';
import { INK } from './palette.ts';
import { portalFragmentShader, portalVertexShader } from './portalShader.ts';
import { SmokeView } from './smokeView.ts';

/** The way through, in metres. */
const OPENING = { width: 1.3, height: 2.95 };
/** Deep enough to have a side, so that it stands in the room rather than being drawn on it. */
const FRAME = { thickness: 0.13, depth: 0.42 };
/** Ink on a face turned away from the player: just enough lighter to give the frame a shape. */
const INK_IN_PROFILE = new Color(0x2f2d39);

const FULL_HEIGHT = OPENING.height + FRAME.thickness;

/** The one thing visible in the white: a doorway full of ink, under a thread of its smoke. */
export class ExitView {
  readonly group = new Group();
  readonly #floor: Vec3;
  readonly #door = new Group();
  readonly #frame = createFrame();
  readonly #portal = createPortal();
  readonly #smoke = new SmokeView();

  constructor(floor: Vec3) {
    this.#floor = floor;
    this.#door.add(this.#frame, this.#portal);
    this.group.add(this.#door, this.#smoke.mesh);
    this.group.position.set(floor.x, floor.y, floor.z);
  }

  /** `time` is game time in seconds. */
  update(time: number, head: Vec3): void {
    const distance = distanceBetween(head, this.#floor);
    const scale = doorScale(distance);
    this.#door.scale.setScalar(scale);
    this.#smoke.mesh.position.y = FULL_HEIGHT * scale;
    this.#smoke.update(time);

    const { uTime, uShare, uVisibility } = this.#portal.material.uniforms;
    if (uTime) uTime.value = time;
    if (uShare) uShare.value = whiteBeyond(distance);
    if (uVisibility) uVisibility.value = visibilityBeyond(distance);
  }

  dispose(): void {
    for (const { geometry, material } of [this.#frame, this.#portal]) {
      geometry.dispose();
      material.dispose();
    }
    this.#smoke.dispose();
  }
}

function createFrame(): Mesh<BufferGeometry, MeshBasicMaterial> {
  const { width, height } = OPENING;
  const { thickness, depth } = FRAME;
  const post = (side: -1 | 1): BufferGeometry =>
    new BoxGeometry(thickness, FULL_HEIGHT, depth).translate(
      (side * (width + thickness)) / 2,
      FULL_HEIGHT / 2,
      0,
    );
  const lintel = new BoxGeometry(width, thickness, depth).translate(0, height + thickness / 2, 0);
  const geometry = mergeGeometries([post(-1), post(1), lintel]);

  const normals = geometry.getAttribute('normal');
  const colors: number[] = [];
  for (let i = 0; i < normals.count; i++) {
    const { r, g, b } = Math.abs(normals.getZ(i)) > 0.5 ? INK : INK_IN_PROFILE;
    colors.push(r, g, b);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 3));
  return new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
}

function createPortal(): Mesh<PlaneGeometry, ShaderMaterial> {
  const material = new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: portalVertexShader,
    fragmentShader: portalFragmentShader,
    side: DoubleSide,
    uniforms: {
      uInk: { value: INK },
      uSheen: { value: INK_IN_PROFILE },
      uHalfWidth: { value: OPENING.width / 2 },
      uHeight: { value: OPENING.height },
      uTime: { value: 0 },
      uShare: { value: 0 },
      uVisibility: { value: 0 },
    },
  });
  const { width, height } = OPENING;
  return new Mesh(new PlaneGeometry(width, height).translate(0, height / 2, 0), material);
}
