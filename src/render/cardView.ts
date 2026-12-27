import type { Mesh } from 'three';
import { cardOpacity, type LevelCard, type Reading } from '../core/levelCard.ts';
import { add, rotateY, type Vec3, vec3 } from '../core/math.ts';
import { font, INK_ON_PAGE, QUIET_ON_PAGE, TextPanel, writeLine } from './textPanel.ts';

/** In millimetres. Narrow enough to fit across a phone held upright. */
const SIZE = { width: 1500, height: 520 };
/** In metres from the eyes. */
const AHEAD = 2.6;
/** Below the crosshair and the horizon, so the way ahead and the door are clear above it. */
const DROP = 0.62;
/** Leans back to face the eyes squarely from below them. */
const TILT = Math.atan2(DROP, AHEAD);
/** Drawn over everything, so that nothing can cut the words in half. */
const RENDER_ORDER = 20;

const TITLE = { size: 170, baseline: 180 };
const BODY = { size: 74, baseline: 320, leading: 106 };

/** The words at the start of a level. They keep pace with a player who sets off while reading. */
export class CardView {
  readonly mesh: Mesh;
  readonly #panel = new TextPanel(SIZE.width, SIZE.height);

  constructor() {
    const { mesh } = this.#panel;
    mesh.material.depthTest = false;
    mesh.renderOrder = RENDER_ORDER;
    this.mesh = mesh;
  }

  write({ title, lines }: LevelCard): void {
    this.#panel.draw((context) => {
      const middle = SIZE.width / 2;
      context.textAlign = 'center';
      context.font = font(600, TITLE.size);
      writeLine(context, title, middle, TITLE.baseline, INK_ON_PAGE);
      context.font = font(400, BODY.size);
      lines.forEach((line, i) => {
        const colour = i === 0 ? INK_ON_PAGE : QUIET_ON_PAGE;
        writeLine(context, line, middle, BODY.baseline + i * BODY.leading, colour);
      });
    });
  }

  /** `heading` is the compass direction the player faces. */
  update(reading: Reading, head: Vec3, heading: number): void {
    const opacity = cardOpacity(reading);
    this.mesh.visible = opacity > 0;
    this.#panel.mesh.material.opacity = opacity;
    // Appears where the player is looking, but does not swing around with their head after that.
    if (!this.mesh.visible) this.mesh.rotation.set(-TILT, heading, 0, 'YXZ');
    const { x, y, z } = add(head, rotateY(vec3(0, -DROP, -AHEAD), this.mesh.rotation.y));
    this.mesh.position.set(x, y, z);
  }
}
