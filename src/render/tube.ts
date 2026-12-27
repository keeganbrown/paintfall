import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three';
import { clamp } from '../core/math.ts';

/** Never reached by paint. See `dip` in the ink material. */
export const NEVER_DIPPED = 9;
/** Nor by light: the far end of something hollow. */
export const IN_THE_DARK = 10;

/** One slice across a tube. */
export type Ring = Readonly<{
  z: number;
  width: number;
  height: number;
  y?: number;
  /** 2 is an ellipse; more is squarer. */
  squareness?: number;
  bone?: number;
  nextBone?: number;
  /** How much it follows `nextBone` rather than `bone`. */
  share?: number;
  dip?: number;
}>;

export const ring = (z: number, width: number, height = width, y = 0, squareness = 2): Ring => ({
  z,
  width,
  height,
  y,
  squareness,
});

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
        z: along(i, t, ({ z }) => z),
        width: along(i, t, ({ width }) => width),
        height: along(i, t, ({ height }) => height),
        y: along(i, t, ({ y = 0 }) => y),
        squareness: along(i, t, ({ squareness = 2 }) => squareness),
        dip: along(i, t, ({ dip = NEVER_DIPPED }) => dip),
      };
    }),
  );
}

/** A skin through a series of slices, from +Z toward -Z, ready to be drawn in ink. */
export function tube(rings: readonly Ring[], sides: number): BufferGeometry {
  const positions: number[] = [];
  const skinIndices: number[] = [];
  const skinWeights: number[] = [];
  const dips: number[] = [];
  const indices: number[] = [];
  for (const slice of rings) {
    const { z, width, height, y = 0, squareness = 2, bone = 0, nextBone = bone } = slice;
    const { share = 0, dip = NEVER_DIPPED } = slice;
    for (let i = 0; i < sides; i++) {
      const angle = (i / sides) * 2 * Math.PI;
      const bulge = (v: number): number => Math.sign(v) * Math.abs(v) ** (2 / squareness);
      positions.push(width * bulge(Math.cos(angle)), y + height * bulge(Math.sin(angle)), z);
      skinIndices.push(bone, nextBone, 0, 0);
      skinWeights.push(1 - share, share, 0, 0);
      dips.push(dip);
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let i = 0; i < sides; i++) {
      const a = r * sides + i;
      const b = r * sides + ((i + 1) % sides);
      indices.push(a, a + sides, b, b, a + sides, b + sides);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(skinIndices, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(skinWeights, 4));
  geometry.setAttribute('dip', new Float32BufferAttribute(dips, 1));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
