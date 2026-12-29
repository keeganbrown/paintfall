import { add, distanceBetween, horizontal, length, sub, type Vec3, vec3, yawOf } from './math.ts';
import { FlatPilot, IDLE_CONTROLS } from './pilot/flatPilot.ts';
import { type BodyInput, HAND_NAMES } from './player/bodyInput.ts';
import { headPosition, type Player, stepPlayer } from './player/player.ts';
import { BODY_RADIUS, STEP_HEIGHT } from './player/tuning.ts';
import { WayToSky } from './terrain/shutIn.ts';
import type { Terrain } from './terrain/surface.ts';

/**
 * The world falls to pieces around the player, and now and then the pieces close around them. This
 * notices when someone is trying to get away and cannot, makes sure that there really is no way, and
 * finds the nearest place where they could stand instead.
 */

/** Moving this far, in metres, counts as getting somewhere. */
const SOMEWHERE = 0.8;
/** Seconds of trying, without getting anywhere, before it is worth finding out why. */
const PATIENCE = 2;
/** Someone who has a way out, but only by climbing, is helped after trying for this long to find it. */
const LOST_AFTER = 14;
/** Resting for a while is not giving up, but counts against having been trying. */
const FORGETS_AT = 0.25;

/** Metres per second at which a climber is pulling themselves along. */
const STIRRING = 0.1;

export type Struggle = Readonly<{
  /** Where the head was when they last got somewhere. */
  since: Vec3;
  /** Seconds spent trying to leave it. */
  trying: number;
}>;

/** Whether the player is pushing the stick far enough to mean it. */
const isWalking = ({ move }: BodyInput): boolean => Math.hypot(move.x, move.y) > 0.5;

/** Whether the player is doing something that ought to take them somewhere else. */
function isTrying(player: Player, input: BodyInput): boolean {
  // Hanging still from a hold is a rest, but reaching for one is not.
  const isReaching = player.hold === null && HAND_NAMES.some((hand) => input.hands[hand].grip);
  const isPulling = player.hold !== null && length(player.velocity) > STIRRING;
  return isWalking(input) || input.jump || isReaching || isPulling;
}

export function stepStruggle(
  struggle: Struggle | null,
  player: Player,
  input: BodyInput,
  dt: number,
): Struggle {
  const head = headPosition(player, input);
  if (!struggle || distanceBetween(head, struggle.since) > SOMEWHERE) {
    return { since: head, trying: 0 };
  }
  const change = isTrying(player, input) ? dt : -FORGETS_AT * dt;
  return { ...struggle, trying: Math.max(0, struggle.trying + change) };
}

/** Of eight directions to walk in, the ones that must have been tried before someone is held fast. */
const SECTORS = 8;
const ENOUGH_SECTORS = 6;
/** Seconds of pushing one way to have tried it. */
const TRIED_AFTER = 0.3;
/** Metres. Less than this, however they push, is no movement at all. */
const HELD_WITHIN = 0.1;

/**
 * Someone who has pushed the stick nearly every way and not moved at all. That should be impossible, so
 * nothing worked out about the world can be trusted to say otherwise. A wall or a corner stops people
 * in some directions, but never in this many.
 */
class HeldFast {
  #at: Vec3 | null = null;
  readonly #tried = new Float32Array(SECTORS);

  step(player: Player, input: BodyInput, dt: number): boolean {
    const head = headPosition(player, input);
    if (!this.#at || distanceBetween(head, this.#at) > HELD_WITHIN) {
      this.#at = head;
      this.#tried.fill(0);
    }
    if (!isWalking(input) || player.hold) return false;
    const heading =
      player.yaw + yawOf(input.head.orientation) - Math.atan2(input.move.x, input.move.y);
    const sector = Math.round((heading / (2 * Math.PI)) * SECTORS);
    const index = ((sector % SECTORS) + SECTORS) % SECTORS;
    this.#tried[index] = (this.#tried[index] as number) + dt;
    return this.#tried.filter((seconds) => seconds > TRIED_AFTER).length >= ENOUGH_SECTORS;
  }
}

/** What a person might do to get away: walk off, jump while at it, or climb whatever they meet. */
type Attempt = Readonly<{ yaw: number; climb: boolean; jump: boolean; seconds: number }>;
const DIRECTIONS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);
const ON_FOOT: readonly Attempt[] = DIRECTIONS.map((yaw, i) => {
  return { yaw, climb: false, jump: i % 2 === 1, seconds: 2 };
});
const CLIMBING: readonly Attempt[] = DIRECTIONS.map((yaw) => {
  return { yaw, climb: true, jump: false, seconds: 4 };
});
/** Coarse, as only where it leads matters. */
const REHEARSAL_DT = 1 / 30;
/** Getting this far, in metres, is getting away. */
const AWAY = 1.6;
const JUMP_EVERY = 20;
/** Every this many steps, a way must have led this much further, in metres. */
const LOOK_EVERY = 20;
const STALLED = 0.15;

/** Tries out everything a person might do, a few steps at a time, on a copy of them. */
export class WaysOut {
  readonly #terrain: Terrain;
  readonly #start: Player;
  readonly #from: Vec3;
  readonly #attempts: readonly Attempt[];
  #current = 0;
  #stepsTaken = 0;
  /** Where the head was when last looked at, to give up early on ways that lead nowhere. */
  #lastSeen: Vec3;
  #rehearsal: Player;
  #pilot = new FlatPilot();

  constructor(terrain: Terrain, player: Player, input: BodyInput, isOnFootOnly = false) {
    this.#terrain = terrain;
    this.#from = headPosition(player, input);
    // As if they stood in the middle of their room, facing ahead, which is how the rehearsal does.
    const origin = vec3(this.#from.x, player.origin.y, this.#from.z);
    const freed = { hold: null, gripping: { left: false, right: false } };
    this.#start = { ...player, ...freed, origin, yaw: 0, head: null };
    this.#rehearsal = this.#start;
    this.#lastSeen = this.#from;
    this.#attempts = isOnFootOnly ? ON_FOOT : [...ON_FOOT, ...CLIMBING];
  }

  /** Rehearses `steps` more. True if a way out was found, false if there is none, null if not yet known. */
  search(steps: number): boolean | null {
    for (let i = 0; i < steps; i++) {
      const attempt = this.#attempts[this.#current];
      if (!attempt) return false;
      const { yaw, climb, jump, seconds } = attempt;
      const isJumping = jump && this.#stepsTaken % JUMP_EVERY < 2;
      const controls = { ...IDLE_CONTROLS, yaw, climb, moveY: 1, jump: isJumping };
      const before = this.#rehearsal;
      const input = this.#pilot.pose(controls, before, this.#terrain, REHEARSAL_DT);
      const after = stepPlayer(before, input, this.#terrain, REHEARSAL_DT);
      this.#rehearsal = after;
      const head = headPosition(after, input);
      if (distanceBetween(head, this.#from) > AWAY) return true;
      this.#stepsTaken++;
      const isTimeToLook = this.#stepsTaken % LOOK_EVERY === 0;
      const isStalled = isTimeToLook && distanceBetween(head, this.#lastSeen) < STALLED;
      if (isTimeToLook) this.#lastSeen = head;
      if (isStalled || this.#stepsTaken * REHEARSAL_DT >= seconds) this.#beginNext();
    }
    return null;
  }

  #beginNext(): void {
    this.#current++;
    this.#stepsTaken = 0;
    this.#lastSeen = this.#from;
    this.#rehearsal = this.#start;
    this.#pilot = new FlatPilot();
  }
}

/** Work to do per step of the game, small enough not to be noticed even on a headset. */
const PLACES_PER_STEP = 8;
const STEPS_PER_STEP = 3;
/** Seconds before asking again, once it is known that there is a way out. */
const REASSURED_FOR = 3;
/** Seconds between looks for the sky, for someone who has something over their head. */
const LOOKS_EVERY = 0.5;
/** Seconds of trying to leave a place that is shut on every side, however much room there is in it. */
const SHUT_IN_FOR = 1;

/** Keeps an eye on the player, and says when they need help. */
export class Lookout {
  #struggle: Struggle | null = null;
  #sky: WayToSky | null = null;
  #nextLook = 0;
  #triedWhileShut = 0;
  #isShut = false;
  #ways: WaysOut | null = null;
  #quietFor = 0;
  readonly #heldFast = new HeldFast();

  /** True on the step that it becomes certain that the player is trapped. */
  step(terrain: Terrain, player: Player, input: BodyInput, dt: number): boolean {
    if (this.#heldFast.step(player, input, dt)) return true;
    const before = this.#struggle;
    this.#struggle = stepStruggle(before, player, input, dt);
    this.#quietFor = Math.max(0, this.#quietFor - dt);
    if (before?.since !== this.#struggle.since) this.#ways = null;
    this.#lookForSky(terrain, headPosition(player, input), dt);
    this.#triedWhileShut = this.#isShut
      ? this.#triedWhileShut + (isTrying(player, input) ? dt : 0)
      : 0;
    return this.#triedWhileShut > SHUT_IN_FOR || this.#hasNoWayOut(terrain, player, input);
  }

  /** Finds out, over many steps, whether the player is shut in. */
  #lookForSky(terrain: Terrain, head: Vec3, dt: number): void {
    this.#nextLook = Math.max(0, this.#nextLook - dt);
    if (!this.#sky) {
      if (this.#nextLook > 0) return;
      this.#nextLook = LOOKS_EVERY;
      const top = terrain.heightAt(head.x, head.z);
      this.#isShut &&= top !== null && top > head.y;
      if (top === null || top < head.y) return;
      this.#sky = new WayToSky(terrain, head, BODY_RADIUS);
    }
    const hasSky = this.#sky.search(PLACES_PER_STEP);
    if (hasSky === null) return;
    this.#isShut = !hasSky;
    this.#sky = null;
  }

  #hasNoWayOut(terrain: Terrain, player: Player, input: BodyInput): boolean {
    const trying = this.#struggle?.trying ?? 0;
    if (trying < PATIENCE || this.#quietFor > 0) return false;
    this.#ways ??= new WaysOut(terrain, player, input, trying > LOST_AFTER);
    const hasWay = this.#ways.search(STEPS_PER_STEP);
    if (hasWay === null) return false;
    this.#ways = null;
    this.#quietFor = REASSURED_FOR;
    return !hasWay;
  }
}

/** Seconds for the ink to close over the player's view before they are moved, and to clear afterwards. */
export const RESCUE = { closing: 0.35, opening: 0.7 };

/** How far around to look for somewhere to put the player, in metres. */
const NEAREST = 1;
const FURTHEST = 14;
const RING = 0.5;
/** Going up, or away from the door, is worth going this many times as far to avoid. */
const CLIMB_COST = 1.5;
const RETREAT_COST = 1;
/** Room is made for standing up in, as whoever was trapped may have been crouching. */
const STANDING = 1.6;
/** Room to have on every side. */
const ELBOW_ROOM = 0.6;

type Scene = Readonly<{
  terrain: Terrain;
  /** Where the player is trying to get to. */
  goal: Vec3;
  /** Whether something is about to happen to someone whose head is here. */
  isInDanger: (head: Vec3) => boolean;
}>;

/** The nearest open ground, under open sky, with nothing about to fall on it. Null if there is none. */
export function nearestSafeSpot(head: Vec3, eyeHeight: number, scene: Scene): Vec3 | null {
  const { terrain, goal, isInDanger } = scene;
  const feet = head.y - eyeHeight;
  const toGoal = (p: Vec3): number => length(horizontal(sub(goal, p)));
  let best: { spot: Vec3; cost: number } | null = null;
  for (let radius = NEAREST; radius <= FURTHEST; radius += RING) {
    // Anything on this ring or beyond costs at least as much as this.
    if (best && best.cost <= radius) break;
    const count = Math.ceil((2 * Math.PI * radius) / RING);
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * i) / count;
      const [x, z] = [head.x + radius * Math.sin(angle), head.z - radius * Math.cos(angle)];
      const y = terrain.heightAt(x, z);
      if (y === null) continue;
      const spot = vec3(x, y, z);
      const retreat = Math.max(0, toGoal(spot) - toGoal(head));
      const cost = radius + CLIMB_COST * Math.abs(y - feet) + RETREAT_COST * retreat;
      if (best && best.cost <= cost) continue;
      const eyes = add(spot, vec3(0, eyeHeight, 0));
      if (isOpenGround(terrain, spot, eyeHeight) && !isInDanger(eyes)) best = { spot, cost };
    }
  }
  return best?.spot ?? null;
}

/** Level enough to stand on, with room for the body, and to take a step in most directions. */
function isOpenGround(terrain: Terrain, { x, y, z }: Vec3, eyeHeight: number): boolean {
  const top = Math.max(eyeHeight, STANDING);
  const hasRoom = [ELBOW_ROOM, top / 2, top].every(
    (up) => terrain.distance(vec3(x, y + up, z)) >= ELBOW_ROOM - 0.02,
  );
  if (!hasRoom) return false;
  const around = DIRECTIONS.filter((angle) => {
    const ground = terrain.heightAt(x + Math.sin(angle), z - Math.cos(angle));
    return ground !== null && Math.abs(ground - y) <= STEP_HEIGHT;
  });
  return around.length >= 0.75 * DIRECTIONS.length;
}
