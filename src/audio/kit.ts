import type { Vec3 } from '../core/math.ts';
import { echoOf, inSteps, type Reach, type Stage } from './stage.ts';

type Filter = Readonly<{ type: BiquadFilterType; from: number; to?: number; q?: number }>;

/** One strand of a sound. It rises to full volume over `attack`, then dies away over `seconds`. */
export type Layer = Readonly<{
  volume: number;
  seconds: number;
  attack?: number;
  /** Seconds to wait before it begins. */
  after?: number;
  /** A note that slides from one pitch to another, in hertz. Without one, the layer is noise. */
  note?: Readonly<{ wave: OscillatorType; from: number; to?: number }>;
  filter?: Filter;
}>;

/** A short sound, written down. */
export type Recipe = Readonly<{
  layers: readonly Layer[];
  /** How much of it echoes around the hall. */
  echo?: number;
  /** How far the pitch and volume stray at random, either way, so that no two are quite alike. */
  varies?: Readonly<{ pitch: number; volume: number }>;
  /** Fewest seconds between one and the next. Any sooner is not played. */
  gap?: number;
  /** Once heard, it is turned down to `volume` until it has been quiet for `within` seconds. */
  repeats?: Readonly<{ within: number; volume: number }>;
  /** Whether it must be heard over everything else. */
  isUrgent?: boolean;
}>;

/** Where a sound comes from: a point in the world, or a little to one side of the listener. */
export type Place =
  Readonly<{ at: Vec3; reach: Reach; isPrecise?: boolean }> | Readonly<{ pan: number }>;

export type Playing = Readonly<{ place?: Place; volume?: number; pitch?: number; after?: number }>;

const DEFAULT_ATTACK = 0.002;
/** Sixty decibels down, which is as good as silent. */
const SILENCE = 0.001;
/** No more than this many at once. Beyond it a new sound would only add to the muddle. */
const MOST_AT_ONCE = 20;

/** A sound from one spot needs only one channel, which halves the work. */
const MONO = { channelCount: 1, channelCountMode: 'explicit' } as const;

/** Plays short sounds from recipes. */
export class Kit {
  readonly #stage: Stage;
  readonly #playedAt = new Map<Recipe, number>();
  #playing = 0;

  constructor(stage: Stage) {
    this.#stage = stage;
  }

  play(recipe: Recipe, { place, volume = 1, pitch = 1, after = 0 }: Playing = {}): void {
    const { layers, echo = 0, varies, gap = 0, repeats, isUrgent = false } = recipe;
    const { context, hall, over, world } = this.#stage;
    const now = context.currentTime;
    const sinceLast = now - (this.#playedAt.get(recipe) ?? Number.NEGATIVE_INFINITY);
    const isTooSoon = sinceLast < gap;
    const isTooMuch = this.#playing >= MOST_AT_ONCE && !isUrgent;
    const isTooFar = place && 'at' in place && !this.#stage.isInRange(place.at, place.reach);
    if (isTooSoon || isTooMuch || isTooFar) return;
    this.#playedAt.set(recipe, now);

    const isRepeat = repeats && sinceLast < repeats.within;
    const loudness = volume * strayed(varies?.volume) * (isRepeat ? repeats.volume : 1);
    const nearness = place && 'at' in place ? this.#stage.nearness(place.at, place.reach) : 1;
    const mix = new GainNode(context, { gain: loudness * nearness });
    const output = place ? this.#createOutput(place) : mix;
    if (output !== mix) mix.connect(output);
    output.connect(isUrgent ? over : world);
    const send = new GainNode(context, { gain: (echo * echoOf(nearness)) / nearness });
    if (echo > 0) mix.connect(send).connect(hall);

    const tuning = pitch * strayed(varies?.pitch);
    const sources = layers.map((layer) => this.#start(layer, tuning, now + after, mix));
    this.#playing++;
    let unfinished = sources.length;
    for (const source of sources) {
      source.onended = () => {
        unfinished--;
        if (unfinished > 0) return;
        this.#playing--;
        output.disconnect();
        send.disconnect();
      };
    }
  }

  #createOutput(place: Place): AudioNode {
    if ('pan' in place) return new StereoPannerNode(this.#stage.context, place);
    return this.#stage.createDirection(place.at, place.isPrecise);
  }

  #start(layer: Layer, tuning: number, at: number, mix: AudioNode): AudioScheduledSourceNode {
    const { context } = this.#stage;
    const { note, filter, volume, seconds, attack = DEFAULT_ATTACK, after = 0 } = layer;
    const begin = at + after;
    const end = begin + attack + seconds;
    const slide = (param: AudioParam, from: number, to = from): void => {
      param.setValueAtTime(from * tuning, begin);
      if (to !== from) param.exponentialRampToValueAtTime(to * tuning, end);
    };

    const envelope = new GainNode(context, { gain: 0 });
    envelope.gain.setValueAtTime(0, begin);
    envelope.gain.linearRampToValueAtTime(volume, begin + attack);
    envelope.gain.exponentialRampToValueAtTime(volume * SILENCE, end);
    envelope.connect(mix);

    let input: AudioNode = envelope;
    if (filter) {
      const { type, from, to, q: Q = 0.7 } = filter;
      const node = new BiquadFilterNode(context, { type, Q, ...MONO });
      slide(inSteps(node.frequency), from, to);
      node.connect(envelope);
      input = node;
    }

    if (note) {
      const source = new OscillatorNode(context, { type: note.wave });
      slide(source.frequency, note.from, note.to);
      source.connect(input);
      source.start(begin);
      source.stop(end);
      return source;
    }
    const source = new AudioBufferSourceNode(context, { buffer: this.#stage.noise, loop: true });
    source.connect(input);
    source.start(begin, Math.random() * this.#stage.noise.duration);
    source.stop(end);
    return source;
  }
}

/** A number near 1, out by at most `spread` either way. */
const strayed = (spread = 0): number => 1 + spread * (2 * Math.random() - 1);
