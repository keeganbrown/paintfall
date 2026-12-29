import { generateLevel, type Level } from './level/level.ts';
import type { CauseOfDeath, Journey } from './levelCard.ts';
import {
  add,
  clamp,
  distanceBetween,
  FORWARD,
  horizontal,
  length,
  normalize,
  rotate,
  rotateY,
  scale,
  sub,
  type Vec3,
  vec3,
  yawOf,
  ZERO,
} from './math.ts';
import { flyPaintball, MUZZLE_SPEED, type Paintball } from './paint/paintball.ts';
import { SplatStore } from './paint/splatStore.ts';
import { type BodyInput, HAND_NAMES, type HandName } from './player/bodyInput.ts';
import { headPosition, type Player, spawnPlayer, stepPlayer, toWorld } from './player/player.ts';
import { Lookout, nearestSafeSpot, RESCUE } from './rescue.ts';
import { createRng, type Rng } from './rng.ts';
import type { Drop } from './sky/drop.ts';
import { Skyfall } from './sky/skyfall.ts';
import type { Hunter } from './swarm/hunter.ts';
import { type Burst, Swarm } from './swarm/swarm.ts';
import type { Terrain } from './terrain/surface.ts';

/** Things that happened during a step which the shell may want to show, or make felt. */
export type GameEvent =
  | Readonly<{ type: 'fired'; hand: HandName; hue: number }>
  | Readonly<{ type: 'splatted'; position: Vec3; normal: Vec3; radius: number; hue: number }>
  | Readonly<{ type: 'gripped'; hand: HandName }>
  | Readonly<{ type: 'jumped' }>
  /** Let go of a hold while moving at `speed`. */
  | Readonly<{ type: 'thrown'; speed: number }>
  | Readonly<{ type: 'glideStarted' }>
  /** The player's feet met the ground, coming down at `speed`. */
  | Readonly<{ type: 'landed'; speed: number }>
  | Readonly<{ type: 'pieceLanded'; drop: Drop }>
  /** The sky has run out of pieces, and something worse has begun. */
  | Readonly<{ type: 'swarmBegan' }>
  /** One of the flock has peeled off, and is after the player. */
  | Readonly<{ type: 'hunterLeft'; hunter: Hunter }>
  | Readonly<{ type: 'hunterBurst'; burst: Burst }>
  /** One has knocked against whatever is between it and the player. */
  | Readonly<{ type: 'hunterKnocked'; at: Vec3 }>
  /** They were trapped with no way out, and are about to be put down somewhere close by. */
  | Readonly<{ type: 'rescued' }>
  | Readonly<{ type: 'levelCleared'; level: number }>
  | Readonly<{ type: 'died'; level: number; cause: CauseOfDeath }>
  | Readonly<{ type: 'levelStarted'; level: Level }>;

const FIRE_INTERVAL = 0.14;
/** Each shot nudges the colour along, so a trail of paint shows the order it was laid in. */
const HUE_STEP = 0.013;
const MIN_SPLAT_RADIUS = 0.5;
const SPLAT_RADIUS_SPREAD = 0.3;
/** Where a falling piece can hit the body, as fractions of eye height. */
const BODY_HEIGHTS = [0.15, 0.6, 1];
const EXIT_CENTER_HEIGHT = 1.2;
const EXIT_RADIUS = 1.4;
/** Nobody is put down this close to where something is about to land. */
const DANGER_CLEARANCE = 1.5;
/** Seconds for the darkness to lift after dying. */
const RECOVERY_TIME = 1;
/** For hurrying the sky along. */
const SKIP_STEP = 1 / 30;
/** Less room than this around the head means that something has come down on it. */
const HEADROOM = 0.3;

/**
 * One playthrough: a run of levels, each entered with all paint gone. Falling off the world is
 * death, as is being under something that falls from the sky. Death starts the run again from
 * the level it started at.
 */
export class Game {
  readonly #levelAt: (number: number) => Level;
  readonly #rng: Rng;
  /** Where every run starts, and starts again. */
  readonly #firstLevel: number;
  #level: Level;
  #sky: Skyfall;
  #swarm: Swarm;
  #paint: SplatStore;
  #player: Player;
  #balls: readonly Paintball[] = [];
  #journey: Journey;
  #levelStartedAt = 0;
  #lookout = new Lookout();
  #rescuedAt: number | null = null;
  #gunHand: HandName = 'right';
  #triggerHeld: Record<HandName, boolean> = { left: false, right: false };
  #reloadTime = 0;
  #hue: number;
  #time = 0;

  /** `levelAt` may be given to have levels built ahead of time. They must be the usual ones. */
  constructor(
    seed: number,
    levelNumber = 1,
    levelAt = (number: number): Level => generateLevel(seed, number),
  ) {
    this.#levelAt = levelAt;
    this.#firstLevel = levelNumber;
    this.#rng = createRng(seed);
    this.#hue = this.#rng.next();
    this.#level = levelAt(levelNumber);
    this.#sky = new Skyfall(this.#level);
    this.#swarm = new Swarm(this.#level, this.#sky.terrain);
    this.#paint = new SplatStore(this.#level.bounds);
    this.#player = spawnPlayer(this.#level.spawn);
    this.#journey = { cleared: 0, metres: 0, furthest: levelNumber, death: null };
  }

  get level(): Level {
    return this.#level;
  }
  /** Everything solid enough to stand on. */
  get surface(): Terrain {
    return this.#sky.terrain;
  }
  get sky(): Skyfall {
    return this.#sky;
  }
  /** What comes once everything in the sky has fallen. */
  get swarm(): Swarm {
    return this.#swarm;
  }
  get paint(): SplatStore {
    return this.#paint;
  }
  get player(): Player {
    return this.#player;
  }
  get balls(): readonly Paintball[] {
    return this.#balls;
  }
  get gunHand(): HandName {
    return this.#gunHand;
  }
  /** Colour of the last shot; the next will be one step along. */
  get hue(): number {
    return this.#hue;
  }
  get journey(): Journey {
    return this.#journey;
  }
  /** Seconds since this level began. */
  get levelTime(): number {
    return this.#time - this.#levelStartedAt;
  }
  /** How dark it has grown, from 0 to 1, as the player falls to their death; then it lifts. */
  get doom(): number {
    const { bounds, killY } = this.#level;
    const fallen = (bounds.min.y - this.#player.origin.y) / (bounds.min.y - killY);
    const recovering = this.#journey.death === null ? 0 : 1 - this.levelTime / RECOVERY_TIME;
    return clamp(Math.max(fallen, recovering), 0, 1);
  }
  /** Seconds since the player was found to be trapped, while they are being moved. */
  get rescueTime(): number | null {
    return this.#rescuedAt === null ? null : this.#time - this.#rescuedAt;
  }
  /** Seconds of simulated play. */
  get time(): number {
    return this.#time;
  }

  /** Turns a player who has only just arrived toward the exit, once it is known how they stand. */
  settleIn(input: BodyInput): void {
    if (this.#time === 0) this.#player = spawnFacingExit(this.#level, input);
  }

  step(input: BodyInput, dt: number): GameEvent[] {
    this.#time += dt;
    const events: GameEvent[] = [];
    this.#sky.advance(this.levelTime, this.#player);
    for (const drop of this.#sky.landed) events.push({ type: 'pieceLanded', drop });
    if (this.#rescuedAt === null && this.#sky.hits(this.#bodyPoints(input))) {
      this.#die('crushed', input, events);
      return events;
    }
    if (this.#stirSwarm(input, events)) {
      this.#die('swarmed', input, events);
      return events;
    }
    this.#movePlayer(input, dt, events);
    this.#watchOver(input, dt, events);
    this.#fireGun(input, dt, events);
    this.#paint.settle(this.levelTime);
    this.#flyBalls(dt, events);
    if (this.#hasReachedExit(input)) this.#clearLevel(input, events);
    else if (this.#player.origin.y < this.#level.killY) this.#die('fell', input, events);
    return events;
  }

  /**
   * For agents and tests, which cannot wait so long: has everything left in the sky fall at once,
   * harmlessly. A player with something on top of them is put on top of it. The swarm then begins, as
   * fierce as if it had been going for `seconds`.
   */
  skipToSwarm(input: BodyInput, seconds = 0): void {
    while (!this.#sky.isSpent) {
      this.#time += SKIP_STEP;
      this.#sky.advance(this.levelTime, this.#player);
    }
    this.#swarm.begin(this.levelTime, seconds);
    const { origin, yaw } = this.#player;
    const head = headPosition(this.#player, input);
    if (this.surface.distance(head) > HEADROOM) return;
    const y = this.surface.heightAt(head.x, head.z) ?? origin.y;
    this.#player = spawnPlayer(vec3(origin.x, y, origin.z), yaw);
  }

  /** Lets the swarm loose once the sky is empty, and says whether it has got the player. */
  #stirSwarm(input: BodyInput, events: GameEvent[]): boolean {
    const wasLoose = this.#swarm.isLoose;
    const hasBegun = this.#swarm.startedAt < Number.POSITIVE_INFINITY;
    if (this.#sky.isSpent && !hasBegun) this.#swarm.begin(this.levelTime);
    const head = headPosition(this.#player, input);
    const { origin, velocity, mode, yaw } = this.#player;
    const gaze = rotateY(rotate(input.head.orientation, FORWARD), yaw);
    const prey = { origin, velocity, mode, gaze };
    this.#swarm.advance(this.levelTime, head, prey, this.#rescuedAt !== null);
    if (this.#swarm.isLoose && !wasLoose) events.push({ type: 'swarmBegan' });
    for (const hunter of this.#swarm.left) events.push({ type: 'hunterLeft', hunter });
    for (const burst of this.#swarm.burst) events.push({ type: 'hunterBurst', burst });
    for (const { hasKnocked, at } of this.#swarm.hunters) {
      if (hasKnocked) events.push({ type: 'hunterKnocked', at: { ...at } });
    }
    return this.#swarm.hasStruck;
  }

  /** From just above the feet to the eyes. */
  #bodyPoints(input: BodyInput): Vec3[] {
    const head = headPosition(this.#player, input);
    return BODY_HEIGHTS.map((fraction) =>
      vec3(head.x, this.#player.origin.y + input.head.position.y * fraction, head.z),
    );
  }

  #movePlayer(input: BodyInput, dt: number, events: GameEvent[]): void {
    const before = this.#player;
    this.#player = stepPlayer(before, input, this.surface, dt);
    for (const hand of HAND_NAMES) {
      if (this.#player.gripping[hand] && !before.gripping[hand]) {
        events.push({ type: 'gripped', hand });
      }
    }
    const change = changeOfMovement(before, this.#player);
    if (change) events.push(change);
  }

  /** Gets a player who is truly trapped out of there, behind a moment of ink. */
  #watchOver(input: BodyInput, dt: number, events: GameEvent[]): void {
    const before = this.#rescuedAt === null ? null : this.#time - dt - this.#rescuedAt;
    if (before === null) {
      if (!this.#lookout.step(this.surface, this.#player, input, dt)) return;
      this.#rescuedAt = this.#time;
      events.push({ type: 'rescued' });
      return;
    }
    if (before < RESCUE.closing && before + dt >= RESCUE.closing) this.#putSomewhereSafe(input);
    if (before + dt >= RESCUE.closing + RESCUE.opening) this.#rescuedAt = null;
  }

  #putSomewhereSafe(input: BodyInput): void {
    const { exit, spawn } = this.#level;
    const head = headPosition(this.#player, input);
    const spot = nearestSafeSpot(head, input.head.position.y, {
      terrain: this.surface,
      goal: exit,
      isInDanger: (eyes) => this.#isInDanger(eyes, input.head.position.y),
    });
    const { yaw } = this.#player;
    const offset = rotateY(horizontal(input.head.position), yaw);
    this.#player = spawnPlayer(sub(spot ?? spawn, offset), yaw);
    this.#lookout = new Lookout();
  }

  /** Whether something is about to come down on someone standing with their eyes here. */
  #isInDanger(eyes: Vec3, eyeHeight: number): boolean {
    const standing = { origin: sub(eyes, vec3(0, eyeHeight, 0)), velocity: ZERO };
    return (
      this.#sky.threatTo(eyes, DANGER_CLEARANCE) !== null ||
      this.#swarm.warningTo(eyes, standing) !== null
    );
  }

  /** The gun jumps to whichever hand last pulled its trigger, freeing the other to climb. */
  #fireGun(input: BodyInput, dt: number, events: GameEvent[]): void {
    for (const hand of HAND_NAMES) {
      const pulled = input.hands[hand].trigger;
      if (pulled && !this.#triggerHeld[hand]) this.#gunHand = hand;
      this.#triggerHeld[hand] = pulled;
    }
    this.#reloadTime = Math.max(0, this.#reloadTime - dt);
    const hand = this.#gunHand;
    const { trigger, position, aim } = input.hands[hand];
    if (!trigger || this.#reloadTime > 0) return;

    this.#reloadTime = FIRE_INTERVAL;
    this.#hue = (this.#hue + HUE_STEP) % 1;
    const direction = rotateY(rotate(aim, FORWARD), this.#player.yaw);
    const ball: Paintball = {
      position: toWorld(this.#player, position),
      velocity: add(scale(direction, MUZZLE_SPEED), this.#player.velocity),
      hue: this.#hue,
      splatRadius: MIN_SPLAT_RADIUS + SPLAT_RADIUS_SPREAD * this.#rng.next(),
    };
    this.#balls = [...this.#balls, ball];
    events.push({ type: 'fired', hand, hue: this.#hue });
  }

  #flyBalls(dt: number, events: GameEvent[]): void {
    const stillFlying: Paintball[] = [];
    for (const ball of this.#balls) {
      const flight = flyPaintball(ball, this.#sky.targets, dt);
      const reached = flight.hit ? flight.position : flight.ball.position;
      const burst = this.#swarm.shoot(ball.position, reached, ball.hue);
      if (burst) {
        events.push({ type: 'hunterBurst', burst });
      } else if (flight.hit) {
        const { position, normal } = flight;
        const { splatRadius: radius, hue } = ball;
        const direction = normalize(ball.velocity);
        const at = this.levelTime;
        this.#paint.add({ ...this.#sky.hitAt(position), direction, radius, hue, at });
        events.push({ type: 'splatted', position, normal, radius, hue });
      } else if (flight.ball.position.y > this.#level.killY) {
        stillFlying.push(flight.ball);
      }
    }
    this.#balls = stillFlying;
  }

  #hasReachedExit(input: BodyInput): boolean {
    const door = add(this.#level.exit, vec3(0, EXIT_CENTER_HEIGHT, 0));
    return distanceBetween(headPosition(this.#player, input), door) < EXIT_RADIUS;
  }

  #clearLevel(input: BodyInput, events: GameEvent[]): void {
    const { number, spawn, exit } = this.#level;
    const { cleared, metres, furthest } = this.#journey;
    this.#journey = {
      cleared: cleared + 1,
      metres: metres + distanceBetween(spawn, exit),
      furthest: Math.max(furthest, number + 1),
      death: null,
    };
    events.push({ type: 'levelCleared', level: number });
    this.#startLevel(number + 1, input, events);
  }

  #die(cause: CauseOfDeath, input: BodyInput, events: GameEvent[]): void {
    const { number } = this.#level;
    this.#journey = { ...this.#journey, cleared: 0, metres: 0, death: { level: number, cause } };
    events.push({ type: 'died', level: number, cause });
    this.#startLevel(this.#firstLevel, input, events);
  }

  #startLevel(number: number, input: BodyInput, events: GameEvent[]): void {
    this.#level = this.#levelAt(number);
    this.#sky = new Skyfall(this.#level);
    this.#swarm = new Swarm(this.#level, this.#sky.terrain);
    this.#paint = new SplatStore(this.#level.bounds);
    this.#player = spawnFacingExit(this.#level, input);
    this.#levelStartedAt = this.#time;
    this.#balls = [];
    this.#lookout = new Lookout();
    this.#rescuedAt = null;
    events.push({ type: 'levelStarted', level: this.#level });
  }
}

/** Whichever way the player has turned, and wherever in their room they stand. */
function spawnFacingExit({ spawn, exit }: Level, { head }: BodyInput): Player {
  const { x, z } = sub(exit, spawn);
  const yaw = Math.atan2(-x, -z) - yawOf(head.orientation);
  return spawnPlayer(sub(spawn, rotateY(horizontal(head.position), yaw)), yaw);
}

/** What the player would feel happen between two steps, if anything. */
function changeOfMovement(before: Player, after: Player): GameEvent | null {
  if (before.mode === after.mode) return null;
  if (after.mode === 'gliding') return { type: 'glideStarted' };
  if (after.mode === 'grounded') {
    return { type: 'landed', speed: Math.max(0, -before.velocity.y) };
  }
  if (after.mode === 'climbing') return null;
  if (before.mode === 'climbing') return { type: 'thrown', speed: length(after.velocity) };
  return before.mode === 'grounded' && after.velocity.y > 0 ? { type: 'jumped' } : null;
}
