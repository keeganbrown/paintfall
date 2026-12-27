import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import { cardOpacity, type LevelCard } from '../core/levelCard.ts';
import { add, rotateY, type Vec3, vec3 } from '../core/math.ts';

const SIZE = { width: 1280, height: 480 };
const WIDTH_METRES = 1.7;
const AHEAD = 2.6;
/** Low enough to leave the door in view above it. */
const DROP = 0.25;
/** Drawn over everything, so that nothing can cut the words in half. */
const RENDER_ORDER = 20;

/** The words at the start of a level. They keep pace with a player who sets off while reading. */
export class CardView {
  readonly mesh: Mesh<PlaneGeometry, MeshBasicMaterial>;
  readonly #canvas = document.createElement('canvas');
  readonly #texture: CanvasTexture;

  constructor() {
    this.#canvas.width = SIZE.width;
    this.#canvas.height = SIZE.height;
    this.#texture = new CanvasTexture(this.#canvas);
    this.#texture.colorSpace = SRGBColorSpace;
    const material = new MeshBasicMaterial({
      map: this.#texture,
      transparent: true,
      depthTest: false,
    });
    const height = (WIDTH_METRES * SIZE.height) / SIZE.width;
    this.mesh = new Mesh(new PlaneGeometry(WIDTH_METRES, height), material);
    this.mesh.renderOrder = RENDER_ORDER;
  }

  write({ title, lines }: LevelCard): void {
    const context = this.#canvas.getContext('2d');
    if (!context) return;
    context.clearRect(0, 0, SIZE.width, SIZE.height);
    context.textAlign = 'center';
    context.textBaseline = 'middle';
    context.fillStyle = '#15141a';
    context.font = '800 130px system-ui, sans-serif';
    context.fillText(title, SIZE.width / 2, 120, SIZE.width);
    context.font = '500 60px system-ui, sans-serif';
    lines.forEach((line, i) => {
      context.fillText(line, SIZE.width / 2, 270 + i * 90, SIZE.width);
    });
    this.#texture.needsUpdate = true;
  }

  /** `heading` is the compass direction the player faces. */
  update(levelTime: number, head: Vec3, heading: number): void {
    const opacity = cardOpacity(levelTime);
    this.mesh.visible = opacity > 0;
    this.mesh.material.opacity = opacity;
    // Appears where the player is looking, but does not swing around with their head after that.
    if (!this.mesh.visible) this.mesh.rotation.y = heading;
    const { x, y, z } = add(head, rotateY(vec3(0, -DROP, -AHEAD), this.mesh.rotation.y));
    this.mesh.position.set(x, y, z);
  }
}
