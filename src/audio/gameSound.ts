import type { Quat, Vec3 } from '../core/math.ts';
import type { Skyfall } from '../core/world/skyfall.ts';
import { SkySound } from './skySound.ts';

/** Owns the browser's audio, which may only begin when the player clicks something. */
export class GameSound {
  #context: AudioContext | null = null;
  #sky: SkySound | null = null;

  /** Must be called from a click or tap. */
  play(): void {
    this.#context ??= new AudioContext();
    this.#sky ??= new SkySound(this.#context);
    void this.#context.resume();
  }

  pause(): void {
    void this.#context?.suspend();
  }

  update(sky: Skyfall, time: number, head: Vec3, facing: Quat): void {
    if (this.#context?.state === 'running') this.#sky?.update(sky, time, head, facing);
  }

  crush(head: Vec3): void {
    if (this.#context?.state === 'running') this.#sky?.crush(head);
  }
}
