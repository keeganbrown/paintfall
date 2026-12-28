/** Runs in the browser, so that icons are drawn by the same code as the title page. */
import { paintColor } from '../../src/render/palette.ts';
import { createSplat, drawSplat } from '../../src/title/splat.ts';
import { drawDoor } from '../../src/title/titleDoor.ts';

/** Everything is laid out on a sheet this wide. The door stands high, for the paint to run. */
const SHEET = 512;
const DOOR = { x: 172, y: 82, width: 168, height: 330 };
/** One burst behind it, in a blue that is nothing like the red of danger. */
const BURST = { x: 249, y: 236, radius: 176, hue: 0.72, seed: 13, run: 0.5 };
const RIM_SHADE = 0.78;

/**
 * The way out, and paint: `scale` shrinks both toward the middle, as some systems cut icons to a
 * circle. The white goes all the way to the edges, with no rounding, as every one of them asks.
 */
export function drawIcon(size: number, scale: number): string {
  const context = whiteCanvas(size);
  const drawn = size * scale;
  const margin = (size - drawn) / 2;
  const fine = drawSheet(drawn * 4);
  context.drawImage(halved(halved(fine)), margin, margin, drawn, drawn);
  return context.canvas.toDataURL('image/png');
}

/** Drawn large first, as the door's thin steps would leave hairlines between them if drawn small. */
function drawSheet(size: number): HTMLCanvasElement {
  const context = whiteCanvas(size);
  context.scale(size / SHEET, size / SHEET);
  const colour = paintColor(BURST.hue);
  const paint = {
    ...BURST,
    colour: colour.getStyle(),
    rimColour: colour.multiplyScalar(RIM_SHADE).getStyle(),
  };
  drawSplat(context, createSplat(paint, BURST.seed), 1, BURST.run);
  drawDoor(context, DOOR);
  return context.canvas;
}

/** Shrinking by more than half at once skips pixels, which leaves edges ragged. */
function halved(picture: HTMLCanvasElement): HTMLCanvasElement {
  const context = whiteCanvas(picture.width / 2);
  context.drawImage(picture, 0, 0, picture.width / 2, picture.height / 2);
  return context.canvas;
}

function whiteCanvas(size: number): CanvasRenderingContext2D {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('This browser cannot draw on a canvas.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, size, size);
  return context;
}
