import type { Box } from './wordmark.ts';

const INK = '21 20 26';
/** Folds of the smoke: how dark each is, and where it is in its own slow dance. */
const FOLDS = [
  { ink: 1, phase: 0 },
  { ink: 0.6, phase: 2.1 },
  { ink: 0.6, phase: 4.4 },
];
/** Each fold is laid down several times, ever narrower, which gives it a soft edge. */
const LAYERS = Array.from({ length: 9 }, (_, i) => 1 - i / 9);
const LAYER_INK = 0.13;
const SMOKE_STEPS = 48;

/** As shares of the door's own width and height: a cap, the door itself, and two steps. */
const SLABS = [
  { inset: 0, top: 0, bottom: 0.045 },
  { inset: 0.05, top: 0.045, bottom: 0.075 },
  { inset: 0.11, top: 0.075, bottom: 0.955 },
  { inset: 0.045, top: 0.955, bottom: 0.978 },
  { inset: 0, top: 0.978, bottom: 1 },
];
/** The next white, seen through the door, and its reflection. */
const BEYOND = { width: 0.2, top: 0.42, floor: 0.68, reflection: 0.2 };

export function drawDoor(context: CanvasRenderingContext2D, box: Box): void {
  const { x, y, width, height } = box;
  context.fillStyle = `rgb(${INK})`;
  for (const { inset, top, bottom } of SLABS) {
    context.fillRect(
      x + inset * width,
      y + top * height,
      width * (1 - 2 * inset),
      (bottom - top) * height + 0.5,
    );
  }
  const left = x + (width * (1 - BEYOND.width)) / 2;
  const floor = y + BEYOND.floor * height;
  context.fillStyle = '#fff';
  context.fillRect(
    left,
    y + BEYOND.top * height,
    width * BEYOND.width,
    floor - y - BEYOND.top * height,
  );
  const reflection = context.createLinearGradient(0, floor, 0, floor + BEYOND.reflection * height);
  reflection.addColorStop(0, 'rgb(255 255 255 / 0.5)');
  reflection.addColorStop(1, 'rgb(255 255 255 / 0)');
  context.fillStyle = reflection;
  context.fillRect(left, floor, width * BEYOND.width, BEYOND.reflection * height);
}

/**
 * The smoke that stands over the door in the game: narrow and dark where it leaves, then curling,
 * spreading and thinning until it is lost at the top of the page.
 */
export function drawSmoke(context: CanvasRenderingContext2D, door: Box, time: number): void {
  const rise = door.y;
  if (rise <= 0) return;
  const middle = door.x + door.width / 2;
  const fade = context.createLinearGradient(0, door.y, 0, 0);
  fade.addColorStop(0, `rgb(${INK} / 0.9)`);
  fade.addColorStop(0.3, `rgb(${INK} / 0.55)`);
  fade.addColorStop(0.65, `rgb(${INK} / 0.2)`);
  fade.addColorStop(1, `rgb(${INK} / 0)`);
  context.fillStyle = fade;

  for (const { ink, phase } of FOLDS) {
    const spine = Array.from({ length: SMOKE_STEPS + 1 }, (_, step) => {
      const height = (step / SMOKE_STEPS) * rise;
      return { y: door.y - height, ...foldAt(height / door.width, time, phase) };
    });
    context.globalAlpha = ink * LAYER_INK;
    for (const share of LAYERS) {
      context.beginPath();
      for (const { x, halfWidth, y } of spine) {
        context.lineTo(middle + (x - halfWidth * share) * door.width, y);
      }
      for (const { x, halfWidth, y } of [...spine].reverse()) {
        context.lineTo(middle + (x + halfWidth * share) * door.width, y);
      }
      context.fill();
    }
  }
  context.globalAlpha = 1;
}

/** Where a fold is, and how wide, all in widths of the door. `up` is how far above the door. */
function foldAt(up: number, time: number, phase: number): { x: number; halfWidth: number } {
  const rising = up - time * 0.5;
  const loose = Math.min(1, up / 2.5);
  const sway = (0.05 + 0.06 * up) * Math.sin(rising * 0.9 + 0.7);
  const curl = (0.05 + 0.035 * up) * Math.sin(rising * 1.7 + phase);
  // A sheet that turns as it climbs is broad, and then narrow.
  const turn = 0.45 + 0.55 * Math.abs(Math.sin(rising * 0.7 + phase));
  return { x: loose * (sway + curl), halfWidth: (0.05 + 0.055 * up) * turn };
}
