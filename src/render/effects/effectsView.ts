import { Group } from 'three';
import type { GameEvent } from '../../core/game.ts';
import type { Vec3 } from '../../core/math.ts';
import type { Paintball } from '../../core/paint/paintball.ts';
import { GRAVITY } from '../../core/player/tuning.ts';
import { createRng } from '../../core/rng.ts';
import { Particles } from '../../core/show/particles.ts';
import { muzzleDroplets, splash } from '../../core/show/splash.ts';
import { dustRing, landingRing, nearness } from '../../core/show/touchdown.ts';
import type { Muzzle } from '../body/bodyView.ts';
import { BlobsView } from './blobsView.ts';
import { DustView } from './dustView.ts';

const SEED = 11;

export type ShotScene = Readonly<{
  balls: readonly Paintball[];
  /** Where the rules fire paint from. */
  source: Vec3;
  /** Where it is seen to come from. */
  muzzle: Muzzle;
  /** How fast the player is moving. */
  carried: Vec3;
}>;

/** Paint in the air, and dust: the short-lived things that show what has just happened. */
export class EffectsView {
  readonly group = new Group();
  readonly #rng = createRng(SEED);
  readonly #droplets = new Particles({ capacity: 160, gravity: GRAVITY, drag: 1 });
  readonly #dust = new Particles({ capacity: 200, gravity: 0, drag: 3.2 });
  readonly #blobsView = new BlobsView();
  readonly #dustView = new DustView(this.#dust);
  /** Colours of shots fired since the last frame, whose droplets wait to know where the gun is. */
  #shots: number[] = [];

  constructor() {
    this.group.add(this.#blobsView.mesh, this.#dustView.mesh);
  }

  /** `head` is where the player is watching from, and `feet` where they stand. */
  react(event: GameEvent, head: Vec3, feet: Vec3): void {
    if (event.type === 'fired') {
      this.#shots.push(event.hue);
    } else if (event.type === 'splatted') {
      for (const droplet of splash(event, this.#rng)) this.#droplets.add(droplet);
    } else if (event.type === 'pieceLanded') {
      const strength = nearness(event.drop, head);
      if (strength === 0) return;
      for (const puff of dustRing(event.drop, strength, this.#rng)) this.#dust.add(puff);
    } else if (event.type === 'landed') {
      for (const puff of landingRing(feet, event.speed, this.#rng)) this.#dust.add(puff);
    } else if (event.type === 'levelStarted') {
      this.#droplets.clear();
      this.#dust.clear();
    }
  }

  update({ balls, source, muzzle, carried }: ShotScene, dt: number): void {
    this.#droplets.step(dt);
    this.#dust.step(dt);
    for (const hue of this.#shots) {
      for (const drop of muzzleDroplets(muzzle, carried, hue, this.#rng)) this.#droplets.add(drop);
    }
    this.#shots = [];
    this.#blobsView.update(balls, this.#droplets, source, muzzle.position);
    this.#dustView.update();
  }
}
