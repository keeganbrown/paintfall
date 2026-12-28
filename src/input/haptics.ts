import type { GameEvent } from '../core/game.ts';
import { clamp, distanceBetween, type Vec3 } from '../core/math.ts';
import type { HandName } from '../core/player/bodyInput.ts';
import { type Cue, urgencyOf } from '../core/player/senses.ts';
import { GLIDE_SPEED, MAX_FLING_SPEED } from '../core/player/tuning.ts';

/** A buzz of the controllers, of `strength` from 0 to 1. */
export type Pulse = Readonly<{ hand: HandName | 'both'; strength: number; ms: number }>;

/** A piece landing within this many metres shakes the ground underfoot. */
const TREMOR_RANGE = 14;
/** One of the swarm bursting within this many metres is felt as a tap. */
const BLAST_FELT = 7;
const HARD_LANDING = 16;
const TO_ONE_SIDE = 0.4;

/** What the player's hands feel of something that happened. The head is where they are. */
export function pulseOf(event: GameEvent | Cue, head: Vec3): Pulse | null {
  switch (event.type) {
    case 'fired':
      return { hand: event.hand, strength: 0.25, ms: 20 };
    case 'reached':
      return { hand: event.hand, strength: 0.18, ms: 12 };
    case 'gripped':
      return { hand: event.hand, strength: 0.6, ms: 45 };
    case 'thrown':
      return both(0.15 + 0.25 * clamp(event.speed / MAX_FLING_SPEED, 0, 1), 40);
    case 'jumped':
      return both(0.2, 25);
    case 'landed': {
      const force = clamp(event.speed / HARD_LANDING, 0, 1);
      return both(0.12 + 0.5 * force, 25 + 45 * force);
    }
    case 'glideStarted':
      return both(0.35, 35);
    case 'wingsFolded':
      return both(0.15, 20);
    case 'buffeted':
      return both(clamp((0.07 * event.airspeed) / GLIDE_SPEED, 0, 0.16), 30);
    case 'warned':
      return {
        hand: handOn(event.side),
        strength: 0.35 + 0.45 * urgencyOf(event.secondsLeft),
        ms: 35,
      };
    case 'pieceLanded': {
      const nearness = clamp(1 - distanceBetween(event.drop.at, head) / TREMOR_RANGE, 0, 1);
      return nearness > 0 ? both(0.65 * nearness, 40 + 60 * nearness) : null;
    }
    case 'hunterBurst': {
      const nearness = clamp(1 - distanceBetween(event.burst.at, head) / BLAST_FELT, 0, 1);
      return nearness > 0 ? both(0.45 * nearness, 18 + 14 * nearness) : null;
    }
    case 'swarmBegan':
      return both(0.3, 240);
    case 'rescued':
      return both(0.15, 150);
    case 'levelCleared':
      return both(0.4, 120);
    case 'died':
      return event.cause === 'fell' ? both(0.4, 160) : both(1, 220);
    default:
      return null;
  }
}

/** Which hand to feel something in that is clearly to one side, or both if it is not. */
const handOn = (side: number): HandName | 'both' =>
  Math.abs(side) < TO_ONE_SIDE ? 'both' : side < 0 ? 'left' : 'right';

const both = (strength: number, ms: number): Pulse => ({ hand: 'both', strength, ms });

/** Buzzes the controllers. A controller has one motor, so a faint buzz never cuts a firm one short. */
export class Haptics {
  readonly #current: Record<HandName, { strength: number; until: number }> = {
    left: { strength: 0, until: 0 },
    right: { strength: 0, until: 0 },
  };

  feel(event: GameEvent | Cue, session: XRSession, head: Vec3): void {
    const pulse = pulseOf(event, head);
    if (!pulse) return;
    const { hand, strength, ms } = pulse;
    const now = performance.now();
    for (const { handedness, gamepad } of session.inputSources) {
      if (handedness === 'none' || (hand !== 'both' && hand !== handedness)) continue;
      const current = this.#current[handedness];
      if (now < current.until && strength < current.strength) continue;
      this.#current[handedness] = { strength, until: now + ms };
      gamepad?.hapticActuators?.[0]?.pulse(strength, ms);
    }
  }
}
