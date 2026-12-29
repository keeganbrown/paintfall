import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three';
import { clamp, smoothstep } from '../../core/math.ts';

/** Never reached by paint. See `dip` in the ink material. */
export const NEVER_DIPPED = 9;
/** Metres between one groove and the next, where `trim` goes up by one. */
export const GROOVE_SPACING = 0.008;
/** As far from a groove as can be. See `trim` in the ink material. */
export const NO_GROOVE = 0.5;

/** What a surface is made of, as far as light is concerned. */
export type Finish = Readonly<{
  /** 0 is cloth, 1 is lacquer. */
  gloss?: number;
  /** How much paler than ink it is, for metal. */
  tone?: number;
  /** How much light reaches it, from 0 to 1. */
  shade?: number;
  /** See `trim` in the ink material. */
  groove?: number;
  dip?: number;
}>;

/** One slice across a tube. */
export type Ring = Finish &
  Readonly<{
    z: number;
    width: number;
    height: number;
    /** Below its middle, if that is different. */
    depth?: number;
    y?: number;
    /** 2 is an ellipse; more is squarer. */
    squareness?: number;
    /** How far a hollow along each side goes in, as a share of its width. */
    flute?: number;
    /** Whether the skin turns a corner here, rather than running on smoothly. */
    isEdge?: boolean;
    bone?: number;
    nextBone?: number;
    /** How much it follows `nextBone` rather than `bone`. */
    share?: number;
  }>;

export const ring = (z: number, width: number, height = width, y = 0, squareness = 2): Ring => ({
  z,
  width,
  height,
  y,
  squareness,
});

export const edge = (...slice: Parameters<typeof ring>): Ring => ({
  ...ring(...slice),
  isEdge: true,
});

export const finished = (rings: readonly Ring[], finish: Finish): Ring[] =>
  rings.map((slice) => ({ ...finish, ...slice }));

/** The same shape with slices added in between, so that a few can describe a smooth curve. */
export function smoothed(rings: readonly Ring[], between = 3): Ring[] {
  const along = (i: number, t: number, of: (slice: Ring) => number): number => {
    const at = (j: number): number => of(rings[clamp(j, 0, rings.length - 1)] as Ring);
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    const curve = 2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t;
    const value = (curve + (3 * b - a - 3 * c + d) * t ** 3) / 2;
    // Never outside its neighbours, or it would bulge where it should be flat.
    return clamp(value, Math.min(b, c), Math.max(b, c));
  };
  return rings.flatMap((slice, i) =>
    Array.from({ length: i === rings.length - 1 ? 1 : between }, (_, step): Ring => {
      const t = step / between;
      return {
        ...slice,
        isEdge: slice.isEdge === true && step === 0,
        z: along(i, t, ({ z }) => z),
        width: along(i, t, ({ width }) => width),
        height: along(i, t, ({ height }) => height),
        depth: along(i, t, ({ height, depth = height }) => depth),
        y: along(i, t, ({ y = 0 }) => y),
        squareness: along(i, t, ({ squareness = 2 }) => squareness),
        shade: along(i, t, ({ shade = 1 }) => shade),
        flute: along(i, t, ({ flute = 0 }) => flute),
        dip: along(i, t, ({ dip = NEVER_DIPPED }) => dip),
      };
    }),
  );
}

/** Where a flute runs, and how far it reaches either side, as shares of the tube's height. */
const FLUTE_AT = -0.16;
const FLUTE_HALF_WIDTH = 0.42;

/** What varies round a tube as well as along it: its grooves, and a share of the light it gets. */
export type Detail = (
  x: number,
  y: number,
  z: number,
) => Readonly<{ groove?: number; shade?: number }>;

/** A skin through a series of slices, from +Z toward -Z, ready to be drawn in ink. */
export function tube(rings: readonly Ring[], sides: number, detail?: Detail): BufferGeometry {
  const positions: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const dips: number[] = [];
  const trims: number[] = [];
  const indices: number[] = [];
  const loops = rings.flatMap((slice) => (slice.isEdge ? [slice, slice] : [slice]));
  for (const slice of loops) {
    const { z, width, height, depth = height, y = 0, squareness = 2, bone = 0 } = slice;
    const { nextBone = bone, share = 0, dip = NEVER_DIPPED, flute = 0 } = slice;
    const { gloss = 0, tone = 1, shade = 1, groove = NO_GROOVE } = slice;
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * 2 * Math.PI;
      const bulge = (v: number): number => Math.sign(v) * Math.abs(v) ** (2 / squareness);
      const up = bulge(Math.sin(angle));
      const drawnIn = 1 - flute * (1 - smoothstep(0, FLUTE_HALF_WIDTH, Math.abs(up - FLUTE_AT)));
      const px = width * drawnIn * bulge(Math.cos(angle));
      const py = y + (up > 0 ? height : depth) * up;
      positions.push(px, py, z);
      skinIndices.push(bone, nextBone, 0, 0);
      skinWeights.push(1 - share, share, 0, 0);
      dips.push(dip);
      const local = detail?.(px, py, z);
      trims.push(local?.groove ?? groove, gloss, shade * (local?.shade ?? 1), tone);
    }
  }
  for (let r = 0; r + 1 < loops.length; r++) {
    if (loops[r] === loops[r + 1]) continue;
    for (let i = 0; i < sides; i++) {
      const a = r * sides + i;
      const b = r * sides + ((i + 1) % sides);
      // Where the skin closes to a point, half of these would have no area.
      if (isOpen(loops[r + 1])) indices.push(b, a + sides, b + sides);
      if (isOpen(loops[r])) indices.push(a, a + sides, b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(skinWeights, 4));
  geometry.setAttribute('dip', new Float32BufferAttribute(dips, 1));
  geometry.setAttribute('trim', new Float32BufferAttribute(trims, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const isOpen = (slice: Ring | undefined): boolean =>
  slice !== undefined && (slice.width > 0 || slice.height > 0);
