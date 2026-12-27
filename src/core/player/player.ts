import {
  add,
  addScaled,
  approach,
  approachVec,
  dot,
  horizontal,
  length,
  lerp,
  normalize,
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
  FLING_BOOST,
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
export type Hold = Readonly<{ hand: HandName; anchor: Vec3 }>;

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
/** Overlaps smaller than this are only rounding. */
const TOUCHING = 0.01;
/** The legs are a sphere that starts just above step height. */
const LEG_CENTER = STEP_HEIGHT + BODY_RADIUS;
/** While walking, stay stuck to ground that drops away by up to this much. */
const GROUND_STICK = 0.3;
const TURN_THRESHOLD = 0.6;
const TURN_RELEASE = 0.3;
/**
 * Seconds over which the speed of a pull is averaged, to smooth out tracking jitter. It is forgotten
 * more slowly than it builds up, because people tend to let go just after the end of a pull.
 */
const PULL_BUILDS_OVER = 0.03;
const PULL_FADES_OVER = 0.12;

export function stepPlayer(player: Player, input: BodyInput, surface: Surface, dt: number): Player {
  const turned = applySnapTurn(player, input);
  const held = updateHold(turned, input, surface);
  const moved = held.hold
    ? climb(held, held.hold, input, surface, dt)
    : roam(held, input, surface, dt);
  return { ...moved, jumpHeld: input.jump };
}

/** Turns about the head, so the player's viewpoint does not shift. */
function applySnapTurn(player: Player, input: BodyInput): Player {
  const pushed = Math.abs(input.turn) > TURN_THRESHOLD;
  if (!pushed) {
    return { ...player, turnHeld: player.turnHeld && Math.abs(input.turn) > TURN_RELEASE };
  }
  if (player.turnHeld) return player;
  const yaw = player.yaw - Math.sign(input.turn) * SNAP_TURN;
  const head = toWorld(player, input.head.position);
  const origin = sub(head, rotateY(input.head.position, yaw));
  const turned = { ...player, yaw, origin, turnHeld: true };
  return turned.hold ? { ...turned, hold: holdAt(turned, input, turned.hold.hand) } : turned;
}

const holdAt = (player: Player, input: BodyInput, hand: HandName): Hold => ({
  hand,
  anchor: toWorld(player, input.hands[hand].position),
});

/** Works out which hands are gripping. The most recent grip bears the weight. */
function updateHold(player: Player, input: BodyInput, surface: Surface): Player {
  const gripping = { ...player.gripping };
  let { hold, velocity } = player;
  for (const hand of HAND_NAMES) {
    const wantsGrip = input.hands[hand].grip;
    const justGrabbed =
      wantsGrip &&
      !gripping[hand] &&
      surface.distance(toWorld(player, input.hands[hand].position)) < GRAB_REACH;
    gripping[hand] = wantsGrip && (gripping[hand] || justGrabbed);
    if (justGrabbed) {
      // Catching hold stops a fall dead, so that it does not count against the next throw.
      if (!hold) velocity = ZERO;
      hold = holdAt(player, input, hand);
    }
  }
  if (hold && !gripping[hold.hand]) {
    const other: HandName = hold.hand === 'left' ? 'right' : 'left';
    hold = gripping[other] ? holdAt(player, input, other) : null;
    if (!hold) velocity = fling(velocity);
  }
  return { ...player, velocity, gripping, hold };
}

/** The throw a player gets from letting go while pulling themselves along at `pull`. */
function fling(pull: Vec3): Vec3 {
  const speed = length(pull) * FLING_BOOST;
  return scale(pull, speed > MAX_FLING_SPEED ? MAX_FLING_SPEED / length(pull) : FLING_BOOST);
}

function climb(player: Player, hold: Hold, input: BodyInput, surface: Surface, dt: number): Player {
  const pull = sub(hold.anchor, toWorld(player, input.hands[hold.hand].position));
  const origin = moveHead(player.origin, player, input, pull, surface);
  const measured = scale(sub(origin, player.origin), 1 / dt);
  const isSpeedingUp = length(measured) > length(player.velocity);
  const averagedOver = isSpeedingUp ? PULL_BUILDS_OVER : PULL_FADES_OVER;
  const velocity = lerp(player.velocity, measured, 1 - Math.exp(-dt / averagedOver));
  return { ...player, origin, velocity, mode: 'climbing' };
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

  /**
   * If the ground at `at` is a step up, which way whatever is above would push the player back off it.
   * Null if they can step up there, or need not.
   */
  const lowCeilingAt = (at: Vec3): Vec3 | null => {
    const ground = groundBelow(at);
    if (ground === null || ground <= at.y || ground - at.y > STEP_HEIGHT) return null;
    const above = vec3(at.x, ground, at.z);
    const push = pushOut(add(above, headOffset), surface);
    if (length(push) < TOUCHING) return null;
    const groundAfter = groundBelow(add(above, push));
    const isPushedOff = groundAfter === null || groundAfter < ground - TOUCHING;
    return isPushedOff || push.y < -TOUCHING ? push : null;
  };

  const advance = (from: Vec3, by: Vec3): Vec3 => {
    const to = add(from, by);
    return add(to, pushOut(add(to, headOffset), surface));
  };

  /** Where a stride along the ground leads, given that not every step up has room above it. */
  const strideFrom = (start: Vec3, by: Vec3): Vec3 => {
    const ahead = advance(start, by);
    const push = lowCeilingAt(ahead);
    if (!push) return ahead;
    // In a headset, a player can lean in where they could not walk. They must be able to walk out.
    if (lowCeilingAt(start)) return vec3(ahead.x, start.y, ahead.z);
    const away = normalize(horizontal(push), ZERO);
    const aside = advance(start, addScaled(by, away, Math.max(0, -dot(by, away))));
    return lowCeilingAt(aside) ? start : aside;
  };

  let origin = player.origin;
  let grounded = startedGrounded;
  const steps = Math.max(1, Math.ceil(length(move) / MAX_MOVE_STEP));
  const stride = scale(move, 1 / steps);
  const maxRise = (RISE_SPEED * dt) / steps;
  for (let i = 0; i < steps; i++) {
    origin = grounded ? strideFrom(origin, horizontal(stride)) : advance(origin, stride);
    // Still under something too low to stand up beneath, so there is no rising to the step either.
    if (grounded && lowCeilingAt(origin)) continue;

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
