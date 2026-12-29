import { clamp, smoothstep } from '../core/math.ts';
import { createRng, type Rng } from '../core/rng.ts';
import { prefersReducedMotion } from '../render/motionPreference.ts';
import { paintColor } from '../render/palette.ts';
import { drawDrip, dripAfter } from './drip.ts';
import { createSplat, drawSplat, type Splat } from './splat.ts';
import { drawDoor, drawSmoke } from './titleDoor.ts';
import {
  type Box,
  type DripPlace,
  LINE_HEIGHT,
  layOutWord,
  traceLetters,
  type WordLayout,
} from './wordmark.ts';

const MAX_PIXEL_RATIO = 2;
/** Seconds. After longer than this, such as in a hidden tab, the page picks up where it left off. */
const MAX_FRAME = 0.25;
/** How far the letters go back from the page, in cap heights, and how much darker their sides are. */
const DEPTH = { x: 0.022, y: 0.05, steps: 8, shade: 0.3 };

/** Room under the baseline for round letters, which sit a little below it. */
const OVERSHOOT = 0.02;

/** Seconds from a shot leaving to it landing, then to its paint spreading, then trickling down. */
const FLIGHT = 0.16;
const SPREAD = 0.14;
const TRICKLE = 1.6;
const BALL_RADIUS = 0.07;

/** The opening burst: enough paint to read the word by, and not enough to finish it. */
const OPENING = {
  /** One shot for each cell of a grid over each letter, so that no part of it is missed by much. */
  ...{ columnsPerCap: 2.4, rows: 3 },
  ...{ delay: 0.3, interval: 0.03 },
  ...{ firstHue: 0.52, hueRange: 0.85 },
};
/** Early enough that whatever was fired then has long since landed. */
const LONG_AGO = -60;
/** One shot for each of these the pointer moves, in cap heights. */
const POINTER_SPACING = 0.2;
const HUE_STEP = 0.013;

type Shot = Readonly<{ splat: Splat; firedAt: number }>;
/** Paint that landed at the very edge of a letter, and is on its way over it. */
type RunningPaint = Readonly<{ place: DripPlace; shot: Shot }>;

/**
 * The title page. The word is there from the start, white on white; what shows it is paint, thrown
 * at it as the page opens and then by whoever moves a pointer over it.
 */
export class TitlePage {
  readonly #canvas: HTMLCanvasElement;
  readonly #heading: HTMLElement;
  /** Chosen by eye, for a first burst by which every letter can be read. */
  readonly #rng = createRng(19);
  /** Paint that has dried, as big as the word. It lands everywhere; only the letters show it. */
  readonly #dry = createLayer();
  readonly #wet = createLayer();
  readonly #face = createLayer();
  readonly #side = createLayer();
  #word: WordLayout = layOutWord(1000);
  /** The fronts of the letters, and the fronts with everything behind them. */
  #letters = new Path2D();
  #solid = new Path2D();
  #shots: Shot[] = [];
  #running: RunningPaint[] = [];
  #hue = OPENING.firstHue;
  #lastPointer: Readonly<{ x: number; y: number }> | null = null;
  #time = 0;
  #lastFrameAt: number | null = null;
  #isRunning = false;
  #isSettled = false;

  constructor(canvas: HTMLCanvasElement, heading: HTMLElement, page: HTMLElement) {
    this.#canvas = canvas;
    this.#heading = heading;
    this.#layOut();
    this.#fireOpening();
    new ResizeObserver(() => this.#onResize()).observe(page);
    page.addEventListener('pointermove', (event) => this.#follow(event));
    page.addEventListener('pointerdown', (event) => {
      this.#lastPointer = null;
      this.#follow(event);
    });
  }

  /** Where the door is on the page, for whoever is about to go through it. */
  get door(): Box {
    const { x, y } = this.#wordOrigin();
    const { door, capHeight } = this.#word;
    return {
      x: x + door.x * capHeight,
      y: y + door.y * capHeight,
      width: door.width * capHeight,
      height: door.height * capHeight,
    };
  }

  start(): void {
    if (this.#isRunning) return;
    this.#isRunning = true;
    this.#lastFrameAt = null;
    requestAnimationFrame((at) => this.#frame(at));
  }

  stop(): void {
    this.#isRunning = false;
  }

  #frame(at: number): void {
    if (!this.#isRunning) return;
    this.#time += clamp((at - (this.#lastFrameAt ?? at)) / 1000, 0, MAX_FRAME);
    this.#lastFrameAt = at;
    this.#draw();
    requestAnimationFrame((next) => this.#frame(next));
  }

  #onResize(): void {
    if (!this.#isRunning) return;
    const { clientWidth, clientHeight } = this.#canvas;
    const ratio = pixelRatio();
    const isSame =
      this.#canvas.width === Math.round(clientWidth * ratio) &&
      this.#canvas.height === Math.round(clientHeight * ratio);
    if (isSame) return;
    const before = this.#word;
    this.#layOut();
    if (before.capHeight === this.#word.capHeight) return;
    // Paint is thrown at a word of one size, so a new size starts clean, with its opening finished.
    this.#shots = [];
    this.#hue = OPENING.firstHue;
    this.#fireOpening(LONG_AGO);
  }

  #layOut(): void {
    this.#word = layOutWord(this.#heading.clientWidth);
    const { capHeight, lines, width } = this.#word;
    const height = capHeight * (1 + (lines - 1) * LINE_HEIGHT + DEPTH.y + OVERSHOOT);
    this.#heading.style.height = `${height}px`;
    this.#letters = traceLetters(this.#word);
    this.#solid = thicken(this.#letters, capHeight);
    this.#isSettled = false;

    const ratio = pixelRatio();
    this.#canvas.width = Math.round(this.#canvas.clientWidth * ratio);
    this.#canvas.height = Math.round(this.#canvas.clientHeight * ratio);
    for (const layer of [this.#dry, this.#wet, this.#face, this.#side]) {
      layer.canvas.width = Math.ceil((width + DEPTH.x * capHeight) * ratio);
      layer.canvas.height = Math.ceil(height * ratio);
      layer.scale(ratio, ratio);
    }
  }

  #wordOrigin(): { x: number; y: number } {
    const heading = this.#heading.getBoundingClientRect();
    const canvas = this.#canvas.getBoundingClientRect();
    return { x: heading.left - canvas.left, y: heading.top - canvas.top };
  }

  /** Works along the word letter by letter, as anyone would, and not neatly. */
  #fireOpening(startAt = prefersReducedMotion ? LONG_AGO : 0): void {
    const { letters, capHeight, drips } = this.#word;
    const { delay, interval, firstHue, hueRange, columnsPerCap, rows } = OPENING;
    const spots = letters.flatMap((letter) => {
      const columns = Math.round(letter.width * columnsPerCap);
      return shuffled(columns * rows, this.#rng).map((spot) => ({
        x: letter.x + (letter.width * ((spot % columns) + this.#rng.next())) / columns,
        y: letter.y + (Math.floor(spot / columns) + this.#rng.next()) / rows,
      }));
    });
    spots.forEach(({ x, y }, i) => {
      this.#hue = firstHue + (hueRange * i) / spots.length;
      this.#fire(x * capHeight, y * capHeight, startAt + this.#time + delay + i * interval);
    });
    const finishedAt = startAt + this.#time + delay + spots.length * interval;
    this.#running = drips.map((place, i) => {
      // The same colour as the rest of its letter.
      this.#hue = firstHue + (hueRange * (place.letter + 0.5)) / letters.length;
      const firedAt = finishedAt + i * interval;
      return { place, shot: this.#fire(place.x * capHeight, (place.y - 0.1) * capHeight, firedAt) };
    });
    this.#hue = firstHue + hueRange;
  }

  #follow({ clientX, clientY, target }: PointerEvent): void {
    if (!this.#isRunning) return;
    if (target instanceof Element && target.closest('button, a, label')) return;
    const heading = this.#heading.getBoundingClientRect();
    const at = { x: clientX - heading.left, y: clientY - heading.top };
    const last = this.#lastPointer;
    const spacing = POINTER_SPACING * this.#word.capHeight;
    if (last && Math.hypot(at.x - last.x, at.y - last.y) < spacing) return;
    this.#lastPointer = at;
    this.#hue += HUE_STEP;
    this.#fire(at.x, at.y, this.#time);
  }

  #fire(x: number, y: number, firedAt: number): Shot {
    const colour = paintColor(this.#hue % 1);
    const splat = createSplat(
      {
        x,
        y,
        radius: this.#rng.range(0.2, 0.36) * this.#word.capHeight,
        colour: colour.getStyle(),
        rimColour: colour.multiplyScalar(0.78).getStyle(),
      },
      this.#rng.range(1, 1e6),
    );
    const shot = { splat, firedAt };
    this.#shots.push(shot);
    this.#isSettled = false;
    return shot;
  }

  #draw(): void {
    this.#dryOut();
    this.#colourLetters();
    const context = this.#canvas.getContext('2d');
    if (!context) return;
    const ratio = pixelRatio();
    const { x, y } = this.#wordOrigin();
    context.setTransform(ratio, 0, 0, ratio, 0, 0);
    context.clearRect(0, 0, this.#canvas.width, this.#canvas.height);
    for (const { canvas } of [this.#side, this.#face]) {
      context.drawImage(canvas, x, y, canvas.width / ratio, canvas.height / ratio);
    }
    drawSmoke(context, this.door, prefersReducedMotion ? 0 : this.#time);
    drawDoor(context, this.door);
    context.translate(x, y);
    this.#drawDrips(context);
    this.#drawBalls(context);
  }

  /** Paint that has stopped moving is kept as a picture, however much of it there is. */
  #dryOut(): void {
    while (this.#shots[0] && this.#age(this.#shots[0]) > SPREAD + TRICKLE) {
      drawSplat(this.#dry, (this.#shots.shift() as Shot).splat, 1, 1);
    }
  }

  /** Seconds since a shot landed. */
  #age = ({ firedAt }: Shot): number => this.#time - firedAt - FLIGHT;

  #colourLetters(): void {
    // Nothing wet, and nothing dried since the last time: the picture has not changed.
    if (this.#isSettled) return;
    this.#isSettled = this.#shots.length === 0;
    replaceWith(this.#wet, this.#dry);
    for (const shot of this.#shots) {
      const age = this.#age(shot);
      if (age <= 0) continue;
      const size = 1 - (1 - clamp(age / SPREAD, 0, 1)) ** 3;
      const run = 1 - (1 - clamp((age - SPREAD) / TRICKLE, 0, 1)) ** 2;
      drawSplat(this.#wet, shot.splat, size, run);
    }

    replaceWith(this.#face, this.#wet);
    this.#face.globalCompositeOperation = 'destination-in';
    this.#face.fill(this.#letters);

    replaceWith(this.#side, this.#wet);
    this.#side.globalCompositeOperation = 'source-atop';
    this.#side.fillStyle = `rgb(21 20 26 / ${DEPTH.shade})`;
    this.#side.fillRect(0, 0, this.#word.width * 2, this.#word.width * 2);
    this.#side.globalCompositeOperation = 'destination-in';
    this.#side.fillStyle = '#000';
    this.#side.fill(this.#solid);
  }

  #drawDrips(context: CanvasRenderingContext2D): void {
    const { capHeight } = this.#word;
    for (const { place, shot } of this.#running) {
      const { colour, rimColour } = shot.splat;
      const sheds = place.sheds && !prefersReducedMotion;
      const drip = dripAfter(this.#age(shot), place.length, sheds);
      const [x, y] = [place.x * capHeight, place.y * capHeight];
      drawDrip(context, { x, y, capHeight, colour, rimColour }, drip);
    }
  }

  /** Balls of paint shrink as they fly away from the viewer. Those that miss the word are lost. */
  #drawBalls(context: CanvasRenderingContext2D): void {
    for (const { splat, firedAt } of this.#shots) {
      const flown = (this.#time - firedAt) / FLIGHT;
      if (flown <= 0 || flown >= 1) continue;
      const radius = BALL_RADIUS * this.#word.capHeight * (1 - 0.65 * smoothstep(0, 1, flown));
      context.fillStyle = splat.colour;
      context.beginPath();
      context.arc(splat.x, splat.y, radius, 0, 2 * Math.PI);
      context.fill();
    }
  }
}

const pixelRatio = (): number => Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO);

function createLayer(): CanvasRenderingContext2D {
  const context = document.createElement('canvas').getContext('2d');
  if (!context) throw new Error('This browser cannot draw on a canvas.');
  return context;
}

function replaceWith(layer: CanvasRenderingContext2D, source: CanvasRenderingContext2D): void {
  layer.save();
  layer.setTransform(1, 0, 0, 1, 0, 0);
  layer.globalCompositeOperation = 'copy';
  layer.drawImage(source.canvas, 0, 0);
  layer.restore();
  layer.globalCompositeOperation = 'source-over';
}

/** Draws letters out backward from the page into solid blocks. */
function thicken(letters: Path2D, capHeight: number): Path2D {
  const solid = new Path2D();
  for (let step = 1; step <= DEPTH.steps; step++) {
    const back = (step / DEPTH.steps) * capHeight;
    solid.addPath(letters, new DOMMatrix().translate(DEPTH.x * back, DEPTH.y * back));
  }
  return solid;
}

function shuffled(count: number, rng: Rng): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  for (let i = count - 1; i > 0; i--) {
    const j = rng.int(0, i);
    [order[i], order[j]] = [order[j] as number, order[i] as number];
  }
  return order;
}
