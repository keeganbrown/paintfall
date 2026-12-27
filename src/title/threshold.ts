import { clamp, smoothstep } from '../core/math.ts';
import { createRng } from '../core/rng.ts';
import { prefersReducedMotion } from '../render/motionPreference.ts';
import type { Box } from './wordmark.ts';

/** Quick to close. The game opens in the same ink, and lifts it in its own time. */
const CLOSE_MS = 420;
/** For the game to draw itself behind the ink before the ink goes. */
const HANDOVER_MS = 80;

/** The ink is soft, so it is worked out on this few pixels along the longer side and enlarged. */
const RESOLUTION = 360;
/** All in shares of the longer side: how far its fingers reach, and how soft its edge is. */
const FEATHER = 0.13;
const SOFT = 0.012;
/** How many fingers would fit along the longer side, more or less. */
const FINGERS = 9;

const INK = { r: 21, g: 20, b: 26 };

/**
 * Goes through the title's door: its ink spreads in fingers until it covers the page, as it does from
 * every door after it. `onClosed` is called then, to put the game behind it.
 */
export async function crossThreshold(
  ink: HTMLCanvasElement,
  door: Box,
  onClosed: () => void,
): Promise<void> {
  const drawAt = prefersReducedMotion ? darken(ink) : spreadFrom(ink, door);
  drawAt(0);
  ink.style.visibility = 'visible';
  await play(CLOSE_MS, drawAt);
  onClosed();
  await play(HANDOVER_MS, () => {});
  ink.style.visibility = '';
}

/** Calls `draw` on every frame with how much of the time has passed, from 0 to exactly 1. */
function play(duration: number, draw: (progress: number) => void): Promise<void> {
  return new Promise((resolve) => {
    let startedAt: number | null = null;
    const frame = (now: number): void => {
      startedAt ??= now;
      const progress = Math.min(1, (now - startedAt) / duration);
      draw(progress);
      if (progress < 1) requestAnimationFrame(frame);
      else resolve();
    };
    requestAnimationFrame(frame);
  });
}

/** Without motion, the page simply darkens everywhere at once. */
function darken(ink: HTMLCanvasElement): (progress: number) => void {
  const { context, picture } = preparePicture(ink, 1, 1);
  return (progress) => {
    picture.data[3] = 255 * progress;
    context.putImageData(picture, 0, 0);
  };
}

function spreadFrom(ink: HTMLCanvasElement, door: Box): (progress: number) => void {
  const { innerWidth, innerHeight } = window;
  const scale = RESOLUTION / Math.max(innerWidth, innerHeight);
  const width = Math.ceil(innerWidth * scale);
  const height = Math.ceil(innerHeight * scale);
  const { context, picture } = preparePicture(ink, width, height);
  const reaches = distancesFrom(door, scale, width, height);
  const furthest = reaches.reduce((most, reach) => Math.max(most, reach), 0) + SOFT;

  return (progress) => {
    // Slowly out of the door, and then all at once.
    const front = furthest * progress ** 1.8;
    for (let i = 0; i < reaches.length; i++) {
      const depth = front - (reaches[i] as number);
      picture.data[i * 4 + 3] = 255 * clamp(depth / SOFT, 0, 1);
    }
    context.putImageData(picture, 0, 0);
  };
}

/** How far the ink must spread to reach each pixel: its distance from the door, less its fingers. */
function distancesFrom(door: Box, scale: number, width: number, height: number): Float32Array {
  const noise = createNoise();
  const middle = { x: door.x + door.width / 2, y: door.y + door.height / 2 };
  const reaches = new Float32Array(width * height);
  for (let i = 0; i < reaches.length; i++) {
    const x = ((i % width) + 0.5) / scale;
    const y = (Math.floor(i / width) + 0.5) / scale;
    const outside = Math.hypot(
      Math.max(0, Math.abs(x - middle.x) - door.width / 2),
      Math.max(0, Math.abs(y - middle.y) - door.height / 2),
    );
    const distance = (outside * scale) / RESOLUTION;
    const finger = fingerAt(noise, (x * scale) / RESOLUTION, (y * scale) / RESOLUTION);
    // No fingers inside the door itself, which is ink from the start.
    const loose = smoothstep(0, FEATHER * 0.3, distance);
    reaches[i] = distance === 0 ? 0 : distance + FEATHER * loose * (1 - finger);
  }
  return reaches;
}

type Noise = (x: number, y: number) => number;

/** From 0 to 1: ink spreading in water, in fingers that split into finer ones, as the veil does. */
function fingerAt(noise: Noise, x: number, y: number): number {
  const [across, down] = [x * FINGERS, y * FINGERS];
  const bentX = across + 1.6 * noise(across * 0.8 + 7, down * 0.8);
  const bentY = down + 1.6 * noise(across * 0.8, down * 0.8 + 19);
  const broad = 1 - Math.abs(2 * noise(bentX * 0.7, bentY * 0.7) - 1);
  const fine = 1 - Math.abs(2 * noise(bentX * 2.1 + 31, bentY * 2.1) - 1);
  return broad * 0.7 + fine * 0.3;
}

const NOISE_PERIOD = 64;

/** Smooth random hills between 0 and 1, about a unit across. */
function createNoise(): Noise {
  const rng = createRng(5);
  const heights = Float32Array.from({ length: NOISE_PERIOD ** 2 }, () => rng.next());
  const heightAt = (x: number, y: number): number =>
    heights[(y % NOISE_PERIOD) * NOISE_PERIOD + (x % NOISE_PERIOD)] as number;
  return (x, y) => {
    const [left, top] = [Math.floor(x), Math.floor(y)];
    const across = smoothstep(0, 1, x - left);
    const upper = heightAt(left, top) * (1 - across) + heightAt(left + 1, top) * across;
    const lower = heightAt(left, top + 1) * (1 - across) + heightAt(left + 1, top + 1) * across;
    const down = smoothstep(0, 1, y - top);
    return upper * (1 - down) + lower * down;
  };
}

/** Ink all over, and as yet perfectly clear. */
function preparePicture(
  ink: HTMLCanvasElement,
  width: number,
  height: number,
): { context: CanvasRenderingContext2D; picture: ImageData } {
  ink.width = width;
  ink.height = height;
  const context = ink.getContext('2d');
  if (!context) throw new Error('This browser cannot draw on a canvas.');
  const picture = context.createImageData(width, height);
  for (let i = 0; i < picture.data.length; i += 4) picture.data.set([INK.r, INK.g, INK.b, 0], i);
  return { context, picture };
}
