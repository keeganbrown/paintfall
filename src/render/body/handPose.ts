import { FINGERS, type Finger, type Fingers } from '../../core/show/fingers.ts';
import { AIM_ORDER, FINGER_SHAPES, type HandBones, settleKnuckles } from './handBones.ts';

/** How a finger is held, in radians: which way it leaves the palm, and how far each joint bends. */
export type FingerPose = Readonly<{
  /** Toward the thumb. */
  yaw: number;
  /** Which way it bends: 0 is toward the palm, and more is toward the little finger. */
  roll: number;
  /** From the knuckle out. Toward the palm, or below 0, back from it. */
  bends: readonly [number, number, number];
}>;

type HandPose = Readonly<Record<Finger, FingerPose>>;

/** Wrapped round the grip of the gun, which is modelled to match: see `gunGeometry.ts`. */
const ON_GRIP: HandPose = {
  thumb: { yaw: 0.088, roll: 0.09, bends: [0.984, -0.722, -0.568] },
  index: { yaw: 0.523, roll: 0, bends: [-0.111, 1.487, 0.233] },
  middle: { yaw: 0.052, roll: 0.534, bends: [1.45, 1.366, 0.251] },
  ring: { yaw: -0.053, roll: 0.635, bends: [1.374, 1.219, 0.42] },
  little: { yaw: -0.003, roll: 0.484, bends: [1.103, 1.056, 0.438] },
};
/** The same finger with the trigger pulled all the way. */
const INDEX_PULLING: FingerPose = { yaw: 0.553, roll: 0, bends: [-0.081, 1.77, 0.189] };

/** Radians each joint of a finger bends when it is fully curled, from the palm out. */
const CURL = [1.5, 1.8, 1.15] as const;
/** The thumb folds across the palm rather than into it. */
const THUMB_CURL = [0.5, 0.75, 1.1] as const;
const THUMB_ACROSS = 1.05;
/** Radians between neighbouring fingers when they are fully spread. */
const SPREAD = 0.13;
const SPREAD_STEPS = { thumb: 0, index: 1.5, middle: 0.45, ring: -0.6, little: -1.7 } as const;

function curled(finger: Finger, fingers: Fingers): FingerPose {
  const { yaw, droop, roll } = FINGER_SHAPES[finger];
  const curl = fingers[finger];
  const [knuckle, middle, tip] = finger === 'thumb' ? THUMB_CURL : CURL;
  const across = finger === 'thumb' ? THUMB_ACROSS * curl : 0;
  return {
    yaw: yaw + SPREAD * SPREAD_STEPS[finger] * fingers.spread - across,
    roll,
    bends: [droop + knuckle * curl, middle * curl, tip * curl],
  };
}

const mix = (a: number, b: number, share: number): number => a + (b - a) * share;

const between = (a: FingerPose, b: FingerPose, share: number): FingerPose => ({
  yaw: mix(a.yaw, b.yaw, share),
  roll: mix(a.roll, b.roll, share),
  bends: [
    mix(a.bends[0], b.bends[0], share),
    mix(a.bends[1], b.bends[1], share),
    mix(a.bends[2], b.bends[2], share),
  ],
});

/** `pull` is how far the trigger is pulled, from 0 to 1, which matters only to a hand on the gun. */
export function poseHand(hand: HandBones, fingers: Fingers, pull: number): void {
  for (const finger of FINGERS) {
    const onGrip =
      finger === 'index' ? between(ON_GRIP.index, INDEX_PULLING, pull) : ON_GRIP[finger];
    const { yaw, roll, bends } = between(curled(finger, fingers), onGrip, fingers.onGun);
    hand.fingers[finger].forEach((bone, joint) => {
      const bend = -(bends[joint] ?? 0);
      if (joint === 0) bone.rotation.set(bend, yaw, roll, AIM_ORDER);
      else bone.rotation.x = bend;
    });
  }
  settleKnuckles(hand);
}
