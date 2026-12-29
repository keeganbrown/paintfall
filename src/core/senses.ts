import {
  clamp,
  distanceBetween,
  horizontal,
  length,
  normalize,
  rotateY,
  sub,
  type Vec3,
  yawOf,
} from './math.ts';
import { type BodyInput, HAND_NAMES, type HandName } from './player/bodyInput.ts';
import { type Footfall, footfall, type Gait, STANDING } from './player/gait.ts';
import { headPosition, type Player, toWorld } from './player/player.ts';
import { GRAB_REACH } from './player/tuning.ts';
import type { Skyfall } from './sky/skyfall.ts';
import type { Swarm } from './swarm/swarm.ts';
import type { Surface } from './terrain/surface.ts';

/**
 * Things a body would notice that change nothing in the game, so the game does not announce them.
 * They are only for hearing and feeling.
 */
export type Cue =
  | (Readonly<{ type: 'footfall' }> & Footfall)
  /** A hand came close enough to something to take hold of it. */
  | Readonly<{ type: 'reached'; hand: HandName }>
  | Readonly<{ type: 'wingsFolded' }>
  /**
   * One beat of an alarm that quickens as something comes for the player, and which side of them it is
   * on: from -1, left, to 1, right.
   */
  | Readonly<{ type: 'warned'; secondsLeft: number; side: number }>
  /** A gust of the air rushing past at `airspeed`. */
  | Readonly<{ type: 'buffeted'; airspeed: number }>;

/** A hand must draw back this far before reaching something counts as news again. */
const REACH_FORGOTTEN_AT = 2 * GRAB_REACH;

/** Warning beats per second with `ALARM_LENGTH` seconds or more to go, and with none. */
const SLOWEST_ALARM = 2.2;
const FASTEST_ALARM = 8;
const ALARM_LENGTH = 3.5;

const WINDY_SPEED = 7;
const GUST_INTERVAL = 0.22;

type Situation = Readonly<{
  player: Player;
  surface: Pick<Surface, 'distance'>;
  sky: Pick<Skyfall, 'warningTo'>;
  swarm: Pick<Swarm, 'warningTo'>;
}>;

/** Pays attention to the game on behalf of the player's ears and hands. */
export class Senses {
  readonly #isWithinReach: Record<HandName, boolean> = { left: false, right: false };
  #gait: Gait = STANDING;
  #player: Player | null = null;
  #airspeed = 0;
  #sinceWarning = Number.POSITIVE_INFINITY;
  #sinceGust = 0;

  /** How fast air is rushing past, in metres per second. None, unless in free flight. */
  get airspeed(): number {
    return this.#airspeed;
  }

  /** Call after each step of the game, with how the player is walking. */
  step(situation: Situation, input: BodyInput, gait: Gait, dt: number): Cue[] {
    const { player, surface } = situation;
    const cues: Cue[] = [];
    const step = footfall(this.#gait, gait);
    if (step) cues.push({ type: 'footfall', ...step });
    if (this.#player?.mode === 'gliding' && player.mode !== 'gliding') {
      cues.push({ type: 'wingsFolded' });
    }
    this.#airspeed = airspeedOf(this.#player, player, dt);
    this.#gait = gait;
    this.#player = player;

    this.#feelAir(dt, cues);
    this.#feelForHolds(player, surface, input, cues);
    this.#heedDanger(situation, input, dt, cues);
    return cues;
  }

  #feelAir(dt: number, cues: Cue[]): void {
    this.#sinceGust += dt;
    if (this.#airspeed < WINDY_SPEED || this.#sinceGust < GUST_INTERVAL) return;
    this.#sinceGust = 0;
    cues.push({ type: 'buffeted', airspeed: this.#airspeed });
  }

  #feelForHolds(
    player: Player,
    surface: Situation['surface'],
    input: BodyInput,
    cues: Cue[],
  ): void {
    for (const hand of HAND_NAMES) {
      const gap = surface.distance(toWorld(player, input.hands[hand].position));
      const wasWithinReach = this.#isWithinReach[hand];
      this.#isWithinReach[hand] = gap < (wasWithinReach ? REACH_FORGOTTEN_AT : GRAB_REACH);
      const isNews = this.#isWithinReach[hand] && !wasWithinReach;
      if (isNews && !player.gripping[hand]) cues.push({ type: 'reached', hand });
    }
  }

  #heedDanger(situation: Situation, input: BodyInput, dt: number, cues: Cue[]): void {
    this.#sinceWarning += dt;
    const { player } = situation;
    const head = headPosition(player, input);
    const danger = dangerTo(situation, head);
    if (!danger || this.#sinceWarning < 1 / alarmRate(danger.secondsLeft)) return;
    this.#sinceWarning = 0;
    const { secondsLeft, from } = danger;
    const heading = player.yaw + yawOf(input.head.orientation);
    const side = from ? normalize(rotateY(horizontal(sub(from, head)), -heading)).x : 0;
    cues.push({ type: 'warned', secondsLeft, side });
  }
}

/** Something that will kill someone who carries on as they are, and where it is if not overhead. */
type Danger = Readonly<{ secondsLeft: number; from: Vec3 | null }>;

/** Whatever will get the player soonest, if anything is about to. */
export function dangerTo(
  { player, sky, swarm }: Pick<Situation, 'player' | 'sky' | 'swarm'>,
  head: Vec3,
): Danger | null {
  const piece = sky.warningTo(head, player);
  const peril = swarm.warningTo(head, player);
  if (peril && (!piece || peril.secondsLeft < piece.secondsLeft)) {
    return { secondsLeft: peril.secondsLeft, from: peril.hunter.at };
  }
  return piece && { secondsLeft: piece.secondsLeft, from: null };
}

/** From 0 for a threat that has only just appeared, to 1 for one that is here. */
export const urgencyOf = (secondsLeft: number): number =>
  clamp(1 - secondsLeft / ALARM_LENGTH, 0, 1);

const alarmRate = (secondsLeft: number): number =>
  SLOWEST_ALARM + (FASTEST_ALARM - SLOWEST_ALARM) * urgencyOf(secondsLeft);

/** Gliding into a wall is not flying, and being put at the start of a level is not either. */
function airspeedOf(before: Player | null, { mode, origin, velocity }: Player, dt: number): number {
  const isFlying = mode === 'airborne' || mode === 'gliding';
  if (!isFlying || !before || dt === 0) return 0;
  return Math.min(length(velocity), distanceBetween(before.origin, origin) / dt);
}
