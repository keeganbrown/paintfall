import { Color, Group, Mesh, type Vector3 } from 'three';
import type { GameEvent } from '../core/game.ts';
import {
  add,
  clamp,
  conjugate,
  cross,
  FORWARD,
  facing,
  fromYawPitch,
  length,
  lerp,
  multiply,
  normalize,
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
} from '../core/math.ts';
import { type BodyInput, HAND_NAMES, type HandName } from '../core/player/bodyInput.ts';
import type { Gait } from '../core/player/gait.ts';
import { type Player, toWorld } from '../core/player/player.ts';
import { GLIDE_SPEED } from '../core/player/tuning.ts';
import {
  type Fingers,
  fingersFor,
  flexFingers,
  type HandSituation,
  RELAXED,
  stepDip,
} from '../core/show/fingers.ts';
import {
  applyHandover,
  beginHandover,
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
} from '../core/show/handPlacement.ts';
import { drawShot, FULL_HOPPER, type Hopper, stepHopper } from '../core/show/hopper.ts';
import { NO_RECOIL, type Recoil, recoilFrom, stepRecoil } from '../core/show/recoil.ts';
import { AT_REST, ease, type Spring, type Springiness, stepSpring } from '../core/show/spring.ts';
import { landHard, STILL, type Sway, stepSway } from '../core/show/sway.ts';
import type { Surface } from '../core/world/surface.ts';
import { GunView, MUZZLE } from './gunView.ts';
import { HandView } from './handView.ts';
import { InkMaterial } from './inkMaterial.ts';
import { paintColor } from './palette.ts';
import { ring, tube } from './tube.ts';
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
/** Per second: how quickly a hand is lifted off what it has sunk into. */
const LIFT_RATE = 22;
const RECOIL_BACK = 0.02;
const RECOIL_PITCH = 0.13;
/** Less in a headset, where the player knows exactly where their hand is. */
const VR_RECOIL_SHARE = 0.5;

const UNFOLD: Springiness = { rate: 9.5, damping: 0.72 };
/** Where wings are sewn on, from the eyes. x is outward. */
const SHOULDER = vec3(0.19, -0.22, 0.04);
const HIP = vec3(0.17, -0.78, 0);
/** Metres that the wings reach ahead of the arms, to be seen at the edge of a headset's view. */
const VR_BOW = 0.28;
/** On a flat screen, which sees little to the sides, wings hang further forward to be in view. */
const FLAT_HIP = vec3(0.02, -0.5, -0.5);
/** From the middle of the fist back to the cuff. */
const WRIST = vec3(0, 0.028, 0.1);

/** Where sleeves disappear to, from the eyes, on a flat screen. x is outward. */
const ELBOW = vec3(0.31, -0.46, 0.12);
const ELBOW_IN_GLIDE = vec3(0.3, -0.29, 0.12);
/** Per second: how quickly it moves from one to the other. */
const ELBOW_RATE = 10;

const SLEEVE = new Color(0x1d1c23);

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
  readonly #sleeveMaterial = new InkMaterial({ color: SLEEVE, gloss: 0.05 });
  readonly #sleeves: Record<HandName, Mesh> = {
    left: createSleeve(this.#sleeveMaterial),
    right: createSleeve(this.#sleeveMaterial),
  };
  readonly #gun = new GunView();
  readonly #wings = new WingsView();
  readonly #paint = new Color();
  readonly #states: Record<HandName, HandState> = { left: atEase('left'), right: atEase('right') };
  #sway: Sway = STILL;
  #recoil: Recoil = NO_RECOIL;
  #hopper: Hopper = FULL_HOPPER;
  #open: Spring = AT_REST;
  /** From 0 (put away) to 1 (in hand). */
  #drawn = 1;
  #gunHand: HandName = 'right';
  #muzzle: Muzzle = { position: ZERO, aim: fromYawPitch(0, 0) };
  #muzzleVelocity = ZERO;

  constructor() {
    this.group.add(
      this.#hands.left.group,
      this.#hands.right.group,
      this.#sleeves.left,
      this.#sleeves.right,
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
    for (const name of HAND_NAMES) this.#updateHand(name, scene, dt);
    this.#updateGun(scene, dt);
    this.#updateWings(scene);
    this.#gun.isInFront = !scene.isInVr;
    this.#gun.danger = scene.danger;
    this.#sleeveMaterial.isInFront = !scene.isInVr;
    this.#sleeveMaterial.danger = scene.danger;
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
      hasGun,
      isPullingTrigger: input.hands[name].trigger,
      isGliding: player.mode === 'gliding',
      falling: isInVr ? 0 : fallingShare(this.#sway),
      surfaceDistance: surface.distance(at),
      holdsController: isInVr,
    };
    state.fingers = flexFingers(state.fingers, fingersFor(situation), dt);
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
    this.#hands[name].flex(state.fingers);
    material.paint.copy(this.#paint);
    material.dipped = state.dip;
    material.danger = danger;
    material.isInFront = !isInVr;
    this.#updateSleeve(name, scene, placement, dt);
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
    const sleeve = this.#sleeves[name];
    sleeve.visible = !scene.isInVr;
    if (scene.isInVr) return;
    const state = this.#states[name];
    const { position: eye, orientation: look } = scene.input.head;
    const wanted = outward(scene.player.mode === 'gliding' ? ELBOW_IN_GLIDE : ELBOW, name);
    state.elbow = lerp(state.elbow, wanted, 1 - ease(1, 0, ELBOW_RATE, dt));
    const elbow = add(eye, rotate(look, state.elbow));
    const wrist = add(hand.position, rotate(hand.glove, WRIST));
    const forearm = sub(wrist, elbow);
    put(sleeve, wrist, facing(normalize(forearm), UP));
    sleeve.scale.z = length(forearm);
  }

  #updateGun({ player, isInVr, rise }: BodyScene, dt: number): void {
    const { shown } = this.#states[this.#gunHand];
    const { position, aim } = this.#kicked(shown, isInVr);
    const { group } = this.#gun;
    put(group, position, aim);
    group.visible = this.#drawn > 0.02;
    group.scale.setScalar(this.#drawn);

    const tip = toWorld(player, add(position, rotate(aim, MUZZLE)));
    const muzzle = add(tip, vec3(0, rise, 0));
    if (dt > 0) {
      const velocity = scale(sub(muzzle, this.#muzzle.position), 1 / dt);
      this.#hopper = stepHopper(this.#hopper, sub(velocity, this.#muzzleVelocity), dt);
      this.#muzzleVelocity = velocity;
    }
    this.#muzzle = { position: muzzle, aim: multiply(fromYawPitch(player.yaw, 0), aim) };
    this.#gun.fill(this.#paint, this.#hopper);
  }

  #updateWings({ input, player, time, isInVr }: BodyScene): void {
    const { position: eye, orientation } = input.head;
    const wrists = { left: this.#wristOf('left'), right: this.#wristOf('right') };
    const facing = isInVr ? squareTo(wrists.left, wrists.right) : orientation;
    for (const name of HAND_NAMES) {
      const { shoulder, wrist, hip } = this.#wings.cornersOf(name);
      const hang = (at: Vec3): Vec3 => add(eye, rotate(facing, at));
      setVector(shoulder, isInVr ? hang(outward(SHOULDER, name)) : hang(this.#states[name].elbow));
      setVector(hip, hang(outward(isInVr ? HIP : FLAT_HIP, name)));
      setVector(wrist, wrists[name]);
    }
    setVector(this.#wings.bow, rotate(facing, vec3(0, 0, isInVr ? -VR_BOW : 0)));
    this.#wings.update(this.#open.value, length(player.velocity) / GLIDE_SPEED, time);
  }

  #wristOf(name: HandName): Vec3 {
    const { position, glove } = this.#states[name].shown;
    return add(position, rotate(glove, WRIST));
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

function put(object: Group | Mesh, p: Vec3, q: Quat): void {
  object.position.set(p.x, p.y, p.z);
  object.quaternion.set(q.x, q.y, q.z, q.w);
}

const setVector = (vector: Vector3, { x, y, z }: Vec3): void => {
  vector.set(x, y, z);
};

/** One metre long, to be stretched from wrist to elbow. Loose enough to tuck a cuff into. */
const createSleeve = (material: InkMaterial): Mesh => {
  const geometry = tube(
    [
      ring(1, 0.046),
      ring(0.5, 0.037, 0.034),
      ring(0.03, 0.0325, 0.029),
      ring(0.008, 0.033, 0.0295),
      ring(0, 0.0322, 0.0287),
      ring(-0.004, 0.0305, 0.027),
      ring(0.02, 0.0285, 0.025),
    ],
    24,
  );
  const sleeve = new Mesh(geometry, material);
  sleeve.frustumCulled = false;
  return sleeve;
};
