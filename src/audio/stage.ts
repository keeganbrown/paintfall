import { distanceBetween, FORWARD, type Quat, rotate, UP, type Vec3, ZERO } from '../core/math.ts';
import { createEcho } from './echo.ts';

const VOLUME = 1;
const ECHO_VOLUME = 0.7;
/** Bass is kept out of the echo, or it would turn to mud. */
const ECHO_BASS = 260;
/**
 * Seconds by which one ear hears the echo after the other. An echo is so jumbled that this is enough to
 * make the two sound unrelated, and so all around, for half the work of making two.
 */
const ECHO_SPREAD = 0.017;

/** Catches pile-ups, such as several big landings at once, and leaves everything else alone. */
const LIMITER = { threshold: -5, knee: 6, ratio: 12, attack: 0.002, release: 0.18 };
/** The limiter turns everything up to make good what it takes away. This puts it back. */
const LIMITER_MAKE_UP = 0.8;
/** Up to this loud, nothing is changed. Above it, peaks are rounded off instead of clipping. */
const CLEAN_BELOW = 0.7;
/** The loudest input that is still told apart from anything louder. */
const LOUDEST_INPUT = 4;

/**
 * An echo fills the hall, so it fades with distance more slowly than whatever made it, and far-off
 * things are mostly echo.
 */
export const echoOf = (nearness: number): number => Math.sqrt(nearness);

/** As much as the context can carry, up to the whole range of hearing. */
const clearest = ({ sampleRate }: BaseAudioContext): number => Math.min(20_000, sampleRate / 2);
/** What is left of that in the dark. */
const MUFFLED = 380;

const HUSHED = 0.5;
/** The world comes back more slowly than it went. */
const UNHUSH = 0.2;

const NOISE_SECONDS = 5;
/** Smooths changes that arrive once a frame. */
const GLIDE = 0.03;
/** Long enough to stop without a click. */
const FADE = 0.02;
export const FADE_SECONDS = 5 * FADE;

/**
 * How a sound thins out with distance: full volume within `near` metres, then fading by `fade`. Beyond
 * `range`, if it has one, it is not worth playing.
 */
export type Reach = Readonly<{ near: number; fade: number; range?: number }>;

/**
 * Where all sound is made: the listener, the hall around them, and the way out to the speakers. It
 * works with any audio context, so tests can record it without playing it.
 */
export class Stage {
  readonly context: BaseAudioContext;
  /** White noise, in stereo. Everything airy, papery or wet starts out as this. */
  readonly noise: AudioBuffer;
  /** For sounds that are part of the world. */
  readonly world: AudioNode;
  /** For sounds that must get through whatever else is going on. Their peaks must be modest. */
  readonly over: AudioNode;
  /** For the share of a sound that should echo around the hall. */
  readonly hall: AudioNode;
  readonly #ears: BiquadFilterNode;
  readonly #hush: GainNode;
  readonly #volume: GainNode;
  #head: Vec3 = ZERO;

  constructor(context: BaseAudioContext) {
    this.context = context;
    this.noise = createNoise(context);

    const rounding = new WaveShaperNode(context, { curve: roundingCurve() });
    rounding.connect(context.destination);
    // The curve only covers inputs from -1 to 1, so everything is scaled to fit.
    this.#volume = new GainNode(context, { gain: VOLUME / LOUDEST_INPUT });
    this.#volume.connect(rounding);

    const makeUp = new GainNode(context, { gain: LIMITER_MAKE_UP });
    const limiter = new DynamicsCompressorNode(context, LIMITER);
    this.#ears = new BiquadFilterNode(context, { frequency: clearest(context), Q: 0 });
    inSteps(this.#ears.frequency);
    this.#hush = new GainNode(context);
    this.#ears.connect(this.#hush).connect(limiter).connect(makeUp).connect(this.#volume);

    this.world = this.#ears;
    this.over = this.#volume;
    this.hall = createHall(context, this.#ears);
  }

  /** Moves the listener. */
  listenFrom(head: Vec3, facing: Quat): void {
    this.#head = head;
    placeListener(this.context.listener, head, facing);
  }

  /** Metres from the listener to a point, along the ground. */
  distanceAcross({ x, z }: Vec3): number {
    return Math.hypot(x - this.#head.x, z - this.#head.z);
  }

  /** From 0, hearing clearly, to 1, hearing as if from the bottom of a well. */
  muffle(amount: number): void {
    const clear = clearest(this.context);
    this.ease(this.#ears.frequency, clear * (MUFFLED / clear) ** amount);
  }

  /** Turns the world down, so that what is played over it stands out. */
  hush(isHushed: boolean): void {
    const [volume, slowness] = isHushed ? [HUSHED, GLIDE] : [1, UNHUSH];
    this.#hush.gain.setTargetAtTime(volume, this.context.currentTime, slowness);
  }

  /** Fades everything out or back in. It takes `FADE_SECONDS`. */
  setAudible(isAudible: boolean): void {
    const volume = isAudible ? VOLUME / LOUDEST_INPUT : 0;
    this.#volume.gain.setTargetAtTime(volume, this.context.currentTime, FADE);
  }

  /** Moves a setting to a new value smoothly, for changes made every frame. */
  ease(param: AudioParam, value: number): void {
    param.setTargetAtTime(value, this.context.currentTime, GLIDE);
  }

  /**
   * Plays sounds from a direction. How far away they are is left to `nearness`, because a volume can
   * be changed smoothly, whereas a panner either steps or takes a lot of working out. The precise kind
   * can be told apart above, below and behind, but also costs more.
   */
  createDirection(at: Vec3, isPrecise = false): PannerNode {
    return new PannerNode(this.context, {
      panningModel: isPrecise ? 'HRTF' : 'equalpower',
      rolloffFactor: 0,
      positionX: at.x,
      positionY: at.y,
      positionZ: at.z,
    });
  }

  isInRange(at: Vec3, { range = Number.POSITIVE_INFINITY }: Reach): boolean {
    return distanceBetween(at, this.#head) <= range;
  }

  /** How loud something is from here: 1 up close, and less further away. */
  nearness(at: Vec3, { near, fade }: Reach): number {
    const { x, y, z } = this.#head;
    const distance = Math.max(near, Math.hypot(at.x - x, at.y - y, at.z - z));
    return near / (near + fade * (distance - near));
  }
}

/**
 * Has a setting worked out every few milliseconds, instead of afresh for every sample. For filters and
 * notes that are always on the move, that is a third of the work.
 */
export function inSteps(param: AudioParam): AudioParam {
  param.automationRate = 'k-rate';
  return param;
}

/** Sends whatever comes in echoing around both ears. */
function createHall(context: BaseAudioContext, output: AudioNode): AudioNode {
  const { sampleRate } = context;
  const echo = createEcho(sampleRate, Math.random);
  const buffer = new AudioBuffer({ length: echo.length, sampleRate });
  buffer.copyToChannel(echo, 0);
  const convolver = new ConvolverNode(context, { buffer });
  const ears = new ChannelMergerNode(context, { numberOfInputs: 2 });
  convolver.connect(ears, 0, 0);
  convolver.connect(new DelayNode(context, { delayTime: ECHO_SPREAD })).connect(ears, 0, 1);
  ears.connect(output);

  const input = new GainNode(context, {
    gain: ECHO_VOLUME,
    channelCount: 1,
    channelCountMode: 'explicit',
  });
  input
    .connect(new BiquadFilterNode(context, { type: 'highpass', frequency: ECHO_BASS, Q: 0 }))
    .connect(convolver);
  return input;
}

function createNoise(context: BaseAudioContext): AudioBuffer {
  const length = NOISE_SECONDS * context.sampleRate;
  const buffer = new AudioBuffer({ length, numberOfChannels: 2, sampleRate: context.sampleRate });
  for (const channel of [0, 1]) {
    const samples = buffer.getChannelData(channel);
    for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
  }
  return buffer;
}

function roundingCurve(): Float32Array<ArrayBuffer> {
  const points = 4097;
  const room = 1 - CLEAN_BELOW;
  return Float32Array.from({ length: points }, (_, i) => {
    const input = LOUDEST_INPUT * ((2 * i) / (points - 1) - 1);
    const size = Math.abs(input);
    if (size <= CLEAN_BELOW) return input;
    return Math.sign(input) * (CLEAN_BELOW + room * Math.tanh((size - CLEAN_BELOW) / room));
  });
}

function placeListener(listener: AudioListener, head: Vec3, facing: Quat): void {
  const ahead = rotate(facing, FORWARD);
  const up = rotate(facing, UP);
  // Firefox only has the older methods.
  if (!listener.positionX) {
    listener.setPosition(head.x, head.y, head.z);
    listener.setOrientation(ahead.x, ahead.y, ahead.z, up.x, up.y, up.z);
    return;
  }
  listener.positionX.value = head.x;
  listener.positionY.value = head.y;
  listener.positionZ.value = head.z;
  listener.forwardX.value = ahead.x;
  listener.forwardY.value = ahead.y;
  listener.forwardZ.value = ahead.z;
  listener.upX.value = up.x;
  listener.upY.value = up.y;
  listener.upZ.value = up.z;
}
