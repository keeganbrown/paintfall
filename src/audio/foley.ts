import type { GameEvent } from '../core/game.ts';
import { clamp, type Vec3 } from '../core/math.ts';
import type { HandName } from '../core/player/bodyInput.ts';
import { type Cue, urgencyOf } from '../core/player/senses.ts';
import { MAX_FLING_SPEED } from '../core/player/tuning.ts';
import type { Place, Playing, Recipe } from './kit.ts';
import {
  CRUSHED,
  FOOTSTEP,
  GRIP,
  JUMP,
  LANDING,
  LOST,
  NOTE,
  NOTE_PITCH,
  SHOT,
  SPLAT,
  THROW,
  WARNING,
  WINGS_FOLD,
  WINGS_OPEN,
} from './recipes.ts';
import { evenVolume, FOURTH, keyOf, OCTAVE, THIRD } from './scale.ts';

export type Sound = Playing & Readonly<{ recipe: Recipe }>;

/** Hands and feet are a little to either side of the head. */
const HAND_PAN = 0.35;
const FOOT_PAN = 0.15;
const SPLAT_REACH = { near: 3, fade: 1 };
/** A splat of this radius sounds at its written pitch. */
const MIDDLING_SPLAT = 0.65;
/** Landing at this speed is as loud as landing gets. */
const HARD_LANDING = 16;

/** What the player hears of something that happened to them. Falling pieces speak for themselves. */
export function soundsOf(event: GameEvent | Cue): readonly Sound[] {
  switch (event.type) {
    case 'fired':
      return [{ recipe: SHOT, place: onSide(event.hand, HAND_PAN) }];
    case 'splatted':
      return [splat(event.position, event.radius)];
    case 'footfall':
      return [footstep(event.foot, event.vigour)];
    case 'gripped':
      return [{ recipe: GRIP, place: onSide(event.hand, HAND_PAN) }];
    case 'jumped':
      return [{ recipe: JUMP }];
    case 'landed':
      return [landing(clamp(event.speed / HARD_LANDING, 0, 1))];
    case 'thrown':
      return [fling(clamp(event.speed / MAX_FLING_SPEED, 0, 1))];
    case 'glideStarted':
      return [{ recipe: WINGS_OPEN }];
    case 'wingsFolded':
      return [{ recipe: WINGS_FOLD }];
    case 'warned':
      return [warning(urgencyOf(event.secondsLeft))];
    case 'died':
      return [{ recipe: event.cause === 'crushed' ? CRUSHED : LOST }];
    case 'rescued':
      return [{ recipe: WINGS_OPEN, pitch: 0.55, volume: 0.6 }];
    case 'levelCleared':
      return arrival(keyOf(event.level));
    default:
      return [];
  }
}

const splat = (at: Vec3, radius: number): Sound => ({
  recipe: SPLAT,
  place: { at, reach: SPLAT_REACH },
  pitch: MIDDLING_SPLAT / radius,
});

/** A run treads harder and lower. One foot always falls a little differently from the other. */
const footstep = (foot: HandName, vigour: number): Sound => ({
  recipe: FOOTSTEP,
  place: onSide(foot, FOOT_PAN),
  pitch: (foot === 'left' ? 1.06 : 0.97) * (1.12 - 0.2 * vigour),
  volume: 0.25 + 0.75 * vigour,
});

const landing = (force: number): Sound => ({
  recipe: LANDING,
  volume: 0.12 + 0.88 * force ** 1.3,
  pitch: 1.25 - 0.4 * force,
});

const fling = (force: number): Sound => ({
  recipe: THROW,
  volume: 0.2 + 0.8 * force,
  pitch: 0.75 + 0.35 * force,
});

const warning = (urgency: number): Sound => ({
  recipe: WARNING,
  volume: 0.6 + 0.4 * urgency,
  pitch: 1 + 0.35 * urgency,
});

/** The door's hum comes to rest: a held note settles onto a sweeter one. */
function arrival(key: number): Sound[] {
  const note = (interval: number, volume: number, after: number): Sound => ({
    recipe: NOTE,
    pitch: (key * interval) / NOTE_PITCH,
    volume: volume * evenVolume(key),
    after,
  });
  return [note(1, 1, 0), note(FOURTH, 0.7, 0.05), note(THIRD, 1, 0.36), note(OCTAVE, 0.6, 0.4)];
}

const onSide = (side: HandName, amount: number): Place => ({
  pan: side === 'left' ? -amount : amount,
});
