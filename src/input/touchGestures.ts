import { clamp } from '../core/math.ts';
import { type FlatControls, IDLE_CONTROLS } from '../core/pilot/flatPilot.ts';

/** What a finger controls is decided by where it first lands. */
export type TouchZone = 'stick' | 'look' | 'fire' | 'climb' | 'jump';

/** Dragging this many pixels from where the thumb landed is full speed. */
export const STICK_RADIUS = 50;
/** Pushing on to this many times that distance breaks into a run. */
const RUN_PUSH = 1.6;
const STICK_DEADZONE = 0.15;
const RADIANS_PER_PIXEL = 0.006;
const MAX_PITCH = Math.PI / 2 - 0.01;

const CENTRED = { x: 0, y: 0, isRunning: false };

type Finger = Readonly<{ zone: TouchZone; startX: number; startY: number; x: number; y: number }>;

/**
 * Turns fingers into flat controls. Fingers on the buttons steer the view as well, so one thumb can
 * hold down the paint button and aim it.
 */
export class TouchGestures {
  readonly #fingers = new Map<number, Finger>();
  #yaw = 0;
  #pitch = 0;

  start(id: number, zone: TouchZone, x: number, y: number): void {
    this.#fingers.set(id, { zone, startX: x, startY: y, x, y });
  }

  move(id: number, x: number, y: number): void {
    const finger = this.#fingers.get(id);
    if (!finger) return;
    this.#fingers.set(id, { ...finger, x, y });
    if (finger.zone === 'stick') return;
    this.#yaw -= (x - finger.x) * RADIANS_PER_PIXEL;
    this.#pitch = clamp(this.#pitch - (y - finger.y) * RADIANS_PER_PIXEL, -MAX_PITCH, MAX_PITCH);
  }

  end(id: number): void {
    this.#fingers.delete(id);
  }

  releaseAll(): void {
    this.#fingers.clear();
  }

  /** How far the stick is pushed. x is right, y is forward, together at most 1 long. */
  get stick(): Readonly<{ x: number; y: number; isRunning: boolean }> {
    const finger = [...this.#fingers.values()].find(({ zone }) => zone === 'stick');
    if (!finger) return CENTRED;
    const x = (finger.x - finger.startX) / STICK_RADIUS;
    const y = (finger.startY - finger.y) / STICK_RADIUS;
    const push = Math.hypot(x, y);
    if (push < STICK_DEADZONE) return CENTRED;
    const limit = Math.max(1, push);
    return { x: x / limit, y: y / limit, isRunning: push > RUN_PUSH };
  }

  read(): FlatControls {
    const isHeld = (zone: TouchZone): boolean =>
      [...this.#fingers.values()].some((finger) => finger.zone === zone);
    const { x, y, isRunning } = this.stick;
    return {
      ...IDLE_CONTROLS,
      yaw: this.#yaw,
      pitch: this.#pitch,
      moveX: x,
      moveY: y,
      run: isRunning,
      fire: isHeld('fire'),
      climb: isHeld('climb'),
      jump: isHeld('jump'),
      glide: isHeld('jump'),
    };
  }
}
