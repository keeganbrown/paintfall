import { Bone, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { FINGERS, type Finger } from '../../core/show/fingers.ts';

/**
 * A right hand, with its fingers toward -Z, its back toward +Y and its thumb toward -X. The origin is
 * where a handle would pass through the fist, just under the palm. Metres.
 */
type FingerShape = Readonly<{
  /** Where it joins the palm. */
  root: Vector3;
  /** Which way it points when straight, in radians: `yaw` toward the thumb, `droop` toward the palm. */
  yaw: number;
  droop: number;
  /** Which way it bends: 0 is toward the palm, and more is toward the little finger. */
  roll: number;
  /** Lengths of its three bones, from the palm out. */
  bones: readonly [number, number, number];
  radius: number;
  /**
   * How it points in the sculpt. Fingers are splayed, so that there is room between them, and the
   * thumb is midway between all the ways it is held, so that its web is never dragged far.
   */
  sculpted: Readonly<{ yaw: number; droop: number; roll: number }>;
}>;

const PALM_TOP = 0.03;

export const FINGER_SHAPES: Readonly<Record<Finger, FingerShape>> = {
  thumb: {
    root: new Vector3(-0.021, 0.02, 0.042),
    yaw: 0.64,
    droop: 0.28,
    roll: 0.75,
    bones: [0.037, 0.027, 0.021],
    radius: 0.0116,
    sculpted: { yaw: 0.46, droop: 0.52, roll: 0.55 },
  },
  index: {
    root: new Vector3(-0.0278, PALM_TOP, -0.024),
    yaw: 0.05,
    droop: 0,
    roll: 0,
    bones: [0.041, 0.0255, 0.0195],
    radius: 0.0097,
    sculpted: { yaw: 0.3, droop: 0, roll: 0 },
  },
  middle: {
    root: new Vector3(-0.0092, PALM_TOP + 0.0015, -0.028),
    yaw: 0.01,
    droop: 0,
    roll: 0,
    bones: [0.0435, 0.0285, 0.0205],
    radius: 0.0099,
    sculpted: { yaw: 0.08, droop: 0, roll: 0 },
  },
  ring: {
    root: new Vector3(0.0096, PALM_TOP + 0.0005, -0.025),
    yaw: -0.03,
    droop: 0,
    roll: 0,
    bones: [0.0405, 0.0265, 0.0198],
    radius: 0.0095,
    sculpted: { yaw: -0.13, droop: 0, roll: 0 },
  },
  little: {
    root: new Vector3(0.0268, PALM_TOP - 0.0025, -0.017),
    yaw: -0.08,
    droop: 0,
    roll: 0,
    bones: [0.0325, 0.02, 0.018],
    radius: 0.0084,
    sculpted: { yaw: -0.36, droop: 0, roll: 0 },
  },
};

export const lengthOf = (finger: Finger): number =>
  FINGER_SHAPES[finger].bones.reduce((sum, bone) => sum + bone, 0);

/** Point first, then twist. */
export const AIM_ORDER = 'YXZ';

/** Where a straight finger starts and points in the sculpt. */
export function sculptedAt(finger: Finger): Matrix4 {
  const { root, sculpted } = FINGER_SHAPES[finger];
  const { yaw, droop, roll } = sculpted;
  const pointing = new Quaternion().setFromEuler(new Euler(-droop, yaw, roll, AIM_ORDER));
  return new Matrix4().compose(root, pointing, new Vector3(1, 1, 1));
}

const JOINTS = [0, 1, 2] as const;
export const PALM_BONE = 0;
export const boneOf = (finger: Finger, joint: number): number =>
  1 + FINGERS.indexOf(finger) * JOINTS.length + joint;
export const knuckleOf = (finger: Finger, joint: number): number =>
  boneOf(finger, joint) + FINGERS.length * JOINTS.length;

type PerFinger = Readonly<Record<Finger, readonly Bone[]>>;

export type HandBones = Readonly<{
  /** In the order that skin refers to them. The first is the palm, and carries the others. */
  all: Bone[];
  fingers: PerFinger;
  /** One at each joint, that turns half as far as it bends. Skin on it keeps its bulk. */
  knuckles: PerFinger;
}>;

/** Bones for the hand, as they are in the sculpt. */
export function createHandBones(): HandBones {
  const palm = new Bone();
  const perFinger = (create: (finger: Finger) => Bone[]): PerFinger => ({
    thumb: create('thumb'),
    index: create('index'),
    middle: create('middle'),
    ring: create('ring'),
    little: create('little'),
  });
  const parentOf = (finger: Finger, joint: number): Bone =>
    joint === 0 ? palm : (fingers[finger][joint - 1] as Bone);
  const placed = (finger: Finger, joint: number): Bone => {
    const bone = new Bone();
    if (joint === 0) bone.applyMatrix4(sculptedAt(finger));
    else bone.position.z = -(FINGER_SHAPES[finger].bones[joint - 1] as number);
    return bone;
  };
  const fingers = perFinger((finger) => JOINTS.map((joint) => placed(finger, joint)));
  const knuckles = perFinger((finger) => JOINTS.map((joint) => placed(finger, joint)));
  for (const finger of FINGERS) {
    for (const joint of JOINTS) {
      const parent = parentOf(finger, joint);
      parent.add(fingers[finger][joint] as Bone, knuckles[finger][joint] as Bone);
    }
  }
  const inOrder = (bones: PerFinger): Bone[] => FINGERS.flatMap((finger) => bones[finger]);
  return { all: [palm, ...inOrder(fingers), ...inOrder(knuckles)], fingers, knuckles };
}

const SCULPTED = new Map(
  FINGERS.map((finger) => [finger, new Quaternion().setFromRotationMatrix(sculptedAt(finger))]),
);
const STRAIGHT = new Quaternion();
const BULGE = new Vector3();
/** Metres that a knuckle stands out when bent through a right angle. */
const KNUCKLE_BULGE = 0.0016;

/** Puts the half-turned bones where they belong, once the fingers have been posed. */
export function settleKnuckles({ fingers, knuckles }: HandBones): void {
  for (const finger of FINGERS) {
    for (const joint of JOINTS) {
      const bone = fingers[finger][joint] as Bone;
      const knuckle = knuckles[finger][joint] as Bone;
      const from = joint === 0 ? (SCULPTED.get(finger) as Quaternion) : STRAIGHT;
      knuckle.quaternion.slerpQuaternions(from, bone.quaternion, 0.5);
      // Only knuckles bent toward the palm stand out. A thumb can bend back the other way.
      const isBentBack = joint > 0 && bone.quaternion.x > 0;
      const bend = isBentBack ? 0 : 1 - Math.abs(from.dot(bone.quaternion));
      BULGE.set(0, KNUCKLE_BULGE * Math.min(1, bend / 0.29), 0).applyQuaternion(knuckle.quaternion);
      knuckle.position.copy(bone.position).add(BULGE);
    }
  }
}
