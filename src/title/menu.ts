import { VR_CONTROLS } from '../core/vrControls.ts';
import type { WaysIn } from './waysIn.ts';

/**
 * What is on the page over the game, which the stylesheet arranges. While the player is `immersed` in a
 * headset there is no menu on it, as the page can be glimpsed on the way in.
 */
export type ScreenName = 'title' | 'entering' | 'playing' | 'paused' | 'immersed';

/** How far the ink closes before whatever is written over the picture goes too. */
const HIDES_DISPLAY = 0.4;

/** Whether this is a headset's own browser. */
export const isHeadset = /OculusBrowser|\bVR\b/.test(navigator.userAgent);

/** Something that has to be in index.html. */
export function element<T extends HTMLElement>(id: string): T {
  const found = document.getElementById(id);
  if (!found) throw new Error(`Missing #${id} in index.html`);
  return found as T;
}

export const screenNow = (): string | undefined => document.body.dataset.state;

export function setScreen(name: ScreenName): void {
  document.body.dataset.state = name;
}

/** Writes the level wherever the page mentions it. */
export function showLevel(number: number): void {
  for (const place of document.querySelectorAll('[data-level]')) place.textContent = `${number}`;
}

/** Keeps what is written over the picture out of the way of the ink between levels. */
export function showVeil(closed: number): void {
  document.body.toggleAttribute('data-veiled', closed > HIDES_DISPLAY);
}

/** The words and buttons of the title and pause pages. */
export class Menu {
  readonly #play = element<HTMLButtonElement>('play');
  readonly #enterVr = element<HTMLButtonElement>('enter-vr');
  readonly #problem = element('problem');

  constructor(onPlay: () => void, onEnterVr: () => void) {
    this.#play.addEventListener('click', onPlay);
    this.#enterVr.addEventListener('click', onEnterVr);
    listVrControls();
  }

  offer({ vr, here }: WaysIn): void {
    this.#enterVr.hidden = !vr;
    element('comfort').hidden = !vr;
    this.#play.hidden = !here;
    element('best-in-vr').hidden = vr;
    // The controls worth reading about are those of the way in that is offered.
    const isForHeadset = vr && (isHeadset || !here);
    document.body.dataset.help = isForHeadset ? 'headset' : document.body.dataset.controls;
  }

  /** From now on, VR is somewhere to go back to. */
  offerReturnToVr(): void {
    this.#enterVr.textContent = 'Return to VR';
  }

  set problem(words: string) {
    this.#problem.textContent = words;
  }

  /** So that the keyboard can go straight back in. */
  focus(): void {
    (this.#play.hidden ? this.#enterVr : this.#play).focus();
  }
}

/** The same words as on the sign in the game. */
function listVrControls(): void {
  const rows = VR_CONTROLS.map(([action, control]) => {
    const row = document.createElement('div');
    const [term, detail] = [document.createElement('dt'), document.createElement('dd')];
    term.textContent = action;
    detail.textContent = control;
    row.append(term, detail);
    return row;
  });
  document.querySelector('.for-headset')?.replaceChildren(...rows);
}
