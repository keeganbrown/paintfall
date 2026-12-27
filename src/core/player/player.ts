import {
  add,
  addScaled,
  approach,
  approachVec,
  horizontal,
  length,
  lerp,
  rotateY,
  scale,
  sub,
  UP,
  type Vec3,
  vec3,
  yawOf,
  ZERO,
} from '../math.ts';
import { raycast, type Surface } from '../world/surface.ts';
import { type BodyInput, HAND_NAMES, type HandName } from './bodyInput.ts';
import { glideDirection } from './glidePose.ts';
import {
  AIR_ACCELERATION,
  BODY_RADIUS,
  GLIDE_ACCELERATION,
  GLIDE_SINK,
  GLIDE_SPEED,
  GRAB_REACH,
  GRAVITY,
  JUMP_SPEED,
  MAX_FLING_SPEED,
  RISE_SPEED,
  RUN_SPEED,
  SNAP_TURN,
  STEP_HEIGHT,
  TERMINAL_SPEED,
  WALK_SPEED,
} from './tuning.ts';

export type MovementMode = 'grounded' | 'airborne' | 'climbing' | 'gliding';

/** A grip on the world. The body moves so that `hand` stays at `anchor`. */
export type Hold = Readonly<{
  hand: HandName;
  anchor: Vec3;
  /** The moving piece being held, if it is one, and its lift when `anchor` was last updated. */
  piece: number | null;
  lift: number;
}>;

export type Player = Readonly<{
  /** World position and heading of the tracking-space floor origin. */
  origin: Vec3;
  yaw: number;
  velocity: Vec3;
  mode: MovementMode;
  /** The hand currently bearing the player's weight. */
  hold: Hold | null;
  /** Which hands are gripping a surface. */
  gripping: Readonly<Record<HandName, boolean>>;
  /** Edge detection for one-shot inputs. */
  turnHeld: boolean;
  jumpHeld: boolean;
}>;

export function spawnPlayer(position: Vec3, yaw = 0): Player {
  return {
    origin: position,
    yaw,
    velocity: ZERO,
    mode: 'grounded',
    hold: null,
    gripping: { left: false, right: false },
    turnHeld: false,
    jumpHeld: false,
  };
}

export const toWorld = (player: Player, trackingPoint: Vec3): Vec3 =>
  add(player.origin, rotateY(trackingPoint, player.yaw));

const DOWN = scale(UP, -1);
/** Movement is split into steps this small so that nothing tunnels through thin walls. */
const MAX_MOVE_STEP = 0.12;
const DEPENETRATION_PASSES = 4;
/** The legs are a sphere that starts just above step height. */
const LEG_CENTER = STEP_HEIGHT + BODY_RADIUS;
/** While walking, stay stuck to ground that drops away by up to this much. */
const GROUND_STICK = 0.3;
const TURN_THRESHOLD = 0.6;
const TURN_RELEASE = 0.3;
/** Smooths tracking jitter out of the velocity you keep when you let go. */
const FLING_SMOOTHING = 0.35;

export function stepPlayer(player: Player, input: BodyInput, surface: Surface, dt: number): Player {
  const carried = carryHold(player, input, surface);
  const turned = applySnapTurn(carried, input, surface);
  const held = updateHold(turned, input, surface);
  const moved = held.hold
    ? climb(held, held.hold, input, surface, dt)
    : roam(held, input, surface, dt);
  return { ...preventBurial(held, moved, input, surface), jumpHeld: input.jump };
}

/**
 * A piece coming down on someone who is up against a wall can squeeze them into it, where there is
 * no way out. Better that they stay put, and let the piece pass through them.
 */
function preventBurial(before: Player, after: Player, input: BodyInput, surface: Surface): Player {
  const isBuried = (player: Player): boolean =>
    surface.isInsidePermanent(headPosition(player, input));
  return isBuried(after) && !isBuried(before)
    ? { ...after, origin: before.origin, velocity: ZERO }
    : after;
}

/** Keeps a grip on something that moves, for as long as it is there to be held. */
function carryHold(player: Player, input: BodyInput, surface: Surface): Player {
  const { hold } = player;
  if (!hold || hold.piece === null) return player;
  const letGo = { ...player, hold: null, gripping: { ...player.gripping, [hold.hand]: false } };
  const lift = surface.liftOf(hold.piece);
  if (lift === null) return letGo;

  const rise = lift - hold.lift;
  const isStanding = rise < 0 && isGroundWithin(player, input, surface, -rise);
  if (!isStanding) {
    const anchor = addScaled(hold.anchor, UP, rise);
    return { ...player, hold: { ...hold, anchor, lift } };
  }
  // With no further down to go, the surface slides away through the hand instead.
  if (surface.distance(hold.anchor) > GRAB_REACH) return letGo;
  return { ...player, hold: { ...hold, lift } };
}

function isGroundWithin(player: Player, input: BodyInput, surface: Surface, drop: number): boolean {
  const reach = input.head.position.y + drop;
  return raycast(surface, headPosition(player, input), DOWN, reach) !== null;
}

/** Turns about the head, so the player's viewpoint does not shift. */
function applySnapTurn(player: Player, input: BodyInput, surface: Surface): Player {
  const pushed = Math.abs(input.turn) > TURN_THRESHOLD;
  if (!pushed) {
    return { ...player, turnHeld: player.turnHeld && Math.abs(input.turn) > TURN_RELEASE };
  }
  if (player.turnHeld) return player;
  const yaw = player.yaw - Math.sign(input.turn) * SNAP_TURN;
  const head = toWorld(player, input.head.position);
  const origin = sub(head, rotateY(input.head.position, yaw));
  const turned = { ...player, yaw, origin, turnHeld: true };
  if (!turned.hold) return turned;
  return { ...turned, hold: holdAt(turned, input, turned.hold.hand, surface) };
}

function holdAt(player: Player, input: BodyInput, hand: HandName, surface: Surface): Hold {
  const anchor = toWorld(player, input.hands[hand].position);
  const piece = surface.pieceAt(anchor);
  const lift = piece === null ? null : surface.liftOf(piece);
  return { hand, anchor, piece, lift: lift ?? 0 };
}

/** Works out which hands are gripping. The most recent grip bears the weight. */
function updateHold(player: Player, input: BodyInput, surface: Surface): Player {
  const gripping = { ...player.gripping };
  let hold = player.hold;
  for (const hand of HAND_NAMES) {
    const wantsGrip = input.hands[hand].grip;
    const justGrabbed =
      wantsGrip &&
      !gripping[hand] &&
      surface.distance(toWorld(player, input.hands[hand].position)) < GRAB_REACH;
    gripping[hand] = wantsGrip && (gripping[hand] || justGrabbed);
    if (justGrabbed) hold = holdAt(player, input, hand, surface);
  }
  if (hold && !gripping[hold.hand]) {
    const other: HandName = hold.hand === 'left' ? 'right' : 'left';
    hold = gripping[other] ? holdAt(player, input, other, surface) : null;
  }
  return { ...player, gripping, hold };
}

function climb(player: Player, hold: Hold, input: BodyInput, surface: Surface, dt: number): Player {
  const pull = sub(hold.anchor, toWorld(player, input.hands[hold.hand].position));
  const origin = moveHead(player.origin, player, input, pull, surface);
  const measured = scale(sub(origin, player.origin), 1 / dt);
  const velocity = lerp(player.velocity, measured, FLING_SMOOTHING);
  const speed = length(velocity);
  return {
    ...player,
    origin,
    velocity: speed > MAX_FLING_SPEED ? scale(velocity, MAX_FLING_SPEED / speed) : velocity,
    mode: 'climbing',
  };
}

/** While climbing only the head collides, so legs never snag on the ledge being climbed. */
function moveHead(
  start: Vec3,
  player: Player,
  input: BodyInput,
  move: Vec3,
  surface: Surface,
): Vec3 {
  const headOffset = rotateY(input.head.position, player.yaw);
  let origin = start;
  const steps = Math.max(1, Math.ceil(length(move) / MAX_MOVE_STEP));
  for (let i = 0; i < steps; i++) {
    origin = addScaled(origin, move, 1 / steps);
    origin = add(origin, pushOut(add(origin, headOffset), surface));
  }
  return origin;
}

/** How far a body-sized sphere must move to stop overlapping the world. */
function pushOut(center: Vec3, surface: Surface): Vec3 {
  let p = center;
  for (let i = 0; i < DEPENETRATION_PASSES; i++) {
    const overlap = BODY_RADIUS - surface.distance(p);
    if (overlap <= 0) break;
    p = addScaled(p, surface.normal(p), overlap);
  }
  return sub(p, center);
}

/** Walking, falling and gliding: everything that is not climbing. */
function roam(player: Player, input: BodyInput, surface: Surface, dt: number): Player {
  const wasGrounded = player.mode === 'grounded';
  const jumping = wasGrounded && input.jump && !player.jumpHeld;
  const grounded = wasGrounded && !jumping;
  const wings = grounded || player.velocity.y >= 0 ? null : glideDirection(input);

  let velocity: Vec3;
  if (wings) velocity = glideVelocity(player, rotateY(wings, player.yaw), dt);
  else if (grounded) velocity = strideVelocity(player, input);
  else velocity = fallVelocity(player, input, jumping, dt);

  const moved = moveBody(player, input, scale(velocity, dt), surface, grounded, dt);
  if (moved.grounded) {
    return { ...player, origin: moved.origin, velocity: horizontal(velocity), mode: 'grounded' };
  }
  return { ...player, origin: moved.origin, velocity, mode: wings ? 'gliding' : 'airborne' };
}

/** Walking or running, wherever the stick points relative to the head. */
function strideVelocity(player: Player, input: BodyInput): Vec3 {
  const { x, y } = input.move;
  const amount = Math.max(1, Math.hypot(x, y));
  const heading = player.yaw + yawOf(input.head.orientation);
  const speed = (input.run ? RUN_SPEED : WALK_SPEED) / amount;
  return rotateY(vec3(x * speed, 0, -y * speed), heading);
}

function fallVelocity(player: Player, input: BodyInput, jumping: boolean, dt: number): Vec3 {
  const drift = horizontal(player.velocity);
  const isSteering = input.move.x !== 0 || input.move.y !== 0;
  const steered = isSteering
    ? approachVec(drift, strideVelocity(player, input), AIR_ACCELERATION * dt)
    : drift;
  const vy = jumping ? JUMP_SPEED : player.velocity.y - GRAVITY * dt;
  return vec3(steered.x, Math.max(vy, -TERMINAL_SPEED), steered.z);
}

function glideVelocity(player: Player, direction: Vec3, dt: number): Vec3 {
  const gain = GLIDE_ACCELERATION * dt;
  const cruise = approachVec(horizontal(player.velocity), scale(direction, GLIDE_SPEED), gain);
  // Opening the wings arrests a fall faster than it builds forward speed.
  const vy = approach(player.velocity.y, -GLIDE_SINK, 2 * gain);
  return vec3(cruise.x, vy, cruise.z);
}

/**
 * Moves the whole body, keeping the feet on the ground. If the ground under the head is higher than
 * a step (the player has just hauled themselves over a ledge) the legs are ignored while the body
 * rises to stand on it.
 */
function moveBody(
  player: Player,
  input: BodyInput,
  move: Vec3,
  surface: Surface,
  startedGrounded: boolean,
  dt: number,
): { origin: Vec3; grounded: boolean } {
  const headOffset = rotateY(input.head.position, player.yaw);
  const legOffset = vec3(headOffset.x, LEG_CENTER, headOffset.z);
  const headHeight = headOffset.y;

  const groundBelow = (origin: Vec3): number | null => {
    const head = add(origin, headOffset);
    const drop = raycast(surface, head, DOWN, headHeight + GROUND_STICK);
    return drop === null ? null : head.y - drop;
  };

  let origin = player.origin;
  let grounded = startedGrounded;
  const steps = Math.max(1, Math.ceil(length(move) / MAX_MOVE_STEP));
  const stride = scale(move, 1 / steps);
  const maxRise = (RISE_SPEED * dt) / steps;
  for (let i = 0; i < steps; i++) {
    origin = add(origin, grounded ? horizontal(stride) : stride);
    origin = add(origin, pushOut(add(origin, headOffset), surface));

    const ground = groundBelow(origin);
    const hoistingOntoLedge = ground !== null && ground - origin.y > STEP_HEIGHT;
    if (!hoistingOntoLedge) origin = add(origin, pushOut(add(origin, legOffset), surface));

    const reach = grounded ? GROUND_STICK : 0;
    const isTouchingGround = ground !== null && move.y <= 0 && ground >= origin.y - reach;
    if (isTouchingGround) {
      const isLanding = !grounded && !hoistingOntoLedge;
      const y = isLanding ? ground : Math.min(ground, origin.y + maxRise);
      origin = vec3(origin.x, y, origin.z);
    }
    grounded = isTouchingGround;
  }
  return { origin, grounded };
}

export const headPosition = (player: Player, input: BodyInput): Vec3 =>
  toWorld(player, input.head.position);
