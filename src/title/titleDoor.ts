import type { Box } from './wordmark.ts';

const INK = '21 20 26';
const SMOKE_STRANDS = 3;
const SMOKE_STEPS = 60;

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

/** The same thread of ink that stands over the door in the game, rising to the top of the page. */
export function drawSmoke(context: CanvasRenderingContext2D, door: Box, time: number): void {
  const rise = door.y;
  if (rise <= 0) return;
  const middle = door.x + door.width / 2;
  const fade = context.createLinearGradient(0, door.y, 0, 0);
  fade.addColorStop(0, `rgb(${INK} / 0.95)`);
  fade.addColorStop(0.35, `rgb(${INK} / 0.5)`);
  fade.addColorStop(1, `rgb(${INK} / 0)`);
  context.fillStyle = fade;

  for (let strand = 0; strand < SMOKE_STRANDS; strand++) {
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    for (let step = 0; step <= SMOKE_STEPS; step++) {
      const height = step / SMOKE_STEPS;
      const up = (height * rise) / door.width;
      const rising = up - time * 0.5;
      const loose = Math.min(1, up / 3) * door.width;
      const drift =
        loose * (0.1 + 0.05 * up) * Math.sin(rising * 1.1 + strand * 2.1) +
        loose * 0.06 * up * Math.sin(rising * 0.37 + strand * 0.6);
      const turn = Math.abs(Math.sin(rising * 0.6 + strand * 2.4));
      const halfWidth = door.width * (0.008 + 0.05 * turn * Math.min(1, up / 4));
      left.push([middle + drift - halfWidth, door.y - height * rise]);
      right.push([middle + drift + halfWidth, door.y - height * rise]);
    }
    context.globalAlpha = strand === 0 ? 1 : 0.4;
    context.beginPath();
    for (const [px, py] of [...left, ...right.reverse()]) context.lineTo(px, py);
    context.fill();
  }
  context.globalAlpha = 1;
}
