import { type Bone, Color, Group, Skeleton, SkinnedMesh } from 'three';
import type { HandName } from '../../core/player/bodyInput.ts';
import type { Fingers } from '../../core/show/fingers.ts';
import { sideOf } from '../../core/show/handPlacement.ts';
import { InkMaterial } from '../inkMaterial.ts';
import { bodyModels } from './bodyModels.ts';
import { createHandBones, type HandBones } from './handBones.ts';
import { poseHand } from './handPose.ts';

const CHARCOAL = new Color(0x2a2932);
/** Metres of finger that dipping counts along: about as long as they are. */
const DIP_LENGTH = 0.085;

/** A glove whose fingers bend. Drawn in one call. */
export class HandView {
  readonly group = new Group();
  readonly material = new InkMaterial({ color: CHARCOAL, dipLength: DIP_LENGTH });
  readonly #bones: HandBones = createHandBones();

  constructor(name: HandName) {
    const mesh = new SkinnedMesh(bodyModels.hand, this.material);
    const [palm] = this.#bones.all;
    mesh.add(palm as Bone);
    mesh.bind(new Skeleton([...this.#bones.all]));
    mesh.frustumCulled = false;
    // The geometry is a right hand; a left hand is its reflection.
    mesh.scale.x = sideOf(name);
    this.group.add(mesh);
  }

  /** `pull` is how far the trigger is pulled, from 0 to 1, if this hand has the gun. */
  flex(fingers: Fingers, pull: number): void {
    poseHand(this.#bones, fingers, pull);
  }
}
