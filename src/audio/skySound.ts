import { add, clamp, FORWARD, type Quat, rotate, UP, type Vec3, vec3 } from '../core/math.ts';
import { type Drop, heightOf, type Skyfall } from '../core/world/skyfall.ts';
import { type Solid, solidBounds } from '../core/world/solids.ts';

/** Distance within which a sound is at full volume, and how steeply it fades beyond that. */
const FULL_VOLUME_RANGE = 5;
const FADE = 1.4;
/** Nothing further than this is worth a voice. */
const HEARING_RANGE = 110;
const MAX_VOICES = 10;
const MASTER_VOLUME = 0.8;

const NOISE_SECONDS = 2;
/** Smooths changes that arrive once a frame. */
const GLIDE = 0.03;

const RUSH = { volume: 1.3, highest: 1500, lowest: 260 };
const WHISTLE = { volume: 0.1, highest: 1100, lowest: 320 };
const THUMP = { volume: 1.3, highest: 130, lowest: 32, seconds: 0.7 };
const CRASH = { volume: 0.9, highest: 2200, lowest: 90, seconds: 0.9 };
/** Volume in cubic metres that sounds as deep as anything gets. */
const HUGE = 150;

type Voice = Readonly<{
  drop: Drop;
  rush: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  whistle: OscillatorNode;
  gain: GainNode;
  panner: PannerNode;
}>;

/**
 * The sound of pieces falling: a rush of air that swells and drops in pitch as each comes down, and
 * a thump when it lands. All of it is synthesised, and placed in space around the listener.
 */
export class SkySound {
  readonly #context: BaseAudioContext;
  readonly #output: AudioNode;
  readonly #noise: AudioBuffer;
  readonly #voices = new Map<Drop, Voice>();
  #sky: Pick<Skyfall, 'falling'> | null = null;

  constructor(context: BaseAudioContext) {
    this.#context = context;
    this.#noise = createNoise(context);
    const volume = new GainNode(context, { gain: MASTER_VOLUME });
    // Several big landings at once would otherwise distort.
    volume.connect(new DynamicsCompressorNode(context)).connect(context.destination);
    this.#output = volume;
  }

  /** Call every frame, with the listener's head in the world. */
  update(sky: Pick<Skyfall, 'falling'>, time: number, head: Vec3, facing: Quat): void {
    if (sky !== this.#sky) this.#silence();
    this.#sky = sky;
    placeListener(this.#context.listener, head, facing);

    for (const voice of this.#voices.values()) {
      if (sky.falling.includes(voice.drop)) continue;
      this.#stop(voice);
      this.#land(voice.drop, voice.drop.at);
    }
    for (const drop of sky.falling) {
      const { x, z } = drop.at;
      const isInEarshot = Math.hypot(x - head.x, z - head.z) < HEARING_RANGE;
      if (this.#voices.has(drop) || !isInEarshot || this.#voices.size >= MAX_VOICES) continue;
      this.#voices.set(drop, this.#start(drop));
    }
    for (const voice of this.#voices.values()) this.#shape(voice, time);
  }

  /** The sound of a piece landing on the listener. */
  crush(head: Vec3): void {
    this.#land(null, head);
  }

  #start(drop: Drop): Voice {
    const context = this.#context;
    const rush = new AudioBufferSourceNode(context, { buffer: this.#noise, loop: true });
    const filter = new BiquadFilterNode(context, { type: 'bandpass', Q: 0.8 });
    const whistle = new OscillatorNode(context, { type: 'triangle' });
    const whistleVolume = new GainNode(context, { gain: WHISTLE.volume / RUSH.volume });
    const gain = new GainNode(context, { gain: 0 });
    const panner = this.#createPanner(add(drop.at, vec3(0, heightOf(drop, 0), 0)));
    rush.connect(filter).connect(gain);
    whistle.connect(whistleVolume).connect(gain);
    gain.connect(panner).connect(this.#output);
    rush.start(context.currentTime, Math.random() * NOISE_SECONDS);
    whistle.start();
    return { drop, rush, filter, whistle, gain, panner };
  }

  /** Louder and deeper as it comes down, on top of getting nearer. */
  #shape({ drop, filter, whistle, gain, panner }: Voice, time: number): void {
    const progress = clamp((time - drop.startedAt) / drop.fallTime, 0, 1);
    const pitch = 1 - 0.5 * weightOf(drop);
    const now = this.#context.currentTime;
    const ease = (param: AudioParam, value: number): void => {
      param.setTargetAtTime(value, now, GLIDE);
    };
    ease(gain.gain, RUSH.volume * (0.3 + 0.7 * progress ** 2));
    ease(filter.frequency, pitch * sweep(RUSH, progress));
    ease(whistle.frequency, pitch * sweep(WHISTLE, progress));
    ease(panner.positionY, drop.at.y + heightOf(drop, time));
  }

  #land(drop: Drop | null, at: Vec3): void {
    const context = this.#context;
    const now = context.currentTime;
    const weight = drop ? weightOf(drop) : 1;
    const pitch = 1.3 - 0.6 * weight;
    const panner = this.#createPanner(at);
    panner.connect(this.#output);

    const thump = new OscillatorNode(context, { frequency: THUMP.highest * pitch });
    thump.frequency.exponentialRampToValueAtTime(THUMP.lowest * pitch, now + THUMP.seconds * 0.6);
    thump
      .connect(this.#fadeOut(THUMP.volume * (0.6 + 0.4 * weight), THUMP.seconds))
      .connect(panner);
    thump.start();
    thump.stop(now + THUMP.seconds);

    const crash = new AudioBufferSourceNode(context, { buffer: this.#noise });
    const filter = new BiquadFilterNode(context, { frequency: CRASH.highest * pitch });
    filter.frequency.exponentialRampToValueAtTime(CRASH.lowest, now + CRASH.seconds);
    crash.connect(filter).connect(this.#fadeOut(CRASH.volume, CRASH.seconds)).connect(panner);
    crash.start(now, Math.random() * (NOISE_SECONDS - CRASH.seconds), CRASH.seconds);
    crash.onended = () => panner.disconnect();
  }

  #fadeOut(volume: number, seconds: number): GainNode {
    const gain = new GainNode(this.#context, { gain: volume });
    gain.gain.exponentialRampToValueAtTime(0.001, this.#context.currentTime + seconds);
    return gain;
  }

  #createPanner(at: Vec3): PannerNode {
    return new PannerNode(this.#context, {
      panningModel: 'HRTF',
      distanceModel: 'inverse',
      refDistance: FULL_VOLUME_RANGE,
      rolloffFactor: FADE,
      positionX: at.x,
      positionY: at.y,
      positionZ: at.z,
    });
  }

  #stop(voice: Voice): void {
    voice.rush.stop();
    voice.whistle.stop();
    voice.panner.disconnect();
    this.#voices.delete(voice.drop);
  }

  #silence(): void {
    for (const voice of this.#voices.values()) this.#stop(voice);
  }
}

/** Pitch falls evenly to the ear, which means exponentially in hertz. */
const sweep = ({ highest, lowest }: { highest: number; lowest: number }, progress: number) =>
  highest * (lowest / highest) ** progress;

/** From 0 for the smallest pieces to 1 for the hugest. */
function weightOf({ solids }: Drop): number {
  const volume = solids.reduce((sum, solid) => sum + volumeOf(solid), 0);
  return clamp(Math.cbrt(volume / HUGE), 0, 1);
}

/** Near enough, for judging how heavy something sounds. */
function volumeOf(solid: Solid): number {
  if (solid.kind === 'box') return 8 * solid.half.x * solid.half.y * solid.half.z;
  const { min, max } = solidBounds(solid);
  return 0.6 * (max.x - min.x) * (max.y - min.y) * (max.z - min.z);
}

function createNoise(context: BaseAudioContext): AudioBuffer {
  const length = NOISE_SECONDS * context.sampleRate;
  const buffer = new AudioBuffer({ length, sampleRate: context.sampleRate });
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) samples[i] = Math.random() * 2 - 1;
  return buffer;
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
