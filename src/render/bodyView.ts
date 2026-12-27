import {
  BoxGeometry,
  BufferGeometry,
  CapsuleGeometry,
  Color,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  SphereGeometry,
} from 'three';
import { type BodyInput, HAND_NAMES, type HandName } from '../core/player/bodyInput.ts';
import type { Player } from '../core/player/player.ts';
import { INK, paintColor } from './palette.ts';

const GLOVE = new MeshLambertMaterial({ color: 0x4a4858 });
const GLOVE_GRIPPING = new MeshLambertMaterial({ color: 0xe0563b });
/** Lit up when the player is standing in the shadow of something about to land on them. */
const DANGER = new Color(0xd01808);
/** The wings attach to the player roughly at the hips. */
const HIP_DROP = 0.75;

/** The player's own hands, gun and wings. Lives inside the rig, in tracking space. */
export class BodyView {
  readonly group = new Group();
  readonly #hands: Record<HandName, Group> = { left: createHand(), right: createHand() };
  readonly #gun = createGun();
  readonly #wings = createWings();

  constructor() {
    this.group.add(this.#hands.left, this.#hands.right, this.#wings);
  }

  /** `danger` rises from 0 to 1 as something comes down on the player. */
  update(input: BodyInput, player: Player, gunHand: HandName, hue: number, danger: number): void {
    for (const material of [GLOVE, GLOVE_GRIPPING, this.#gun.body]) {
      material.emissive.copy(DANGER).multiplyScalar(danger);
    }
    for (const name of HAND_NAMES) {
      const { position, aim } = input.hands[name];
      const hand = this.#hands[name];
      hand.position.set(position.x, position.y, position.z);
      hand.quaternion.set(aim.x, aim.y, aim.z, aim.w);
      const glove = hand.children[0] as Mesh;
      glove.material = player.gripping[name] ? GLOVE_GRIPPING : GLOVE;
    }
    this.#hands[gunHand].add(this.#gun.group);
    paintColor(hue, this.#gun.tank.color);

    this.#wings.visible = player.mode === 'gliding';
    if (this.#wings.visible) this.#stretchWings(input);
  }

  #stretchWings({ head, hands }: BodyInput): void {
    const { left, right } = hands;
    const hip = [head.position.x, head.position.y - HIP_DROP, head.position.z] as const;
    const neck = [head.position.x, head.position.y - 0.25, head.position.z] as const;
    const l = [left.position.x, left.position.y, left.position.z] as const;
    const r = [right.position.x, right.position.y, right.position.z] as const;
    const corners = [...l, ...neck, ...hip, ...r, ...hip, ...neck];
    this.#wings.geometry.setAttribute('position', new Float32BufferAttribute(corners, 3));
  }
}

function createHand(): Group {
  const glove = new Mesh(new CapsuleGeometry(0.038, 0.07, 6, 14).rotateX(Math.PI / 2), GLOVE);
  const hand = new Group();
  hand.add(glove);
  return hand;
}

type Gun = Readonly<{ group: Group; body: MeshLambertMaterial; tank: MeshLambertMaterial }>;

function createGun(): Gun {
  const body = new MeshLambertMaterial({ color: 0x2b2a33 });
  const tank = new MeshLambertMaterial();
  const barrel = new Mesh(new CylinderGeometry(0.018, 0.024, 0.24, 16).rotateX(Math.PI / 2), body);
  barrel.position.set(0, 0.05, -0.14);
  const receiver = new Mesh(new BoxGeometry(0.045, 0.06, 0.16), body);
  receiver.position.set(0, 0.045, -0.02);
  const hopper = new Mesh(new SphereGeometry(0.045, 20, 14), tank);
  hopper.position.set(0, 0.11, -0.02);
  const group = new Group();
  group.add(barrel, receiver, hopper);
  return { group, body, tank };
}

function createWings(): Mesh<BufferGeometry, MeshBasicMaterial> {
  const material = new MeshBasicMaterial({
    color: INK,
    transparent: true,
    opacity: 0.35,
    side: DoubleSide,
  });
  const wings = new Mesh(new BufferGeometry(), material);
  wings.frustumCulled = false;
  wings.visible = false;
  return wings;
}
