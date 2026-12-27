import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three';

/** Never reached by paint. See `dip` in the ink material. */
export const NEVER_DIPPED = 9;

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
