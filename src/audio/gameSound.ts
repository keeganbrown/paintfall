import type { GameEvent } from '../core/game.ts';
import type { Quat, Vec3 } from '../core/math.ts';
import type { Cue } from '../core/player/senses.ts';
import { type Audible, Soundscape } from './soundscape.ts';
import { FADE_SECONDS, Stage } from './stage.ts';

type Output = Readonly<{ context: AudioContext; stage: Stage; soundscape: Soundscape }>;

/** Owns the browser's audio, which may only begin when the player clicks something. */
export class GameSound {
  #output: Output | null = null;
  #pausing: number | undefined;

  /** Must be called from a click or tap, the first time. */
  play(): void {
    this.#output ??= createOutput();
    clearTimeout(this.#pausing);
    const { context, stage } = this.#output;
    void context.resume();
    stage.setAudible(true);
  }

  /** Carries on after a pause. Does nothing if there has never been any sound, as for agents. */
  resume(): void {
    if (this.#output) this.play();
  }

  pause(): void {
    if (!this.#output) return;
    const { context, stage } = this.#output;
    stage.setAudible(false);
    clearTimeout(this.#pausing);
    // Stopping dead would click.
    this.#pausing = window.setTimeout(() => void context.suspend(), 1000 * FADE_SECONDS);
  }

  update(game: Audible, head: Vec3, facing: Quat, airspeed: number): void {
    this.#playing?.update(game, head, facing, airspeed);
  }

  hear(event: GameEvent | Cue): void {
    this.#playing?.hear(event);
  }

  get #playing(): Soundscape | null {
    return this.#output?.context.state === 'running' ? this.#output.soundscape : null;
  }
}

/**
 * Samples a second. Nothing in the game is bright enough to need more, and it takes half the work of
 * the usual 48,000, most of which would go on the echo.
 */
const SAMPLE_RATE = 32_000;
/**
 * Seconds of sound to prepare at a time. The echo's work comes in lumps, which need more slack than the
 * shortest delay a browser offers. This is still too short to notice.
 */
const DELAY = 0.02;

function createOutput(): Output {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE, latencyHint: DELAY });
  const stage = new Stage(context);
  return { context, stage, soundscape: new Soundscape(stage) };
}
