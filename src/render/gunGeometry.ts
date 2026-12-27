import {
  type BufferGeometry,
  CatmullRomCurve3,
  Float32BufferAttribute,
  SphereGeometry,
  TubeGeometry,
  Vector3,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { FIST_PITCH } from '../core/show/handPlacement.ts';
import { NEVER_DIPPED, type Ring, ring, smoothed, tube } from './tube.ts';

/**
 * The paint gun, modelled on an airbrush: a slim lacquered barrel with a glass bulb of paint on top.
 * The origin is where the hand holds it, and it points along -Z. Metres. It is made to fit the hand
 * as posed in `gunGrip.ts`, and a test holds the two together.
 */

/** Height of the barrel above the hand: just clear of the thumb. */
const BARREL_Y = 0.059;
const MUZZLE_Z = -0.206;
/** The tip is always wet, for this many metres. */
const WET_TIP = 0.011;
const SIDES = 36;

export const HOPPER_RADIUS = 0.0245;
export const HOPPER_AT = new Vector3(0, BARREL_Y + 0.0455, -0.04);
export const MUZZLE = new Vector3(0, BARREL_Y, MUZZLE_Z);

type Outline = readonly (readonly [z: number, radius: number])[];

/** Half-widths along the barrel, from the back of the gun to the collar. */
const BARREL: Outline = [
  [0.046, 0],
  [0.0455, 0.0035],
  [0.0435, 0.0066],
  [0.038, 0.01],
  [0.028, 0.0128],
  [0.012, 0.0148],
  [-0.01, 0.0158],
  [-0.035, 0.0156],
  [-0.06, 0.0144],
  [-0.085, 0.0123],
  [-0.104, 0.0104],
];
/** And on from there to the muzzle, and a little way back up inside. */
const NOZZLE: Outline = [
  [-0.1045, 0.0116],
  [-0.1065, 0.0123],
  [-0.1115, 0.0123],
  [-0.1135, 0.0116],
  [-0.114, 0.0092],
  [-0.137, 0.0078],
  [-0.168, 0.0064],
  [-0.193, 0.0058],
  [-0.1945, 0.0072],
  [-0.197, 0.0079],
  [-0.202, 0.0077],
  [-0.2055, 0.0066],
  [MUZZLE_Z, 0.0054],
  [-0.2045, 0.0044],
  [-0.196, 0.004],
  [-0.196, 0],
];

function barrel(): BufferGeometry {
  const rings = (outline: Outline): Ring[] =>
    outline.map(([z, radius]) => ({
      ...ring(z, radius),
      dip: Math.min(NEVER_DIPPED, (z - MUZZLE_Z) / WET_TIP),
    }));
  return tube([...smoothed(rings(BARREL)), ...rings(NOZZLE)], SIDES).translate(0, BARREL_Y, 0);
}

/** Slung under the barrel, to carry the grip, trigger and guard. */
const frame = (): BufferGeometry =>
  tube(
    smoothed([
      ring(0.018, 0, 0, BARREL_Y - 0.012, 3),
      ring(0.017, 0.005, 0.004, BARREL_Y - 0.012, 3),
      ring(0.012, 0.0082, 0.0072, BARREL_Y - 0.0135, 3),
      ring(0, 0.0092, 0.0092, BARREL_Y - 0.0145, 3),
      ring(-0.03, 0.0088, 0.0088, BARREL_Y - 0.0142, 3),
      ring(-0.07, 0.0074, 0.0074, BARREL_Y - 0.0132, 3),
      ring(-0.09, 0.0062, 0.0058, BARREL_Y - 0.0122, 3),
      ring(-0.098, 0.0045, 0.0036, BARREL_Y - 0.0112, 3),
      ring(-0.1, 0, 0, BARREL_Y - 0.011, 3),
    ]),
    SIDES,
  );

/** Leans to sit square in the fist, and swells toward the heel. */
const grip = (): BufferGeometry =>
  tube(
    smoothed([
      ring(0.054, 0.0088, 0.016, 0.004),
      ring(0.044, 0.0092, 0.0162, 0.004),
      ring(0.034, 0.0098, 0.0166, 0.0042),
      ring(0.022, 0.0106, 0.0168, 0.0042),
      ring(0.01, 0.0112, 0.0168, 0.004),
      ring(-0.004, 0.0115, 0.0169, 0.0036),
      ring(-0.018, 0.0115, 0.0172, 0.0032),
      ring(-0.032, 0.0114, 0.0177, 0.0026),
      ring(-0.043, 0.0117, 0.0186, 0.0018),
      ring(-0.05, 0.0121, 0.0194, 0.001),
      ring(-0.0535, 0.0117, 0.0189, 0.001),
      ring(-0.0558, 0.0098, 0.0165, 0.001),
      ring(-0.0568, 0.006, 0.011, 0.001),
      ring(-0.057, 0, 0, 0.001),
    ]),
    SIDES,
  )
    // Upright, with its front (-Z) edge toward the fingers.
    .rotateX(-Math.PI / 2)
    .rotateX(FIST_PITCH);

type InPlane = readonly [y: number, z: number];

/** A bar bent through these points, in the plane that the gun is symmetrical about. */
const bar = (points: readonly InPlane[], thickness: number, width: number): BufferGeometry =>
  inInk(
    new TubeGeometry(
      new CatmullRomCurve3(points.map(([y, z]) => new Vector3(0, y, z))),
      48,
      thickness,
      12,
    ),
  ).scale(width / thickness, 1, 1);

/** Room inside for a gloved finger in front of the trigger, and for it to squeeze. */
const guard = (): BufferGeometry =>
  bar(
    [
      [0.046, -0.094],
      [0.038, -0.0955],
      [0.026, -0.0955],
      [0.014, -0.091],
      [0.0075, -0.08],
      [0.0062, -0.064],
      [0.0066, -0.046],
      [0.0075, -0.03],
      [0.0085, -0.02],
    ],
    0.0017,
    0.0032,
  );

/** What the trigger turns about, up inside the frame. */
const TRIGGER_PIVOT = new Vector3(0, 0.046, -0.058);
/** Radians the trigger turns when pulled all the way. */
const TRIGGER_TRAVEL = 0.26;
const TRIGGER_THICKNESS = 0.0019;
const TRIGGER_WIDTH = 0.0036;
/** Curves forward to a hook at the bottom, to hold a finger. */
const TRIGGER_PATH: readonly InPlane[] = [
  [0.046, -0.058],
  [0.038, -0.0625],
  [0.03, -0.0655],
  [0.022, -0.0665],
  [0.0165, -0.0682],
  [0.013, -0.0712],
];

/** Modelled about its pivot. */
export function createTrigger(): BufferGeometry {
  const [endY, endZ] = TRIGGER_PATH.at(-1) as InPlane;
  const tip = inInk(new SphereGeometry(TRIGGER_THICKNESS, 14, 10))
    .scale(TRIGGER_WIDTH / TRIGGER_THICKNESS, 1, 1)
    .translate(0, endY, endZ);
  const { x, y, z } = TRIGGER_PIVOT;
  const trigger = inOnePiece([bar(TRIGGER_PATH, TRIGGER_THICKNESS, TRIGGER_WIDTH), tip]);
  // Painted all over, so that it can be made out behind a dark glove and in front of a dark grip.
  trigger.getAttribute('dip').array.fill(0);
  return trigger.translate(-x, -y, -z);
}

/** Where the trigger goes, `pull` being from 0 to 1. */
export function placeTrigger(
  trigger: Readonly<{ position: Vector3; rotation: { x: number } }>,
  pull: number,
): void {
  trigger.position.copy(TRIGGER_PIVOT);
  trigger.rotation.x = -TRIGGER_TRAVEL * pull;
}

/** What holds the bulb: a neck below, and a cap above. */
function hopperFittings(): BufferGeometry[] {
  const { y, z } = HOPPER_AT;
  const neck = tube(
    smoothed([
      ring(0.0125, 0.0092),
      ring(0.009, 0.0084),
      ring(0.006, 0.0082),
      ring(0.003, 0.0088),
      ring(0, 0.0102),
      ring(-0.004, 0.012),
    ]),
    SIDES,
  );
  const cap = tube(
    [
      ring(0.0005, 0),
      ring(0, 0.0118),
      ring(-0.0012, 0.013),
      ring(-0.0042, 0.0128),
      ring(-0.0058, 0.0104),
      ring(-0.0064, 0.0048),
      ring(-0.0092, 0.004),
      ring(-0.0112, 0.0046),
      ring(-0.013, 0.0034),
      ring(-0.0135, 0),
    ],
    SIDES,
  );
  return [
    neck.rotateX(-Math.PI / 2).translate(0, BARREL_Y + 0.0125, z),
    cap.rotateX(-Math.PI / 2).translate(0, y + HOPPER_RADIUS - 0.0035, z),
  ];
}

/** Gives a stock shape what the ink material expects. */
function inInk(geometry: BufferGeometry): BufferGeometry {
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute(
    'dip',
    new Float32BufferAttribute(new Float32Array(count).fill(NEVER_DIPPED), 1),
  );
  return geometry;
}

function inOnePiece(parts: readonly BufferGeometry[]): BufferGeometry {
  for (const part of parts) {
    for (const name of ['uv', 'skinIndex', 'skinWeight']) part.deleteAttribute(name);
  }
  return mergeGeometries([...parts]);
}

/** Everything but the trigger and the glass. */
export const createGunBody = (): BufferGeometry =>
  inOnePiece([barrel(), frame(), grip(), guard(), ...hopperFittings()]);
