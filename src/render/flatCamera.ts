import { MathUtils, type PerspectiveCamera } from 'three';
import type { GameEvent } from '../core/game.ts';
import type { Vec3 } from '../core/math.ts';
import { length, rotateY, smoothstep, sub } from '../core/math.ts';
import type { Pose } from '../core/player/bodyInput.ts';
import type { Player } from '../core/player/player.ts';
import { GLIDE_SPEED, RUN_SPEED } from '../core/player/tuning.ts';
import { ease } from '../core/show/spring.ts';
import { heft, nearness } from '../core/show/touchdown.ts';
import { CALM, shake, stepTremor, type Tremor } from '../core/show/tremor.ts';
import { prefersReducedMotion } from './motionPreference.ts';

export const FIELD_OF_VIEW = 75;
/** The share of the view that is clear of its edges. */
const INSIDE = 0.9;
/** Degrees by which the view widens at a full glide. */
const GLIDE_WIDENING = 7;
const WIDENING_RATE = 2.2;

/**
 * The camera of a flat screen, which feels speed and nearby landings a little. A headset's camera is
 * the player's own head, and is never touched.
 */
export class FlatCamera {
  readonly #camera: PerspectiveCamera;
  #tremor: Tremor = CALM;
  #widening = 0;

  constructor(camera: PerspectiveCamera) {
    this.#camera = camera;
  }

  /** Half the width of the view, one metre away. */
  get halfWidth(): number {
    return Math.tan(MathUtils.degToRad(FIELD_OF_VIEW / 2)) * this.#camera.aspect;
  }

  /** What is well inside the view: half its width and height, one metre away. */
  get inView(): Readonly<{ halfWidth: number; halfHeight: number }> {
    const halfHeight = INSIDE * Math.tan(MathUtils.degToRad(FIELD_OF_VIEW / 2));
    return { halfWidth: halfHeight * this.#camera.aspect, halfHeight };
  }

  react(event: GameEvent, head: Vec3, yaw: number): void {
    if (event.type !== 'pieceLanded' || prefersReducedMotion) return;
    const strength = nearness(event.drop, head) ** 2 * (0.4 + 0.6 * heft(event.drop));
    const side = rotateY(sub(event.drop.at, head), -yaw).x < 0 ? 1 : -1;
    this.#tremor = shake(this.#tremor, strength, side);
  }

  update({ position: p, orientation: q }: Pose, { mode, velocity }: Player, dt: number): void {
    this.#tremor = stepTremor(this.#tremor, dt);
    const isRushing = mode === 'gliding' && !prefersReducedMotion;
    const rush = isRushing ? smoothstep(RUN_SPEED, GLIDE_SPEED, length(velocity)) : 0;
    this.#widening = ease(this.#widening, rush, WIDENING_RATE, dt);

    this.#camera.position.set(p.x, p.y + this.#tremor.lift.value, p.z);
    this.#camera.quaternion.set(q.x, q.y, q.z, q.w);
    this.#camera.rotateZ(this.#tremor.lean.value);
    const fov = FIELD_OF_VIEW + GLIDE_WIDENING * this.#widening;
    if (Math.abs(this.#camera.fov - fov) < 1e-3) return;
    this.#camera.fov = fov;
    this.#camera.updateProjectionMatrix();
  }
}
