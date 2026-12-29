import { smoothstep } from '../math.ts';
import { GRAB_REACH } from '../player/tuning.ts';
import { ease } from '../spring.ts';

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'little'] as const;
export type Finger = (typeof FINGERS)[number];

/**
 * How far each finger is curled, from 0 (straight) to 1 (a fist), and how far apart they are. Below 0
 * is bent back. `onGun` is how far they have taken hold of the gun, from 0 to 1, which has a shape of
 * its own.
 */
export type Fingers = Readonly<Record<Finger | 'spread' | 'onGun', number>>;

const fingers = (
  thumb: number,
  index: number,
  middle: number,
  ring: number,
  little: number,
  spread: number,
  onGun = 0,
): Fingers => ({ thumb, index, middle, ring, little, spread, onGun });

export const RELAXED = fingers(0.3, 0.2, 0.36, 0.47, 0.4, 0.3);
const REACHING = fingers(0.05, 0.1, 0.13, 0.16, 0.17, 0.95);
const GRIPPING = fingers(0.45, 0.46, 0.5, 0.52, 0.52, 0.5);
/** Closed on nothing: tighter than a hold, as nothing is in the way. */
const EMPTY_FIST = fingers(0.86, 1, 1.03, 1.04, 1.06, 0);
const HOLDING_GUN = fingers(0.42, 0.2, 0.86, 0.88, 0.9, 0, 1);
const GLIDING = fingers(0.02, 0.03, 0.02, 0.04, 0.06, 0.12);
const FALLING = fingers(0.1, 0.12, 0.2, 0.24, 0.24, 0.8);
/** Wrapped loosely around a controller, as the player's real hand is. */
const HOLDING_CONTROLLER = fingers(0.38, 0.24, 0.47, 0.6, 0.52, 0.2);

/** The nearer fingers lead and the others follow, as they do in life. Per second. */
const QUICKNESS: Fingers = fingers(15, 20, 17, 14.5, 12.5, 12, 18);

/** Fingers begin to open when a surface is this close, and are ready once it can be grabbed. */
const NOTICE = 3 * GRAB_REACH;

export type HandSituation = Readonly<{
  isGripping: boolean;
  /** Trying to grip, whether or not there is anything there. */
  isSqueezing: boolean;
  hasGun: boolean;
  isGliding: boolean;
  /** From 0 to 1: how much of a fall this is. */
  falling: number;
  /** Metres from the hand to the nearest surface. */
  surfaceDistance: number;
  holdsController: boolean;
}>;

export function fingersFor(hand: HandSituation): Fingers {
  if (hand.isGripping) return GRIPPING;
  if (hand.hasGun) return HOLDING_GUN;
  if (hand.isSqueezing) return EMPTY_FIST;
  if (hand.isGliding) return GLIDING;
  const idle = blendFingers(hand.holdsController ? HOLDING_CONTROLLER : RELAXED, FALLING, () =>
    smoothstep(0, 1, hand.falling),
  );
  return blendFingers(idle, REACHING, () => smoothstep(NOTICE, GRAB_REACH, hand.surfaceDistance));
}

/** How far each finger strays at rest, and how many times a minute. None keeps time with another. */
const STRAYING = [
  { finger: 'thumb', by: 0.02, perMinute: 7.3 },
  { finger: 'index', by: 0.026, perMinute: 9.1 },
  { finger: 'middle', by: 0.018, perMinute: 8.2 },
  { finger: 'ring', by: 0.022, perMinute: 6.4 },
  { finger: 'little', by: 0.03, perMinute: 5.7 },
] as const;

/** Nobody's hand is ever quite still. Hands with something to do are, or they would seem to slip. */
export function withLife(
  fingers: Fingers,
  { isGripping, isSqueezing, hasGun }: HandSituation,
  time: number,
): Fingers {
  if (isGripping || isSqueezing || hasGun) return fingers;
  const strayed = { ...fingers };
  for (const { finger, by, perMinute } of STRAYING) {
    strayed[finger] += by * Math.sin((2 * Math.PI * time * perMinute) / 60 + perMinute);
  }
  return strayed;
}

/** Moves the fingers toward `target`, each at its own pace. */
export const flexFingers = (from: Fingers, target: Fingers, dt: number): Fingers =>
  blendFingers(from, target, (finger) => 1 - ease(1, 0, QUICKNESS[finger], dt));

function blendFingers(
  from: Fingers,
  to: Fingers,
  amount: (finger: keyof Fingers) => number,
): Fingers {
  const at = (finger: keyof Fingers): number =>
    from[finger] + (to[finger] - from[finger]) * amount(finger);
  return fingers(
    at('thumb'),
    at('index'),
    at('middle'),
    at('ring'),
    at('little'),
    at('spread'),
    at('onGun'),
  );
}

/** How much of a glove is dipped in paint, as a share of each finger's length. */
const DIPPED_WHEN_IN_REACH = 0.42;
const DIPPED_WHEN_GRIPPING = 0.72;
const DIP_QUICKNESS = 16;

/**
 * In a white world nobody can see what there is to grab, so fingertips take on wet paint when
 * something is within reach, and more of it when they have hold.
 */
export function stepDip(
  dip: number,
  { isGripping, surfaceDistance }: HandSituation,
  dt: number,
): number {
  const isInReach = surfaceDistance < GRAB_REACH;
  const target = isGripping ? DIPPED_WHEN_GRIPPING : isInReach ? DIPPED_WHEN_IN_REACH : 0;
  return ease(dip, target, DIP_QUICKNESS, dt);
}
