import { clamp, distanceBetween, length, type Vec3 } from '../math.ts';
import type { Skyfall } from '../world/skyfall.ts';
import type { Surface } from '../world/surface.ts';
import type { Swarm } from '../world/swarm.ts';
import { type BodyInput, HAND_NAMES, type HandName } from './bodyInput.ts';
import { type Footfall, footfall, type Gait, STANDING } from './gait.ts';
import { headPosition, type Player, toWorld } from './player.ts';
import { GRAB_REACH } from './tuning.ts';

/**
 * Things a body would notice that change nothing in the game, so the game does not announce them.
 * They are only for hearing and feeling.
 */
export type Cue =
  | (Readonly<{ type: 'footfall' }> & Footfall)
  /** A hand came close enough to something to take hold of it. */
  | Readonly<{ type: 'reached'; hand: HandName }>
  | Readonly<{ type: 'wingsFolded' }>
  /** One beat of an alarm that quickens as something comes down on the player. */
  | Readonly<{ type: 'warned'; secondsLeft: number }>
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
    this.#heedDanger(secondsToImpact(situation, headPosition(player, input)), dt, cues);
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

  #heedDanger(secondsLeft: number | null, dt: number, cues: Cue[]): void {
    this.#sinceWarning += dt;
    if (secondsLeft === null || this.#sinceWarning < 1 / alarmRate(secondsLeft)) return;
    this.#sinceWarning = 0;
    cues.push({ type: 'warned', secondsLeft });
  }
}

/** Seconds until something kills someone who carries on as they are, or null if nothing will soon. */
export function secondsToImpact(
  { player, sky, swarm }: Pick<Situation, 'player' | 'sky' | 'swarm'>,
  head: Vec3,
): number | null {
  const [piece, dart] = [sky.warningTo(head, player), swarm.warningTo(head, player)];
  if (!piece || !dart) return (piece ?? dart)?.secondsLeft ?? null;
  return Math.min(piece.secondsLeft, dart.secondsLeft);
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
