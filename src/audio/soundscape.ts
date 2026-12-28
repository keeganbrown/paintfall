import type { Game, GameEvent } from '../core/game.ts';
import type { Quat, Vec3 } from '../core/math.ts';
import type { Cue } from '../core/player/senses.ts';
import type { Level } from '../core/world/level.ts';
import { Air } from './air.ts';
import { DoorHum } from './doorHum.ts';
import { soundsOf } from './foley.ts';
import { HunterSound } from './hunterSound.ts';
import { Kit } from './kit.ts';
import { BREATH, NOTE_PITCH } from './recipes.ts';
import { evenVolume, keyOf } from './scale.ts';
import { SkySound } from './skySound.ts';
import type { Stage } from './stage.ts';
import { SwarmHum } from './swarmHum.ts';

/** Leaves room for whatever ended the last level to be heard first. */
const BREATH_AFTER = 0.9;

/** The world stays hushed until this long after the last warning, so as not to flutter between them. */
const HUSH_SECONDS = 0.5;

/** The game, as far as it can be heard. */
export type Audible = Pick<Game, 'level' | 'sky' | 'levelTime' | 'doom'> &
  Readonly<{ swarm: Pick<Game['swarm'], 'isLoose' | 'intensity' | 'hunters'> }>;

/** Everything the player hears. */
export class Soundscape {
  readonly #stage: Stage;
  readonly #kit: Kit;
  readonly #sky: SkySound;
  readonly #air: Air;
  readonly #swarm: SwarmHum;
  readonly #hunters: HunterSound;
  #level: Level | null = null;
  #hum: DoorHum | null = null;
  #warnedAt = Number.NEGATIVE_INFINITY;

  constructor(stage: Stage) {
    this.#stage = stage;
    this.#kit = new Kit(stage);
    this.#sky = new SkySound(stage);
    this.#air = new Air(stage);
    this.#swarm = new SwarmHum(stage);
    this.#hunters = new HunterSound(stage);
  }

  /** Call every frame, with the player's head in the world and how fast it is flying. */
  update(game: Audible, head: Vec3, facing: Quat, airspeed: number): void {
    this.#stage.listenFrom(head, facing);
    this.#stage.muffle(game.doom);
    this.#stage.hush(this.#stage.context.currentTime - this.#warnedAt < HUSH_SECONDS);
    if (game.level !== this.#level) this.#enter(game.level);
    this.#hum?.update();
    this.#air.update(airspeed, game.doom);
    this.#sky.update(game.sky, game.levelTime);
    this.#swarm.update(game.swarm);
    this.#hunters.update(game.swarm.hunters, head);
  }

  /** Call when something happens. */
  hear(event: GameEvent | Cue): void {
    if (event.type === 'warned') this.#warnedAt = this.#stage.context.currentTime;
    for (const { recipe, ...playing } of soundsOf(event)) this.#kit.play(recipe, playing);
  }

  #enter(level: Level): void {
    const key = keyOf(level.number);
    this.#level = level;
    this.#hum?.stop();
    this.#hum = new DoorHum(this.#stage, level.exit, key);
    this.#kit.play(BREATH, {
      pitch: key / NOTE_PITCH,
      volume: evenVolume(key),
      after: BREATH_AFTER,
    });
  }
}
