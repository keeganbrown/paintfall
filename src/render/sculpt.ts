/** A solid, described by how far any point is from its surface: below zero inside it. Metres. */
export type Sculpt = Readonly<{
  min: readonly [number, number, number];
  max: readonly [number, number, number];
  distance: (x: number, y: number, z: number) => number;
}>;

export type SculptMesh = Readonly<{
  positions: Float32Array;
  normals: Float32Array;
  indices: readonly number[];
}>;

/**
 * How far apart to cut a sculpt along each axis, which may depend on where along it. Metres. Limbs that
 * run along an axis need cutting finely across it, but not along it.
 */
export type Cuts = readonly [Cut, Cut, Cut];
type Cut = number | ((at: number) => number);

/** The nearer of two distances, but with a fillet about `k` across where the two are close. */
export function blend(a: number, b: number, k: number): number {
  const overlap = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - (overlap * overlap * overlap * k) / 6;
}

/** Cells to a side of the blocks that are skipped whole when the surface is nowhere near. */
const BLOCK = 4;
/** Blended distances can be a little less than true, so blocks are only skipped with room to spare. */
const CAUTION = 1.4;
const TAUT_STEPS = 1;
const SLOPE_STEP = 5e-5;

type Planes = readonly [readonly number[], readonly number[], readonly number[]];

function planesAt({ min, max }: Sculpt, cuts: Cuts): Planes {
  const along = (axis: 0 | 1 | 2): number[] => {
    const cut = cuts[axis];
    const planes = [min[axis]];
    for (let at = min[axis]; at < max[axis]; planes.push(at)) {
      at += typeof cut === 'number' ? cut : cut(at);
    }
    return planes;
  };
  return [along(0), along(1), along(2)];
}

/**
 * Skins a sculpt with triangles: one vertex in each cell that the surface passes through, pulled onto
 * the surface itself, with normals from the sculpt rather than the triangles.
 */
export function meshOf(sculpt: Sculpt, cuts: Cuts): SculptMesh {
  const { distance } = sculpt;
  const planes = planesAt(sculpt, cuts);
  const [nx, ny, nz] = planes.map(({ length }) => length) as [number, number, number];
  const steps = [1, nx, nx * ny] as const;
  const values = sampleGrid(distance, planes);

  const vertexAt = new Int32Array(values.length).fill(-1);
  const places: number[] = [];
  const corners = Array.from(
    { length: 8 },
    (_, i) => (i & 1) + ((i >> 1) & 1) * nx + ((i >> 2) & 1) * nx * ny,
  );
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const at = i + nx * (j + ny * k);
        let inside = 0;
        for (const corner of corners) if ((values[at + corner] as number) < 0) inside++;
        if (inside === 0 || inside === 8) continue;
        vertexAt[at] = places.length / 3;
        places.push(
          ...middleOfCrossings(values, at, corners).map((t, axis) => {
            const cell = [i, j, k][axis] as number;
            const [from, to] = (planes[axis] as number[]).slice(cell) as [number, number];
            return from + t * (to - from);
          }),
        );
      }
    }
  }

  const { positions, normals } = pulledTaut(places, distance);
  const indices: number[] = [];
  // Each edge of the grid that the surface crosses is ringed by four cells, which make a quad.
  for (let at = 0; at < values.length; at++) {
    const isInside = (values[at] as number) < 0;
    steps.forEach((step, axis) => {
      if (at + step >= values.length || (values[at + step] as number) < 0 === isInside) return;
      const u = steps[(axis + 1) % 3] as number;
      const v = steps[(axis + 2) % 3] as number;
      const [a, b, c, d] = [at, at - u, at - u - v, at - v].map((p) => vertexAt[p] ?? -1) as [
        number,
        number,
        number,
        number,
      ];
      if (Math.min(a, b, c, d) < 0) return;
      if (isInside) indices.push(a, b, c, a, c, d);
      else indices.push(a, c, b, a, d, c);
    });
  }
  return { positions, normals, indices };
}

function sampleGrid(distance: Sculpt['distance'], planes: Planes): Float32Array {
  const [nx, ny, nz] = planes.map(({ length }) => length) as [number, number, number];
  const values = new Float32Array(nx * ny * nz);
  const at = (axis: 0 | 1 | 2, index: number): number => planes[axis][index] as number;
  /** The middle of a block, and how far it is from there to its ends. */
  const span = (axis: 0 | 1 | 2, from: number): [number, number] => {
    const to = Math.min(from + BLOCK, planes[axis].length) - 1;
    return [(at(axis, from) + at(axis, to)) / 2, (at(axis, to) - at(axis, from)) / 2];
  };
  for (let k0 = 0; k0 < nz; k0 += BLOCK) {
    for (let j0 = 0; j0 < ny; j0 += BLOCK) {
      for (let i0 = 0; i0 < nx; i0 += BLOCK) {
        const [[x, wide], [y, high], [z, deep]] = [span(0, i0), span(1, j0), span(2, k0)];
        const middle = distance(x, y, z);
        const isClear = Math.abs(middle) > CAUTION * Math.hypot(wide, high, deep);
        for (let k = k0; k < Math.min(k0 + BLOCK, nz); k++) {
          for (let j = j0; j < Math.min(j0 + BLOCK, ny); j++) {
            for (let i = i0; i < Math.min(i0 + BLOCK, nx); i++) {
              values[i + nx * (j + ny * k)] = isClear
                ? middle
                : distance(at(0, i), at(1, j), at(2, k));
            }
          }
        }
      }
    }
  }
  return values;
}

/** Where in a cell, from 0 to 1 along each axis, the surface crosses its edges on average. */
function middleOfCrossings(
  values: Float32Array,
  at: number,
  corners: readonly number[],
): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0];
  let crossings = 0;
  for (let from = 0; from < 8; from++) {
    for (const bit of [1, 2, 4]) {
      if (from & bit) continue;
      const a = values[at + (corners[from] as number)] as number;
      const b = values[at + (corners[from | bit] as number)] as number;
      if (a < 0 === b < 0) continue;
      const t = a / (a - b);
      sum[0] += bit === 1 ? t : from & 1;
      sum[1] += bit === 2 ? t : (from >> 1) & 1;
      sum[2] += bit === 4 ? t : (from >> 2) & 1;
      crossings++;
    }
  }
  return [sum[0] / crossings, sum[1] / crossings, sum[2] / crossings];
}

function pulledTaut(
  places: readonly number[],
  distance: Sculpt['distance'],
): { positions: Float32Array; normals: Float32Array } {
  const positions = new Float32Array(places);
  const normals = new Float32Array(places.length);
  for (let i = 0; i < places.length; i += 3) {
    let [x, y, z] = [places[i], places[i + 1], places[i + 2]] as [number, number, number];
    for (let step = 0; step <= TAUT_STEPS; step++) {
      const off = distance(x, y, z);
      const e = SLOPE_STEP;
      const dx = distance(x + e, y, z) - off;
      const dy = distance(x, y + e, z) - off;
      const dz = distance(x, y, z + e) - off;
      const size = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
      if (step === TAUT_STEPS) {
        positions.set([x, y, z], i);
        normals.set([dx / size, dy / size, dz / size], i);
      } else {
        x -= (off * dx) / size;
        y -= (off * dy) / size;
        z -= (off * dz) / size;
      }
    }
  }
  return { positions, normals };
}
