import {
  DoubleSide,
  GLSL3,
  Group,
  Mesh,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from 'three';
import {
  type DoorShape,
  depthWithin,
  detailWithin,
  doorFor,
  doorScale,
  heightOfOpening,
  nearness,
  numeralVisibility,
  outlineOf,
  whiteBeyond,
} from '../../core/doorway.ts';
import { distanceBetween, type Vec3 } from '../../core/math.ts';
import { prefersReducedMotion } from '../motionPreference.ts';
import { sharedNoise } from '../noiseTexture.ts';
import { font, TextPanel } from '../overlay/textPanel.ts';
import { INK } from '../palette.ts';
import { createDoorFrame, type Plaque, THRESHOLD } from './doorFrame.ts';
import { portalFragmentShader, portalVertexShader } from './portalShader.ts';
import { SmokeView } from './smokeView.ts';

/** Kept from level to level, so that its shader is compiled only once. */
const inkWithin = createPortalMaterial();

/** The one thing visible in the white: a doorway full of ink, with its smoke rising from it. */
export class ExitView {
  readonly group = new Group();
  readonly #floor: Vec3;
  readonly #door = new Group();
  readonly #frame: Mesh;
  readonly #portal: Mesh;
  readonly #numeral: TextPanel;
  readonly #smoke: SmokeView;
  readonly #top: number;

  constructor(floor: Vec3, level: number) {
    const shape = doorFor(level);
    const { mesh, plaque, top, topWidth } = createDoorFrame(shape);
    this.#floor = floor;
    this.#top = top;
    this.#frame = mesh;
    this.#portal = createPortal(shape);
    this.#portal.position.y = THRESHOLD;
    // Each door bears the number of the level it leads to.
    this.#numeral = createNumeral(level + 1, plaque);
    this.#door.add(mesh, this.#portal, ...onBothFaces(this.#numeral, plaque));
    this.#smoke = new SmokeView(topWidth);
    this.group.add(this.#door, this.#smoke.mesh);
    this.group.position.set(floor.x, floor.y, floor.z);
  }

  /** `time` is game time in seconds. */
  update(time: number, head: Vec3): void {
    const stirring = prefersReducedMotion ? 0 : time;
    const distance = distanceBetween(head, this.#floor);
    const scale = doorScale(distance);
    this.#door.scale.setScalar(scale);
    this.#smoke.mesh.position.y = this.#top * scale;
    this.#smoke.update(stirring, scale);

    const numeralOpacity = numeralVisibility(distance);
    this.#numeral.mesh.material.opacity = numeralOpacity;
    this.#numeral.mesh.material.visible = numeralOpacity > 0;

    const { uTime, uShare, uDepth, uDetail, uNearness } = inkWithin.uniforms;
    if (uTime) uTime.value = stirring;
    if (uShare) uShare.value = whiteBeyond(distance);
    if (uDepth) uDepth.value = depthWithin(distance);
    if (uDetail) uDetail.value = detailWithin(distance);
    if (uNearness) uNearness.value = nearness(distance);
  }

  dispose(): void {
    this.#frame.geometry.dispose();
    this.#portal.geometry.dispose();
    this.#numeral.dispose();
    this.#smoke.dispose();
  }
}

function createPortal(door: DoorShape): Mesh {
  const { halfWidth, spring, arc } = door;
  const { uOpening, uArc } = inkWithin.uniforms;
  uOpening?.value.set(halfWidth, spring, heightOfOpening(door));
  uArc?.value.set(arc.offset, arc.y, arc.radius);
  const opening = new Shape(outlineOf(door).map(({ x, y }) => new Vector2(x, y)));
  return new Mesh(new ShapeGeometry(opening), inkWithin);
}

function createPortalMaterial(): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    vertexShader: portalVertexShader,
    fragmentShader: portalFragmentShader,
    side: DoubleSide,
    uniforms: {
      uInk: { value: INK },
      uOpening: { value: new Vector3() },
      uArc: { value: new Vector3() },
      uTime: { value: 0 },
      uShare: { value: 0 },
      uDepth: { value: 0 },
      uDetail: { value: 0 },
      uNearness: { value: 0 },
      uNoise: { value: sharedNoise },
    },
  });
}

function createNumeral(level: number, plaque: Plaque): TextPanel {
  const height = plaque.height * 1000;
  const panel = new TextPanel(height * 1.2, height);
  panel.draw((context) => {
    context.fillStyle = '#fff';
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    const size = height * (level < 100 ? 0.62 : 0.45);
    context.font = font(500, size);
    context.fillText(`${level}`, panel.width / 2, height / 2 + size * 0.36);
  });
  return panel;
}

/** Just proud of the surface, so that the two do not fight. */
const PROUD = 0.004;

function onBothFaces({ mesh: front }: TextPanel, { y, z }: Plaque): [Mesh, Mesh] {
  const back = front.clone();
  front.position.set(0, y, z + PROUD);
  back.position.set(0, y, -z - PROUD);
  back.rotation.y = Math.PI;
  return [front, back];
}
