import { type Narrowing, OPEN, stepNarrowing } from './comfort.ts';
import type { Game } from './game.ts';
import { horizontal, length, sub, type Vec3 } from './math.ts';
import type { BodyInput } from './player/bodyInput.ts';
import { type Gait, STANDING, stepGait } from './player/gait.ts';
import type { Player } from './player/player.ts';
import { type Cue, Senses } from './senses.ts';
import { easeFooting, type Footing, LEVEL } from './show/footing.ts';

/** What the player was and where, before a step of the game. */
type Before = Pick<Game, 'player' | 'level'>;

/** What it is like to be carried along by the game: it follows the rules, but never affects them. */
export class Ride {
  readonly #senses = new Senses();
  #gait: Gait = STANDING;
  #footing: Footing = LEVEL;
  #narrowing: Narrowing = OPEN;

  get gait(): Gait {
    return this.#gait;
  }
  /** How far the view is below or above where the player is, as it catches up with a step. */
  get footing(): Footing {
    return this.#footing;
  }
  /** How far the view closes in for comfort, for those who want that. */
  get narrowing(): Narrowing {
    return this.#narrowing;
  }
  get airspeed(): number {
    return this.#senses.airspeed;
  }

  /** Catches up with a step of the game, and says what there is to feel. */
  step(before: Before, game: Game, input: BodyInput, dt: number): Cue[] {
    const { player } = game;
    const isElsewhere = game.level !== before.level;
    const groundSpeed = groundSpeedOf(player, before.player.origin, dt);
    this.#gait = stepGait(this.#gait, groundSpeed, dt);
    const motion = {
      speed: player.mode === 'grounded' ? groundSpeed : length(player.velocity),
      isClimbing: player.mode === 'climbing',
      turned: isElsewhere ? 0 : player.yaw - before.player.yaw,
    };
    this.#narrowing = stepNarrowing(isElsewhere ? OPEN : this.#narrowing, motion, dt);
    this.#footing = isElsewhere ? LEVEL : easeFooting(this.#footing, before.player, player, dt);
    return this.#senses.step(game, input, this.#gait, dt);
  }
}

/** How fast the player really moved: walking into a wall is not walking. */
function groundSpeedOf({ mode, origin, velocity }: Player, before: Vec3, dt: number): number {
  if (mode !== 'grounded') return 0;
  return Math.min(length(horizontal(velocity)), length(horizontal(sub(origin, before))) / dt);
}
