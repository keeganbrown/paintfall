import { BufferGeometry, Float32BufferAttribute, Uint16BufferAttribute } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, smoothstep } from '../core/math.ts';
import { HAND, skinAt } from './handSculpt.ts';
import { type Cuts, meshOf } from './sculpt.ts';
import { edge, finished, type Ring, ring, tube } from './tube.ts';

/** Fine across the fingers, so that they are round, and longer along them. Longest over the palm. */
const CUTS: Cuts = [0.0034, 0.0034, (z) => 0.0043 + 0.0022 * smoothstep(-0.045, -0.01, z)];
const CUFF_SIDES = 28;

/** How far out to look for whatever keeps light off a point. Metres. */
const SHADE_REACHES = [0.004, 0.009, 0.018];
const SHADE_STRENGTH = 0.62;

/** How much light reaches a point of the sculpt, as other parts of it stand in the way. */
function shadeAt(p: readonly number[], n: readonly number[]): number {
  const [x = 0, y = 0, z = 0] = p;
  const [nx = 0, ny = 0, nz = 0] = n;
  const blocked = SHADE_REACHES.map((reach) => {
    const clear = HAND.distance(x + nx * reach, y + ny * reach, z + nz * reach);
    return clamp((reach - clear) / reach, 0, 1);
  });
  return 1 - (SHADE_STRENGTH * blocked.reduce((sum, b) => sum + b, 0)) / SHADE_REACHES.length;
}

function glove(): BufferGeometry {
  const { positions, normals, indices } = meshOf(HAND, CUTS);
  const bones: number[] = [];
  const shares: number[] = [];
  const dips: number[] = [];
  const trims: number[] = [];
  for (let i = 0; i < positions.length; i += 3) {
    const p = positions.subarray(i, i + 3);
    const n = normals.subarray(i, i + 3);
    const skin = skinAt(p[0] ?? 0, p[1] ?? 0, p[2] ?? 0, n[1] ?? 0);
    for (let k = 0; k < 4; k++) {
      const [bone, share] = skin.bones[k] ?? [0, 0];
      bones.push(bone);
      shares.push(share);
    }
    dips.push(skin.dip);
    trims.push(skin.groove, skin.gloss, shadeAt([...p], [...n]), 1);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  geometry.setAttribute('skinIndex', new Uint16BufferAttribute(bones, 4));
  geometry.setAttribute('skinWeight', new Float32BufferAttribute(shares, 4));
  geometry.setAttribute('dip', new Float32BufferAttribute(dips, 1));
  geometry.setAttribute('trim', new Float32BufferAttribute(trims, 4));
  geometry.setIndex([...indices]);
  return geometry;
}

const WRIST_Y = 0.028;
const CUFF_GLOSS = 0.34;
const around = (z: number, width: number, height: number): Ring => ring(z, width, height, WRIST_Y);

/** A moulded band over the wrist, flaring to a rolled hem, and hollow, with no telling how deep. */
const cuff = (): BufferGeometry =>
  tube(
    [
      { ...around(0.0935, 0, 0), shade: 0.06 },
      { ...around(0.0945, 0.0208, 0.0148), shade: 0.06 },
      { ...around(0.1185, 0.0248, 0.0192), shade: 0.5 },
      ...finished(
        [
          around(0.1222, 0.0258, 0.0204),
          around(0.1238, 0.0272, 0.0218),
          around(0.1232, 0.0286, 0.0232),
          around(0.1208, 0.0292, 0.0238),
          around(0.1182, 0.0286, 0.0232),
          { ...edge(0.1172, 0.0278, 0.0224, WRIST_Y), shade: 0.55 },
          around(0.1135, 0.0275, 0.0221),
          around(0.105, 0.0268, 0.0212),
          { ...edge(0.0985, 0.0264, 0.0206, WRIST_Y), shade: 0.7 },
          edge(0.0975, 0.0272, 0.0214, WRIST_Y),
          around(0.0925, 0.0272, 0.0213),
          edge(0.0835, 0.0269, 0.0208, WRIST_Y),
          { ...edge(0.0825, 0.026, 0.0199, WRIST_Y), shade: 0.7 },
          around(0.08, 0.0258, 0.0196),
          around(0.0772, 0.0254, 0.0191),
          around(0.0758, 0.0246, 0.0182),
          { ...around(0.0756, 0.0232, 0.0166), shade: 0.45 },
        ],
        { gloss: CUFF_GLOSS },
      ),
    ],
    CUFF_SIDES,
  );

/** The one bit of jewellery: a lacquered stud on the band, over the back of the wrist. */
const stud = (): BufferGeometry =>
  tube(
    finished(
      [
        ring(0, 0.0042),
        edge(-0.0011, 0.0042),
        ring(-0.0018, 0.0034),
        ring(-0.0021, 0.0018),
        ring(-0.0022, 0),
      ],
      { gloss: 1, tone: 1 },
    ),
    16,
  )
    .rotateX(-Math.PI / 2)
    .translate(0, WRIST_Y + 0.0208, 0.0904);

export const createHandGeometry = (): BufferGeometry => mergeGeometries([glove(), cuff(), stud()]);
