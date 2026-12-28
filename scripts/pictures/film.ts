/** Runs in the browser: plays in the emulated headset, and films the best of it. */
import type { PilotApi } from '../../src/agent/pilotApi.ts';
import { climbTower, leap, paint } from './scenes.ts';

export const FILM = { seed: 4, level: 3, width: 1920, height: 1080 };
/** At most: a busy browser leaves some out. */
const FRAMES_PER_SECOND = 30;
const FORMAT = 'video/mp4;codecs=avc1.640028';
const BITS_PER_SECOND = 2.5e6;

/** An MP4 in base64, and how long it should last. */
type Film = Readonly<{ movie: string; seconds: number }>;

/** Films the middle of what the left eye sees; `margin` is how much wider the eye's own picture is. */
export async function film(pilot: PilotApi, margin: number): Promise<Film> {
  const camera = new Camera(pilot, margin);
  await pilot.run(1.3);
  camera.roll();
  await uncover(pilot);
  camera.cut();

  const facing = await climbTower(pilot);
  await paint(pilot, { from: facing + 38, to: facing - 38, strokes: 20, low: -50, high: -4 });
  camera.roll();
  await leap(pilot, facing);
  await pilot.run(3);
  return camera.develop();
}

/** Paints what lies ahead from left to right, in one go, looking where the paint lands. */
async function uncover(pilot: PilotApi): Promise<void> {
  const { from, to, strokes, low, high } = { from: 36, to: -36, strokes: 10, low: -11, high: 22 };
  for (let i = 0; i < strokes; i++) {
    const yaw = from + ((to - from) * i) / (strokes - 1);
    const [start, end] = i % 2 === 0 ? [low, high] : [high, low];
    const right = { x: 0.18, y: 1.26, z: -0.42, yaw, trigger: true };
    const head = { yaw: yaw / 4, pitch: 3 };
    await pilot.move({ head, right: { ...right, pitch: start } }, 0.15);
    await pilot.move({ right: { pitch: end } }, 0.8);
  }
  await pilot.move({ right: { yaw: 8, pitch: 5, trigger: false }, head: { yaw: -6 } }, 1.6);
}

/** Takes a frame whenever enough game time has passed, however long the browser needs for each. */
class Camera {
  readonly #pilot: PilotApi;
  readonly #margin: number;
  readonly #sheet = document.createElement('canvas').getContext('2d', { alpha: false });
  readonly #recorder: MediaRecorder;
  readonly #track: CanvasCaptureMediaStreamTrack;
  readonly #parts: Blob[] = [];
  #isRolling = false;
  #lastFrame = -1;
  #rolledAt = 0;
  #seconds = 0;

  constructor(pilot: PilotApi, margin: number) {
    if (!this.#sheet) throw new Error('This browser cannot draw on a canvas.');
    this.#pilot = pilot;
    this.#margin = margin;
    const { canvas } = this.#sheet;
    canvas.width = FILM.width;
    canvas.height = FILM.height;
    const stream = canvas.captureStream(0);
    this.#track = stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack;
    this.#recorder = new MediaRecorder(stream, {
      mimeType: FORMAT,
      videoBitsPerSecond: BITS_PER_SECOND,
    });
    this.#recorder.addEventListener('dataavailable', ({ data }) => this.#parts.push(data));
    this.#recorder.start();
    const look = (): void => {
      this.#look();
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  }

  roll(): void {
    this.#isRolling = true;
    this.#rolledAt = this.#pilot.state().time;
  }

  cut(): void {
    this.#isRolling = false;
    this.#seconds += this.#pilot.state().time - this.#rolledAt;
  }

  async develop(): Promise<Film> {
    this.cut();
    const isDone = new Promise((resolve) => this.#recorder.addEventListener('stop', resolve));
    this.#recorder.stop();
    await isDone;
    const reader = new FileReader();
    const isRead = new Promise((resolve) => reader.addEventListener('load', resolve));
    reader.readAsDataURL(new Blob(this.#parts));
    await isRead;
    return { movie: String(reader.result).split(',')[1] ?? '', seconds: this.#seconds };
  }

  #look(): void {
    if (!this.#isRolling) return;
    const frame = Math.floor(this.#pilot.state().time * FRAMES_PER_SECOND);
    if (frame === this.#lastFrame) return;
    this.#lastFrame = frame;
    const view = document.querySelector<HTMLCanvasElement>('#view');
    if (!view) return;
    const [eyeWidth, { height: eyeHeight }] = [view.width / 2, view];
    const [width, height] = [eyeWidth / this.#margin, eyeHeight / this.#margin];
    const [x, y] = [(eyeWidth - width) / 2, (eyeHeight - height) / 2];
    this.#sheet?.drawImage(view, x, y, width, height, 0, 0, FILM.width, FILM.height);
    this.#track.requestFrame();
  }
}
