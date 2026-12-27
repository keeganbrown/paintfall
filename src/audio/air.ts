import { clamp } from '../core/math.ts';
import { TERMINAL_SPEED } from '../core/player/tuning.ts';
import { inSteps, type Stage } from './stage.ts';

/** A hall this large is never quite silent. */
const ROOM_TONE = { volume: 0.016, pitch: 240 };

/** A small hop makes no wind to speak of. */
const CALM_SPEED = 3;
const WIND = { volume: 0.26, lowest: 320, highest: 2400 };
/** How much louder the wind roars as the player falls to their death. */
const ROAR = 0.9;
/** Gusts, as how often they come and how far they bend the pitch, in cents. */
const GUSTS = [
  { every: 2.9, bend: 260 },
  { every: 0.83, bend: 130 },
];

const INAUDIBLE = 1e-4;

/** How hard the wind blows at a speed, from 0 to 1, and how bright it sounds, in hertz. */
export function windAt(airspeed: number): { strength: number; pitch: number } {
  const strength = clamp((airspeed - CALM_SPEED) / (TERMINAL_SPEED - CALM_SPEED), 0, 1);
  return { strength, pitch: WIND.lowest * (WIND.highest / WIND.lowest) ** Math.sqrt(strength) };
}

/** The air all around the listener: a barely audible room tone, and the wind of their own flight. */
export class Air {
  readonly #stage: Stage;
  readonly #tone: BiquadFilterNode;
  readonly #volume: GainNode;
  #isBlowing = false;

  constructor(stage: Stage) {
    const { context, noise } = stage;
    this.#stage = stage;
    const room = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
    room
      .connect(new BiquadFilterNode(context, { frequency: ROOM_TONE.pitch, Q: 0 }))
      .connect(new GainNode(context, { gain: ROOM_TONE.volume }))
      .connect(stage.world);
    room.start();

    this.#tone = new BiquadFilterNode(context, { frequency: WIND.lowest, Q: 0 });
    inSteps(this.#tone.frequency);
    inSteps(this.#tone.detune);
    this.#volume = new GainNode(context, { gain: 0 });
    const wind = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
    wind.connect(this.#tone).connect(this.#volume);
    wind.start(0, noise.duration / 2);
    for (const { every, bend } of GUSTS) {
      const gust = new OscillatorNode(context, { frequency: 1 / every });
      gust.connect(new GainNode(context, { gain: bend })).connect(this.#tone.detune);
      gust.start();
    }
  }

  /** Call every frame. `doom` is how close the player is to falling to their death. */
  update(airspeed: number, doom: number): void {
    const { strength, pitch } = windAt(airspeed);
    this.#stage.ease(this.#volume.gain, WIND.volume * strength ** 0.8 * (1 + ROAR * doom));
    this.#stage.ease(this.#tone.frequency, pitch);
    this.#blow(strength > 0 || this.#volume.gain.value > INAUDIBLE);
  }

  /** Air that nobody can hear is not worth working out. */
  #blow(isBlowing: boolean): void {
    if (isBlowing === this.#isBlowing) return;
    this.#isBlowing = isBlowing;
    if (isBlowing) this.#volume.connect(this.#stage.world);
    else this.#volume.disconnect();
  }
}
