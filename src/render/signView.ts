import type { Mesh } from 'three';
import type { Vec3 } from '../core/math.ts';
import { font, INK_ON_PAGE, QUIET_ON_PAGE, TextPanel, writeLine } from './textPanel.ts';

/** What to do, and how, in the order a new player needs it. */
const CONTROLS: readonly (readonly [string, string])[] = [
  ['Paint', 'Trigger'],
  ['Walk', 'Left stick, clicked in to run'],
  ['Turn', 'Right stick'],
  ['Climb', 'Grip anything, and pull'],
  ['Jump', 'A or X'],
  ['Glide', 'Arms out as you fall'],
  ['Steer', 'Dip a hand'],
];

/** In millimetres. */
const SIZE = { width: 1120, height: 910 };
const ROW = SIZE.height / CONTROLS.length;
const TYPE = { action: 76, control: 58 };
const COLUMN = 290;
const RULE = 2.5;
const MARGIN = 10;

/** In metres from the player's feet: left of the way out, and turned to face them. */
const PLACE = { x: -1.1, y: 1.5, z: -2.15 };

/** VR players cannot see the web page, so the controls hang in the air beside the first spawn. */
export class SignView {
  readonly mesh: Mesh;

  constructor() {
    const panel = new TextPanel(SIZE.width, SIZE.height);
    panel.draw(drawControls);
    this.mesh = panel.mesh;
    this.mesh.rotation.y = Math.atan2(-PLACE.x, -PLACE.z);
  }

  placeBeside(spawn: Vec3): void {
    this.mesh.position.set(spawn.x + PLACE.x, spawn.y + PLACE.y, spawn.z + PLACE.z);
  }
}

function drawControls(context: CanvasRenderingContext2D): void {
  CONTROLS.forEach(([action, control], row) => {
    const baseline = (row + 0.5) * ROW + TYPE.action * 0.36;
    context.font = font(600, TYPE.action);
    writeLine(context, action, MARGIN, baseline, INK_ON_PAGE);
    context.font = font(450, TYPE.control);
    writeLine(context, control, COLUMN, baseline, QUIET_ON_PAGE);
    if (row > 0) {
      context.fillStyle = '#d9d8de';
      context.fillRect(MARGIN, row * ROW - RULE / 2, SIZE.width - 2 * MARGIN, RULE);
    }
  });
}
