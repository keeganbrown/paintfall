import { Color, InstancedMesh, Matrix4, MeshBasicMaterial, SphereGeometry } from 'three';
import type { Paintball } from '../core/paint/paintball.ts';
import { paintColor } from './palette.ts';

const CAPACITY = 128;
const RADIUS = 0.06;

/** Paintballs in flight. */
export class BallsView {
  readonly mesh = new InstancedMesh(
    new SphereGeometry(RADIUS, 12, 8),
    new MeshBasicMaterial(),
    CAPACITY,
  );
  readonly #matrix = new Matrix4();
  readonly #color = new Color();

  constructor() {
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.setColorAt(0, this.#color);
  }

  update(balls: readonly Paintball[]): void {
    const count = Math.min(balls.length, CAPACITY);
    this.mesh.count = count;
    for (let i = 0; i < count; i++) {
      const { position, hue } = balls[i] as Paintball;
      this.mesh.setMatrixAt(i, this.#matrix.makeTranslation(position.x, position.y, position.z));
      this.mesh.setColorAt(i, paintColor(hue, this.#color));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}
