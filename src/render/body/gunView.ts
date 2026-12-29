import { type Color, Group, IcosahedronGeometry, Mesh } from 'three';
import type { Hopper } from '../../core/show/hopper.ts';
import { InkMaterial } from '../inkMaterial.ts';
import { bodyModels } from './bodyModels.ts';
import { HOPPER_AT, HOPPER_RADIUS, placeTrigger, WET_TIP } from './gunGeometry.ts';
import { HopperMaterial } from './hopperMaterial.ts';

/** Enough bigger than the glass that its flat faces never cut into it. */
const ROOM_FOR_GLASS = 1.03;

/** The paint gun, in three calls: its body, its trigger and its glass. */
export class GunView {
  readonly group = new Group();
  readonly #body = new InkMaterial({ dipLength: WET_TIP });
  readonly #trigger = new Mesh(bodyModels.trigger, this.#body);
  readonly #glass = new HopperMaterial(HOPPER_RADIUS);

  constructor() {
    this.#body.dipped = 1;
    const bulb = new IcosahedronGeometry(HOPPER_RADIUS * ROOM_FOR_GLASS, 4);
    const hopper = new Mesh(bulb, this.#glass);
    hopper.position.copy(HOPPER_AT);
    this.group.add(new Mesh(bodyModels.gunBody, this.#body), this.#trigger, hopper);
  }

  fill(paint: Color, { level, leanX, leanZ }: Hopper): void {
    this.#body.paint.copy(paint);
    this.#glass.fill(paint, level, leanX.value, leanZ.value);
  }

  /** How far the trigger is pulled, from 0 to 1. */
  set pull(amount: number) {
    placeTrigger(this.#trigger, amount);
  }

  set danger(amount: number) {
    this.#body.danger = amount;
  }

  set isInFront(on: boolean) {
    this.#body.isInFront = on;
    this.#glass.isInFront = on;
  }
}
