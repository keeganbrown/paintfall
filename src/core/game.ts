import { add, distanceBetween, FORWARD, rotate, rotateY, scale, type Vec3, vec3 } from './math.ts';
import { flyPaintball, MUZZLE_SPEED, type Paintball } from './paint/paintball.ts';
import { SplatStore } from './paint/splatStore.ts';
import { type BodyInput, HAND_NAMES, type HandName } from './player/bodyInput.ts';
import { headPosition, type Player, spawnPlayer, stepPlayer, toWorld } from './player/player.ts';
import { createRng, type Rng } from './rng.ts';
import { generateLevel, type Level } from './world/level.ts';
import { createSurface, type Surface } from './world/surface.ts';

/** Things that happened during a step which the shell may want to show, or make felt. */
export type GameEvent =
  | Readonly<{ type: 'fired'; hand: HandName }>
  | Readonly<{ type: 'splatted'; position: Vec3 }>
  | Readonly<{ type: 'gripped'; hand: HandName }>
  | Readonly<{ type: 'fellIntoChasm' }>
  | Readonly<{ type: 'levelStarted'; level: Level }>;

const FIRE_INTERVAL = 0.14;
/** Each shot nudges the colour along, so a trail of paint shows the order it was laid in. */
const HUE_STEP = 0.013;
const MIN_SPLAT_RADIUS = 0.5;
const SPLAT_RADIUS_SPREAD = 0.3;
const EXIT_CENTER_HEIGHT = 1.2;
const EXIT_RADIUS = 1.4;

/** One playthrough: a run of levels, each entered with all paint gone. */
export class Game {
  readonly #seed: number;
  readonly #rng: Rng;
  #level: Level;
  #surface: Surface;
  #paint: SplatStore;
  #player: Player;
  #balls: readonly Paintball[] = [];
  #lastFooting: Vec3;
  #gunHand: HandName = 'right';
  #triggerHeld: Record<HandName, boolean> = { left: false, right: false };
  #reloadTime = 0;
  #hue: number;
  #time = 0;

  constructor(seed: number, levelNumber = 1) {
    this.#seed = seed;
    this.#rng = createRng(seed);
    this.#hue = this.#rng.next();
    this.#level = generateLevel(seed, levelNumber);
    this.#surface = createSurface(this.#level.solids);
    this.#paint = new SplatStore(this.#level.bounds);
    this.#player = spawnPlayer(this.#level.spawn);
    this.#lastFooting = this.#level.spawn;
  }

  get level(): Level {
    return this.#level;
  }
  get surface(): Surface {
    return this.#surface;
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
  /** Seconds of simulated play. */
  get time(): number {
    return this.#time;
  }

  step(input: BodyInput, dt: number): GameEvent[] {
    this.#time += dt;
    const events: GameEvent[] = [];
    this.#movePlayer(input, dt, events);
    this.#fireGun(input, dt, events);
    this.#flyBalls(dt, events);
    if (this.#hasReachedExit(input)) this.#startLevel(this.#level.number + 1, events);
    return events;
  }

  #movePlayer(input: BodyInput, dt: number, events: GameEvent[]): void {
    const before = this.#player;
    this.#player = stepPlayer(before, input, this.#surface, dt);
    for (const hand of HAND_NAMES) {
      if (this.#player.gripping[hand] && !before.gripping[hand]) {
        events.push({ type: 'gripped', hand });
      }
    }
    if (this.#player.mode === 'grounded') {
      this.#lastFooting = this.#player.origin;
    } else if (this.#player.origin.y < this.#level.killY) {
      this.#player = spawnPlayer(this.#lastFooting, this.#player.yaw);
      events.push({ type: 'fellIntoChasm' });
    }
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
    events.push({ type: 'fired', hand });
  }

  #flyBalls(dt: number, events: GameEvent[]): void {
    const stillFlying: Paintball[] = [];
    for (const ball of this.#balls) {
      const flight = flyPaintball(ball, this.#surface, dt);
      if (flight.hit) {
        const { position, normal } = flight;
        this.#paint.add({ position, normal, radius: ball.splatRadius, hue: ball.hue });
        events.push({ type: 'splatted', position });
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

  #startLevel(number: number, events: GameEvent[]): void {
    this.#level = generateLevel(this.#seed, number);
    this.#surface = createSurface(this.#level.solids);
    this.#paint = new SplatStore(this.#level.bounds);
    this.#player = spawnPlayer(this.#level.spawn);
    this.#lastFooting = this.#level.spawn;
    this.#balls = [];
    events.push({ type: 'levelStarted', level: this.#level });
  }
}
