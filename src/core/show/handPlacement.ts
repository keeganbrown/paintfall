import {
  add,
  addScaled,
  blendQuat,
  clamp,
  conjugate,
  dot,
  FORWARD,
  facing,
  fromYawPitch,
  length,
  lerp,
  multiply,
  normalize,
  pitchBy,
  type Quat,
  rollBy,
  rotate,
  scale,
  smoothstep,
  sub,
  UP,
  type Vec3,
  vec3,
  yawBy,
  ZERO,
} from '../math.ts';
import type { BodyInput, HandInput, HandName } from '../player/bodyInput.ts';
import { softLimit } from '../spring.ts';
import { armSwing, type Sway, shownLag } from './sway.ts';

/** Where to draw a hand, in tracking space. */
export type HandPlacement = Readonly<{
  /** The middle of the fist: where a handle would pass through it. */
  position: Vec3;
  /** Which way the gun points, if it is in this hand. */
  aim: Quat;
  /**
   * The hand itself: fingers toward -Z, and the back of the hand toward +Y. Right hands have their
   * thumb toward -X, and left hands toward +X.
   */
  glove: Quat;
}>;

export const sideOf = (hand: HandName): number => (hand === 'left' ? -1 : 1);

/** Poses are written for the right hand, and mirrored for the left. */
const forSide = (q: Quat, side: number): Quat => (side > 0 ? q : { ...q, y: -q.y, z: -q.z });

const DEGREES = Math.PI / 180;

/**
 * A fist around a controller or the gun, relative to where it aims: thumb up, and knuckles tipped
 * down, because the handles of Quest controllers lean forward from the ray they point along.
 */
export const FIST_PITCH = -25 * DEGREES;
const FIST = multiply(pitchBy(FIST_PITCH), rollBy(-82 * DEGREES));

/** In a headset, a hand is exactly where the player's own hand is, unless that is inside something. */
export const placeInVr = ({ position, aim }: HandInput, name: HandName): HandPlacement => ({
  position,
  aim,
  glove: multiply(aim, forSide(FIST, sideOf(name))),
});

/** Room for the fingers in front of a hand. */
const FINGER_ROOM = 0.09;
/** Any more than this and it would no longer feel like the player's own hand. */
const MOST_LIFTED = 0.12;

/**
 * How far to lift a hand off a surface so that its fingers rest on it. Sunk into a white wall, they
 * would vanish just when they had something to show.
 */
export const liftOff = (surfaceDistance: number, normal: Vec3): Vec3 =>
  scale(normal, clamp(FINGER_ROOM - surfaceDistance, 0, MOST_LIFTED));

export type FlatPose = 'resting' | 'ready' | 'holding' | 'gliding';

/** The surface under a hand, in tracking space. */
export type Hold = Readonly<{ normal: Vec3; heading: Vec3 }>;

/** The rules may aim a gun well off to one side to hit something close. It is not shown past this. */
const MOST_TURNED = 13 * DEGREES;

/** How far the gun is turned from straight ahead, going by where the rules have it aimed. */
function gunTurn(look: Quat, aim: Quat): Quat {
  const turn = multiply(conjugate(look), aim);
  const angle = 2 * Math.acos(clamp(Math.abs(turn.w), 0, 1));
  if (angle < 1e-4) return turn;
  return blendQuat(rollBy(0), turn, softLimit(angle, MOST_TURNED) / angle);
}

/** Positions are relative to the eyes and turn with them. x is outward. */
const EMPTY_AT = vec3(0.22, -0.265, -0.44);
const GUN_AT = vec3(0.175, -0.212, -0.41);
/** Between holds, a climbing hand waits up here for the next. */
const READY_AT = vec3(0.2, -0.13, -0.42);
const FALLING_AT = vec3(0.35, -0.13, -0.44);
const GLIDING_AT = vec3(0.52, -0.18, -0.5);
/** Narrow windows bring the hands in, to stay this far inside the edge (1 is at the edge). */
const NARROWEST_REST = 0.62;
const NARROWEST_WING = 0.8;

/**
 * A phone held upright has its buttons at the bottom, where hands would otherwise be. There they are
 * held further off, and no lower than this many metres for each metre away.
 */
const UPRIGHT_AWAY = 0.85;
const UPRIGHT_LOWEST = 0.27;

const EMPTY = multiply(fromYawPitch(16 * DEGREES, 2 * DEGREES), rollBy(14 * DEGREES));
const READY = multiply(fromYawPitch(6 * DEGREES, 50 * DEGREES), rollBy(-12 * DEGREES));
const FALLING = multiply(fromYawPitch(-16 * DEGREES, 24 * DEGREES), rollBy(-6 * DEGREES));
const GLIDING = multiply(fromYawPitch(-14 * DEGREES, 2 * DEGREES), rollBy(20 * DEGREES));
const TURN_ROLL = 1.2;
/** How far a banked wing rises or falls on the screen, as a share of how far the arm really does. */
const BANK_SHARE = 0.45;
/** Hands on a wall turn in a little toward each other. */
const TOE_IN = 14 * DEGREES;

export type FlatView = Readonly<{
  input: BodyInput;
  sway: Sway;
  /** Half the width of the view, one metre away. */
  halfWidth: number;
}>;

/** From 0 for a wide window to 1 for one that is much taller than it is wide. */
export const uprightness = (halfWidth: number): number => 1 - smoothstep(0.45, 0.8, halfWidth);

/** On a flat screen, hands are arranged to be seen, and need not be where the rules have them. */
export function placeOnFlat(
  name: HandName,
  pose: FlatPose,
  hasGun: boolean,
  hold: Hold,
  { input, sway, halfWidth }: FlatView,
): HandPlacement {
  const side = sideOf(name);
  const { position: eye, orientation: look } = input.head;
  const yawLag = shownLag(sway.yawLag, halfWidth);
  const lag = fromYawPitch(yawLag, shownLag(sway.pitchLag, halfWidth));
  const ahead = multiply(multiply(look, lag), rollBy(-TURN_ROLL * yawLag));
  const aim = hasGun ? multiply(ahead, gunTurn(look, input.hands[name].aim)) : ahead;
  if (pose === 'holding') {
    return { position: input.hands[name].position, aim, glove: palmOn(hold, side) };
  }

  const upright = uprightness(halfWidth);
  const away = 1 + UPRIGHT_AWAY * upright;
  const place = (at: Vec3, turned: Quat, narrowest: number): HandPlacement => {
    const x = side * Math.min(at.x, -at.z * halfWidth * narrowest);
    const y = at.y + upright * Math.max(0, at.z * UPRIGHT_LOWEST - at.y);
    const offset = scale(add(vec3(x, y, at.z), swayOf(sway, side, hasGun)), away);
    return {
      position: add(eye, rotate(multiply(look, lag), offset)),
      aim,
      glove: multiply(aim, forSide(turned, side)),
    };
  };
  if (pose === 'ready') return place(READY_AT, READY, NARROWEST_REST);
  if (pose === 'gliding') {
    const bank = (input.hands[name].position.y - averageHeight(input)) * BANK_SHARE;
    return place(add(GLIDING_AT, vec3(0, bank, 0)), hasGun ? FIST : GLIDING, NARROWEST_WING);
  }
  const falling = fallingShare(sway);
  if (hasGun) return place(lerp(GUN_AT, FALLING_AT, falling * 0.4), FIST, NARROWEST_REST);
  return place(
    lerp(EMPTY_AT, FALLING_AT, falling),
    blendQuat(EMPTY, FALLING, falling),
    NARROWEST_REST + (NARROWEST_WING - NARROWEST_REST) * falling,
  );
}

export const fallingShare = ({ float }: Sway): number => smoothstep(0, 1, float.value);

const averageHeight = ({ hands }: BodyInput): number =>
  (hands.left.position.y + hands.right.position.y) / 2;

/** As far as a wrist can bend, in radians, before the sleeve over it would be wrung thin. */
const MOST_BENT = 70 * DEGREES;
/** Arms are never drawn shorter than this, so that their far ends stay out of sight. */
const SHORTEST_ARM = 0.55;

/** Where to end an arm that should come from `elbow`, without bending the wrist too far. */
export function elbowFor({ position, glove }: HandPlacement, elbow: Vec3): Vec3 {
  const reach = sub(position, elbow);
  const pointing = rotate(glove, FORWARD);
  const straight = normalize(reach, pointing);
  const across = normalize(addScaled(straight, pointing, -dot(straight, pointing)));
  const bend = Math.min(MOST_BENT, Math.acos(clamp(dot(straight, pointing), -1, 1)));
  const forearm = add(scale(pointing, Math.cos(bend)), scale(across, Math.sin(bend)));
  return addScaled(position, forearm, -Math.max(SHORTEST_ARM, length(reach)));
}

/** Metres that pushing off a jump leaves the hands behind. */
const PUSH_OFF_DROP = 0.12;

/** The gun is kept steadier than an empty hand, as anyone would who meant to use it. */
const GUN_SWING_SHARE = 0.4;

function swayOf(sway: Sway, side: number, hasGun: boolean): Vec3 {
  const pushOff = Math.min(0, sway.float.value) * PUSH_OFF_DROP;
  const swing = scale(armSwing(sway, side), hasGun ? GUN_SWING_SHARE : 1);
  return add(swing, vec3(sway.drift.value, pushOff - sway.dip.value, 0));
}

/** Palm flat against the surface, fingers up a wall or forward over a ledge. */
function palmOn({ normal, heading }: Hold, side: number): Quat {
  const reach = add(UP, heading);
  const along = normalize(addScaled(reach, normal, -dot(reach, normal)), UP);
  return multiply(facing(along, normal), yawBy(side * TOE_IN));
}

/** Seconds for a hand to swing over to a new pose. */
const SETTLE_TIME = 0.22;

/**
 * Carries a hand from one pose to another. What is remembered is how far it was from its new place
 * when the pose changed; that gap then closes, wherever the new place has moved to since.
 */
export type Handover = Readonly<{ gap: Vec3; twist: Quat; age: number }>;

export const NO_HANDOVER: Handover = { gap: ZERO, twist: rollBy(0), age: SETTLE_TIME };

export const beginHandover = (shown: HandPlacement, target: HandPlacement): Handover => ({
  gap: sub(shown.position, target.position),
  twist: multiply(conjugate(target.glove), shown.glove),
  age: 0,
});

export function applyHandover(target: HandPlacement, { gap, twist, age }: Handover): HandPlacement {
  const left = 1 - smoothstep(0, 1, clamp(age / SETTLE_TIME, 0, 1));
  if (left === 0) return target;
  return {
    ...target,
    position: addScaled(target.position, gap, left),
    glove: multiply(target.glove, blendQuat(rollBy(0), twist, left)),
  };
}
