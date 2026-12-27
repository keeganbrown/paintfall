import { BackSide, Mesh, MeshBasicMaterial, SphereGeometry } from 'three';
import type { Vec3 } from '../core/math.ts';
import { INK } from './palette.ts';

const RADIUS = 1;
/** Over the world and the player's hands, but under the level text. */
const RENDER_ORDER = 10;

/** Darkness that closes in around the player as they fall to their death. */
export class VeilView {
  readonly mesh = new Mesh(
    new SphereGeometry(RADIUS, 16, 12),
    new MeshBasicMaterial({ color: INK, side: BackSide, transparent: true, depthTest: false }),
  );

  constructor() {
    this.mesh.renderOrder = RENDER_ORDER;
  }

  update(darkness: number, head: Vec3): void {
    this.mesh.visible = darkness > 0;
    this.mesh.material.opacity = darkness;
    this.mesh.position.set(head.x, head.y, head.z);
  }
}
