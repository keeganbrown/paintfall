import type { Level } from '../level/level.ts';
import {
  add,
  addScaled,
  dot,
  FORWARD,
  horizontal,
  length,
  rotateY,
  sub,
  type Vec3,
  vec3,
} from '../math.ts';
import type { Player } from '../player/player.ts';
import { RUN_SPEED } from '../player/tuning.ts';
import type { Skyfall } from '../sky/skyfall.ts';
import type { Swarm } from '../swarm/swarm.ts';
import { raycast, type Terrain } from '../terrain/surface.ts';
import { type FlatControls, IDLE_CONTROLS } from './flatPilot.ts';

const CHEST_HEIGHT = 1.25;
const WALL_LOOKAHEAD = 1.2;
const ARRIVAL_RADIUS = 1.2;
const ARRIVAL_HEIGHT = 0.5;
/** Give up on the direct line after this long without getting closer. */
const PATIENCE = 4;
/** And after this long with the swarm about. */
const HUNTED_PATIENCE = 1.2;
/** Each detour in a row lasts this much longer, to get around ever wider obstacles. */
const DETOUR_TIME = 1.5;
const MIN_PROGRESS = 0.3;
const LET_GO_EVERY = 3;
/** Keep this far from where a piece is about to land. */
const SAFE_GAP = 1;
const HEAD_HEIGHT = 1.6;
const ESCAPE_LOOKAHEAD = 2;
/** Turns to try from straight away from the piece, if that way is not open. */
const ESCAPE_TURNS = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4];
/** It dodges whatever is this many seconds from hitting it, and keeps that up for this long. */
const DODGE = { at: 0.42, lasts: 0.45 };
/** Metres. Anything that will pass this far off can be let go by. */
const SURE_MISS = 1;
const DODGE_HEADINGS = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

/** What it goes by. A `Game` is one. */
type Situation = Readonly<{
  level: Level;
  player: Player;
  surface: Terrain;
  sky: Skyfall;
  swarm: Swarm;
}>;

/**
 * Plays a level through the flat controls by following its route. It proves that generated levels
 * can be finished, and lets agents skip ahead to whatever they want to look at.
 */
export class Autopilot {
  #level: Level | null = null;
  #waypoint = 0;
  #closest = Number.POSITIVE_INFINITY;
  #stuckFor = 0;
  #detourLeft = 0;
  #detourSide = 1;
  #detours = 0;
  #dodge: Dodge | null = null;
  #dodgeLeft = 0;

  steer(situation: Situation, dt: number): FlatControls {
    const controls = this.#follow(situation, dt);
    if (!situation.swarm.isLoose) return controls;
    this.#dodgeLeft = Math.max(0, this.#dodgeLeft - dt);
    if (this.#dodgeLeft === 0) this.#dodge = dodgeFrom(situation);
    if (this.#dodge && this.#dodgeLeft === 0) this.#dodgeLeft = DODGE.lasts;
    // A detour is a walk in the dark, at the end of which there may be no ground.
    const running = { ...controls, run: this.#detourLeft <= 0 };
    return this.#dodge ? { ...running, ...this.#dodge(situation.player) } : running;
  }

  /** Along the route, out from under anything that is coming down. */
  #follow({ level, player, surface, sky, swarm }: Situation, dt: number): FlatControls {
    if (level !== this.#level) this.#begin(level);
    const target = this.#currentTarget(level, player);
    const wayOut = escapeHeading(player, sky);
    // On foot this is a dash. Off the ground, it is letting go and gliding clear.
    if (wayOut !== null) {
      return { ...IDLE_CONTROLS, yaw: wayOut - player.yaw, moveY: 1, run: true, glide: true };
    }

    const offset = sub(target, player.origin);
    this.#watchProgress(length(offset), swarm.isLoose ? HUNTED_PATIENCE : PATIENCE, dt);

    const heading = Math.atan2(-offset.x, -offset.z);
    const isClimbing = player.mode === 'climbing';
    const isDetouring = this.#detourLeft > 0;
    const isShimmying = isDetouring && this.#detours % LET_GO_EVERY !== 0;
    if (isShimmying && isClimbing) {
      // Something overhangs the wall. Shimmy sideways out from under it; if that has not helped
      // after a few tries, fall through to letting go and walking around instead.
      const yaw = heading - player.yaw;
      return { ...IDLE_CONTROLS, yaw, moveX: this.#detourSide, climb: true };
    }
    const yaw = isDetouring ? heading + (this.#detourSide * Math.PI) / 2 : heading;
    const chest = add(player.origin, vec3(0, CHEST_HEIGHT, 0));
    const wallAhead = raycast(surface, chest, rotateY(FORWARD, yaw), WALL_LOOKAHEAD) !== null;
    const isFalling = player.mode === 'gliding' || player.velocity.y < -1;
    return {
      ...IDLE_CONTROLS,
      yaw: yaw - player.yaw,
      moveY: isFalling && !wallAhead ? 0 : 1,
      climb: !isDetouring && (isClimbing || wallAhead),
      glide: isFalling,
    };
  }

  #begin(level: Level): void {
    this.#level = level;
    this.#waypoint = 0;
    this.#detours = 0;
    this.#resetProgress();
  }

  #currentTarget(level: Level, player: Player): Vec3 {
    const last = level.route.length - 1;
    const target = level.route[this.#waypoint] as Vec3;
    const offset = sub(target, player.origin);
    const hasArrived =
      length(horizontal(offset)) < ARRIVAL_RADIUS && Math.abs(offset.y) < ARRIVAL_HEIGHT;
    if (!hasArrived || this.#waypoint === last) return target;
    this.#waypoint++;
    this.#detours = 0;
    this.#resetProgress();
    return level.route[this.#waypoint] as Vec3;
  }

  #watchProgress(distance: number, patience: number, dt: number): void {
    if (this.#detourLeft > 0) {
      this.#detourLeft -= dt;
      return;
    }
    if (distance < this.#closest - MIN_PROGRESS) {
      this.#closest = distance;
      this.#stuckFor = 0;
      return;
    }
    this.#stuckFor += dt;
    if (this.#stuckFor < patience) return;
    this.#resetProgress();
    this.#detours++;
    this.#detourLeft = DETOUR_TIME * this.#detours;
    this.#detourSide = -this.#detourSide;
  }

  #resetProgress(): void {
    this.#closest = Number.POSITIVE_INFINITY;
    this.#stuckFor = 0;
  }
}

/** What to do instead, for a moment. */
type Dodge = (player: Player) => Partial<FlatControls>;

/**
 * Leaves it until the last moment, when what is coming can no longer turn, and then runs whichever way
 * takes the player furthest from its path. Off the ground there is no changing course so quickly, and the
 * best thing is to keep going.
 */
function dodgeFrom({ swarm, player, surface }: Situation): Dodge | null {
  const { origin, velocity, mode } = player;
  const chest = add(origin, vec3(0, CHEST_HEIGHT, 0));
  const peril = swarm.warningTo(add(origin, vec3(0, HEAD_HEIGHT, 0)), player);
  if (mode !== 'grounded' || !peril || peril.secondsLeft > DODGE.at) return null;
  const { at, velocity: course } = peril.hunter;
  const isOpen = (heading: number): boolean => {
    const ahead = add(origin, rotateY(vec3(0, 0, -ESCAPE_LOOKAHEAD), heading));
    const floor = surface.heightAt(ahead.x, ahead.z);
    const hasFloor = floor !== null && Math.abs(floor - origin.y) < CHEST_HEIGHT;
    return (
      hasFloor && raycast(surface, chest, rotateY(FORWARD, heading), ESCAPE_LOOKAHEAD) === null
    );
  };
  /** How far from the player it will pass, if they go this way and it goes on as it is. */
  const missBy = (way: Vec3): number => {
    const [apart, closing] = [sub(at, chest), sub(course, way)];
    const until = Math.max(0, -dot(apart, closing) / dot(closing, closing));
    return length(addScaled(apart, closing, until));
  };
  let [best, furthest] = [null as number | null, missBy(velocity)];
  if (furthest > SURE_MISS) return null;
  for (const heading of DODGE_HEADINGS) {
    const miss = missBy(rotateY(vec3(0, 0, -RUN_SPEED), heading));
    if (miss > furthest && isOpen(heading)) [best, furthest] = [heading, miss];
  }
  if (best === null) return null;
  const heading = best;
  return ({ yaw }) => ({ yaw: heading - yaw, moveX: 0, moveY: 1, run: true });
}

/** The way to get out from under whatever is about to land on the player, if anything is. */
function escapeHeading({ origin, mode }: Player, sky: Skyfall): number | null {
  const threat = sky.threatTo(add(origin, vec3(0, HEAD_HEIGHT, 0)), SAFE_GAP);
  if (!threat) return null;
  const { at } = threat.drop;
  const away = Math.atan2(at.x - origin.x, at.z - origin.z);
  const hasFloor = (heading: number): boolean => {
    const ahead = add(origin, rotateY(vec3(0, 0, -ESCAPE_LOOKAHEAD), heading));
    const floor = sky.terrain.heightAt(ahead.x, ahead.z);
    return floor !== null && Math.abs(floor - origin.y) < CHEST_HEIGHT;
  };
  const chest = add(origin, vec3(0, CHEST_HEIGHT, 0));
  const hasRoom = (heading: number): boolean =>
    raycast(sky.terrain, chest, rotateY(FORWARD, heading), ESCAPE_LOOKAHEAD) === null;
  const isOpen = mode === 'grounded' ? hasFloor : hasRoom;
  const turn = ESCAPE_TURNS.find((candidate) => isOpen(away + candidate)) ?? 0;
  return away + turn;
}
