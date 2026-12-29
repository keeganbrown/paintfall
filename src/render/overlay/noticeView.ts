import type { Mesh } from 'three';
import { add, rotateY, type Vec3, vec3 } from '../../core/math.ts';
import { font, INK_ON_PAGE, TextPanel, writeLine } from './textPanel.ts';

/** In millimetres. */
const SIZE = { width: 1300, height: 150 };
const TYPE = { size: 92, baseline: 104 };
/** In metres from the eyes: a little below them, facing them squarely. */
const AHEAD = 2.2;
const DROP = 0.3;
const TILT = Math.atan2(DROP, AHEAD);
/** With the level card, over everything. */
const RENDER_ORDER = 20;

/** One line in the world, for when the game waits for something from the player. */
export class NoticeView {
  readonly mesh: Mesh;
  readonly #panel = new TextPanel(SIZE.width, SIZE.height);

  constructor(words: string) {
    this.#panel.draw((context) => {
      context.textAlign = 'center';
      context.font = font(600, TYPE.size);
      writeLine(context, words, SIZE.width / 2, TYPE.baseline, INK_ON_PAGE);
    });
    this.mesh = this.#panel.mesh;
    this.#panel.mesh.material.depthTest = false;
    this.mesh.renderOrder = RENDER_ORDER;
    this.mesh.visible = false;
  }

  /** Hangs where the player was looking when it began to show. `heading` is which way that is. */
  update(opacity: number, eyes: Vec3, heading: number): void {
    if (!this.mesh.visible) {
      const { x, y, z } = add(eyes, rotateY(vec3(0, -DROP, -AHEAD), heading));
      this.mesh.position.set(x, y, z);
      this.mesh.rotation.set(-TILT, heading, 0, 'YXZ');
    }
    this.mesh.visible = opacity > 0;
    this.#panel.mesh.material.opacity = opacity;
  }
}
