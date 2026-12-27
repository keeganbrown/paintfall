import { type Bone, Color, Group, Skeleton, SkinnedMesh } from 'three';
import type { HandName } from '../core/player/bodyInput.ts';
import type { Fingers } from '../core/show/fingers.ts';
import { sideOf } from '../core/show/handPlacement.ts';
import {
  AIM_ORDER,
  createHandBones,
  createHandGeometry,
  FINGER_SHAPES,
  type HandBones,
} from './handGeometry.ts';
import { InkMaterial } from './inkMaterial.ts';

const CHARCOAL = new Color(0x2c2b34);
const CLOTH_GLOSS = 0.12;

/** Radians each joint of a finger bends when it is fully curled, from the palm out. */
const CURL = [1.5, 1.8, 1.15] as const;
/** Radians between neighbouring fingers when they are fully spread. */
const SPREAD = 0.13;
const SPREAD_STEPS = { index: 1.5, middle: 0.45, ring: -0.6, little: -1.7 } as const;

const geometry = createHandGeometry();

/** A glove whose fingers bend. Drawn in one call. */
export class HandView {
  readonly group = new Group();
  readonly material = new InkMaterial({ color: CHARCOAL, gloss: CLOTH_GLOSS });
  readonly #bones: HandBones = createHandBones();

  constructor(name: HandName) {
    const mesh = new SkinnedMesh(geometry, this.material);
    const [palm] = this.#bones.all;
    mesh.add(palm as Bone);
    mesh.bind(new Skeleton([...this.#bones.all]));
    mesh.frustumCulled = false;
    // The geometry is a right hand; a left hand is its reflection.
    mesh.scale.x = sideOf(name);
    this.group.add(mesh);
  }

  flex(fingers: Fingers): void {
    for (const finger of ['index', 'middle', 'ring', 'little'] as const) {
      const [knuckle, ...rest] = this.#bones.fingers[finger];
      knuckle?.rotation.set(
        -CURL[0] * fingers[finger],
        FINGER_SHAPES[finger].yaw + SPREAD * SPREAD_STEPS[finger] * fingers.spread,
        0,
        AIM_ORDER,
      );
      rest.forEach((bone, i) => {
        bone.rotation.x = -(CURL[i + 1] as number) * fingers[finger];
      });
    }
    this.#flexThumb(fingers.thumb);
  }

  /** The thumb folds across the palm rather than into it. */
  #flexThumb(curl: number): void {
    const [root, ...rest] = this.#bones.fingers.thumb;
    const { yaw, droop, roll } = FINGER_SHAPES.thumb;
    root?.rotation.set(-(droop + 0.5 * curl), yaw - 1.05 * curl, roll, AIM_ORDER);
    rest.forEach((bone, i) => {
      bone.rotation.x = -(i === 0 ? 0.75 : 1.1) * curl;
    });
  }
}
