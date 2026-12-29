import { Color, Group, type Vector3 } from 'three';
import type { GameEvent } from '../../core/game.ts';
import {
  add,
  clamp,
  conjugate,
  cross,
  FORWARD,
  fromYawPitch,
  length,
  lerp,
  multiply,
  pitchBy,
  type Quat,
  rotate,
  rotateY,
  scale,
  sub,
  UP,
  type Vec3,
  vec3,
  yawOf,
  ZERO,
} from '../../core/math.ts';
import { type BodyInput, HAND_NAMES, type HandName } from '../../core/player/bodyInput.ts';
import type { Gait } from '../../core/player/gait.ts';
import { type Player, toWorld } from '../../core/player/player.ts';
import { GLIDE_SPEED } from '../../core/player/tuning.ts';
import {
  type Fingers,
  fingersFor,
  flexFingers,
  type HandSituation,
  RELAXED,
  stepDip,
  withLife,
} from '../../core/show/fingers.ts';
import {
  applyHandover,
  beginHandover,
  elbowFor,
  type FlatPose,
  fallingShare,
  type Handover,
  type HandPlacement,
  type Hold,
  liftOff,
  NO_HANDOVER,
  placeInVr,
  placeOnFlat,
  sideOf,
  uprightness,
} from '../../core/show/handPlacement.ts';
import { drawShot, FULL_HOPPER, type Hopper, stepHopper } from '../../core/show/hopper.ts';
import { NO_RECOIL, type Recoil, recoilFrom, stepRecoil } from '../../core/show/recoil.ts';
import { landHard, STILL, type Sway, stepSway } from '../../core/show/sway.ts';
import { stepTriggerPull, type TriggerPull } from '../../core/show/triggerPull.ts';
import { AT_REST, ease, type Spring, type Springiness, stepSpring } from '../../core/spring.ts';
import type { Surface } from '../../core/terrain/surface.ts';
import { paintColor } from '../palette.ts';
import { bodyModelsReady } from './bodyModels.ts';
import { MUZZLE } from './gunGeometry.ts';
import { GunView } from './gunView.ts';
import { HandView } from './handView.ts';
import { SleevesView } from './sleevesView.ts';
import { WingsView } from './wingsView.ts';

/** What the player's own body is drawn from. */
export type BodyScene = Readonly<{
  input: BodyInput;
  player: Player;
  surface: Surface;
  gait: Gait;
  gunHand: HandName;
  hue: number;
  /** Rises from 0 to 1 as something comes down on the player. */
  danger: number;
  isInVr: boolean;
  /** Whether nothing moves the hands just now, so that they should not be seen. */
  isAway: boolean;
  /** Half the width of a flat view, one metre away. */
  halfWidth: number;
  /** How far the eyes are lifted by walking. */
  rise: number;
  time: number;
}>;

/** Where paint comes out of the gun, and which way, in the world. */
export type Muzzle = Readonly<{ position: Vec3; aim: Quat }>;

/** Per second: how quickly the gun appears in a hand, or is put away to climb. */
const DRAW_RATE = 18;
/** Per second: how quickly hands return once there is something to move them again. */
const RETURN_RATE = 14;
/** Per second: how quickly a hand is lifted off what it has sunk into. */
const LIFT_RATE = 22;
const RECOIL_BACK = 0.02;
const RECOIL_PITCH = 0.13;
/** Less in a headset, where the player knows exactly where their hand is. */
const VR_RECOIL_SHARE = 0.5;

const UNFOLD: Springiness = { rate: 9.5, damping: 0.72 };
/**
 * How wings are cut: the front corner beside the body, from the eyes, and the tip, from the hand. x is
 * outward. A flat screen sees little to its sides, so there they are swept forward to be in view.
 */
type WingShape = Readonly<{ root: Vec3; tip: Vec3; bow: number; rootChord: number }>;
const WINGS_IN_VR: WingShape = {
  root: vec3(0.14, -0.36, -0.14),
  tip: vec3(0.32, 0.03, 0.2),
  bow: 0.16,
  rootChord: 0.75,
};
const WINGS_ON_FLAT: WingShape = {
  root: vec3(0.13, -0.42, -0.42),
  tip: vec3(0.4, 0.03, 0.22),
  bow: 0.02,
  rootChord: 0.8,
};
/** From the middle of the fist to the wing it holds. */
const WING_FROM_HAND = vec3(0, -0.03, -0.03);

/** Where sleeves disappear to, from the eyes, on a flat screen. x is outward. */
const ELBOW = vec3(0.31, -0.42, 0.16);
const ELBOW_IN_GLIDE = vec3(0.3, -0.29, 0.12);
/** In a view that is taller than it is wide, arms come in from the sides, clear of the buttons. */
const UPRIGHT_ELBOW = vec3(0.55, -0.3, -0.25);
/** Per second: how quickly it moves from one to the other. */
const ELBOW_RATE = 10;

type HandState = {
  pose: string;
  shown: HandPlacement;
  handover: Handover;
  fingers: Fingers;
  dip: number;
  elbow: Vec3;
  /** Where a headset player's hand is drawn, from where it is. */
  lift: Vec3;
};

/** The player's own hands, gun and wings. Lives inside the rig, in tracking space. */
export class BodyView {
  readonly group = new Group();
  readonly #hands: Record<HandName, HandView> = {
    left: new HandView('left'),
    right: new HandView('right'),
  };
  readonly #sleeves = new SleevesView();
  readonly #gun = new GunView();
  readonly #wings = new WingsView();
  readonly #paint = new Color();
  readonly #states: Record<HandName, HandState> = { left: atEase('left'), right: atEase('right') };
  #sway: Sway = STILL;
  #recoil: Recoil = NO_RECOIL;
  #hopper: Hopper = FULL_HOPPER;
  #pull: TriggerPull = AT_REST;
  #open: Spring = AT_REST;
  /** From 0 (put away) to 1 (in hand). */
  #drawn = 1;
  /** How much of the hands, and what they hold, is there: from 0 to 1. */
  #presence = 0;
  #isModelled = false;
  /** Whether any time has passed. Before that, nobody has seen the hands be missing. */
  #hasBegun = false;
  #gunHand: HandName = 'right';
  #muzzle: Muzzle = { position: ZERO, aim: fromYawPitch(0, 0) };
  #muzzleVelocity = ZERO;

  constructor() {
    void bodyModelsReady.then(() => {
      this.#isModelled = true;
    });
    this.group.add(
      this.#hands.left.group,
      this.#hands.right.group,
      this.#sleeves.mesh,
      this.#gun.group,
      this.#wings.mesh,
    );
  }

  get muzzle(): Muzzle {
    return this.#muzzle;
  }

  react(event: GameEvent): void {
    if (event.type === 'fired') {
      this.#recoil = recoilFrom(this.#recoil);
      this.#hopper = drawShot(this.#hopper);
    } else if (event.type === 'landed') {
      this.#sway = landHard(this.#sway, event.speed);
    }
  }

  update(scene: BodyScene, dt: number): void {
    this.#stepMotion(scene, dt);
    paintColor(scene.hue, this.#paint);
    this.#presence = this.#nextPresence(scene, dt);
    for (const name of HAND_NAMES) this.#updateHand(name, scene, dt);
    this.#updateGun(scene, dt);
    this.#updateWings(scene);
    this.#gun.isInFront = !scene.isInVr;
    this.#gun.danger = scene.danger;
    this.#sleeves.mesh.visible = !scene.isInVr && this.#isModelled;
    this.#sleeves.danger = scene.danger;
  }

  /** Hands go at once, and grow back. They may also be a moment late the first time. */
  #nextPresence({ isAway }: BodyScene, dt: number): number {
    this.#hasBegun ||= dt > 0;
    if (isAway || !this.#isModelled) return 0;
    return this.#hasBegun ? ease(this.#presence, 1, RETURN_RATE, dt) : 1;
  }

  #stepMotion(scene: BodyScene, dt: number): void {
    const { input, player, gait, gunHand } = scene;
    const { yaw: rigYaw, velocity, mode } = player;
    const forward = rotate(input.head.orientation, FORWARD);
    const look = {
      yaw: rigYaw + yawOf(input.head.orientation),
      pitch: Math.asin(clamp(forward.y, -1, 1)),
    };
    const { x: rightward } = rotateY(velocity, -look.yaw);
    this.#sway = stepSway(this.#sway, { look, rightward, upward: velocity.y, mode, gait }, dt);
    this.#recoil = stepRecoil(this.#recoil, dt);
    this.#pull = stepTriggerPull(this.#pull, input.hands[gunHand], dt);
    this.#open = stepSpring(this.#open, mode === 'gliding' ? 1 : 0, UNFOLD, dt);
    if (gunHand !== this.#gunHand) this.#drawn = 0;
    this.#gunHand = gunHand;
    this.#drawn = ease(this.#drawn, isGunOut(scene) ? 1 : 0, DRAW_RATE, dt);
  }

  #updateHand(name: HandName, scene: BodyScene, dt: number): void {
    const { input, player, surface, gunHand, isInVr, danger } = scene;
    const state = this.#states[name];
    const at = toWorld(player, input.hands[name].position);
    const hasGun = name === gunHand && isGunOut(scene);
    const situation: HandSituation = {
      isGripping: player.gripping[name],
      isSqueezing: input.hands[name].grip,
      hasGun,
      isGliding: player.mode === 'gliding',
      falling: isInVr ? 0 : fallingShare(this.#sway),
      surfaceDistance: surface.distance(at),
      holdsController: isInVr,
    };
    const wanted = withLife(fingersFor(situation), situation, scene.time);
    state.fingers = flexFingers(state.fingers, wanted, dt);
    state.dip = stepDip(state.dip, situation, dt);
    const hold: Hold = {
      normal: rotateY(surface.normal(at), -player.yaw),
      heading: rotateY(FORWARD, yawOf(input.head.orientation)),
    };
    if (isInVr) {
      const lift = liftOff(situation.surfaceDistance, hold.normal);
      state.lift = lerp(state.lift, lift, 1 - ease(1, 0, LIFT_RATE, dt));
      const placed = placeInVr(input.hands[name], name);
      state.shown = { ...placed, position: add(placed.position, state.lift) };
    } else {
      state.shown = this.#carry(name, hasGun, scene, hold, dt);
    }

    const placement = hasGun ? this.#kicked(state.shown, isInVr) : state.shown;
    const { group, material } = this.#hands[name];
    put(group, placement.position, placement.glove);
    this.#show(group, 1);
    this.#hands[name].flex(state.fingers, hasGun ? this.#pull.value : 0);
    material.paint.copy(this.#paint);
    material.dipped = state.dip;
    material.danger = danger;
    material.isInFront = !isInVr;
    if (!isInVr) this.#updateSleeve(name, scene, placement, dt);
  }

  /** On a flat screen, moves a hand between the poses it is given, rather than jumping. */
  #carry(name: HandName, hasGun: boolean, scene: BodyScene, hold: Hold, dt: number): HandPlacement {
    const { input, player, halfWidth } = scene;
    const state = this.#states[name];
    const flatPose = flatPoseOf(player, name, hasGun);
    const target = placeOnFlat(name, flatPose, hasGun, hold, {
      input,
      sway: this.#sway,
      halfWidth,
    });
    const pose = `${flatPose} ${hasGun}`;
    if (pose !== state.pose) {
      state.handover = beginHandover(state.shown, target);
      state.pose = pose;
    }
    state.handover = { ...state.handover, age: state.handover.age + dt };
    return applyHandover(target, state.handover);
  }

  /** The gun jumps back in the hand. This is only how it looks: paint has already left it. */
  #kicked(placement: HandPlacement, isInVr: boolean): HandPlacement {
    const amount = this.#recoil.value * (isInVr ? VR_RECOIL_SHARE : 1);
    const { position, aim, glove } = placement;
    const kicked = multiply(aim, pitchBy(RECOIL_PITCH * amount));
    return {
      position: add(position, rotate(aim, vec3(0, 0, RECOIL_BACK * amount))),
      aim: kicked,
      glove: multiply(kicked, multiply(conjugate(aim), glove)),
    };
  }

  #updateSleeve(name: HandName, scene: BodyScene, hand: HandPlacement, dt: number): void {
    const state = this.#states[name];
    const { position: eye, orientation: look } = scene.input.head;
    const { mode } = scene.player;
    const wide = mode === 'gliding' ? ELBOW_IN_GLIDE : ELBOW;
    const elbowAt = lerp(wide, UPRIGHT_ELBOW, uprightness(scene.halfWidth));
    const wanted = outward(elbowAt, name);
    state.elbow = lerp(state.elbow, wanted, 1 - ease(1, 0, ELBOW_RATE, dt));
    const elbow = add(eye, rotate(look, state.elbow));
    this.#sleeves.reach(name, hand, elbowFor(hand, elbow));
  }

  #updateGun({ player, isInVr, rise }: BodyScene, dt: number): void {
    const { shown } = this.#states[this.#gunHand];
    const { position, aim } = this.#kicked(shown, isInVr);
    const { group } = this.#gun;
    put(group, position, aim);
    this.#show(group, this.#drawn);

    const tip = toWorld(player, add(position, rotate(aim, MUZZLE)));
    const muzzle = add(tip, vec3(0, rise, 0));
    if (dt > 0) {
      const velocity = scale(sub(muzzle, this.#muzzle.position), 1 / dt);
      this.#hopper = stepHopper(this.#hopper, sub(velocity, this.#muzzleVelocity), dt);
      this.#muzzleVelocity = velocity;
    }
    this.#muzzle = { position: muzzle, aim: multiply(fromYawPitch(player.yaw, 0), aim) };
    this.#gun.fill(this.#paint, this.#hopper);
    this.#gun.pull = this.#pull.value;
  }

  /** Shows as much of something as there is of the hands. `size` is its own share of full size. */
  #show(group: Group, size: number): void {
    const shown = size * this.#presence;
    group.visible = shown > 0.02;
    group.scale.setScalar(shown);
  }

  #updateWings({ input, player, time, isInVr, halfWidth }: BodyScene): void {
    const { position: eye, orientation } = input.head;
    const { left, right } = this.#states;
    const facing = isInVr ? squareTo(left.shown.position, right.shown.position) : orientation;
    const { root, tip, bow, rootChord } = isInVr ? WINGS_IN_VR : WINGS_ON_FLAT;
    const nearRoot = isInVr ? root : { ...root, x: root.x * Math.min(1, halfWidth) };
    for (const name of HAND_NAMES) {
      const corners = this.#wings.cornersOf(name);
      const hand = add(this.#states[name].shown.position, rotate(facing, WING_FROM_HAND));
      setVector(corners.root, add(eye, rotate(facing, outward(nearRoot, name))));
      setVector(corners.hand, hand);
      setVector(corners.tip, add(hand, rotate(facing, outward(tip, name))));
    }
    this.#wings.cut({ ahead: rotate(facing, FORWARD), bow, rootChord });
    this.#wings.update(
      this.#open.value * this.#presence,
      length(player.velocity) / GLIDE_SPEED,
      time,
    );
  }
}

const atEase = (name: HandName): HandState => ({
  pose: '',
  shown: { position: ZERO, aim: fromYawPitch(0, 0), glove: fromYawPitch(0, 0) },
  handover: NO_HANDOVER,
  fingers: RELAXED,
  dip: 0,
  elbow: outward(ELBOW, name),
  lift: ZERO,
});

const outward = ({ x, y, z }: Vec3, hand: HandName): Vec3 => vec3(sideOf(hand) * x, y, z);

/** It is put away if that hand is needed to hold on with, or soon will be. */
function isGunOut({ input, player, gunHand, isInVr }: BodyScene): boolean {
  if (player.gripping[gunHand]) return false;
  return isInVr || player.mode !== 'climbing' || input.hands[gunHand].trigger;
}

/** Arms say which way a body faces better than its head does. */
function squareTo(left: Vec3, right: Vec3): Quat {
  const ahead = cross(UP, sub(right, left));
  return fromYawPitch(Math.atan2(-ahead.x, -ahead.z), 0);
}

function flatPoseOf({ gripping, mode }: Player, hand: HandName, hasGun: boolean): FlatPose {
  if (gripping[hand]) return 'holding';
  if (mode === 'climbing') return hasGun ? 'resting' : 'ready';
  return mode === 'gliding' ? 'gliding' : 'resting';
}

function put(object: Group, p: Vec3, q: Quat): void {
  object.position.set(p.x, p.y, p.z);
  object.quaternion.set(q.x, q.y, q.z, q.w);
}

const setVector = (vector: Vector3, { x, y, z }: Vec3): void => {
  vector.set(x, y, z);
};
