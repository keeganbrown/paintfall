import {
  add,
  addScaled,
  approach,
  approachVec,
  dot,
  fromYawPitch,
  horizontal,
  length,
  lerp,
  multiply,
  normalize,
  type Quat,
  rotateY,
  scale,
  sub,
  UP,
  type Vec3,
  vec3,
  yawOf,
  ZERO,
} from '../math.ts';
import { raycast, type Surface } from '../terrain/surface.ts';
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
  TAKEOVER_ACCELERATION,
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
  /** Where the head was, in the world. Null until they have moved. */
  head: Vec3 | null;
  /**
   * Standing where there is no room for the head, as happens in a headset when someone ducks in under
   * something and stands up. Until they are out from under it, only their legs bump into things.
   */
  isStooping: boolean;
  /** Going wherever they threw themselves on letting go of a hold. Unlike a jump, wings can cut it short. */
  isThrown: boolean;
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
    head: null,
    isStooping: false,
    isThrown: false,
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
/** Metres per second away from where the wings point that nobody would notice. */
const ON_COURSE = 0.01;
/** Overlaps smaller than this are only rounding. */
const TOUCHING = 0.01;
/** The head is out of room if it overlaps something by more than this, whatever is tried. */
const SQUEEZED = 0.04;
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
  const followed = followHead(player, input, surface);
  const turned = applySnapTurn(followed, input);
  const held = updateHold(turned, input, surface);
  const moved = held.hold
    ? climb(held, held.hold, input, surface, dt)
    : roam(held, input, surface, dt);
  const head = headPosition(moved, input);
  // Should some measurement ever go wrong, better to stand still for a moment than to be lost for good.
  if (!Number.isFinite(length(head))) return { ...player, velocity: ZERO, head: null };
  return { ...moved, head, jumpHeld: input.jump };
}

/**
 * Catches up with a head that has really moved, in the player's room. It is followed in short steps, so
 * that however fast it went, or for however long nobody was looking, it never ends up beyond a wall.
 */
function followHead(player: Player, input: BodyInput, surface: Surface): Player {
  const there = headPosition(player, input);
  if (!player.head || player.isStooping) return player;
  const travelled = sub(there, player.head);
  const steps = Math.ceil(length(travelled) / MAX_MOVE_STEP);
  if (steps <= 1) return player;
  let head = player.head;
  for (let i = 0; i < steps; i++) {
    const next = addScaled(head, travelled, 1 / steps);
    const clear = add(next, pushOut(next, surface));
    if (surface.distance(clear) <= 0) break;
    head = clear;
  }
  return { ...player, origin: add(player.origin, sub(head, there)) };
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
  let { hold, velocity, isThrown } = player;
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
      isThrown = false;
    }
  }
  if (hold && !gripping[hold.hand]) {
    const other: HandName = hold.hand === 'left' ? 'right' : 'left';
    hold = gripping[other] ? holdAt(player, input, other) : null;
    if (!hold) {
      velocity = fling(velocity);
      isThrown = true;
    }
  }
  return { ...player, velocity, gripping, hold, isThrown };
}

/** The throw a player gets from letting go while pulling themselves along at `pull`. */
function fling(pull: Vec3): Vec3 {
  const speed = length(pull) * FLING_BOOST;
  return scale(pull, speed > MAX_FLING_SPEED ? MAX_FLING_SPEED / length(pull) : FLING_BOOST);
}

function climb(player: Player, hold: Hold, input: BodyInput, surface: Surface, dt: number): Player {
  const pull = sub(hold.anchor, toWorld(player, input.hands[hold.hand].position));
  const origin = player.isStooping
    ? easeOut(player, input, pull, surface)
    : moveHead(player.origin, player, input, pull, surface);
  const measured = scale(sub(origin, player.origin), 1 / dt);
  const isSpeedingUp = length(measured) > length(player.velocity);
  const averagedOver = isSpeedingUp ? PULL_BUILDS_OVER : PULL_FADES_OVER;
  const velocity = lerp(player.velocity, measured, 1 - Math.exp(-dt / averagedOver));
  const isStooping = player.isStooping && hasNoRoom({ ...player, origin }, input, surface);
  return { ...player, origin, velocity, isStooping, mode: 'climbing' };
}

/** Whether the head overlaps something here. */
const hasNoRoom = (player: Player, input: BodyInput, surface: Surface): boolean =>
  surface.distance(headPosition(player, input)) < BODY_RADIUS - SQUEEZED;

/** Someone with no room for their head may pull themselves along only if it gives them more. */
function easeOut(player: Player, input: BodyInput, move: Vec3, surface: Surface): Vec3 {
  const headOffset = rotateY(input.head.position, player.yaw);
  let origin = player.origin;
  const steps = Math.max(1, Math.ceil(length(move) / MAX_MOVE_STEP));
  for (let i = 0; i < steps; i++) {
    const next = addScaled(origin, move, 1 / steps);
    const room = surface.distance(add(next, headOffset));
    if (room < surface.distance(add(origin, headOffset))) break;
    origin = next;
  }
  return origin;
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
  const canFly = player.isThrown || player.mode === 'gliding' || player.velocity.y < 0;
  const wings = canFly && !grounded ? glideDirection(input) : null;

  let velocity: Vec3;
  let { isThrown } = player;
  if (wings) {
    const direction = rotateY(wings, player.yaw);
    const drift = isThrown ? straighten(player.velocity, direction, dt) : player.velocity;
    velocity = glideVelocity(drift, direction, dt);
    isThrown &&= length(astray(drift, direction)) > ON_COURSE;
  } else if (grounded) velocity = strideVelocity(player, input);
  else velocity = fallVelocity(player, input, jumping, dt);

  const move = scale(velocity, dt);
  const moved =
    player.isStooping && grounded
      ? stoopAlong(player, input, move, surface)
      : moveBody(player, input, move, surface, grounded, dt);
  const { origin } = moved;
  if (moved.grounded) {
    const isStooping = hasNoRoom({ ...player, origin }, input, surface);
    velocity = horizontal(velocity);
    return { ...player, origin, velocity, isStooping, isThrown: false, mode: 'grounded' };
  }
  const mode = wings ? 'gliding' : 'airborne';
  return { ...player, origin, velocity, isStooping: false, isThrown, mode };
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

/** Whatever part of a horizontal movement is not toward `direction`. */
function astray(velocity: Vec3, direction: Vec3): Vec3 {
  const drift = horizontal(velocity);
  return addScaled(drift, direction, -Math.max(0, dot(drift, direction)));
}

/** Loses the part of a throw that is not the way the wings point, and keeps the rest. */
function straighten(velocity: Vec3, direction: Vec3, dt: number): Vec3 {
  const wrong = astray(velocity, direction);
  const left = approachVec(wrong, ZERO, TAKEOVER_ACCELERATION * dt);
  return add(velocity, sub(left, wrong));
}

function glideVelocity(before: Vec3, direction: Vec3, dt: number): Vec3 {
  const gain = GLIDE_ACCELERATION * dt;
  const cruise = approachVec(horizontal(before), scale(direction, GLIDE_SPEED), gain);
  // Opening the wings arrests a fall faster than it builds forward speed.
  const vy = approach(before.y, -GLIDE_SINK, 2 * gain);
  return vec3(cruise.x, vy, cruise.z);
}

/** Moves someone whose head is somewhere it does not fit: wherever their legs can go, with feet on the ground. */
function stoopAlong(
  player: Player,
  input: BodyInput,
  move: Vec3,
  surface: Surface,
): { origin: Vec3; grounded: boolean } {
  const headOffset = rotateY(input.head.position, player.yaw);
  const legOffset = vec3(headOffset.x, LEG_CENTER, headOffset.z);
  let { origin } = player;
  const steps = Math.max(1, Math.ceil(length(move) / MAX_MOVE_STEP));
  for (let i = 0; i < steps; i++) {
    const legs = add(addScaled(origin, move, 1 / steps), legOffset);
    const clear = add(legs, pushOut(legs, surface));
    const drop = raycast(surface, clear, DOWN, LEG_CENTER + GROUND_STICK);
    if (drop === null) return { origin: sub(clear, legOffset), grounded: false };
    if (surface.distance(clear) < BODY_RADIUS - SQUEEZED) break;
    origin = add(sub(clear, legOffset), vec3(0, LEG_CENTER - drop, 0));
  }
  return { origin, grounded: true };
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
   * If there is no room for the head above the ground at `at`, or above a step up there, which way
   * whatever is in the way would push the player back. Null if there is room.
   */
  const lowCeilingAt = (at: Vec3): Vec3 | null => {
    const ground = groundBelow(at);
    if (ground === null || Math.abs(ground - at.y) > STEP_HEIGHT) return null;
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

  /** How much room the head has, up to as much as it needs. */
  const roomAt = (at: Vec3): number =>
    Math.min(surface.distance(add(at, headOffset)), BODY_RADIUS - TOUCHING);

  let origin = player.origin;
  let grounded = startedGrounded;
  const steps = Math.max(1, Math.ceil(length(move) / MAX_MOVE_STEP));
  const stride = scale(move, 1 / steps);
  const maxRise = (RISE_SPEED * dt) / steps;
  for (let i = 0; i < steps; i++) {
    const start = origin;
    origin = grounded ? strideFrom(origin, horizontal(stride)) : advance(origin, stride);
    // Still under something too low to stand up beneath, so there is no rising to the step either.
    if (grounded && lowCeilingAt(origin)) {
      if (roomAt(origin) < roomAt(start)) origin = start;
      continue;
    }

    const ground = groundBelow(origin);
    const hoistingOntoLedge = ground !== null && ground - origin.y > STEP_HEIGHT;
    if (!hoistingOntoLedge) {
      const footed = add(origin, pushOut(add(origin, legOffset), surface));
      if (roomAt(footed) >= roomAt(origin) || footed.y <= origin.y) origin = footed;
    }

    const reach = grounded ? GROUND_STICK : 0;
    const isTouchingGround = ground !== null && move.y <= 0 && ground >= origin.y - reach;
    if (isTouchingGround) {
      const isLanding = !grounded && !hoistingOntoLedge;
      const y = isLanding ? ground : Math.min(ground, origin.y + maxRise);
      const risen = vec3(origin.x, y, origin.z);
      // Not up into whatever is overhead.
      if (y <= origin.y || roomAt(risen) >= roomAt(origin)) origin = risen;
    }
    // A stick alone never gets anyone into a tighter spot than they were in.
    if (grounded && roomAt(origin) < roomAt(start)) origin = start;
    grounded = isTouchingGround;
  }
  return { origin, grounded };
}

export const headPosition = (player: Player, input: BodyInput): Vec3 =>
  toWorld(player, input.head.position);

/** Which way someone is facing in the world, however they have turned in their room. */
export const facingOf = ({ yaw }: Player, { head }: BodyInput): Quat =>
  multiply(fromYawPitch(yaw, 0), head.orientation);
