import type { Game } from '../game.ts';
import { add, FORWARD, horizontal, length, rotateY, sub, type Vec3, vec3 } from '../math.ts';
import type { Player } from '../player/player.ts';
import type { Level } from '../world/level.ts';
import { heightOf, type Skyfall } from '../world/skyfall.ts';
import { solidDistance } from '../world/solids.ts';
import { raycast } from '../world/surface.ts';
import { type FlatControls, IDLE_CONTROLS } from './flatPilot.ts';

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
/** Get out from under pieces once they are this close to the ground, and by this much. */
const ALARM_HEIGHT = 40;
const SAFE_GAP = 1;
const ESCAPE_LOOKAHEAD = 2;
/** Turns to try from straight away from the piece, if there is no floor that way. */
const ESCAPE_TURNS = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4];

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

  steer({ level, player, surface, sky, levelTime }: Game, dt: number): FlatControls {
    if (level !== this.#level) this.#begin(level);
    const target = this.#currentTarget(level, player);
    const wayOut = player.mode === 'grounded' ? escapeHeading(player, sky, levelTime) : null;
    if (wayOut !== null) return { ...IDLE_CONTROLS, yaw: wayOut - player.yaw, moveY: 1, run: true };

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

/** The way to run to get out from under whatever is about to land on the player, if anything is. */
function escapeHeading({ origin }: Player, sky: Skyfall, time: number): number | null {
  const threat = sky.falling.find(
    (drop) =>
      heightOf(drop, time) < ALARM_HEIGHT &&
      drop.solids.some(
        (solid) => solidDistance(solid, vec3(origin.x, solid.center.y, origin.z)) < SAFE_GAP,
      ),
  );
  if (!threat) return null;
  const away = Math.atan2(threat.at.x - origin.x, threat.at.z - origin.z);
  const hasFloor = (heading: number): boolean => {
    const ahead = add(origin, rotateY(vec3(0, 0, -ESCAPE_LOOKAHEAD), heading));
    const floor = sky.terrain.heightAt(ahead.x, ahead.z);
    return floor !== null && Math.abs(floor - origin.y) < CHEST_HEIGHT;
  };
  const turn = ESCAPE_TURNS.find((candidate) => hasFloor(away + candidate)) ?? 0;
  return away + turn;
}
