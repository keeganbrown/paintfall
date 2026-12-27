import { add, type Vec3, vec3 } from '../core/math.ts';
import { FIFTH, OCTAVE } from './scale.ts';
import { FADE_SECONDS, type Reach, type Stage } from './stage.ts';

const VOLUME = 0.085;
/** It carries further than most things, so that it can be a guide. */
const REACH: Reach = { near: 4, fade: 1 };
/** It comes from the middle of the doorway. */
const HEIGHT = 1.2;
/** Seconds for it to rise out of silence when a level begins. */
const RISE = 1;

/**
 * An open chord, which reaching the door completes. Its notes come in pairs very slightly out of tune
 * with each other, which makes each swell and ebb in its own time.
 */
const NOTES = [
  { interval: 1, volume: 0.5 },
  { interval: 1.0011, volume: 0.35 },
  { interval: FIFTH, volume: 0.25 },
  { interval: FIFTH * 1.0013, volume: 0.18 },
  { interval: 2 * OCTAVE, volume: 0.07 },
];
/** Air stirring in the doorway. The ear can point at a hiss far better than at a pure note. */
const AIR = { volume: 0.5, pitch: 2600 };

/** The faint hum of a way out, for finding it by ear once near. Made afresh for each level. */
export class DoorHum {
  readonly #stage: Stage;
  readonly #at: Vec3;
  readonly #sources: readonly AudioScheduledSourceNode[];
  readonly #volume: GainNode;
  readonly #distance: GainNode;
  readonly #direction: PannerNode;

  constructor(stage: Stage, exit: Vec3, key: number) {
    const { context, noise, world } = stage;
    this.#stage = stage;
    this.#at = add(exit, vec3(0, HEIGHT, 0));
    this.#volume = new GainNode(context, { gain: 0 });
    this.#volume.gain.setTargetAtTime(VOLUME, context.currentTime, RISE);
    this.#distance = new GainNode(context, { gain: 0 });
    this.#direction = stage.createDirection(this.#at, true);
    this.#volume.connect(this.#distance).connect(this.#direction).connect(world);

    const air = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
    air
      .connect(
        new BiquadFilterNode(context, {
          ...{ type: 'bandpass', frequency: AIR.pitch, Q: 0.8 },
          ...{ channelCount: 1, channelCountMode: 'explicit' },
        }),
      )
      .connect(new GainNode(context, { gain: AIR.volume }))
      .connect(this.#volume);
    const notes = NOTES.map(({ interval, volume }) => {
      const note = new OscillatorNode(context, { frequency: key * interval });
      note.connect(new GainNode(context, { gain: volume })).connect(this.#volume);
      return note;
    });
    this.#sources = [air, ...notes];
    for (const source of this.#sources) source.start();
  }

  /** Call every frame, as the listener moves. */
  update(): void {
    this.#stage.ease(this.#distance.gain, this.#stage.nearness(this.#at, REACH));
  }

  stop(): void {
    const { gain } = this.#volume;
    const now = this.#stage.context.currentTime;
    gain.cancelScheduledValues(now);
    this.#stage.ease(gain, 0);
    for (const source of this.#sources) {
      source.stop(now + 2 * FADE_SECONDS);
      source.onended = () => this.#direction.disconnect();
    }
  }
}
