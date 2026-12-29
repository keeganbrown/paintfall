import { type BufferGeometry, Matrix4, Mesh, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { IDENTITY, ZERO } from '../../src/core/math.ts';
import { type HandInput, RESTING_INPUT } from '../../src/core/player/bodyInput.ts';
import {
  FINGERS,
  type Finger,
  fingersFor,
  type HandSituation,
} from '../../src/core/show/fingers.ts';
import { placeInVr } from '../../src/core/show/handPlacement.ts';
import { stepTriggerPull } from '../../src/core/show/triggerPull.ts';
import { AT_REST } from '../../src/core/spring.ts';
import { createGunBody, createTrigger, placeTrigger } from '../../src/render/body/gunGeometry.ts';
import { createHandBones, FINGER_SHAPES } from '../../src/render/body/handBones.ts';
import { createHandGeometry } from '../../src/render/body/handGeometry.ts';
import { poseHand } from '../../src/render/body/handPose.ts';

const MILLIMETRE = 0.001;
const WITH_GUN: HandSituation = {
  isGripping: false,
  isSqueezing: false,
  hasGun: true,
  isGliding: false,
  falling: 0,
  surfaceDistance: 2,
  holdsController: true,
};

type Sample = Readonly<{ point: Vector3; outward: Vector3 }>;

/** Points spread over a mesh, a few millimetres apart, and which way it faces at each. */
function samplesOf(mesh: Mesh): Sample[] {
  mesh.updateMatrix();
  const places = mesh.geometry.getAttribute('position');
  const index = mesh.geometry.getIndex();
  const samples: Sample[] = [];
  for (let i = 0; i < (index?.count ?? 0); i += 3) {
    const [a, b, c] = [0, 1, 2].map((k) =>
      new Vector3().fromBufferAttribute(places, index?.getX(i + k) ?? 0).applyMatrix4(mesh.matrix),
    ) as [Vector3, Vector3, Vector3];
    const [ab, ac] = [b.clone().sub(a), c.clone().sub(a)];
    const outward = ab.clone().cross(ac);
    if (outward.length() < 1e-12) continue;
    outward.normalize();
    const pieces = Math.ceil(Math.max(ab.length(), ac.length()) / (3 * MILLIMETRE));
    for (let u = 0; u < pieces; u++) {
      for (let v = 0; v < pieces - u; v++) {
        const point = a.clone();
        point.addScaledVector(ab, (u + 1 / 3) / pieces).addScaledVector(ac, (v + 1 / 3) / pieces);
        samples.push({ point, outward });
      }
    }
  }
  return samples;
}

/** Metres from a point to the nearest sample; negative if it is inside. */
function depth(p: Vector3, samples: readonly Sample[]): number {
  let nearest = samples[0] as Sample;
  for (const sample of samples) {
    if (p.distanceToSquared(sample.point) < p.distanceToSquared(nearest.point)) nearest = sample;
  }
  const isInside = p.clone().sub(nearest.point).dot(nearest.outward) < 0;
  return p.distanceTo(nearest.point) * (isInside ? -1 : 1);
}

/** The middles of the last two bones of a finger, and the skin around them, in the gun's space. */
function fingerAt(finger: Finger, pull: number): { middle: Vector3; radius: number }[] {
  const bones = createHandBones();
  poseHand(bones, fingersFor(WITH_GUN), pull);
  bones.all[0]?.updateMatrixWorld(true);
  const { glove } = placeInVr(
    { ...RESTING_INPUT.hands.right, position: ZERO, aim: IDENTITY },
    'right',
  );
  const { x, y, z, w } = glove;
  const toGun = new Matrix4().makeRotationFromQuaternion(new Quaternion(x, y, z, w));
  const shape = FINGER_SHAPES[finger];
  return [1, 2].flatMap((joint) =>
    [0.3, 0.6, 0.85].map((share) => {
      const along = new Vector3(0, 0, -(shape.bones[joint] ?? 0) * share);
      const bone = bones.fingers[finger][joint];
      const middle = along.applyMatrix4(bone?.matrixWorld ?? new Matrix4()).applyMatrix4(toGun);
      return { middle, radius: shape.radius * 0.88 };
    }),
  );
}

const BODY = samplesOf(new Mesh(createGunBody()));

function triggerAt(pull: number): Sample[] {
  const trigger = new Mesh(createTrigger());
  placeTrigger(trigger, pull);
  return samplesOf(trigger);
}

const gapTo = (finger: Finger, pull: number, samples: readonly Sample[]): number =>
  Math.min(...fingerAt(finger, pull).map(({ middle, radius }) => depth(middle, samples) - radius));

describe('a hand holding the gun', () => {
  it.each([0, 0.5, 1])('has a finger against the trigger when it is %f pulled', (pull) => {
    expect(Math.abs(gapTo('index', pull, triggerAt(pull)))).toBeLessThan(1.6 * MILLIMETRE);
  });

  it('pulls the trigger back toward the grip', () => {
    const back = (samples: readonly Sample[]): number =>
      samples.reduce((sum, { point }) => sum + point.z, 0) / samples.length;
    expect(back(triggerAt(1))).toBeGreaterThan(back(triggerAt(0)) + 3 * MILLIMETRE);
  });

  it('has no finger inside the grip or guard, and the rest closed round it', () => {
    for (const finger of FINGERS) {
      for (const pull of [0, 1]) {
        expect(gapTo(finger, pull, BODY), finger).toBeGreaterThan(-1.2 * MILLIMETRE);
      }
      if (finger !== 'index') expect(gapTo(finger, 0, BODY)).toBeLessThan(2 * MILLIMETRE);
    }
  });
});

describe('the pull of the trigger', () => {
  const DT = 1 / 72;
  const settle = (hand: Partial<HandInput>, from = AT_REST, seconds = 0.5) => {
    let pull = from;
    for (let t = 0; t < seconds; t += DT) {
      pull = stepTriggerPull(pull, { ...RESTING_INPUT.hands.right, ...hand }, DT);
      expect(pull.value).toBeGreaterThanOrEqual(0);
      expect(pull.value).toBeLessThanOrEqual(1);
    }
    return pull;
  };

  it('follows a real finger, and is otherwise all or nothing', () => {
    expect(settle({ pull: 0.4 }).value).toBeCloseTo(0.4, 2);
    expect(settle({ trigger: true }).value).toBeCloseTo(1, 2);
  });

  it('is quick to press, and slower to let go', () => {
    const pressed = settle({ trigger: true }, AT_REST, 0.06);
    expect(pressed.value).toBeGreaterThan(0.85);
    expect(settle({}, { value: 1, speed: 0 }, 0.06).value).toBeGreaterThan(0.25);
    expect(settle({}, pressed).value).toBeCloseTo(0, 2);
  });
});

it('leaves the headset plenty to spare for everything else', () => {
  const triangles = (geometry: BufferGeometry): number => (geometry.getIndex()?.count ?? 0) / 3;
  const gun = triangles(createGunBody()) + triangles(createTrigger());
  expect(2 * triangles(createHandGeometry()) + gun).toBeLessThan(25_000);
});
