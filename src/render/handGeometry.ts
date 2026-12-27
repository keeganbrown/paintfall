import { Bone, type BufferGeometry, Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, smoothstep } from '../core/math.ts';
import { FINGERS, type Finger } from '../core/show/fingers.ts';
import { IN_THE_DARK, type Ring, ring, smoothed, tube } from './tube.ts';

/**
 * A right-hand glove, with its fingers toward -Z, its back toward +Y and its thumb toward -X. The
 * origin is where a handle would pass through the fist, just under the palm. Metres.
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
}>;

const PALM_TOP = 0.03;

export const FINGER_SHAPES: Readonly<Record<Finger, FingerShape>> = {
  thumb: {
    root: new Vector3(-0.021, 0.02, 0.042),
    yaw: 0.72,
    droop: 0.2,
    roll: 1,
    bones: [0.037, 0.027, 0.021],
    radius: 0.0116,
  },
  index: {
    root: new Vector3(-0.0278, PALM_TOP, -0.024),
    yaw: 0.05,
    droop: 0,
    roll: 0,
    bones: [0.041, 0.0255, 0.0195],
    radius: 0.0097,
  },
  middle: {
    root: new Vector3(-0.0092, PALM_TOP + 0.0015, -0.028),
    yaw: 0.01,
    droop: 0,
    roll: 0,
    bones: [0.0435, 0.0285, 0.0205],
    radius: 0.0099,
  },
  ring: {
    root: new Vector3(0.0096, PALM_TOP + 0.0005, -0.025),
    yaw: -0.03,
    droop: 0,
    roll: 0,
    bones: [0.0405, 0.0265, 0.0198],
    radius: 0.0095,
  },
  little: {
    root: new Vector3(0.0268, PALM_TOP - 0.0025, -0.017),
    yaw: -0.08,
    droop: 0,
    roll: 0,
    bones: [0.0325, 0.02, 0.018],
    radius: 0.0084,
  },
};

/** Point first, then twist. */
export const AIM_ORDER = 'YXZ';

const BONES_PER_FINGER = 3;
const FINGER_SIDES = 20;
const PALM_SIDES = 36;
const PALM_BONE = 0;

const boneIndex = (finger: Finger, joint: number): number =>
  1 + FINGERS.indexOf(finger) * BONES_PER_FINGER + joint;

const CAP_RINGS = 8;
/** How far into the palm a finger begins, so that no gap opens as it bends. */
const FINGER_OVERLAP = 0.012;
/** Bends are shared between bones over this many radii either side of a joint. */
const JOINT_SOFTNESS = 1.25;

/** One finger, straight out along -Z from its root. */
function fingerSkin(finger: Finger): BufferGeometry {
  const { bones, radius } = FINGER_SHAPES[finger];
  const [first, second, third] = bones;
  const length = first + second + third;
  /** Where it bends, and the bones to either side of each bend. */
  const joints = [0, first, first + second];
  const chain = [PALM_BONE, 0, 1, 2].map((bone, i) => (i === 0 ? bone : boneIndex(finger, bone)));

  const ringAt = (distance: number, thickness: number): Ring => {
    const bent = joints.map((at) =>
      clamp(0.5 + (distance - at) / (2 * radius * JOINT_SOFTNESS), 0, 1),
    );
    const passed = bent.filter((share) => share === 1).length;
    const bone = chain[passed] as number;
    return {
      z: -distance,
      width: radius * thickness,
      height: radius * thickness * 0.96,
      bone,
      nextBone: chain[passed + 1] ?? bone,
      share: bent[passed] ?? 0,
      dip: 1 - distance / length,
    };
  };
  /** Slimmer toward the tip, a touch fuller at each joint. */
  const thicknessAt = (distance: number): number => {
    const swelling = joints
      .slice(1)
      .map((at) => 0.05 * Math.exp(-(((distance - at) / radius) ** 2)));
    return 1.03 - 0.2 * (distance / length) + swelling.reduce((sum, s) => sum + s, 0);
  };

  const shaft = [ringAt(-FINGER_OVERLAP - radius * 0.5, 0.001)];
  const steps = 30;
  const capStart = length - radius * 0.9;
  for (let i = 0; i <= steps; i++) {
    const distance = -FINGER_OVERLAP + ((capStart + FINGER_OVERLAP) * i) / steps;
    // Sunk into the palm at its root, so that the knuckle is smooth.
    const sunk = 0.8 + 0.2 * smoothstep(-FINGER_OVERLAP, radius, distance);
    shaft.push(ringAt(distance, sunk * thicknessAt(Math.max(0, distance))));
  }
  const tip: Ring[] = [];
  for (let i = 1; i <= CAP_RINGS; i++) {
    const angle = (i / CAP_RINGS) * (Math.PI / 2);
    const distance = capStart + radius * 0.9 * Math.sin(angle);
    tip.push(ringAt(distance, Math.max(0.001, thicknessAt(capStart) * Math.cos(angle))));
  }
  return tube([...shaft, ...tip], FINGER_SIDES).applyMatrix4(restOf(finger));
}

/** Where a straight finger starts and points. */
function restOf(finger: Finger): Matrix4 {
  const { root, yaw, droop, roll } = FINGER_SHAPES[finger];
  const pointing = new Quaternion().setFromEuler(new Euler(-droop, yaw, roll, AIM_ORDER));
  return new Matrix4().compose(root, pointing, new Vector3(1, 1, 1));
}

/** Squared off a little, as palms are. */
const palmSkin = (): BufferGeometry =>
  tube(
    smoothed([
      ring(0.092, 0.0232, 0.0172, 0.028, 2.1),
      ring(0.077, 0.024, 0.0172, 0.028, 2.2),
      ring(0.06, 0.0282, 0.0176, 0.0278, 2.4),
      ring(0.04, 0.0332, 0.0172, 0.0275, 2.5),
      ring(0.02, 0.0358, 0.016, 0.0278, 2.5),
      ring(0.002, 0.0366, 0.0145, 0.0285, 2.5),
      ring(-0.012, 0.0358, 0.0126, 0.0292, 2.4),
      ring(-0.021, 0.0335, 0.0102, 0.0295, 2.3),
      ring(-0.027, 0.029, 0.007, 0.0295, 2.2),
      ring(-0.03, 0.021, 0.0035, 0.0295, 2.2),
      ring(-0.031, 0.01, 0, 0.0295, 2.2),
    ]),
    PALM_SIDES,
  );

/** The muscle at the base of the thumb, which runs smoothly into the palm at both ends. */
const thumbMound = (): BufferGeometry =>
  tube(
    smoothed([
      ring(0.05, 0),
      ring(0.047, 0.005, 0.004),
      ring(0.036, 0.0108, 0.0088),
      ring(0.018, 0.0152, 0.0126),
      ring(0, 0.0164, 0.0142),
      ring(-0.014, 0.0146, 0.0134),
      ring(-0.026, 0.0095, 0.0092),
      ring(-0.031, 0),
    ]),
    FINGER_SIDES,
  )
    .rotateX(-0.1)
    .rotateY(0.42)
    .translate(-0.0175, 0.0208, 0.033);

/** Flares a little from the wrist to a rolled hem, and is hollow, with no telling how deep. */
const cuffSkin = (): BufferGeometry =>
  tube(
    smoothed(
      [
        { ...ring(0.095, 0, 0, 0.028), dip: IN_THE_DARK },
        { ...ring(0.095, 0.021, 0.0155, 0.028), dip: IN_THE_DARK },
        ring(0.1185, 0.025, 0.0195, 0.028),
        ring(0.1215, 0.0255, 0.02, 0.028),
        ring(0.1235, 0.0268, 0.0213, 0.028),
        ring(0.123, 0.0284, 0.0229, 0.028),
        ring(0.1195, 0.0289, 0.0234, 0.028),
        ring(0.1165, 0.0281, 0.0226, 0.028),
        ring(0.114, 0.0276, 0.0221, 0.028),
        ring(0.098, 0.0264, 0.0206, 0.028),
        ring(0.082, 0.0258, 0.0192, 0.028, 2.1),
        ring(0.0785, 0.0254, 0.0188, 0.028, 2.2),
        ring(0.0775, 0.0238, 0.017, 0.028, 2.2),
      ],
      2,
    ),
    PALM_SIDES,
  );

export const createHandGeometry = (): BufferGeometry =>
  mergeGeometries([
    palmSkin(),
    thumbMound(),
    cuffSkin(),
    ...FINGERS.map((finger) => fingerSkin(finger)),
  ]);

export type HandBones = Readonly<{
  all: Bone[];
  fingers: Readonly<Record<Finger, readonly Bone[]>>;
}>;

/** Bones to match, in their rest positions. The first is the palm, and carries the others. */
export function createHandBones(): HandBones {
  const palm = new Bone();
  const all = [palm];
  const chain = (finger: Finger): Bone[] => {
    const { bones } = FINGER_SHAPES[finger];
    const joints = bones.map(() => new Bone());
    joints.forEach((bone, i) => {
      const parent = joints[i - 1];
      if (parent) {
        bone.position.set(0, 0, -(bones[i - 1] as number));
        parent.add(bone);
      } else {
        bone.applyMatrix4(restOf(finger));
        palm.add(bone);
      }
    });
    all.push(...joints);
    return joints;
  };
  const fingers = {
    thumb: chain('thumb'),
    index: chain('index'),
    middle: chain('middle'),
    ring: chain('ring'),
    little: chain('little'),
  };
  return { all, fingers };
}
