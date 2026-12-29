import type { Matrix4 } from 'three';
import { clamp, smoothstep } from '../../core/math.ts';
import { FINGERS, type Finger } from '../../core/show/fingers.ts';
import { boneOf, FINGER_SHAPES, knuckleOf, lengthOf, PALM_BONE, sculptedAt } from './handBones.ts';
import { blend, type Sculpt } from './sculpt.ts';
import { GROOVE_SPACING } from './tube.ts';

type Point = readonly [number, number, number];

/** A cone with round ends, which is how a sculptor lays on clay, as numbers ready to measure from. */
type Lump = Readonly<{
  x: number;
  y: number;
  z: number;
  ax: number;
  ay: number;
  az: number;
  perLength: number;
  thick: number;
  taper: number;
}>;

function lump([x, y, z]: Point, to: Point, thick: number, thin: number): Lump {
  const [ax, ay, az] = [to[0] - x, to[1] - y, to[2] - z];
  const perLength = 1 / (ax * ax + ay * ay + az * az);
  return { x, y, z, ax, ay, az, perLength, thick, taper: thin - thick };
}

// Measuring is done some hundred thousand times as the page loads, so it is written to be quick:
// Math.hypot, and unpacking arrays, are each several times slower than what is here.
const size2 = (a: number, b: number): number => Math.sqrt(a * a + b * b);
const size3 = (a: number, b: number, c: number): number => Math.sqrt(a * a + b * b + c * c);

function lumpDistance(part: Lump, x: number, y: number, z: number): number {
  const px = x - part.x;
  const py = y - part.y;
  const pz = z - part.z;
  const along = (px * part.ax + py * part.ay + pz * part.az) * part.perLength;
  const t = Math.max(0, Math.min(1, along));
  const away = size3(px - part.ax * t, py - part.ay * t, pz - part.az * t);
  return away - part.thick - part.taper * t;
}

const WRIST = { y: 0.028, width: 0.0238, height: 0.0168, end: 0.088 };

/** Bones of the hand itself, from the wrist to each knuckle. They give its back its shape. */
const METACARPALS: readonly Lump[] = [
  lump([-0.013, 0.0305, 0.066], [-0.0272, 0.0312, -0.02], 0.0125, 0.0112),
  lump([-0.004, 0.0315, 0.066], [-0.0092, 0.0332, -0.024], 0.0125, 0.0112),
  lump([0.005, 0.031, 0.066], [0.0096, 0.0318, -0.021], 0.0125, 0.0109),
  lump([0.012, 0.03, 0.066], [0.0262, 0.0288, -0.013], 0.0122, 0.0102),
];
/** Flesh of the palm. The heel and the ball of the thumb stand proud, and the middle is cupped. */
const FLESH: readonly Lump[] = [
  lump([-0.019, 0.0242, 0.004], [0.019, 0.0238, 0.008], 0.0104, 0.0104),
  lump([-0.02, 0.0246, -0.018], [0.02, 0.0238, -0.012], 0.01, 0.0092),
  lump([0.019, 0.021, 0.058], [0.0262, 0.0235, 0.014], 0.0128, 0.0102),
  lump([-0.011, 0.0205, 0.058], [-0.0255, 0.0222, 0.022], 0.013, 0.0112),
];
const FLESH_BLEND = 0.02;
const FINGER_BLEND = 0.007;

type Placed = Readonly<{
  finger: Finger;
  /** Hand to finger: x across, y toward its back, z back along it. Rows of a matrix. */
  toLocal: Matrix4['elements'];
  length: number;
  joints: readonly [number, number, number];
  radius: number;
  girths: Float64Array;
}>;

const hill = (at: number, middle: number, width: number): number =>
  Math.exp(-(((at - middle) / width) ** 2));

const GIRTH_STEPS = 64;

/** How thick a finger is at points evenly along it. */
function girthsOf(finger: Finger): Float64Array {
  const { bones, radius } = FINGER_SHAPES[finger];
  const [first, second] = [bones[0], bones[0] + bones[1]];
  const length = lengthOf(finger);
  return Float64Array.from({ length: GIRTH_STEPS + 2 }, (_, i) => {
    const along = (i / GIRTH_STEPS) * length;
    // Fuller at the joints and the pad of the fingertip, waisted between, slimmer toward the end.
    const taper = 1.1 - 0.3 * smoothstep(0, length, along);
    const joint =
      0.045 * hill(along, first, 1.1 * radius) + 0.03 * hill(along, second, 0.9 * radius);
    return radius * (taper + joint + 0.045 * hill(along, length - 1.1 * radius, 0.8 * radius));
  });
}

function girthAt({ girths, length }: Placed, along: number): number {
  const step = (along / length) * GIRTH_STEPS;
  const below = Math.floor(step);
  const from = girths[below] as number;
  return from + (step - below) * ((girths[below + 1] as number) - from);
}

const PLACED: readonly Placed[] = FINGERS.map((finger) => {
  const { bones, radius } = FINGER_SHAPES[finger];
  return {
    finger,
    toLocal: sculptedAt(finger).invert().elements,
    length: lengthOf(finger),
    joints: [0, bones[0], bones[0] + bones[1]],
    radius,
    girths: girthsOf(finger),
  };
});

type Local = { x: number; y: number; along: number };

function localTo({ toLocal: m }: Placed, x: number, y: number, z: number): Local {
  return {
    x: (m[0] as number) * x + (m[4] as number) * y + (m[8] as number) * z + (m[12] as number),
    y: (m[1] as number) * x + (m[5] as number) * y + (m[9] as number) * z + (m[13] as number),
    along: -(
      (m[2] as number) * x +
      (m[6] as number) * y +
      (m[10] as number) * z +
      (m[14] as number)
    ),
  };
}

/** Never more than how far it is from a finger, and quicker to work out. */
const boundsDistance = ({ length, radius }: Placed, { x, y, along }: Local): number =>
  Math.max(Math.abs(x), Math.abs(y), -along, along - length) - 1.2 * radius;

/** Fingertips are flatter on top, where the nail is, and full underneath. */
function fingerDistance(placed: Placed, { x, y, along }: Local): number {
  const { length, radius } = placed;
  const end = length - 0.78 * radius;
  const t = clamp(along, 0, end);
  const pad = smoothstep(length - 3 * radius, length - radius, t);
  const height = y + 0.0006 * pad;
  const flat = height > 0 ? 1 + 0.14 * pad : 1.03;
  return size3(x, height * flat, along - t) - girthAt(placed, t);
}

/** A point beside a finger, as far along it as the web between it and the next. */
function beside(finger: Finger, along: number, drop: number): Point {
  const m = sculptedAt(finger).elements;
  const at = (row: number): number =>
    -(m[8 + row] as number) * along - (m[4 + row] as number) * drop + (m[12 + row] as number);
  return [at(0), at(1), at(2)];
}

const WEB_ALONG = 0.0125;
const WEBS: readonly Lump[] = [
  lump(beside('index', WEB_ALONG, 0.001), beside('middle', WEB_ALONG, 0.001), 0.0048, 0.0048),
  lump(beside('middle', WEB_ALONG, 0.001), beside('ring', WEB_ALONG, 0.001), 0.0048, 0.0048),
  lump(beside('ring', WEB_ALONG, 0.001), beside('little', WEB_ALONG, 0.001), 0.0046, 0.0044),
];
const WEB_BLEND = 0.0085;
/** They come nowhere near anything further back than this. */
const WEBS_END = 0;
const THUMB_WEB = lump(beside('thumb', 0.017, 0), beside('index', -0.012, 0.004), 0.0072, 0.0068);

function palmDistance(x: number, y: number, z: number): number {
  const across = size2(x / WRIST.width, (y - WRIST.y) / WRIST.height) - 1;
  // Slims away inside the hand, rather than stopping short and leaving a dent.
  let d = across * WRIST.height + 0.25 * Math.max(0, 0.074 - z);
  for (const part of METACARPALS) d = blend(d, lumpDistance(part, x, y, z), 0.008);
  for (const part of FLESH) d = blend(d, lumpDistance(part, x, y, z), FLESH_BLEND);
  d = blend(d, lumpDistance(THUMB_WEB, x, y, z), 0.02);
  return Math.max(d, z - WRIST.end);
}

/** The whole glove but for its cuff, all of a piece, with its fingers splayed. */
export const HAND: Sculpt = {
  min: [-0.092, -0.05, -0.131],
  max: [0.067, 0.054, 0.104],
  distance(x, y, z) {
    const palm = palmDistance(x, y, z);
    let fingers = Number.POSITIVE_INFINITY;
    for (const placed of PLACED) {
      const local = localTo(placed, x, y, z);
      if (boundsDistance(placed, local) > Math.min(fingers, palm + FINGER_BLEND)) continue;
      fingers = Math.min(fingers, fingerDistance(placed, local));
    }
    let d = blend(palm, fingers, FINGER_BLEND);
    if (z > WEBS_END) return d;
    for (const web of WEBS) d = blend(d, lumpDistance(web, x, y, z), WEB_BLEND);
    return d;
  },
};

type Belonging = Readonly<{ placed: Placed; local: Local; share: number }>;

/** Skin within this of being equally near two parts of the hand moves with both. */
const SHARED_WITHIN = 0.007;
/** The thumb swings furthest of all, so more of the hand gives way to it. */
const SHARED_WITH_THUMB = 0.016;

/** Which fingers a point moves with, and how much. What is left over moves with the palm. */
function belongings(x: number, y: number, z: number): Belonging[] {
  const locals = PLACED.map((placed) => {
    const local = localTo(placed, x, y, z);
    return { placed, local, distance: fingerDistance(placed, local) };
  });
  const palm = palmDistance(x, y, z);
  const nearest = Math.min(palm, ...locals.map(({ distance }) => distance));
  const pull = (distance: number, within = SHARED_WITHIN): number =>
    1 - smoothstep(0, within, distance - nearest);
  const pullOf = ({ placed, distance }: (typeof locals)[number]): number =>
    pull(distance, placed.finger === 'thumb' ? SHARED_WITH_THUMB : SHARED_WITHIN);
  const total = pull(palm) + locals.reduce((sum, near) => sum + pullOf(near), 0);
  return locals.map((near) => ({ ...near, share: pullOf(near) / total }));
}

export type SkinPoint = Readonly<{
  /** Bones that it follows, most important first, and how much. */
  bones: readonly (readonly [bone: number, share: number])[];
  /** See `dip` in the ink material. */
  dip: number;
  /** How far from the groove, in the units of `trim`. It can be beyond where the next would be. */
  groove: number;
  gloss: number;
}>;

const MOST_BONES = 4;
/** Bends are shared out over this many radii either side of a joint. */
const SOFTNESS = 1.15;
/** Thumbs bend in one long curve, so theirs are as wide as they can be without overlapping. */
const THUMB_SOFTNESS = [1.8, 1.35, 0.95] as const;

/** Everything about a point of the glove's skin that is not its shape. */
export function skinAt(x: number, y: number, z: number, facingUp: number): SkinPoint {
  const near = belongings(x, y, z);
  const shares = new Map<number, number>();
  const give = (bone: number, share: number): void => {
    if (share > 0) shares.set(bone, (shares.get(bone) ?? 0) + share);
  };
  let left = 1;
  for (const { placed, local, share } of near) {
    left -= share;
    if (share > 0) bendWith(placed, local.along, (bone, part) => give(bone, part * share));
  }
  give(PALM_BONE, Math.max(0, left));
  const heaviest = [...shares].sort((a, b) => b[1] - a[1]).slice(0, MOST_BONES);
  const total = heaviest.reduce((sum, [, share]) => sum + share, 0);

  const owner = near.reduce((a, b) => (b.share > a.share ? b : a));
  const fingered = near.reduce((sum, { share }) => sum + share, 0);
  const dipOf = ({ placed, local }: Belonging): number => 1 - local.along / placed.length;
  return {
    bones: heaviest.map(([bone, share]) => [bone, share / total]),
    dip: fingered > 0 ? Math.max(0, mixed(1.4, dipOf(owner), smoothstep(0.2, 0.6, fingered))) : 1.4,
    ...tailoringAt(x, y, z, facingUp),
  };
}

const mixed = (a: number, b: number, share: number): number => a + (b - a) * share;

function bendWith(
  { finger, joints, radius }: Placed,
  along: number,
  give: (bone: number, share: number) => void,
): void {
  const softness = (joint: number): number =>
    radius * (finger === 'thumb' ? (THUMB_SOFTNESS[joint] ?? SOFTNESS) : SOFTNESS);
  const past = joints.map((at, joint) => clamp((along - at) / softness(joint), -1, 1));
  const joint = past.findIndex((t) => t < 1);
  if (joint === -1) {
    give(boneOf(finger, 2), 1);
    return;
  }
  const t = past[joint] as number;
  const before = joint === 0 ? PALM_BONE : boneOf(finger, joint - 1);
  const onKnuckle = 1 - smoothstep(0, 1, Math.abs(t));
  give(knuckleOf(finger, joint), onKnuckle);
  give(t < 0 ? before : boneOf(finger, joint), 1 - onKnuckle);
}

/** Cloth is satin, the panel set into its back smoother, and the palm brushed. */
const FAR_FROM_GROOVE = 2;
const GLOSS = { palm: 0.08, back: 0.2, panel: 0.42 };

/** One groove, round the panel on the back of the hand. Everything else is left plain. */
function tailoringAt(
  x: number,
  y: number,
  z: number,
  facingUp: number,
): Pick<SkinPoint, 'groove' | 'gloss'> {
  const back = mixed(GLOSS.palm, GLOSS.back, smoothstep(-0.5, 0.5, facingUp));
  if (facingUp < 0.1 || y < 0.031) return { groove: FAR_FROM_GROOVE, gloss: back };
  const panel = panelDistance(x, z);
  return {
    groove: panel / GROOVE_SPACING,
    gloss: mixed(GLOSS.panel, back, smoothstep(-0.001, 0.001, panel)),
  };
}

/** From the outline of the panel on the back of the hand, which follows the line of the knuckles. */
function panelDistance(x: number, z: number): number {
  const front = -0.0085 + 11 * (x + 0.005) ** 2;
  const back = 0.066;
  const corner = 0.008;
  const halfWidth = 0.0235 - 0.0085 * smoothstep(0, back, z);
  const beside = Math.abs(x + 0.0005) - halfWidth + corner;
  const beyond = Math.max(front - z, z - back) + corner;
  const outside = Math.hypot(Math.max(beside, 0), Math.max(beyond, 0));
  return outside + Math.min(Math.max(beside, beyond), 0) - corner;
}
