import { clamp, type Vec3, ZERO } from '../core/math.ts';
import type { Hunter } from '../core/swarm/hunter.ts';
import { FADE_SECONDS, inSteps, type Reach, type Stage } from './stage.ts';

/** Only the nearest are heard one by one. The rest are part of the hum. */
const VOICES = 5;
const HEARING_RANGE = 38;
const REACH: Reach = { near: 2.5, fade: 0.9 };

const VOLUME = 0.2;
/** Whichever is nearest is this much louder than the others, so that there is no doubt which it is. */
const OTHERS = 0.4;
/** It rises from one to the other, in hertz, over the last this many seconds before it arrives. */
const PITCH = { far: 330, near: 1500, over: 2.6 };
/** It drops as one goes by, as anything's does. */
const GOING_BY = 0.55;
/** Two notes a little apart make an angry buzz of it, and a flutter gives it wings. */
const SOUR = 1.027;
const FLUTTER = { from: 24, to: 46, depth: 0.42 };

type Voice = {
  hunter: Hunter | null;
  readonly notes: readonly [OscillatorNode, OscillatorNode];
  readonly flutter: OscillatorNode;
  readonly volume: GainNode;
  readonly direction: PannerNode;
};

/** The hunters themselves: each a thin buzz, from where it is, rising in pitch as it closes in. */
export class HunterSound {
  readonly #stage: Stage;
  #voices: readonly Voice[] = [];
  /** Kept from frame to frame, so that nothing is thrown away. */
  readonly #nearest: Hunter[] = [];

  constructor(stage: Stage) {
    this.#stage = stage;
  }

  /** Call every frame, with where the listener is. */
  update(hunters: readonly Hunter[], head: Vec3): void {
    if (hunters.length === 0) {
      this.#stop();
      return;
    }
    if (this.#voices.length === 0) {
      this.#voices = Array.from({ length: VOICES }, () => this.#start());
    }
    this.#choose(hunters, head);
    for (const voice of this.#voices) {
      if (voice.hunter && !this.#nearest.includes(voice.hunter)) voice.hunter = null;
    }
    for (const hunter of this.#nearest) {
      if (this.#voices.some((voice) => voice.hunter === hunter)) continue;
      const free = this.#voices.find((voice) => voice.hunter === null);
      if (free) this.#give(free, hunter, head);
    }
    for (const voice of this.#voices) this.#shape(voice, head);
  }

  /** The nearest few, nearest first. */
  #choose(hunters: readonly Hunter[], head: Vec3): void {
    const nearest = this.#nearest;
    nearest.length = 0;
    for (const hunter of hunters) {
      const gap = distance(hunter, head);
      if (gap > HEARING_RANGE) continue;
      let place = nearest.length;
      while (place > 0 && distance(nearest[place - 1] as Hunter, head) > gap) place--;
      if (place >= VOICES) continue;
      nearest.splice(place, 0, hunter);
      if (nearest.length > VOICES) nearest.pop();
    }
  }

  #give(voice: Voice, hunter: Hunter, head: Vec3): void {
    voice.hunter = hunter;
    // It has been silent, so its pitch can jump without being heard to.
    const now = this.#stage.context.currentTime;
    const pitch = pitchOf(hunter, head);
    voice.notes.forEach((note, i) => {
      note.frequency.cancelScheduledValues(now);
      note.frequency.setValueAtTime(pitch * (i === 0 ? 1 : SOUR), now);
    });
  }

  #shape({ hunter, notes, flutter, volume, direction }: Voice, head: Vec3): void {
    const stage = this.#stage;
    if (!hunter) {
      stage.ease(volume.gain, 0);
      return;
    }
    const pitch = pitchOf(hunter, head);
    stage.ease(notes[0].frequency, pitch);
    stage.ease(notes[1].frequency, pitch * SOUR);
    const closeness = (pitch - PITCH.far) / (PITCH.near - PITCH.far);
    stage.ease(flutter.frequency, FLUTTER.from + (FLUTTER.to - FLUTTER.from) * closeness);
    const share = hunter === this.#nearest[0] ? 1 : OTHERS;
    stage.ease(volume.gain, VOLUME * share * stage.nearness(hunter.at, REACH));
    direction.positionX.value = hunter.at.x;
    direction.positionY.value = hunter.at.y;
    direction.positionZ.value = hunter.at.z;
  }

  #start(): Voice {
    const { context, world } = this.#stage;
    const note = (wave: OscillatorType): OscillatorNode => {
      const node = new OscillatorNode(context, { type: wave, frequency: PITCH.far });
      inSteps(node.frequency);
      return node;
    };
    const notes = [note('triangle'), note('sine')] as const;
    const beat = new GainNode(context, { gain: 1 - FLUTTER.depth });
    const flutter = new OscillatorNode(context, { frequency: FLUTTER.from });
    flutter.connect(new GainNode(context, { gain: FLUTTER.depth })).connect(beat.gain);
    const volume = new GainNode(context, { gain: 0 });
    const direction = this.#stage.createDirection(ZERO, true);
    for (const node of notes) node.connect(beat);
    beat.connect(volume).connect(direction).connect(world);
    for (const node of [...notes, flutter]) node.start();
    return { hunter: null, notes, flutter, volume, direction };
  }

  #stop(): void {
    const end = this.#stage.context.currentTime + 2 * FADE_SECONDS;
    for (const { notes, flutter, volume, direction } of this.#voices) {
      this.#stage.ease(volume.gain, 0);
      for (const node of [...notes, flutter]) node.stop(end);
      flutter.onended = () => direction.disconnect();
    }
    this.#voices = [];
  }
}

const distance = ({ at }: Hunter, head: Vec3): number =>
  Math.hypot(at.x - head.x, at.y - head.y, at.z - head.z);

/** Higher the sooner it will be here, if it comes straight. */
function pitchOf(hunter: Hunter, head: Vec3): number {
  const { x, y, z } = hunter.velocity;
  const seconds = distance(hunter, head) / Math.max(Math.hypot(x, y, z), 1);
  const closeness = clamp(1 - seconds / PITCH.over, 0, 1);
  const pitch = PITCH.far * (PITCH.near / PITCH.far) ** closeness;
  return hunter.mood === 'missed' ? pitch * GOING_BY : pitch;
}
