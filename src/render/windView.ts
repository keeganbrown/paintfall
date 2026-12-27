import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments } from 'three';
import { addScaled, length, type Vec3, vec3 } from '../core/math.ts';
import { GLIDE_SPEED, WALK_SPEED } from '../core/player/tuning.ts';

const STREAKS = 90;
/** Streaks fill a cube this wide, centred on the head, and wrap around as it moves. */
const RANGE = 14;
const MIN_SPEED = WALK_SPEED;
const FULL_SPEED = GLIDE_SPEED;
const MAX_OPACITY = 0.35;
/** Seconds of travel each streak spans. */
const TRAIL = 0.07;

/**
 * Streaks of air rushing past. In a blank white world nothing else shows that you are moving, so
 * without these running and gliding feel like standing still.
 */
export class WindView {
  readonly lines: LineSegments<BufferGeometry, LineBasicMaterial>;
  readonly #anchors: readonly Vec3[];
  readonly #positions = new BufferAttribute(new Float32Array(STREAKS * 2 * 3), 3);

  constructor() {
    const coordinate = (): number => Math.random() * RANGE;
    this.#anchors = Array.from({ length: STREAKS }, () =>
      vec3(coordinate(), coordinate(), coordinate()),
    );
    const geometry = new BufferGeometry().setAttribute('position', this.#positions);
    const material = new LineBasicMaterial({ color: 0x8a8996, transparent: true });
    this.lines = new LineSegments(geometry, material);
    this.lines.frustumCulled = false;
  }

  update(head: Vec3, velocity: Vec3, isClimbing: boolean): void {
    const strength = (length(velocity) - MIN_SPEED) / (FULL_SPEED - MIN_SPEED);
    this.lines.visible = !isClimbing && strength > 0;
    if (!this.lines.visible) return;
    this.lines.material.opacity = Math.min(1, strength) * MAX_OPACITY;

    this.#anchors.forEach((anchor, i) => {
      const start = vec3(
        wrapNear(anchor.x, head.x),
        wrapNear(anchor.y, head.y),
        wrapNear(anchor.z, head.z),
      );
      const end = addScaled(start, velocity, TRAIL);
      this.#positions.setXYZ(2 * i, start.x, start.y, start.z);
      this.#positions.setXYZ(2 * i + 1, end.x, end.y, end.z);
    });
    this.#positions.needsUpdate = true;
  }
}

/** The copy of a repeating coordinate that falls within half a range of `center`. */
const wrapNear = (value: number, center: number): number =>
  value + RANGE * Math.round((center - value) / RANGE);
