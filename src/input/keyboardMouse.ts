import { clamp } from '../core/math.ts';
import { type FlatControls, IDLE_CONTROLS } from '../core/pilot/flatPilot.ts';
import type { FlatSource } from './flatSource.ts';

const RADIANS_PER_PIXEL = 0.0022;
const MAX_PITCH = Math.PI / 2 - 0.01;
const LEFT_BUTTON = 0;
const RIGHT_BUTTON = 2;

/** Mouse look and WASD. Active only while the canvas has the pointer locked. */
export class KeyboardMouse implements FlatSource {
  onActiveChange: () => void = () => {};
  readonly #canvas: HTMLCanvasElement;
  readonly #keys = new Set<string>();
  readonly #buttons = new Set<number>();
  #yaw = 0;
  #pitch = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.#canvas = canvas;
    document.addEventListener('keydown', (event) => {
      if (!this.isActive) return;
      this.#keys.add(event.code);
      event.preventDefault();
    });
    document.addEventListener('keyup', (event) => this.#keys.delete(event.code));
    document.addEventListener('mousedown', (event) => {
      if (this.isActive) this.#buttons.add(event.button);
    });
    document.addEventListener('mouseup', (event) => this.#buttons.delete(event.button));
    document.addEventListener('contextmenu', (event) => event.preventDefault());
    document.addEventListener('mousemove', (event) => {
      if (!this.isActive) return;
      this.#yaw -= event.movementX * RADIANS_PER_PIXEL;
      this.#pitch = clamp(this.#pitch - event.movementY * RADIANS_PER_PIXEL, -MAX_PITCH, MAX_PITCH);
    });
    document.addEventListener('pointerlockchange', () => {
      this.#release();
      this.onActiveChange();
    });
    window.addEventListener('blur', () => this.#release());
  }

  get isActive(): boolean {
    return document.pointerLockElement === this.#canvas;
  }

  async activate(): Promise<void> {
    await this.#canvas.requestPointerLock();
  }

  readonly read = (): FlatControls => {
    const held = (...codes: string[]): number => (codes.some((c) => this.#keys.has(c)) ? 1 : 0);
    const isSpaceHeld = held('Space') === 1;
    return {
      ...IDLE_CONTROLS,
      yaw: this.#yaw,
      pitch: this.#pitch,
      moveX: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'),
      moveY: held('KeyW', 'ArrowUp') - held('KeyS', 'ArrowDown'),
      run: held('ShiftLeft', 'ShiftRight') === 1,
      jump: isSpaceHeld,
      glide: isSpaceHeld,
      fire: this.#buttons.has(LEFT_BUTTON),
      climb: this.#buttons.has(RIGHT_BUTTON) || held('KeyE') === 1,
    };
  };

  #release(): void {
    this.#keys.clear();
    this.#buttons.clear();
  }
}
