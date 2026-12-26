import { clamp, distanceBetween, dot, type Vec3, vec3 } from '../math.ts';
import type { Bounds } from '../world/solids.ts';

export type Splat = Readonly<{
  position: Vec3;
  normal: Vec3;
  radius: number;
  /** Colour around the wheel, in [0, 1). */
  hue: number;
}>;

/** A run of changed array elements that the GPU copy needs to pick up. */
export type DirtyRange = Readonly<{ start: number; count: number }>;

/** Both arrays are whole rows of a four-channel texture this many texels wide. */
export const TEXTURE_WIDTH = 1024;
const ELEMENTS_PER_ROW = TEXTURE_WIDTH * 4;

export const MAX_SPLATS = 16384;
export const FLOATS_PER_SPLAT = 8;
export const CELL_SIZE = 2;
/** The shader checks every slot in a pixel's cell, so this bounds the cost per pixel. */
export const SLOTS_PER_CELL = 16;
/** The shader's drips and ragged edges reach at most this multiple of the radius. */
export const SPLAT_REACH = 1.35;

export const MAX_SPLAT_RADIUS = 1.1;
/** New paint this close to an old splat's centre (as a fraction of its radius) pools into it. */
const POOLING_DISTANCE = 0.3;
const POOLING_GROWTH = 0.25;
const SAME_FACING = 0.8;
/** Paint can land slightly outside the level's bounds, on its outer faces. */
const GRID_MARGIN = 1;

/**
 * All the paint in a level, laid out so that it can be uploaded straight to the GPU.
 *
 * Space is divided into cells, each listing the splats that reach into it, oldest first. A pixel
 * finds its paint by looking up its own cell. When a cell is full, its oldest splat makes way.
 */
export class SplatStore {
  /** Per splat: position xyz, radius, normal xyz, hue. */
  readonly splatData = new Float32Array(MAX_SPLATS * FLOATS_PER_SPLAT);
  /** SLOTS_PER_CELL splat ids per cell. An id is the splat's index plus one; zero is empty. */
  readonly cellData: Uint16Array;
  readonly gridOrigin: Vec3;
  readonly gridSize: Vec3;
  #total = 0;
  #dirtySplats: DirtyRange[] = [];
  #dirtyCells: DirtyRange[] = [];

  constructor(bounds: Bounds) {
    const { min, max } = bounds;
    const cells = (lo: number, hi: number): number =>
      Math.ceil((hi - lo + 2 * GRID_MARGIN) / CELL_SIZE);
    this.gridOrigin = vec3(min.x - GRID_MARGIN, min.y - GRID_MARGIN, min.z - GRID_MARGIN);
    this.gridSize = vec3(cells(min.x, max.x), cells(min.y, max.y), cells(min.z, max.z));
    const { x, y, z } = this.gridSize;
    const rows = Math.ceil((x * y * z * SLOTS_PER_CELL) / ELEMENTS_PER_ROW);
    this.cellData = new Uint16Array(rows * ELEMENTS_PER_ROW);
  }

  /** Splats ever created, not counting those that pooled into others. */
  get total(): number {
    return this.#total;
  }

  add(splat: Splat): void {
    const pool = this.#findPool(splat);
    if (pool !== null) {
      this.#growPool(pool, splat);
      return;
    }
    const index = this.#total % MAX_SPLATS;
    this.#total++;
    this.#write(index, splat);
  }

  /** Splats listed in the cell containing `p`, oldest first. */
  splatsNear(p: Vec3): Splat[] {
    return this.#idsNear(p).map((id) => this.#read(id - 1));
  }

  /** Hands over everything that changed since the last call. */
  takeDirty(): { splats: DirtyRange[]; cells: DirtyRange[] } {
    const dirty = { splats: this.#dirtySplats, cells: this.#dirtyCells };
    this.#dirtySplats = [];
    this.#dirtyCells = [];
    return dirty;
  }

  #findPool(splat: Splat): number | null {
    for (const id of this.#idsNear(splat.position)) {
      const existing = this.#read(id - 1);
      const isClose =
        distanceBetween(existing.position, splat.position) < existing.radius * POOLING_DISTANCE;
      if (isClose && dot(existing.normal, splat.normal) > SAME_FACING) return id - 1;
    }
    return null;
  }

  #growPool(index: number, added: Splat): void {
    const pool = this.#read(index);
    const grown = Math.sqrt(pool.radius ** 2 + POOLING_GROWTH * added.radius ** 2);
    const radius = Math.max(pool.radius, Math.min(grown, MAX_SPLAT_RADIUS));
    this.#write(index, { ...pool, radius, hue: added.hue });
  }

  #write(index: number, { position, normal, radius, hue }: Splat): void {
    const start = index * FLOATS_PER_SPLAT;
    this.splatData.set(
      [position.x, position.y, position.z, radius, normal.x, normal.y, normal.z, hue],
      start,
    );
    this.#dirtySplats.push({ start, count: FLOATS_PER_SPLAT });
    this.#listInCells(index + 1, position, radius * SPLAT_REACH);
  }

  #read(index: number): Splat {
    const at = (offset: number): number =>
      this.splatData[index * FLOATS_PER_SPLAT + offset] as number;
    return {
      position: vec3(at(0), at(1), at(2)),
      radius: at(3),
      normal: vec3(at(4), at(5), at(6)),
      hue: at(7),
    };
  }

  #listInCells(id: number, center: Vec3, reach: number): void {
    const lo = this.#cellOf(vec3(center.x - reach, center.y - reach, center.z - reach));
    const hi = this.#cellOf(vec3(center.x + reach, center.y + reach, center.z + reach));
    for (let y = lo.y; y <= hi.y; y++) {
      for (let z = lo.z; z <= hi.z; z++) {
        for (let x = lo.x; x <= hi.x; x++) this.#listInCell(id, this.#slotStart(vec3(x, y, z)));
      }
    }
  }

  #listInCell(id: number, start: number): void {
    const slots = this.cellData.subarray(start, start + SLOTS_PER_CELL);
    if (slots.includes(id)) return;
    const free = slots.indexOf(0);
    if (free >= 0) {
      slots[free] = id;
    } else {
      slots.copyWithin(0, 1);
      slots[SLOTS_PER_CELL - 1] = id;
    }
    this.#dirtyCells.push({ start, count: SLOTS_PER_CELL });
  }

  #idsNear(p: Vec3): number[] {
    const start = this.#slotStart(this.#cellOf(p));
    return [...this.cellData.subarray(start, start + SLOTS_PER_CELL)].filter((id) => id !== 0);
  }

  #cellOf(p: Vec3): Vec3 {
    const { gridOrigin: o, gridSize: n } = this;
    const cell = (v: number, count: number): number =>
      clamp(Math.floor(v / CELL_SIZE), 0, count - 1);
    return vec3(cell(p.x - o.x, n.x), cell(p.y - o.y, n.y), cell(p.z - o.z, n.z));
  }

  #slotStart(cell: Vec3): number {
    const { x, y } = this.gridSize;
    return (cell.x + x * (cell.y + y * cell.z)) * SLOTS_PER_CELL;
  }
}
