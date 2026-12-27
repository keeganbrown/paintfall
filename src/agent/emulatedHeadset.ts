import { metaQuest3, XRDevice } from 'iwer';
import { type Quat, rotate, sub, type Vec3, vec3 } from '../core/math.ts';
import { type BodyInput, HAND_NAMES, type HandName } from '../core/player/bodyInput.ts';

const FACE_BUTTON: Record<HandName, string> = { left: 'x-button', right: 'a-button' };

/**
 * A software Quest 3. It replaces `navigator.xr`, so the game runs its real WebXR code and cannot
 * tell the difference. Must be installed before the renderer is created.
 */
export class EmulatedHeadset {
  readonly #device: XRDevice;

  constructor() {
    this.#device = new XRDevice(metaQuest3, { stereoEnabled: true });
    this.#device.installRuntime({ forceInstall: true });
  }

  /** Poses the headset and controllers, and sets every button and stick, to match `input`. */
  apply(input: BodyInput): void {
    const { head, hands, move, turn, jump, run } = input;
    setPose(this.#device, head.position, head.orientation);
    for (const name of HAND_NAMES) {
      const controller = this.#device.controllers[name];
      if (!controller) continue;
      const { position, aim, grip, trigger } = hands[name];
      // The device is posed by its pointing ray; the grip, which the game uses, is offset from it.
      setPose(controller, sub(position, rotate(aim, gripOffset(name))), aim);
      controller.updateButtonValue('trigger', trigger ? 1 : 0);
      controller.updateButtonValue('squeeze', grip ? 1 : 0);
      controller.updateButtonValue(FACE_BUTTON[name], jump && name === 'right' ? 1 : 0);
    }
    this.#device.controllers.left?.updateButtonValue('thumbstick', run ? 1 : 0);
    this.#device.controllers.left?.updateAxes('thumbstick', move.x, -move.y);
    this.#device.controllers.right?.updateAxes('thumbstick', turn, 0);
  }
}

type Posable = Readonly<{
  position: { set(x: number, y: number, z: number): unknown };
  quaternion: { set(x: number, y: number, z: number, w: number): unknown };
}>;

function setPose(target: Posable, p: Vec3, q: Quat): void {
  target.position.set(p.x, p.y, p.z);
  target.quaternion.set(q.x, q.y, q.z, q.w);
}

function gripOffset(hand: HandName): Vec3 {
  const matrix = metaQuest3.controllerConfig?.layout[hand]?.gripOffsetMatrix;
  return matrix ? vec3(matrix[12] ?? 0, matrix[13] ?? 0, matrix[14] ?? 0) : vec3(0, 0, 0);
}
