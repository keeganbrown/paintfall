import { Bone, type BufferGeometry, Color, Matrix4, Skeleton, SkinnedMesh } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  facing,
  normalize,
  type Quat,
  rotate,
  smoothstep,
  sub,
  UP,
  type Vec3,
} from '../core/math.ts';
import { HAND_NAMES, type HandName } from '../core/player/bodyInput.ts';
import type { HandPlacement } from '../core/show/handPlacement.ts';
import { InkMaterial } from './inkMaterial.ts';
import { type Ring, tube } from './tube.ts';

const SLEEVE = new Color(0x1d1c23);
const CLOTH_GLOSS = 0.05;

/** How far behind the middle of the fist it begins, which is over the glove's cuff. Metres. */
const HEM_AT = 0.092;
/** The height of the wrist above the middle of the fist. */
const WRIST_Y = 0.028;
/** As long as it is modelled. It stretches to fit. */
const LENGTH = 0.4;
/** It keeps square to the glove for this far, so that the cuff inside can never come through. */
const STRAIGHT_FOR = 0.045;
const BENT_BY = 0.26;
const SIDES = 28;

/** Each arm has two bones: its wrist, and then its elbow. */
const wristBone = (hand: HandName): number => 2 * HAND_NAMES.indexOf(hand);

/** From the elbow to a rolled hem, and a little way back up inside. */
function createSleeve(hand: HandName): BufferGeometry {
  const slice = (from: number, width: number, height: number): Ring => ({
    z: HEM_AT + from,
    y: WRIST_Y,
    width,
    height,
    bone: wristBone(hand),
    nextBone: wristBone(hand) + 1,
    share: smoothstep(STRAIGHT_FOR, BENT_BY, from),
  });
  const steps = 26;
  const outside = Array.from({ length: steps + 1 }, (_, i) => {
    const from = LENGTH + (0.006 - LENGTH) * (i / steps);
    const flare = 0.007 * (from / LENGTH);
    return slice(from, 0.0325 + flare, 0.0275 + flare * 1.4);
  });
  const hem = [
    slice(0.002, 0.0329, 0.0279),
    slice(-0.0015, 0.0322, 0.0272),
    slice(-0.0025, 0.0308, 0.0258),
    slice(0.001, 0.0298, 0.0248),
    slice(0.03, 0.0296, 0.0246),
  ];
  return tube([slice(LENGTH, 0, 0), ...outside, ...hem], SIDES);
}

/**
 * The arms of a flat-screen player, bending from each glove round to an elbow out of sight. Both are
 * drawn in one call.
 */
export class SleevesView {
  readonly mesh: SkinnedMesh;
  readonly #material = new InkMaterial({ color: SLEEVE, gloss: CLOTH_GLOSS });
  readonly #bones = HAND_NAMES.flatMap(() => [new Bone(), new Bone()]);

  constructor() {
    this.#material.isInFront = true;
    this.mesh = new SkinnedMesh(mergeGeometries(HAND_NAMES.map(createSleeve)), this.#material);
    this.mesh.frustumCulled = false;
    this.mesh.add(...this.#bones);
    const atElbow = new Matrix4().makeTranslation(0, WRIST_Y, HEM_AT + LENGTH).invert();
    const rest = HAND_NAMES.flatMap(() => [new Matrix4(), atElbow]);
    // Without a matrix, bind() would measure the bones where they are now, and ignore these.
    this.mesh.bind(new Skeleton(this.#bones, rest), new Matrix4());
  }

  set danger(amount: number) {
    this.#material.danger = amount;
  }

  reach(name: HandName, { position, glove }: HandPlacement, elbow: Vec3): void {
    const [wrist, elbowBone] = this.#bones.slice(wristBone(name));
    put(wrist, position, glove);
    // Rolled the same way as the glove, so that the cloth between does not wring.
    const forearm = normalize(sub(position, elbow));
    put(elbowBone, elbow, facing(forearm, rotate(glove, UP)));
  }
}

function put(bone: Bone | undefined, p: Vec3, q: Quat): void {
  bone?.position.set(p.x, p.y, p.z);
  bone?.quaternion.set(q.x, q.y, q.z, q.w);
}
