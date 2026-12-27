import { CanvasTexture, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from 'three';
import type { Vec3 } from '../core/math.ts';

const SIZE = { width: 1024, height: 640 };
const WIDTH_METRES = 1.5;

const LINES: readonly (readonly [string, string])[] = [
  ['Trigger', 'shoot paint'],
  ['Grip near anything', 'grab it, and climb'],
  ['Arms out while falling', 'glide'],
  ['Dip a hand', 'steer'],
  ['Left stick / right stick', 'walk / turn'],
  ['Click left stick', 'run'],
  ['A or X', 'jump'],
];

/** VR players cannot see the web page, so the controls hang in the air beside the first spawn. */
export function createSignView(spawn: Vec3): Mesh {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE.width;
  canvas.height = SIZE.height;
  const context = canvas.getContext('2d');
  if (context) drawLines(context);

  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 4;
  const geometry = new PlaneGeometry(WIDTH_METRES, (WIDTH_METRES * SIZE.height) / SIZE.width);
  const sign = new Mesh(geometry, new MeshBasicMaterial({ map: texture, transparent: true }));
  sign.position.set(spawn.x - 1.3, spawn.y + 1.5, spawn.z - 1.7);
  sign.rotation.y = 0.65;
  return sign;
}

function drawLines(context: CanvasRenderingContext2D): void {
  const rowHeight = SIZE.height / LINES.length;
  context.textBaseline = 'middle';
  LINES.forEach(([control, effect], row) => {
    const y = (row + 0.5) * rowHeight;
    context.fillStyle = '#15141a';
    context.font = '600 44px system-ui, sans-serif';
    context.textAlign = 'right';
    context.fillText(control, 530, y);
    context.fillStyle = '#6a6875';
    context.font = '400 44px system-ui, sans-serif';
    context.textAlign = 'left';
    context.fillText(effect, 560, y);
  });
}
