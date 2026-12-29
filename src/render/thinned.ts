import type { SculptMesh } from './sculpt.ts';

export type ThinnedMesh = SculptMesh & Readonly<{ kept: readonly number[] }>;

/** Losing more than this is worse than having too many triangles. Metres. */
const TOO_MUCH = 0.5;
/** A triangle must not turn further than this, as the cosine of an angle, or it might fold over. */
const MOST_TURNED = 0.7;
/** The share of all vertices to consider in one pass, best first. */
const PER_PASS = 0.3;

/** How much is lost by making do with the second of two neighbours in place of the first. Metres. */
export type Worth = (from: number, to: number) => number;

/**
 * The same shape in at most `most` triangles, taken away from where it is flattest. Vertices are only
 * ever removed, never moved, and `kept` says which are left. `worth` is what would be lost besides
 * shape.
 */
export function thinned(
  { positions, normals, indices }: SculptMesh,
  most: number,
  worth: Worth,
): ThinnedMesh {
  const skin = new ShrinkingSkin(positions, indices, worth);
  while (skin.size > most && skin.shrink(most) > 0);
  return compacted(positions, normals, skin.triangles);
}

/** Triangles, with whatever is needed to judge which vertex would be least missed. */
class ShrinkingSkin {
  readonly #positions: Float32Array;
  readonly #worth: Worth;
  readonly #corners: Int32Array;
  /** For each vertex, the triangles it is a corner of, as where they start in `#corners`. */
  readonly #around: number[][];
  /** For each vertex, the neighbour that it could best be merged into, and what would be lost. */
  readonly #into: Int32Array;
  readonly #loss: Float64Array;
  /** How many triangles are left. */
  size: number;

  constructor(positions: Float32Array, indices: readonly number[], worth: Worth) {
    this.#positions = positions;
    this.#worth = worth;
    this.#corners = Int32Array.from(indices);
    this.#around = Array.from({ length: positions.length / 3 }, () => []);
    indices.forEach((vertex, i) => {
      this.#around[vertex]?.push(i - (i % 3));
    });
    this.#into = new Int32Array(this.#around.length);
    this.#loss = new Float64Array(this.#around.length);
    this.size = indices.length / 3;
    for (let vertex = 0; vertex < this.#around.length; vertex++) this.#judge(vertex);
  }

  get triangles(): number[] {
    const left: number[] = [];
    for (let t = 0; t < this.#corners.length; t += 3) {
      if (this.#at(t) >= 0) left.push(this.#at(t), this.#at(t + 1), this.#at(t + 2));
    }
    return left;
  }

  /** Merges away the vertices that would be least missed. Returns how many there were. */
  shrink(most: number): number {
    const order = [...this.#loss.keys()]
      .filter((vertex) => (this.#loss[vertex] as number) < TOO_MUCH)
      .sort((a, b) => (this.#loss[a] as number) - (this.#loss[b] as number));
    const changed = new Set<number>();
    let merged = 0;
    for (const vertex of order.slice(0, Math.ceil(PER_PASS * order.length))) {
      if (this.size <= most) break;
      // Those whose surroundings have changed must be judged again before they go.
      const near = this.#neighbours(vertex);
      if (changed.has(vertex) || near.some((other) => changed.has(other))) continue;
      this.#merge(vertex);
      for (const other of near) changed.add(other);
      merged++;
    }
    for (const vertex of changed) this.#judge(vertex);
    return merged;
  }

  #at(corner: number): number {
    return this.#corners[corner] as number;
  }

  #neighbours(vertex: number): number[] {
    const found: number[] = [];
    for (const t of this.#around[vertex] as number[]) {
      for (let corner = t; corner < t + 3; corner++) {
        const other = this.#at(corner);
        if (other !== vertex && !found.includes(other)) found.push(other);
      }
    }
    return found;
  }

  #merge(vertex: number): void {
    const into = this.#into[vertex] as number;
    for (const t of this.#around[vertex] as number[]) {
      const corners = [this.#at(t), this.#at(t + 1), this.#at(t + 2)];
      if (corners.includes(into)) {
        for (const corner of corners) this.#forget(corner, t);
        this.#corners.fill(-1, t, t + 3);
        this.size--;
      } else {
        this.#corners[t + corners.indexOf(vertex)] = into;
        this.#around[into]?.push(t);
      }
    }
    this.#around[vertex] = [];
    this.#loss[vertex] = Number.POSITIVE_INFINITY;
  }

  #forget(vertex: number, triangle: number): void {
    const around = this.#around[vertex] as number[];
    const place = around.indexOf(triangle);
    // The list being gone through is left alone, as it is about to be emptied.
    if (vertex !== -1 && place !== -1) this.#around[vertex] = around.toSpliced(place, 1);
  }

  #judge(vertex: number): void {
    this.#loss[vertex] = Number.POSITIVE_INFINITY;
    const near = this.#neighbours(vertex);
    for (const into of near) {
      const shape = this.#distanceLost(vertex, into, this.#loss[vertex] as number);
      if (shape >= (this.#loss[vertex] as number)) continue;
      const loss = shape + this.#worth(vertex, into);
      if (loss >= (this.#loss[vertex] as number) || loss > TOO_MUCH) continue;
      // More than two neighbours in common would leave the skin pinched together there.
      const others = this.#neighbours(into);
      if (near.filter((other) => others.includes(other)).length !== 2) continue;
      this.#loss[vertex] = loss;
      this.#into[vertex] = into;
    }
  }

  /**
   * How far a vertex would be from the surface, if its triangles reached for another instead. This is
   * done a million times, so it is written out in full: unpacking arrays would take most of the time.
   */
  #distanceLost(vertex: number, into: number, giveUpAt: number): number {
    const p = this.#positions;
    const corners = this.#corners;
    const px = p[3 * vertex] as number;
    const py = p[3 * vertex + 1] as number;
    const pz = p[3 * vertex + 2] as number;
    const qx = p[3 * into] as number;
    const qy = p[3 * into + 1] as number;
    const qz = p[3 * into + 2] as number;
    let furthest = 0;
    for (const t of this.#around[vertex] as number[]) {
      const first = corners[t] as number;
      const second = corners[t + 1] as number;
      const third = corners[t + 2] as number;
      const b = first === vertex ? second : second === vertex ? third : first;
      const c = first === vertex ? third : second === vertex ? first : second;
      if (b === into || c === into) continue;
      const bx = p[3 * b] as number;
      const by = p[3 * b + 1] as number;
      const bz = p[3 * b + 2] as number;
      const cx = (p[3 * c] as number) - bx;
      const cy = (p[3 * c + 1] as number) - by;
      const cz = (p[3 * c + 2] as number) - bz;
      const ux = px - bx;
      const uy = py - by;
      const uz = pz - bz;
      const vx = qx - bx;
      const vy = qy - by;
      const vz = qz - bz;
      // Which way it faces now, and which way it would.
      const nx = cy * uz - cz * uy;
      const ny = cz * ux - cx * uz;
      const nz = cx * uy - cy * ux;
      const mx = cy * vz - cz * vy;
      const my = cz * vx - cx * vz;
      const mz = cx * vy - cy * vx;
      const size = Math.sqrt(mx * mx + my * my + mz * mz);
      const was = Math.sqrt(nx * nx + ny * ny + nz * nz);
      const isTurned = !(nx * mx + ny * my + nz * mz > MOST_TURNED * size * was);
      if (isTurned) return Number.POSITIVE_INFINITY;
      furthest = Math.max(furthest, Math.abs(mx * ux + my * uy + mz * uz) / size);
      if (furthest >= giveUpAt) return furthest;
    }
    return furthest;
  }
}

function compacted(
  positions: Float32Array,
  normals: Float32Array,
  triangles: readonly number[],
): ThinnedMesh {
  const kept = [...new Set(triangles)].sort((a, b) => a - b);
  const place = new Map(kept.map((vertex, i) => [vertex, i]));
  const pick = (values: Float32Array): Float32Array =>
    Float32Array.from(kept.flatMap((i) => [...values.subarray(3 * i, 3 * i + 3)]));
  return {
    positions: pick(positions),
    normals: pick(normals),
    indices: triangles.map((vertex) => place.get(vertex) as number),
    kept,
  };
}
