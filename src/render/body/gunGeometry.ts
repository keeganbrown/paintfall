import { BufferGeometry, CatmullRomCurve3, Float32BufferAttribute, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, smoothstep } from '../../core/math.ts';
import { FIST_PITCH } from '../../core/show/handPlacement.ts';
import {
  type Detail,
  edge,
  type Finish,
  finished,
  GROOVE_SPACING,
  NEVER_DIPPED,
  NO_GROOVE,
  type Ring,
  ring,
  smoothed,
  tube,
} from './tube.ts';

/**
 * The paint gun, modelled on an airbrush: a lacquered shell, turned metal at both ends, and a glass
 * bulb of paint held in a cradle on top. The origin is where the hand holds it, and it points along
 * -Z. Metres. It is made to fit the hand as posed in `handPose.ts`, and a test holds the two together.
 */

/** Height of the barrel above the hand: just clear of the thumb. */
const BARREL_Y = 0.059;
const MUZZLE_Z = -0.206;
/** The tip is always wet, for about this many metres. */
export const WET_TIP = 0.0095;

export const HOPPER_RADIUS = 0.0245;
export const HOPPER_AT = new Vector3(0, BARREL_Y + 0.0455, -0.04);
export const MUZZLE = new Vector3(0, BARREL_Y, MUZZLE_Z);

const SHELL_SIDES = 32;
const TURNED_SIDES = 26;

const LACQUER: Finish = { gloss: 1 };
const METAL: Finish = { gloss: 0.72, tone: 2.6 };
const RUBBER: Finish = { gloss: 0.06, tone: 1.5 };

/** How far its sides are drawn in, along a shallow flute that follows the line where it parts. */
const fluteAt = (z: number): number =>
  0.125 * smoothstep(0.038, 0.012, z) * smoothstep(-0.099, -0.07, z);

/** A slice of the shell, which is round on top and hangs down to a keel. */
const hull = (z: number, width: number, height: number, depth: number, isEdge = false): Ring => ({
  flute: fluteAt(z),
  z,
  width,
  height,
  depth,
  y: BARREL_Y,
  isEdge,
});

/** One line where the two halves of the shell meet, a little below its widest. */
const PARTING_Y = BARREL_Y - 0.0036;

const onShell: Detail = (x, y, z) => ({
  groove: clamp((y - PARTING_Y) / GROOVE_SPACING, -NO_GROOVE, NO_GROOVE),
  // Darker round the foot of the cradle.
  shade: y > BARREL_Y ? 0.5 + 0.5 * smoothstep(0.011, 0.017, Math.hypot(x, z - HOPPER_AT.z)) : 1,
});

const shell = (): BufferGeometry =>
  tube(
    finished(
      [
        hull(0.044, 0, 0, 0),
        hull(0.0442, 0.0066, 0.0066, 0.0066, true),
        hull(0.0428, 0.0086, 0.0084, 0.0086, true),
        ...smoothed(
          [
            hull(0.0427, 0.0087, 0.0085, 0.0087),
            hull(0.036, 0.0114, 0.0109, 0.0119),
            hull(0.024, 0.014, 0.0134, 0.016),
            hull(0.008, 0.0155, 0.0149, 0.0202),
            hull(-0.012, 0.016, 0.0154, 0.0232),
            hull(-0.036, 0.0157, 0.0153, 0.0238),
            hull(-0.062, 0.0145, 0.0143, 0.0225),
            hull(-0.084, 0.0127, 0.0126, 0.0178),
            hull(-0.1, 0.0112, 0.0111, 0.0126),
          ],
          2,
        ),
        hull(-0.1022, 0.011, 0.0109, 0.012, true),
        { ...hull(-0.103, 0.01, 0.01, 0.0104, true), shade: 0.5 },
        { ...hull(-0.103, 0, 0, 0), shade: 0.3 },
      ],
      LACQUER,
    ),
    SHELL_SIDES,
    onShell,
  );

/** Metal turned on a lathe: its outline from back to front, and how much light gets in to each. */
const turned = (outline: readonly Ring[], finish: Finish): BufferGeometry =>
  tube(finished(outline, finish), TURNED_SIDES).translate(0, BARREL_Y, 0);

/** The cap over the end of the needle, as an airbrush has. */
const needleCap = (): BufferGeometry =>
  turned(
    [
      ring(0.0538, 0),
      ring(0.0536, 0.0026),
      edge(0.053, 0.0046),
      edge(0.0521, 0.0056),
      edge(0.0478, 0.006),
      edge(0.0471, 0.0052),
      { ...edge(0.0462, 0.0046), shade: 0.5 },
      { ...ring(0.0436, 0.0046), shade: 0.4 },
    ],
    METAL,
  );

const collar = (): BufferGeometry =>
  turned(
    [
      { ...ring(-0.1026, 0.0098), shade: 0.3 },
      { ...edge(-0.104, 0.0098), shade: 0.35 },
      edge(-0.1041, 0.0112),
      edge(-0.105, 0.0122),
      edge(-0.1088, 0.0122),
      { ...edge(-0.1092, 0.0113), shade: 0.45 },
      { ...edge(-0.1102, 0.0113), shade: 0.45 },
      edge(-0.1106, 0.0122),
      edge(-0.1144, 0.0121),
      edge(-0.1153, 0.0111),
      { ...edge(-0.1154, 0.0086), shade: 0.6 },
    ],
    METAL,
  );

/** Slims smoothly to the crown. */
const barrel = (): BufferGeometry =>
  turned(
    smoothed(
      [
        { ...ring(-0.1152, 0.0087), shade: 0.45 },
        ring(-0.119, 0.0084),
        ring(-0.136, 0.0076),
        ring(-0.16, 0.0067),
        ring(-0.1868, 0.0061),
      ],
      2,
    ),
    LACQUER,
  );

const wet = (slice: Ring): Ring => ({ ...slice, dip: (slice.z - MUZZLE_Z) / WET_TIP });

/** What the paint comes out of, and never quite leaves. */
const crown = (): BufferGeometry =>
  turned(
    [
      { ...edge(-0.1862, 0.006), shade: 0.6 },
      edge(-0.1864, 0.0068),
      edge(-0.1872, 0.0076),
      ring(-0.1905, 0.0079),
      ring(-0.194, 0.0079),
      ring(-0.1975, 0.0077),
      ring(-0.201, 0.0071),
      ring(-0.204, 0.0063),
      edge(-0.2055, 0.0058),
      edge(MUZZLE_Z, 0.0051),
      { ...edge(MUZZLE_Z + 0.0004, 0.0042), shade: 0.7 },
      { ...ring(MUZZLE_Z + 0.006, 0.0036), shade: 0.12 },
      { ...ring(MUZZLE_Z + 0.0062, 0), shade: 0.05 },
    ].map(wet),
    METAL,
  );

const RIB_PITCH = 0.0046;
const RIB_DEPTH = 0.0006;
/** Ribbed where the hand leaves it in view. */
const ribs = (from: number, to: number): Ring[] => {
  const count = Math.round((from - to) / RIB_PITCH);
  return Array.from({ length: count }, (_, i) => {
    const z = from - i * RIB_PITCH;
    const [width, height, y] = [0.0115, 0.0173 + 0.0007 * (i / count), 0.0031 - 0.0004 * i * 0.5];
    const groove = (at: number): Ring => ({
      ...ring(at, width - RIB_DEPTH, height - RIB_DEPTH, y, 2.3),
      shade: 0.55,
    });
    return [
      ring(z, width, height, y, 2.3),
      ring(z - RIB_PITCH * 0.55, width, height, y, 2.3),
      groove(z - RIB_PITCH * 0.78),
    ];
  }).flat();
};

/** Leans to sit square in the fist, and swells to a metal heel. */
const grip = (): BufferGeometry =>
  tube(
    [
      ...finished(
        [
          { ...ring(0.056, 0.0094, 0.0172, 0.004, 2.2), shade: 0.4 },
          { ...ring(0.046, 0.0091, 0.0163, 0.004, 2.2), shade: 0.6 },
          ring(0.034, 0.0098, 0.0165, 0.0042, 2.2),
          ring(0.02, 0.0107, 0.0167, 0.0042, 2.2),
          ring(0.006, 0.0112, 0.0168, 0.0039, 2.2),
          ...ribs(-0.004, -0.043),
          ring(-0.0414, 0.0115, 0.0181, 0.0021, 2.3),
          { ...edge(-0.0438, 0.0116, 0.0184, 0.0018, 2.3) },
          { ...edge(-0.0441, 0.0108, 0.0176, 0.0018, 2.3), shade: 0.4 },
        ],
        RUBBER,
      ),
      ...finished(
        [
          { ...edge(-0.045, 0.0108, 0.0176, 0.0018, 2.3), shade: 0.4 },
          edge(-0.0453, 0.0119, 0.0188, 0.0016, 2.3),
          edge(-0.0538, 0.0124, 0.0197, 0.001, 2.3),
          edge(-0.0552, 0.0113, 0.0186, 0.001, 2.3),
          ring(-0.0564, 0.0066, 0.0118, 0.001, 2.2),
          ring(-0.0567, 0, 0, 0.001),
        ],
        METAL,
      ),
    ],
    SHELL_SIDES - 4,
  )
    // Upright, with its front (-Z) edge toward the fingers.
    .rotateX(-Math.PI / 2)
    .rotateX(FIST_PITCH);

type InPlane = readonly [y: number, z: number];
/** Half the width and thickness of a band, at a share of the way along it. */
type Breadth = (along: number) => Readonly<{ width: number; thickness: number }>;

/** Share of its thickness that is cut off the corners of a band. */
const CHAMFER = 0.55;

/** A flat band with chamfered edges, bent along a path in the plane the gun is symmetrical about. */
function band(
  path: readonly InPlane[],
  segments: number,
  breadth: Breadth,
  finish: Finish,
): BufferGeometry {
  const curve = new CatmullRomCurve3(path.map(([y, z]) => new Vector3(0, y, z)));
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const { width, thickness } = breadth(i / segments);
    const cut = CHAMFER * thickness;
    const corners = [
      [width, thickness - cut],
      [width - cut, thickness],
      [cut - width, thickness],
      [-width, thickness - cut],
      [-width, cut - thickness],
      [cut - width, -thickness],
      [width - cut, -thickness],
      [width, cut - thickness],
    ] as const;
    const at = curve.getPointAt(i / segments);
    const { y: ty, z: tz } = curve.getTangentAt(i / segments);
    // Each corner twice, so that the faces either side of it are lit as flat.
    for (const [across, out] of corners.flatMap((corner) => [corner, corner])) {
      positions.push(across, at.y - out * tz, at.z + out * ty);
    }
  }
  const count = 16;
  for (let i = 0; i < segments; i++) {
    for (let face = 0; face < count; face += 2) {
      const a = i * count + face + 1;
      const b = i * count + ((face + 2) % count);
      indices.push(a, a + count, b, b, a + count, b + count);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const vertices = positions.length / 3;
  const { gloss = 0, tone = 1, shade = 1, groove = NO_GROOVE, dip = NEVER_DIPPED } = finish;
  const trims = Array.from({ length: vertices }, () => [groove, gloss, shade, tone]).flat();
  geometry.setAttribute('trim', new Float32BufferAttribute(trims, 4));
  geometry.setAttribute('dip', new Float32BufferAttribute(new Array(vertices).fill(dip), 1));
  return geometry;
}

/** Room inside for a gloved finger in front of the trigger, and for it to squeeze. */
const guard = (): BufferGeometry =>
  band(
    [
      [0.047, -0.0925],
      [0.038, -0.0952],
      [0.026, -0.0955],
      [0.014, -0.091],
      [0.0075, -0.08],
      [0.0062, -0.064],
      [0.0066, -0.046],
      [0.0075, -0.03],
      [0.0085, -0.02],
    ],
    30,
    // Broad where it is fixed, and slim where fingers pass.
    (along) => ({ width: 0.0034 + 0.0022 * Math.abs(2 * along - 1) ** 3, thickness: 0.0017 }),
    METAL,
  );

/** What the trigger turns about, up inside the shell. */
const TRIGGER_PIVOT = new Vector3(0, 0.046, -0.058);
/** Radians the trigger turns when pulled all the way. */
const TRIGGER_TRAVEL = 0.26;
/** Curves forward to a hook at the bottom, to hold a finger. */
const TRIGGER_PATH: readonly InPlane[] = [
  [0.046, -0.058],
  [0.038, -0.0625],
  [0.03, -0.0655],
  [0.022, -0.0665],
  [0.0165, -0.0682],
  [0.013, -0.0712],
];

/** Modelled about its pivot. Painted all over, to be made out behind a dark glove. */
export const createTrigger = (): BufferGeometry =>
  band(
    TRIGGER_PATH,
    16,
    (along) => {
      const rounded = Math.sqrt(1 - smoothstep(0.86, 1, along) ** 2);
      return {
        width: 0.0038 * Math.max(rounded, 0.05),
        thickness: 0.0019 * Math.max(rounded, 0.05),
      };
    },
    { gloss: 1, dip: 0 },
  ).translate(-TRIGGER_PIVOT.x, -TRIGGER_PIVOT.y, -TRIGGER_PIVOT.z);

/** Where the trigger goes, `pull` being from 0 to 1. */
export function placeTrigger(
  trigger: Readonly<{ position: Vector3; rotation: { x: number } }>,
  pull: number,
): void {
  trigger.position.copy(TRIGGER_PIVOT);
  trigger.rotation.x = -TRIGGER_TRAVEL * pull;
}

/** Turned about an upright axis through the hopper. Heights are from its middle, going down. */
const upright = (outline: readonly Ring[], finish: Finish): BufferGeometry =>
  tube(finished(outline, finish), TURNED_SIDES)
    .rotateX(-Math.PI / 2)
    .translate(HOPPER_AT.x, HOPPER_AT.y, HOPPER_AT.z);

/** Cups the glass from below. */
const cradle = (): BufferGeometry =>
  upright(
    [
      { ...ring(-0.0168, 0.0172), shade: 0.5 },
      edge(-0.017, 0.0182),
      edge(-0.0176, 0.019),
      edge(-0.0204, 0.0188),
      edge(-0.0214, 0.0176),
      ring(-0.023, 0.0136),
      ring(-0.0252, 0.0105),
      ring(-0.0275, 0.0097),
      { ...ring(-0.0345, 0.0097), shade: 0.6 },
    ],
    METAL,
  );

const lid = (): BufferGeometry =>
  upright(
    [
      ring(0.0288, 0),
      ring(0.0287, 0.0024),
      edge(0.0283, 0.0038),
      edge(0.0276, 0.0046),
      { ...edge(0.0252, 0.0042), shade: 0.6 },
      ring(0.0248, 0.0084),
      edge(0.0242, 0.0126),
      edge(0.0234, 0.0139),
      edge(0.0214, 0.0141),
      { ...edge(0.0208, 0.0133), shade: 0.5 },
      { ...ring(0.0212, 0), shade: 0.3 },
    ],
    LACQUER,
  );

function inOnePiece(parts: readonly BufferGeometry[]): BufferGeometry {
  for (const part of parts) {
    for (const name of ['skinIndex', 'skinWeight']) part.deleteAttribute(name);
  }
  return mergeGeometries([...parts]);
}

/** Everything but the trigger and the glass. */
export const createGunBody = (): BufferGeometry =>
  inOnePiece([shell(), needleCap(), collar(), barrel(), crown(), grip(), guard(), cradle(), lid()]);
