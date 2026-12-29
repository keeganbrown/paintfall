import {
  BoxGeometry,
  type BufferGeometry,
  DoubleSide,
  ExtrudeGeometry,
  GLSL3,
  Mesh,
  ShaderMaterial,
  Shape,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { type DoorShape, heightOfOpening, outlineOf, type Point } from '../../core/doorway.ts';
import { sweep } from '../moulding.ts';
import { INK } from '../palette.ts';

/** Two shallow steps, the wider one below. They stop short of where the player goes through. */
const STEPS = [
  { height: 0.07, overhang: 0.34, depth: 1.36 },
  { height: 0.07, overhang: 0.17, depth: 0.96 },
];
export const THRESHOLD = STEPS.reduce((total, { height }) => total + height, 0);

/** Half of the section through the architrave: outward from the opening, and forward of its middle. */
const PROFILE_FRONT: readonly Point[] = [
  { x: 0, y: 0 },
  { x: 0, y: 0.1 },
  { x: 0.022, y: 0.1 },
  { x: 0.022, y: 0.135 },
  ...quarterRound({ x: 0.022, y: 0.135 }, 0.05),
  { x: 0.088, y: 0.185 },
  { x: 0.088, y: 0.17 },
  { x: 0.175, y: 0.17 },
  { x: 0.175, y: 0.2 },
  ...quarterRound({ x: 0.175, y: 0.2 }, 0.035),
  { x: 0.25, y: 0.235 },
  { x: 0.25, y: 0 },
];
const PROFILE: readonly Point[] = [
  ...PROFILE_FRONT,
  ...PROFILE_FRONT.slice(1, -1)
    .reverse()
    .map(({ x, y }) => ({ x, y: -y })),
  { x: 0, y: 0 },
];
const ARCHITRAVE_WIDTH = 0.25;

const FRIEZE = { height: 0.34, depth: 0.36 };
/** Slabs over the frieze, each standing further out than the one below. */
const CORNICE = [
  { height: 0.04, overhang: 0.03 },
  { height: 0.05, overhang: 0.075 },
  { height: 0.075, overhang: 0.14 },
];
const KEYSTONE = { foot: 0.3, top: 0.44, below: 0.03, above: 0.16, depth: 0.56 };

/** Kept from level to level, so that its shader is compiled only once. */
const lacquer = createLacquer();

/** Where the number goes: the middle of a surface facing the player, and how far it is from centre. */
export type Plaque = Readonly<{ y: number; z: number; height: number }>;

export type DoorFrame = Readonly<{
  mesh: Mesh<BufferGeometry, ShaderMaterial>;
  plaque: Plaque;
  /** Height of the very top, where the smoke leaves it, and how wide it is there. */
  top: number;
  topWidth: number;
}>;

/** The parts of the door that do not move, in ink, in one draw call. It is the same front and back. */
export function createDoorFrame(door: DoorShape): DoorFrame {
  const outerWidth = 2 * (door.halfWidth + ARCHITRAVE_WIDTH);
  const parts: BufferGeometry[] = [];
  let ground = 0;
  for (const { height, overhang, depth } of STEPS) {
    parts.push(slab(outerWidth + 2 * overhang, height, depth, ground));
    ground += height;
  }
  parts.push(sweep(PROFILE, outlineOf(door)).translate(0, THRESHOLD, 0));

  const crown = THRESHOLD + heightOfOpening(door);
  const head =
    door.head === 'lintel'
      ? entablature(outerWidth, crown + ARCHITRAVE_WIDTH)
      : keystone(crown + ARCHITRAVE_WIDTH);
  parts.push(...head.parts);
  const mesh = new Mesh(mergeGeometries(parts), lacquer);
  return { ...head, mesh };
}

type Head = Omit<DoorFrame, 'mesh'> & Readonly<{ parts: BufferGeometry[] }>;

/** A frieze and a cornice, over a flat lintel. */
function entablature(width: number, base: number): Head {
  const parts = [slab(width, FRIEZE.height, FRIEZE.depth, base)];
  let top = base + FRIEZE.height;
  for (const { height, overhang } of CORNICE) {
    parts.push(slab(width + 2 * overhang, height, FRIEZE.depth + 2 * overhang, top));
    top += height;
  }
  const plaque = { y: base + FRIEZE.height / 2, z: FRIEZE.depth / 2, height: FRIEZE.height };
  return { parts, plaque, top, topWidth: width };
}

/** A wedge at the crown of an arch. */
function keystone(crown: number): Head {
  const { foot, top, below, above, depth } = KEYSTONE;
  const [bottom, height] = [crown - ARCHITRAVE_WIDTH - below, ARCHITRAVE_WIDTH + below + above];
  const wedge = new Shape()
    .moveTo(-foot / 2, 0)
    .lineTo(foot / 2, 0)
    .lineTo(top / 2, height)
    .lineTo(-top / 2, height);
  const stone = new ExtrudeGeometry(wedge, { depth, bevelEnabled: false });
  stone.deleteAttribute('uv');
  return {
    parts: [stone.translate(0, bottom, -depth / 2)],
    plaque: { y: bottom + height / 2, z: depth / 2, height },
    top: bottom + height,
    topWidth: top,
  };
}

function slab(width: number, height: number, depth: number, bottom: number): BufferGeometry {
  const box = new BoxGeometry(width, height, depth).translate(0, bottom + height / 2, 0);
  box.deleteAttribute('uv');
  return box.toNonIndexed();
}

/** Points along a quarter circle that bulges forward, from its foot to where it lies flat. */
function quarterRound({ x, y }: Point, radius: number): Point[] {
  return [1, 2, 3, 4, 5].map((step) => {
    const angle = (step / 5) * (Math.PI / 2);
    return { x: x + radius * (1 - Math.cos(angle)), y: y + radius * Math.sin(angle) };
  });
}

/**
 * Ink with a skin on it. Its shape shows only in how it catches the white all around: faintly where it
 * faces up, and more where it is seen edge on, so the sheen slides as the player moves.
 */
function createLacquer(): ShaderMaterial {
  return new ShaderMaterial({
    glslVersion: GLSL3,
    side: DoubleSide,
    uniforms: { uInk: { value: INK } },
    vertexShader: /* glsl */ `
      out vec3 vNormal;
      out vec3 vToEye;
      void main() {
        vec4 place = modelMatrix * vec4(position, 1.0);
        vNormal = mat3(modelMatrix) * normal;
        vToEye = cameraPosition - place.xyz;
        gl_Position = projectionMatrix * viewMatrix * place;
      }
    `,
    fragmentShader: /* glsl */ `
      precision highp float;
      in vec3 vNormal;
      in vec3 vToEye;
      out vec4 fragColor;
      uniform vec3 uInk;
      const vec3 SKIN = vec3(0.92, 0.9, 1.15);

      void main() {
        vec3 normal = normalize(vNormal);
        vec3 toEye = normalize(vToEye);
        float edgeOn = 1.0 - min(abs(dot(normal, toEye)), 1.0);
        float sheen = 0.02 * max(normal.y, 0.0) + 0.012 * abs(normal.x) + 0.13 * pow(edgeOn, 5.0);
        // Mouldings are only broken lines from further off, where plain ink reads better.
        float detail = 1.0 - smoothstep(18.0, 45.0, length(vToEye));
        fragColor = linearToOutputTexel(vec4(uInk + sheen * detail * SKIN, 1.0));
      }
    `,
  });
}
