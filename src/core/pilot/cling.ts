import {
  add,
  addScaled,
  cross,
  dot,
  horizontal,
  length,
  normalize,
  scale,
  UP,
  type Vec3,
  vec3,
} from '../math.ts';
import type { Player } from '../player/player.ts';
import { BODY_RADIUS, STEP_HEIGHT } from '../player/tuning.ts';
import { raycast, type Surface } from '../terrain/surface.ts';

/** Someone's body is stopped this far from a wall, and a little further if they come at it aslant. */
const TOUCH = BODY_RADIUS + 0.15;
/** Whatever is this near straight ahead cannot be slid along, whichever way it faces. */
const HEAD_ON = BODY_RADIUS + 0.05;
/** The middle of a flute, or a gap between stones, may be this much further off than what stops them. */
const HOLLOW = 0.35;
/** How squarely a wall must be faced to be in the way, as a cosine. Anyone more aslant slides along it. */
const SQUARELY = 0.6;
export const CHEST_HEIGHT = 1.25;
const HEAD_HEIGHT = 1.6;
/** Nobody starts to climb with less room than this over the middle of their head. */
const HEADROOM = 0.4;
/** Whatever is this near a climber's head is in its way. */
const GRAZE = 0.05;
/** How much a surface faces down, from 0 for a wall to 1 for a ceiling, for it to need going round. */
const OVERHANGING = 0.2;
/** How much it faces sideways, at the least, to say which way is out from under it. */
const SLANTED = 0.3;
/** How far out a climber looks for the edge of what is overhead, and how much room they need beyond it. */
const REACHES_OUT = [0.15, 0.3, 0.45, 0.6, 0.75, 0.9];
const ROOM_TO_RISE = 0.35;
/** Heights at which there may be something in the way: just over what is stepped onto, chest and head. */
const PROBE_HEIGHTS = [STEP_HEIGHT + 0.1, CHEST_HEIGHT, HEAD_HEIGHT];
/** A climber who sees a wall this near ahead of them has not turned away from it. */
const AHEAD = 0.8;
/** Feet this near the ground may as well stand on it, */
const FOOTING = 0.1;
/** unless the player is trying to go up at least this steeply, where 1 is straight up. */
const RISING = 0.5;

const DOWN = scale(UP, -1);

/** Where the thumb or the keys push. x is right and y is forward, each in [-1, 1]. */
type Stick = Readonly<{ moveX: number; moveY: number }>;

/** Which way someone looking along `heading` pushes, in the world. */
const pushOf = ({ moveX, moveY }: Stick, heading: Vec3): Vec3 =>
  add(scale(heading, moveY), scale(cross(heading, UP), moveX));

/** Where a climber facing a wall is trying to go: "forward" is up, and over the top. */
export function upwardWish({ moveX, moveY }: Stick, heading: Vec3, normal: Vec3): Vec3 {
  const inward = normalize(scale(horizontal(normal), -1), heading);
  const upAndOver = add(UP, inward);
  return add(scale(upAndOver, moveY), scale(cross(heading, UP), moveX));
}

/**
 * Where a climber who may be looking anywhere is trying to go. Once they turn from the wall, the stick means
 * what it does on the ground, so that they can leave: along the wall, or down it if that is away from it.
 * However gently they push, only the direction counts.
 */
export function clingingWish(
  { moveX, moveY }: Stick,
  heading: Vec3,
  { origin }: Player,
  surface: Surface,
): Vec3 {
  const effort = Math.hypot(moveX, moveY);
  if (effort === 0) return vec3(0, 0, 0);
  const stick = { moveX: moveX / effort, moveY: moveY / effort };
  const normal = surface.normal(add(origin, vec3(0, CHEST_HEIGHT, 0)));
  // What is nearest may be to one side, as in a corner.
  const isWallAhead = PROBE_HEIGHTS.some(
    (height) => raycast(surface, add(origin, vec3(0, height, 0)), heading, AHEAD) !== null,
  );
  if (isWallAhead) return upwardWish(stick, heading, normal);
  const push = pushOf(stick, heading);
  const inward = normalize(scale(horizontal(normal), -1), vec3(0, 0, 0));
  return addScaled(push, UP, dot(push, inward));
}

/**
 * Which way to go for a climber who wants to go up but is under something: along the underside of it, and
 * out. Null if there is nothing there, or no end to it that they can reach.
 */
export function wayRound(wish: Vec3, { origin }: Player, surface: Surface): Vec3 | null {
  if (wish.y <= RISING) return null;
  const head = add(origin, vec3(0, HEAD_HEIGHT, 0));
  const isHeadTouching = surface.distance(head) < BODY_RADIUS + GRAZE;
  const overhead = isHeadTouching ? surface.normal(head) : vec3(0, 0, 0);
  const beside = surface.normal(add(origin, vec3(0, CHEST_HEIGHT, 0)));
  const under = [overhead, beside].find(({ y }) => y < -OVERHANGING);
  if (!under) return null;
  const slant = horizontal(under);
  // Nothing says which way is out from under a flat ceiling but having come from there.
  const back = normalize(scale(horizontal(wish), -1), vec3(0, 0, 0));
  const out = length(slant) > SLANTED ? normalize(slant) : back;
  const raised = add(head, vec3(0, ROOM_TO_RISE, 0));
  const hasEdge = REACHES_OUT.some(
    (far) => surface.distance(addScaled(raised, out, far)) > BODY_RADIUS - GRAZE,
  );
  return hasEdge ? normalize(add(scale(out, -under.y), scale(UP, length(slant)))) : null;
}

/**
 * Decides when to hold on for a player who has no button for it, as on a phone. They take hold of any wall
 * they push against or fly into, and hang there until they press jump, or have ground to stand on.
 */
export class Cling {
  #wasJumpHeld = false;
  /** They let go by pressing jump, and have not released it yet. */
  #hasLetGo = false;

  wantsHold(
    controls: Stick & Readonly<{ jump: boolean }>,
    heading: Vec3,
    player: Player,
    surface: Surface,
  ): boolean {
    const isJumpPressed = controls.jump && !this.#wasJumpHeld;
    this.#wasJumpHeld = controls.jump;
    this.#hasLetGo = controls.jump && (this.#hasLetGo || (isJumpPressed && player.hold !== null));
    if (this.#hasLetGo) return false;
    if (player.hold) {
      const ground = groundBelow(player, surface);
      if (ground > FOOTING) return true;
      // Something overhead can push a climber down until their feet are in the ground.
      const isSinking = ground < -FOOTING;
      return !isSinking && clingingWish(controls, heading, player, surface).y > RISING;
    }
    if (!hasHeadroom(player, surface)) return false;
    if (player.mode === 'gliding') return isAgainstWall(heading, player, surface);
    const isPushingAhead = controls.moveY > 0 && controls.moveY >= Math.abs(controls.moveX);
    return isPushingAhead && isAgainstWall(normalize(pushOf(controls, heading)), player, surface);
  }
}

/**
 * Whether something too high to step onto is stopping a player who is going `way`. It may be right in front
 * of them. If not, what counts is how it faces the body, not the spot ahead, which may be the side of a flute.
 */
function isAgainstWall(way: Vec3, { origin }: Player, surface: Surface): boolean {
  return PROBE_HEIGHTS.some((height) => {
    const from = add(origin, vec3(0, height, 0));
    const reach = raycast(surface, from, way, TOUCH + HOLLOW);
    if (reach === null) return false;
    const isSquare = dot(surface.normal(from), way) < -SQUARELY;
    return reach < HEAD_ON || (isSquare && surface.distance(from) < TOUCH);
  });
}

/** Under the rim of something there is no going up, and trying only pushes the climber into the ground. */
const hasHeadroom = ({ origin }: Player, surface: Surface): boolean =>
  surface.distance(add(origin, vec3(0, HEAD_HEIGHT + HEADROOM, 0))) > 0;

/** How far the ground is below someone's feet. It may be endlessly far. */
function groundBelow({ origin }: Player, surface: Surface): number {
  const chest = add(origin, vec3(0, CHEST_HEIGHT, 0));
  const drop = raycast(surface, chest, DOWN, CHEST_HEIGHT + FOOTING);
  return drop === null ? Number.POSITIVE_INFINITY : drop - CHEST_HEIGHT;
}
