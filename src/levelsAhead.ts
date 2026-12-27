import { generateLevel, type Level } from './core/world/level.ts';
import { buildLevelMesh, type LevelMesh } from './render/levelMesh.ts';

/** Where every run starts again after a death. */
const START_OF_RUN = 1;

export type BuiltLevel = Readonly<{ level: Level; mesh: LevelMesh }>;

export const buildLevel = (seed: number, number: number): BuiltLevel => {
  const level = generateLevel(seed, number);
  return { level, mesh: buildLevelMesh(level) };
};

/**
 * Has the levels that a player could be in next ready before they are, since building one takes many
 * frames. If one is needed sooner than that, it is built on the spot, and comes out the same.
 */
export class LevelsAhead {
  readonly #seed: number;
  readonly #request: (seed: number, number: number) => Promise<BuiltLevel>;
  readonly #ready = new Map<number, BuiltLevel>();
  readonly #requested = new Set<number>();
  /** The level the player is in. */
  #current = START_OF_RUN;
  readonly #meshes = new WeakMap<Level, LevelMesh>();

  /** `request` builds a level somewhere that holds nothing up. */
  constructor(seed: number, request: (seed: number, number: number) => Promise<BuiltLevel>) {
    this.#seed = seed;
    this.#request = request;
  }

  /** Hands over a level, and sets about building whatever could follow it. */
  take(number: number): Level {
    const { level, mesh } = this.#ready.get(number) ?? buildLevel(this.#seed, number);
    this.#current = number;
    this.#ready.delete(number);
    this.#forgetUnneeded();
    this.#meshes.set(level, mesh);
    void this.#prepare(START_OF_RUN);
    void this.#prepare(number + 1);
    return level;
  }

  meshOf(level: Level): LevelMesh {
    return this.#meshes.get(level) ?? buildLevelMesh(level);
  }

  async #prepare(number: number): Promise<void> {
    if (this.#ready.has(number) || this.#requested.has(number)) return;
    this.#requested.add(number);
    const built = await this.#request(this.#seed, number);
    this.#requested.delete(number);
    this.#ready.set(number, built);
    this.#forgetUnneeded();
  }

  /** Each takes megabytes, so only those that could come next are worth keeping. */
  #forgetUnneeded(): void {
    for (const number of this.#ready.keys()) {
      if (number !== START_OF_RUN && number !== this.#current + 1) this.#ready.delete(number);
    }
  }
}
