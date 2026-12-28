import { FADE_SECONDS, inSteps, type Stage } from './stage.ts';

/** Quiet enough that warnings, and hunters close by, are heard over it. */
const VOLUME = { from: 0.012, to: 0.05 };
/** It climbs this far, in hertz, so slowly that it is only noticed after a while. */
const PITCH = { from: 520, to: 880 };
/** Seconds for it to rise out of silence. */
const RISE = 1.6;

/**
 * Close together, and none of them in tune, so that they beat against each other faster the higher the
 * whole lot climbs.
 */
const VOICES = [
  { ratio: 1, volume: 0.42, side: -0.7 },
  { ratio: 1.0065, volume: 0.36, side: 0.7 },
  { ratio: 1.059, volume: 0.24, side: 0.3 },
  { ratio: 2.012, volume: 0.1, side: -0.3 },
];
/** Thousands of small wings. */
const WINGS = { volume: 0.9, from: 1500, to: 2600, flutter: 11, depth: 0.45 };

type Playing = Readonly<{
  volume: GainNode;
  notes: readonly { note: OscillatorNode; ratio: number }[];
  wings: BiquadFilterNode;
  flutter: OscillatorNode;
  sources: readonly AudioScheduledSourceNode[];
}>;

type Heard = Readonly<{ isLoose: boolean; intensity: number }>;

/** The swarm as a whole: a thin, sour hum overhead, which rises and tightens as it gets fiercer. */
export class SwarmHum {
  readonly #stage: Stage;
  #playing: Playing | null = null;

  constructor(stage: Stage) {
    this.#stage = stage;
  }

  /** Call every frame. It takes no work at all until the swarm is loose. */
  update({ isLoose, intensity }: Heard): void {
    if (!isLoose) {
      if (this.#playing) this.#stop(this.#playing);
      return;
    }
    this.#playing ??= this.#start();
    const { volume, notes, wings, flutter } = this.#playing;
    const between = ({ from, to }: { from: number; to: number }): number =>
      from * (to / from) ** intensity;
    const now = this.#stage.context.currentTime;
    volume.gain.setTargetAtTime(between(VOLUME), now, RISE);
    const pitch = between(PITCH);
    for (const { note, ratio } of notes) this.#stage.ease(note.frequency, pitch * ratio);
    this.#stage.ease(wings.frequency, between(WINGS));
    this.#stage.ease(flutter.frequency, WINGS.flutter * (1 + 0.6 * intensity));
  }

  #start(): Playing {
    const { context, noise, world } = this.#stage;
    const volume = new GainNode(context, { gain: 0 });
    volume.connect(world);

    const notes = VOICES.map(({ ratio, volume: share, side }) => {
      const note = new OscillatorNode(context, { frequency: PITCH.from * ratio });
      inSteps(note.frequency);
      note
        .connect(new GainNode(context, { gain: share }))
        .connect(new StereoPannerNode(context, { pan: side }))
        .connect(volume);
      return { note, ratio };
    });

    const air = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
    const wings = new BiquadFilterNode(context, {
      ...{ type: 'bandpass', frequency: WINGS.from, Q: 1.6 },
    });
    inSteps(wings.frequency);
    const beat = new GainNode(context, { gain: WINGS.volume * (1 - WINGS.depth) });
    const flutter = new OscillatorNode(context, { frequency: WINGS.flutter });
    flutter.connect(new GainNode(context, { gain: WINGS.volume * WINGS.depth })).connect(beat.gain);
    air.connect(wings).connect(beat).connect(volume);

    const sources = [air, flutter, ...notes.map(({ note }) => note)];
    for (const source of sources) source.start();
    return { volume, notes, wings, flutter, sources };
  }

  #stop({ volume, sources }: Playing): void {
    this.#playing = null;
    const now = this.#stage.context.currentTime;
    volume.gain.cancelScheduledValues(now);
    this.#stage.ease(volume.gain, 0);
    for (const source of sources) {
      source.stop(now + 2 * FADE_SECONDS);
      source.onended = () => volume.disconnect();
    }
  }
}
