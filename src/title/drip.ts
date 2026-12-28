import { clamp, smoothstep } from '../core/math.ts';

/** Paint hanging off the bottom of the word. Lengths are in cap heights, below the baseline. */
export type Drip = Readonly<{
  length: number;
  /** How far below the baseline a drop that has let go is, or null if none is falling. */
  drop: number | null;
}>;

/** Seconds for paint to gather; then between one drop and the next, and for one to leave the page. */
const GATHERING = 3.2;
const BETWEEN_DROPS = 9;
const FALLING = 0.9;
/** What is left hanging once a drop has gone, as a share, and how long the rest takes to shrink back. */
const LEFT_HANGING = 0.55;
const RECOIL = 0.35;
/** Cap heights per second, per second. Slower than the real thing, which nobody would see. */
const GRAVITY = 14;

/** `age` is how long ago the paint landed. */
export function dripAfter(age: number, fullLength: number, sheds: boolean): Drip {
  const gathered = smoothstep(0, GATHERING, age);
  if (!sheds || age < BETWEEN_DROPS / 2) return { length: fullLength * gathered, drop: null };
  const sinceDrop = (age - BETWEEN_DROPS / 2) % BETWEEN_DROPS;
  const recoiled = smoothstep(0, RECOIL, sinceDrop);
  const regrown = smoothstep(RECOIL, BETWEEN_DROPS, sinceDrop);
  const share = 1 - (1 - LEFT_HANGING) * recoiled * (1 - regrown);
  const drop = sinceDrop < FALLING ? fullLength + (GRAVITY * sinceDrop ** 2) / 2 : null;
  return { length: fullLength * share, drop };
}

type Look = Readonly<{
  x: number;
  y: number;
  capHeight: number;
  colour: string;
  rimColour: string;
}>;

/** Half the width of the thread, and the radius of the bead at its end, in cap heights. */
const THREAD = 0.022;
const BEAD = 0.034;
/** How far to each side the paint gathers where it comes over the edge. */
const LIP = 0.075;
const RIM = 0.007;

/** `x` and `y` are where it comes over the edge of the letter, in pixels. */
export function drawDrip(
  context: CanvasRenderingContext2D,
  { x, y, capHeight, colour, rimColour }: Look,
  { length, drop }: Drip,
): void {
  context.save();
  context.translate(x, y);
  context.scale(capHeight, capHeight);
  for (const [fill, inset] of [
    [rimColour, 0],
    [colour, RIM],
  ] as const) {
    context.fillStyle = fill;
    if (length > 0) traceThread(context, length, inset);
    if (drop !== null) traceDrop(context, drop, inset);
  }
  context.restore();
}

function traceThread(context: CanvasRenderingContext2D, length: number, inset: number): void {
  const grown = clamp(length / (3 * BEAD), 0, 1);
  const [lip, thread, bead] = [LIP * grown, THREAD * grown - inset, BEAD * grown - inset];
  if (thread <= 0 || bead <= 0) return;
  const end = Math.max(length - bead - inset, 0);
  const neck = Math.min(end * 0.5, LIP);
  context.beginPath();
  context.moveTo(-lip, 0);
  context.quadraticCurveTo(-thread, 0, -thread, neck);
  context.quadraticCurveTo(-thread, end * 0.8, -bead, end);
  context.arc(0, end, bead, Math.PI, 0, true);
  context.quadraticCurveTo(thread, end * 0.8, thread, neck);
  context.quadraticCurveTo(thread, 0, lip, 0);
  context.fill();
}

function traceDrop(context: CanvasRenderingContext2D, at: number, inset: number): void {
  const radius = BEAD * 1.1 - inset;
  context.beginPath();
  context.moveTo(0, at - 3 * radius);
  context.quadraticCurveTo(radius * 0.9, at - radius, radius, at);
  context.arc(0, at, radius, 0, Math.PI);
  context.quadraticCurveTo(-radius * 0.9, at - radius, 0, at - 3 * radius);
  context.fill();
}
