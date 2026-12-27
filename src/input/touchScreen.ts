import type { FlatSource } from './flatSource.ts';
import { STICK_RADIUS, TouchGestures, type TouchZone } from './touchGestures.ts';

const ZONES: readonly TouchZone[] = ['stick', 'look', 'fire', 'climb', 'jump'];

const zoneOf = (element: HTMLElement): TouchZone | undefined =>
  ZONES.find((zone) => zone === element.dataset.zone);

/** On-screen stick and buttons. Every element with a data-zone inside `root` is a control. */
export class TouchScreen implements FlatSource {
  onActiveChange: () => void = () => {};
  readonly #gestures = new TouchGestures();
  readonly #thumbstick: HTMLElement;
  #isActive = false;

  constructor(root: HTMLElement, pauseButton: HTMLElement, thumbstick: HTMLElement) {
    this.#thumbstick = thumbstick;
    thumbstick.style.setProperty('--radius', `${STICK_RADIUS}px`);
    for (const control of root.querySelectorAll<HTMLElement>('[data-zone]')) {
      const zone = zoneOf(control);
      if (zone) this.#listen(control, zone);
    }
    pauseButton.addEventListener('click', () => this.#setActive(false));
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.#setActive(false);
    });
  }

  get isActive(): boolean {
    return this.#isActive;
  }

  async activate(): Promise<void> {
    this.#setActive(true);
  }

  readonly read = () => this.#gestures.read();

  #listen(control: HTMLElement, zone: TouchZone): void {
    control.addEventListener('pointerdown', (event) => {
      // Keeps the finger's events coming here even after it slides off the control.
      control.setPointerCapture(event.pointerId);
      control.classList.add('held');
      this.#gestures.start(event.pointerId, zone, event.clientX, event.clientY);
      if (zone === 'stick') this.#showThumbstick(event);
    });
    control.addEventListener('pointermove', (event) => {
      this.#gestures.move(event.pointerId, event.clientX, event.clientY);
      if (zone === 'stick') this.#moveKnob();
    });
    // Fires after the finger lifts, and also if the system takes the touch away.
    control.addEventListener('lostpointercapture', (event) => {
      this.#gestures.end(event.pointerId);
      control.classList.remove('held');
      if (zone === 'stick') this.#thumbstick.hidden = true;
    });
  }

  #showThumbstick({ clientX, clientY }: PointerEvent): void {
    this.#thumbstick.style.left = `${clientX}px`;
    this.#thumbstick.style.top = `${clientY}px`;
    this.#thumbstick.hidden = false;
    this.#moveKnob();
  }

  #moveKnob(): void {
    const { x, y, isRunning } = this.#gestures.stick;
    this.#thumbstick.style.setProperty('--x', `${x}`);
    this.#thumbstick.style.setProperty('--y', `${-y}`);
    this.#thumbstick.classList.toggle('running', isRunning);
  }

  #setActive(isActive: boolean): void {
    this.#isActive = isActive;
    if (!isActive) this.#gestures.releaseAll();
    this.onActiveChange();
  }
}
