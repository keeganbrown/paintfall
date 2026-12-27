import type { Game } from '../game.ts';
import {
  add,
  addScaled,
  FORWARD,
  horizontal,
  length,
  rotateY,
  scale,
  sub,
  type Vec3,
  vec3,
} from '../math.ts';
import type { Player } from '../player/player.ts';
import { GLIDE_SPEED, RUN_SPEED } from '../player/tuning.ts';
import type { Level } from '../world/level.ts';
import type { Skyfall } from '../world/skyfall.ts';
import { raycast } from '../world/surface.ts';
import { hitTime } from '../world/swarm.ts';
import { CLIMB_SPEED, type FlatControls, IDLE_CONTROLS } from './flatPilot.ts';

const CHEST_HEIGHT = 1.25;
const WALL_LOOKAHEAD = 1.2;
const ARRIVAL_RADIUS = 1.2;
const ARRIVAL_HEIGHT = 0.5;
/** Give up on the direct line after this long without getting closer. */
const PATIENCE = 4;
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
/** Seconds before a new mark on the ground has sunk in. */
const REACTION_TIME = 0.35;
/** Turns to try from straight on when there is a mark in the way. */
const GENTLE_SWERVES = 3;
/** Other ways to go on a wall, best first. */
const SIDLES = [
  { x: 0, y: 1 },
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: -1 },
];
const SWERVES = [0, 0.35, -0.35, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.4, -2.4, Math.PI];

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

  steer(game: Game, dt: number): FlatControls {
    const controls = this.#follow(game, dt);
    return game.swarm.isLoose ? hurry(controls, game, this.#detourLeft > 0) : controls;
  }

  /** Along the route, out from under anything that is coming down. */
  #follow({ level, player, surface, sky }: Game, dt: number): FlatControls {
    if (level !== this.#level) this.#begin(level);
    const target = this.#currentTarget(level, player);
    const wayOut = escapeHeading(player, sky);
    // On foot this is a dash. Off the ground, it is letting go and gliding clear.
    if (wayOut !== null) {
      return { ...IDLE_CONTROLS, yaw: wayOut - player.yaw, moveY: 1, run: true, glide: true };
    }

    const offset = sub(target, player.origin);
    this.#watchProgress(length(offset), dt);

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

  #watchProgress(distance: number, dt: number): void {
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
    if (this.#stuckFor < PATIENCE) return;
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

/**
 * Runs, and keeps off any mark that the player would otherwise be on when it bursts. Only someone who is
 * lost has to mind where the ground ends: the way across a chasm is off the edge.
 */
function hurry(controls: FlatControls, game: Game, isLost: boolean): FlatControls {
  const running = { ...controls, run: true };
  const { player, swarm, surface, levelTime } = game;
  const body = { feet: player.origin, height: HEAD_HEIGHT };
  const seen = swarm.flying.filter(({ loosedAt }) => levelTime - loosedAt > REACTION_TIME);
  const isSafe = (velocity: Vec3): boolean =>
    seen.every((dart) => hitTime(dart, body, velocity, levelTime, surface) === null);
  if (player.mode === 'climbing') return sidle(running, player, isSafe);
  return swerve(running, game, isLost, isSafe);
}

type IsSafe = (velocity: Vec3) => boolean;

function swerve(
  controls: FlatControls,
  { player, surface }: Game,
  isLost: boolean,
  isSafe: IsSafe,
): FlatControls {
  const { mode, origin, yaw } = player;
  const speed = mode === 'gliding' ? GLIDE_SPEED : RUN_SPEED * controls.moveY;
  const isClear = (turn: number): boolean => {
    const course = rotateY(FORWARD, yaw + controls.yaw + turn);
    if (!isSafe(scale(course, speed))) return false;
    if ((turn === 0 && !isLost) || mode !== 'grounded') return true;
    const ahead = addScaled(origin, course, ESCAPE_LOOKAHEAD);
    const floor = surface.heightAt(ahead.x, ahead.z);
    return floor !== null && Math.abs(floor - origin.y) < CHEST_HEIGHT;
  };
  // Turning further than this in a glide would give up the height it takes to get across.
  const turns = mode === 'grounded' ? SWERVES : SWERVES.slice(0, GENTLE_SWERVES);
  const turn = turns.find(isClear) ?? 0;
  return { ...controls, yaw: controls.yaw + turn };
}

/** On a wall, the only ways to go are up, down and along it. */
function sidle(controls: FlatControls, { yaw }: Player, isSafe: IsSafe): FlatControls {
  if (!controls.climb) return controls;
  const right = rotateY(vec3(1, 0, 0), yaw + controls.yaw);
  const ways = [{ x: controls.moveX, y: controls.moveY }, ...SIDLES];
  const way = ways.find(({ x, y }) =>
    isSafe(addScaled(vec3(0, y * CLIMB_SPEED, 0), right, x * CLIMB_SPEED)),
  );
  return way ? { ...controls, moveX: way.x, moveY: way.y } : controls;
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
