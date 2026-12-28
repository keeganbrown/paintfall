import type { Quat, Vec3 } from '../core/math.ts';
import {
  type BodyInput,
  type HandInput,
  type HandName,
  RESTING_INPUT,
} from '../core/player/bodyInput.ts';

/** Button and axis positions in the WebXR "xr-standard" gamepad mapping. */
const TRIGGER = 0;
const SQUEEZE = 1;
const STICK_CLICK = 3;
const PRIMARY_FACE_BUTTON = 4;
const STICK_X = 2;
const STICK_Y = 3;

const PRESS_THRESHOLD = 0.5;
const STICK_DEADZONE = 0.15;

const toVec3 = ({ x, y, z }: DOMPointReadOnly): Vec3 => ({ x, y, z });
const toQuat = ({ x, y, z, w }: DOMPointReadOnly): Quat => ({ x, y, z, w });

const axis = (source: XRInputSource | undefined, index: number): number => {
  const value = source?.gamepad?.axes[index] ?? 0;
  return Math.abs(value) < STICK_DEADZONE ? 0 : value;
};

const pressure = (source: XRInputSource | undefined, index: number): number =>
  source?.gamepad?.buttons[index]?.value ?? 0;

const isPressed = (source: XRInputSource | undefined, index: number): boolean =>
  pressure(source, index) > PRESS_THRESHOLD;

/**
 * Whether there is anything to play with. Bare hands do not count: they have no sticks or grips. They
 * are only given as `hand` to pages that ask to track them, and otherwise go by the name of what they do,
 * such as "generic-hand-select".
 */
export const hasControllers = ({ inputSources }: Pick<XRSession, 'inputSources'>): boolean =>
  [...inputSources].some(
    ({ gamepad, hand, profiles }) =>
      gamepad && !hand && !profiles.some((name) => /\bhand\b/.test(name)),
  );

/** Clicking the stick starts a run, which lasts until the stick is let go of. */
export const keepsRunning = (
  wasRunning: boolean,
  isStickClicked: boolean,
  move: BodyInput['move'],
): boolean => (wasRunning || isStickClicked) && (move.x !== 0 || move.y !== 0);

/** Reads a WebXR frame into game input. Anything that loses tracking stays where it was. */
export class VrInput {
  #last: BodyInput = RESTING_INPUT;

  read(frame: XRFrame, space: XRReferenceSpace): BodyInput {
    const sources: Partial<Record<HandName, XRInputSource>> = {};
    for (const source of frame.session.inputSources) {
      if (source.handedness !== 'none') sources[source.handedness] = source;
    }
    const viewer = frame.getViewerPose(space)?.transform;
    const { left, right } = sources;
    const move = { x: axis(left, STICK_X), y: -axis(left, STICK_Y) };
    this.#last = {
      head: viewer
        ? { position: toVec3(viewer.position), orientation: toQuat(viewer.orientation) }
        : this.#last.head,
      hands: {
        left: readHand(frame, space, left, this.#last.hands.left),
        right: readHand(frame, space, right, this.#last.hands.right),
      },
      move,
      turn: axis(right, STICK_X),
      jump: isPressed(left, PRIMARY_FACE_BUTTON) || isPressed(right, PRIMARY_FACE_BUTTON),
      run: keepsRunning(this.#last.run, isPressed(left, STICK_CLICK), move),
    };
    return this.#last;
  }
}

function readHand(
  frame: XRFrame,
  space: XRReferenceSpace,
  source: XRInputSource | undefined,
  last: HandInput,
): HandInput {
  if (!source) return { ...last, grip: false, trigger: false, pull: 0 };
  const grip = source.gripSpace && frame.getPose(source.gripSpace, space)?.transform;
  const ray = frame.getPose(source.targetRaySpace, space)?.transform;
  return {
    position: grip ? toVec3(grip.position) : last.position,
    aim: ray ? toQuat(ray.orientation) : last.aim,
    grip: isPressed(source, SQUEEZE),
    trigger: isPressed(source, TRIGGER),
    pull: pressure(source, TRIGGER),
  };
}
