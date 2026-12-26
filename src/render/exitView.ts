import {
  BoxGeometry,
  CylinderGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
} from 'three';
import type { Vec3 } from '../core/math.ts';
import { INK } from './palette.ts';

const DOOR = { width: 1.5, height: 2.6, frame: 0.18 };
const BEAM = { radius: 0.45, height: 70, opacity: 0.55 };

/** The one thing visible in the white: an ink-black doorway under a column of smoke. */
export function createExitView(floor: Vec3): Group {
  const ink = new MeshBasicMaterial({ color: INK });
  const post = new BoxGeometry(DOOR.frame, DOOR.height, 0.5);
  const lintel = new BoxGeometry(DOOR.width + DOOR.frame, DOOR.frame, 0.5);
  const doorway = new BoxGeometry(DOOR.width, DOOR.height, 0.06);

  const left = new Mesh(post, ink);
  left.position.set(-DOOR.width / 2, DOOR.height / 2, 0);
  const right = new Mesh(post, ink);
  right.position.set(DOOR.width / 2, DOOR.height / 2, 0);
  const top = new Mesh(lintel, ink);
  top.position.set(0, DOOR.height, 0);
  const portal = new Mesh(doorway, ink);
  portal.position.set(0, DOOR.height / 2, 0);

  const group = new Group();
  group.add(left, right, top, portal, createBeam());
  group.position.set(floor.x, floor.y, floor.z);
  return group;
}

function createBeam(): Mesh {
  const geometry = new CylinderGeometry(BEAM.radius, BEAM.radius, BEAM.height, 16, 1, true);
  const heights = geometry.getAttribute('position');
  const colors: number[] = [];
  for (let i = 0; i < heights.count; i++) {
    const isBase = heights.getY(i) < 0;
    colors.push(1, 1, 1, isBase ? BEAM.opacity : 0);
  }
  geometry.setAttribute('color', new Float32BufferAttribute(colors, 4));
  const material = new MeshBasicMaterial({
    color: INK,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
  });
  const beam = new Mesh(geometry, material);
  beam.position.y = DOOR.height + BEAM.height / 2;
  return beam;
}
