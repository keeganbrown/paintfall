import { add, clamp, vec3 } from '../core/math.ts';
import { type Drop, heightOf } from '../core/sky/drop.ts';
import type { Skyfall } from '../core/sky/skyfall.ts';
import { type Solid, solidBounds } from '../core/terrain/solids.ts';
import { Kit } from './kit.ts';
import { TOUCHDOWN } from './recipes.ts';
import { echoOf, FADE_SECONDS, inSteps, type Reach, type Stage } from './stage.ts';

const REACH: Reach = { near: 5, fade: 1.4 };
/** Nothing further than this is worth a voice. */
const HEARING_RANGE = 110;
const MAX_VOICES = 10;

const RUSH = { volume: 2.7, highest: 1500, lowest: 260 };
const WHISTLE = { volume: 0.13, highest: 1100, lowest: 320 };
const ECHO = 0.25;
/** Volume in cubic metres that sounds as deep as anything gets. */
const HUGE = 150;

type Voice = Readonly<{
  drop: Drop;
  rush: AudioBufferSourceNode;
  filter: BiquadFilterNode;
  whistle: OscillatorNode;
  gain: GainNode;
  direct: GainNode;
  echo: GainNode;
  direction: PannerNode;
}>;

type Falling = Pick<Skyfall, 'falling'>;

/**
 * The sound of pieces falling: a rush of air that swells and drops in pitch as each comes down, and
 * a thump when it lands. Each is placed in space around the listener.
 */
export class SkySound {
  readonly #stage: Stage;
  readonly #kit: Kit;
  readonly #voices = new Map<Drop, Voice>();
  #sky: Falling | null = null;

  constructor(stage: Stage) {
    this.#stage = stage;
    this.#kit = new Kit(stage);
  }

  /** Call every frame, once the stage knows where the listener is. */
  update(sky: Falling, time: number): void {
    if (sky !== this.#sky) for (const voice of this.#voices.values()) this.#stop(voice);
    this.#sky = sky;

    for (const voice of this.#voices.values()) {
      if (sky.falling.includes(voice.drop)) continue;
      this.#stop(voice);
      this.#land(voice.drop);
    }
    for (const drop of sky.falling) {
      if (this.#voices.has(drop) || this.#voices.size >= MAX_VOICES) continue;
      if (this.#stage.distanceAcross(drop.at) > HEARING_RANGE) continue;
      this.#voices.set(drop, this.#start(drop));
    }
    for (const voice of this.#voices.values()) this.#shape(voice, time);
  }

  #start(drop: Drop): Voice {
    const { context, noise, world, hall } = this.#stage;
    const rush = new AudioBufferSourceNode(context, { buffer: noise, loop: true });
    const filter = new BiquadFilterNode(context, {
      ...{ type: 'bandpass', Q: 0.8 },
      ...{ channelCount: 1, channelCountMode: 'explicit' },
    });
    const whistle = new OscillatorNode(context, { type: 'triangle' });
    const whistleVolume = new GainNode(context, { gain: WHISTLE.volume / RUSH.volume });
    const gain = new GainNode(context, { gain: 0 });
    const direct = new GainNode(context, { gain: 0 });
    const echo = new GainNode(context, { gain: 0 });
    const direction = this.#stage.createDirection(drop.at, true);
    inSteps(filter.frequency);
    inSteps(whistle.frequency);
    rush.connect(filter).connect(gain);
    whistle.connect(whistleVolume).connect(gain);
    gain.connect(direct).connect(direction).connect(world);
    gain.connect(echo).connect(hall);
    rush.start(0, Math.random() * noise.duration);
    whistle.start();
    return { drop, rush, filter, whistle, gain, direct, echo, direction };
  }

  /** Louder and deeper as it comes down, on top of getting nearer. */
  #shape({ drop, filter, whistle, gain, direct, echo, direction }: Voice, time: number): void {
    const stage = this.#stage;
    const progress = clamp((time - drop.startedAt) / drop.fallTime, 0, 1);
    const pitch = 1 - 0.5 * weightOf(drop);
    const at = add(drop.at, vec3(0, heightOf(drop, time), 0));
    const nearness = stage.nearness(at, REACH);
    stage.ease(gain.gain, RUSH.volume * (0.3 + 0.7 * progress ** 2));
    stage.ease(filter.frequency, pitch * sweep(RUSH, progress));
    stage.ease(whistle.frequency, pitch * sweep(WHISTLE, progress));
    stage.ease(direct.gain, nearness);
    stage.ease(echo.gain, ECHO * echoOf(nearness));
    direction.positionY.value = at.y;
  }

  #land(drop: Drop): void {
    const weight = weightOf(drop);
    this.#kit.play(TOUCHDOWN, {
      place: { at: drop.at, reach: REACH, isPrecise: true },
      volume: 0.6 + 0.4 * weight,
      pitch: 1.3 - 0.6 * weight,
    });
  }

  #stop({ drop, rush, whistle, gain, echo, direction }: Voice): void {
    this.#stage.ease(gain.gain, 0);
    const end = this.#stage.context.currentTime + 2 * FADE_SECONDS;
    rush.stop(end);
    whistle.stop(end);
    rush.onended = () => {
      direction.disconnect();
      echo.disconnect();
    };
    this.#voices.delete(drop);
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
