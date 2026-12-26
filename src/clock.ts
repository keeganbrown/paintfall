/** Decides how much game time passes on each rendered frame. */
export interface Clock {
  /** Durations of the simulation steps to run this frame, given the real time elapsed. */
  steps(elapsed: number): readonly number[];
}

/** After a hitch the game slows down rather than taking one huge step. */
const MAX_STEP = 1 / 20;

export class RealTimeClock implements Clock {
  readonly #isPaused: () => boolean;

  constructor(isPaused: () => boolean) {
    this.#isPaused = isPaused;
  }

  steps(elapsed: number): readonly number[] {
    return this.#isPaused() || elapsed <= 0 ? [] : [Math.min(elapsed, MAX_STEP)];
  }
}

/**
 * Time stands still except during `run`, so that an agent can think between moves. Steps are a
 * fixed length, which makes runs repeatable however fast the machine renders.
 */
export class TurnClock implements Clock {
  static readonly STEP = 1 / 60;
  readonly #stepsPerFrame: () => number;
  #remaining = 0;
  #finish: (() => void) | null = null;

  constructor(stepsPerFrame: () => number) {
    this.#stepsPerFrame = stepsPerFrame;
  }

  steps(): readonly number[] {
    if (this.#remaining === 0) {
      this.#finish?.();
      this.#finish = null;
      return [];
    }
    const count = Math.min(this.#remaining, this.#stepsPerFrame());
    this.#remaining -= count;
    return Array.from({ length: count }, () => TurnClock.STEP);
  }

  /** Resolves once this much game time has been simulated and drawn. */
  run(seconds: number): Promise<void> {
    if (this.#finish) throw new Error('Already running; await the previous run() first.');
    this.#remaining = Math.max(0, Math.round(seconds / TurnClock.STEP));
    return new Promise((resolve) => {
      this.#finish = resolve;
    });
  }
}
