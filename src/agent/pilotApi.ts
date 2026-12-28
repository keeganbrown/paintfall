import type { App } from '../app.ts';
import { TurnClock } from '../clock.ts';
import type { Game } from '../core/game.ts';
import {
  blendQuat,
  distanceBetween,
  FORWARD,
  fromYawPitch,
  lerp,
  type Quat,
  rotate,
  rotateY,
  sub,
  type Vec3,
  vec3,
  yawOf,
} from '../core/math.ts';
import { Autopilot } from '../core/pilot/autopilot.ts';
import { type FlatControls, FlatPilot, IDLE_CONTROLS } from '../core/pilot/flatPilot.ts';
import {
  type BodyInput,
  HAND_NAMES,
  type HandInput,
  type HandName,
  RESTING_INPUT,
} from '../core/player/bodyInput.ts';
import { headPosition, toWorld } from '../core/player/player.ts';
import { secondsToImpact } from '../core/player/senses.ts';
import { heightOf } from '../core/world/skyfall.ts';
import { raycast } from '../core/world/surface.ts';
import type { EmulatedHeadset } from './emulatedHeadset.ts';

/** Angles are in degrees here, for the convenience of whoever is typing them. */
const RADIANS = Math.PI / 180;
const PROBE_RANGE = 100;
/** On a flat screen nothing ties simulation to rendering, so long runs can go faster than life. */
const FLAT_STEPS_PER_FRAME = 8;
/** In VR, poses reach the game one frame after they are set, so runs take one step more. */
const VR_LATENCY = TurnClock.STEP;

/** Position in tracking space: metres from the player's floor origin. Yaw left, pitch up. */
export type PoseCommand = Readonly<{
  x?: number;
  y?: number;
  z?: number;
  yaw?: number;
  pitch?: number;
}>;
export type HandCommand = PoseCommand & Readonly<{ grip?: boolean; trigger?: boolean }>;
export type VrCommand = Readonly<{
  head?: PoseCommand;
  left?: HandCommand;
  right?: HandCommand;
  /** Left stick. x is right, y is forward. */
  walk?: Readonly<{ x?: number; y?: number }>;
  /** Right stick; each push past halfway snaps 30 degrees. Positive is right. */
  turn?: number;
  jump?: boolean;
  /** Clicks the left stick. The run lasts until `walk` returns to the centre. */
  run?: boolean;
}>;

/** Flat controls, with look angles in degrees. */
export type FlatCommand = Partial<FlatControls>;

type Angles = Readonly<{ yaw: number; pitch: number }>;
type Tween = Readonly<{ from: BodyInput; to: BodyInput; duration: number }>;

/**
 * `window.pilot`: drives the game from scripts, in VR or on a flat screen. Game time only passes
 * during `run` (and calls that run), so there is no rush between commands.
 */
export class PilotApi {
  readonly #app: App;
  readonly #headset: EmulatedHeadset | null;
  readonly #clock: TurnClock;
  readonly #autopilot = new Autopilot();
  readonly #puppeteer = new FlatPilot();
  #isOnAutopilot = false;
  #flat: FlatControls = IDLE_CONTROLS;
  #vr: BodyInput = RESTING_INPUT;
  #angles: Record<'head' | HandName, Angles> = {
    head: { yaw: 0, pitch: 0 },
    left: { yaw: 0, pitch: 0 },
    right: { yaw: 0, pitch: 0 },
  };
  #tween: Tween | null = null;
  #tweenTime = 0;

  constructor(app: App, headset: EmulatedHeadset | null) {
    this.#app = app;
    this.#headset = headset;
    this.#clock = new TurnClock(() => (app.isInVr ? 1 : FLAT_STEPS_PER_FRAME));
    app.clock = this.#clock;
    app.beforeStep = (dt) => this.#beforeStep(dt);
    app.controls = () => this.#flat;
    headset?.apply(this.#vr);
  }

  /** Lets `seconds` of game time pass, then returns the new state. */
  async run(seconds: number): Promise<PilotState> {
    await this.#clock.run(seconds + (this.#app.isInVr ? VR_LATENCY : 0));
    return this.state();
  }

  /** Flat screen only. Sets controls, which stay as they are until changed. */
  hold(command: FlatCommand): void {
    this.#isOnAutopilot = false;
    const { yaw, pitch, ...rest } = command;
    this.#flat = {
      ...this.#flat,
      ...rest,
      ...(yaw === undefined ? {} : { yaw: yaw * RADIANS }),
      ...(pitch === undefined ? {} : { pitch: pitch * RADIANS }),
    };
  }

  /** Flat screen only. Lets go of everything, keeping the look direction. */
  release(): void {
    this.#isOnAutopilot = false;
    this.#flat = { ...IDLE_CONTROLS, yaw: this.#flat.yaw, pitch: this.#flat.pitch };
  }

  async enterVr(): Promise<PilotState> {
    if (!this.#headset) throw new Error('Load the page with ?agent=vr to emulate a headset.');
    await this.#app.enterVr();
    return this.run(0);
  }

  async exitVr(): Promise<void> {
    await this.#app.exitVr();
  }

  /**
   * VR only. Moves the head and hands smoothly over `seconds` of game time. Buttons and sticks
   * change at once. Anything not mentioned stays as it is.
   */
  async move(command: VrCommand, seconds = 0): Promise<PilotState> {
    if (!this.#app.isInVr) throw new Error('Not in VR; call pilot.enterVr() first.');
    this.#isOnAutopilot = false;
    const target = this.#resolve(command);
    if (seconds > 0) {
      const from: BodyInput = {
        ...target,
        head: this.#vr.head,
        hands: {
          left: { ...target.hands.left, ...poseOf(this.#vr.hands.left) },
          right: { ...target.hands.right, ...poseOf(this.#vr.hands.right) },
        },
      };
      this.#tween = { from, to: target, duration: seconds };
      this.#tweenTime = 0;
    } else {
      this.#setVr(target);
    }
    const state = await this.run(seconds);
    this.#tween = null;
    return state;
  }

  /** VR only. Holds both arms out like wings; `dip` in metres lowers the right hand to steer. */
  async spreadArms(dip = 0, seconds = 0.2): Promise<PilotState> {
    const { x, y, z } = this.#vr.head.position;
    return this.move(
      {
        left: { x: x - 0.75, y: y - 0.15 + dip, z, yaw: 0, pitch: 0, grip: false },
        right: { x: x + 0.75, y: y - 0.15 - dip, z, yaw: 0, pitch: 0, grip: false },
      },
      seconds,
    );
  }

  /** Plays by itself toward the exit, in either mode, for as long as time runs. */
  autopilot(on = true): void {
    this.#isOnAutopilot = on;
    if (!on) this.release();
  }

  /** Stops drawing, which makes long stretches far quicker, or starts again. The game goes on. */
  draw(on: boolean): void {
    this.#app.isCovered = !on;
  }

  /** Shades unpainted surfaces, to see what the player cannot. */
  reveal(on = true): void {
    this.#app.revealed = on;
  }

  /** Distance from the eyes to the nearest surface at an angle from where the head faces. */
  probe(yaw = 0, pitch = 0): number | null {
    const { game, input } = this.#app;
    const heading = game.player.yaw + yawOf(input.head.orientation) + yaw * RADIANS;
    const direction = rotate(fromYawPitch(heading, pitch * RADIANS), FORWARD);
    const eye = headPosition(game.player, input);
    const hit = raycast(game.surface, eye, direction, PROBE_RANGE);
    return hit === null ? null : round(hit);
  }

  /**
   * Drops everything left in the sky at once, harmlessly, so that the swarm begins: from its opening, or
   * as fierce as it gets `seconds` after that.
   */
  async skipToSwarm(seconds = 0): Promise<PilotState> {
    this.#app.game.skipToSwarm(this.#app.input, seconds);
    return this.run(TurnClock.STEP);
  }

  state() {
    const { game, input, isInVr } = this.#app;
    const { player, level, surface, sky, swarm, levelTime } = game;
    const eye = headPosition(player, input);
    const dangerIn = secondsToImpact(game, eye);
    const toExit = rotateY(sub(level.exit, eye), -(player.yaw + yawOf(input.head.orientation)));
    const hand = (name: HandName) => {
      const position = toWorld(player, input.hands[name].position);
      return {
        position: roundVec(position),
        gripping: player.gripping[name],
        surfaceDistance: round(surface.distance(position)),
      };
    };
    return {
      inVr: isInVr,
      seed: level.seed,
      level: level.number,
      journey: game.journey,
      /** Rises to 1 as the player falls to their death, and lifts at the start of the next run. */
      darkness: round(game.doom),
      /** How far the view has closed in for comfort, with `?comfort=light` or `strong` in VR. */
      narrowed: round(this.#app.narrowed),
      time: round(game.time),
      mode: player.mode,
      feet: roundVec(player.origin),
      eye: roundVec(eye),
      velocity: roundVec(player.velocity),
      hands: { left: hand('left'), right: hand('right') },
      gunHand: game.gunHand,
      splats: game.paint.total,
      /** Seconds until something lands on the player if they stay put; null if they are safe. */
      dangerIn: dangerIn === null ? null : round(dangerIn),
      sky: {
        landed: sky.drops.length - sky.falling.length,
        stillToCome: sky.stillToCome,
        falling: sky.falling.map((drop) => ({
          landsAt: roundVec(drop.at),
          height: round(heightOf(drop, levelTime)),
          secondsLeft: round(drop.startedAt + drop.fallTime - levelTime),
          /** Metres across the ground from the player to its middle. */
          distance: round(Math.hypot(drop.at.x - eye.x, drop.at.z - eye.z)),
        })),
      },
      swarm: {
        isLoose: swarm.isLoose,
        intensity: round(swarm.intensity),
        flying: swarm.flying.length,
        /** The mark nearest to the player's feet, by how far away it is and when it will burst. */
        nearest: nearestMark(game),
      },
      exit: {
        position: roundVec(level.exit),
        distance: round(distanceBetween(eye, level.exit)),
        /** Degrees to turn left (positive) or right (negative) to face it. */
        bearing: round(Math.atan2(-toExit.x, -toExit.z) / RADIANS),
      },
      route: level.route.map(roundVec),
      surroundings: {
        ahead: this.probe(0),
        left: this.probe(90),
        right: this.probe(-90),
        behind: this.probe(180),
        above: this.probe(0, 90),
        below: this.probe(0, -90),
      },
    };
  }

  #beforeStep(dt: number): void {
    const { game, isInVr } = this.#app;
    if (this.#isOnAutopilot) {
      const controls = this.#autopilot.steer(game, dt);
      if (isInVr) this.#setVr(this.#puppeteer.pose(controls, game.player, game.surface, dt));
      else this.#flat = controls;
    } else if (this.#tween) {
      this.#tweenTime += dt;
      const { from, to, duration } = this.#tween;
      this.#setVr(blend(from, to, Math.min(1, this.#tweenTime / duration)));
    } else if (isInVr) {
      this.#setVr(this.#vr);
    }
  }

  #setVr(input: BodyInput): void {
    this.#vr = input;
    this.#headset?.apply(input);
  }

  #resolve(command: VrCommand): BodyInput {
    const { head, hands, move, turn, jump, run } = this.#vr;
    const { walk } = command;
    const resolveHand = (name: HandName): HandInput => {
      const current = hands[name];
      const change = command[name];
      return {
        position: movedBy(current.position, change),
        aim: this.#turnedBy(name, current.aim, change),
        grip: change?.grip ?? current.grip,
        trigger: change?.trigger ?? current.trigger,
      };
    };
    return {
      head: {
        position: movedBy(head.position, command.head),
        orientation: this.#turnedBy('head', head.orientation, command.head),
      },
      hands: { left: resolveHand('left'), right: resolveHand('right') },
      move: { x: walk?.x ?? move.x, y: walk?.y ?? move.y },
      turn: command.turn ?? turn,
      jump: command.jump ?? jump,
      run: command.run ?? run,
    };
  }

  #turnedBy(part: 'head' | HandName, current: Quat, change?: PoseCommand): Quat {
    if (change?.yaw === undefined && change?.pitch === undefined) return current;
    const last = this.#angles[part];
    const angles = { yaw: change.yaw ?? last.yaw, pitch: change.pitch ?? last.pitch };
    this.#angles[part] = angles;
    return fromYawPitch(angles.yaw * RADIANS, angles.pitch * RADIANS);
  }
}

export type PilotState = ReturnType<PilotApi['state']>;

const poseOf = ({ position, aim }: HandInput) => ({ position, aim });

const movedBy = (current: Vec3, change?: PoseCommand): Vec3 =>
  vec3(change?.x ?? current.x, change?.y ?? current.y, change?.z ?? current.z);

function blend(from: BodyInput, to: BodyInput, t: number): BodyInput {
  const hands = { ...to.hands };
  for (const name of HAND_NAMES) {
    hands[name] = {
      ...to.hands[name],
      position: lerp(from.hands[name].position, to.hands[name].position, t),
      aim: blendQuat(from.hands[name].aim, to.hands[name].aim, t),
    };
  }
  return {
    ...to,
    head: {
      position: lerp(from.head.position, to.head.position, t),
      orientation: blendQuat(from.head.orientation, to.head.orientation, t),
    },
    hands,
  };
}

function nearestMark({ swarm, player, levelTime }: Game) {
  const marks = swarm.flying.map(({ at, loosedAt, flightTime }) => ({
    at: roundVec(at),
    distance: round(distanceBetween(at, player.origin)),
    secondsLeft: round(loosedAt + flightTime - levelTime),
  }));
  return marks.sort((a, b) => a.distance - b.distance)[0] ?? null;
}

const round = (n: number): number => Math.round(n * 100) / 100;
const roundVec = (v: Vec3): Vec3 => vec3(round(v.x), round(v.y), round(v.z));
