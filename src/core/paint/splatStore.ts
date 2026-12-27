import {
  addScaled,
  clamp,
  cross,
  distanceBetween,
  dot,
  normalize,
  UP,
  type Vec3,
  vec3,
} from '../math.ts';
import type { Bounds } from '../world/solids.ts';
import { isUnderBody, reachOf, smearAxis } from './splatShape.ts';

/** Paint hitting something. */
export type Splat = Readonly<{
  position: Vec3;
  normal: Vec3;
  /** Which way it was travelling. */
  direction: Vec3;
  radius: number;
  /** Colour around the wheel, in [0, 1). */
  hue: number;
  /** Level time when it hit. */
  at: number;
}>;

/** Paint on a surface, as it is stored. */
export type Mark = Readonly<{
  position: Vec3;
  /** Nothing of it is further than this from its position. */
  reach: number;
  normal: Vec3;
  radius: number;
  /** See `smearAxis`. */
  axis: Vec3;
  hue: number;
  /** What it looked like before the latest paint pooled into it. New marks grow from nothing. */
  oldRadius: number;
  oldHue: number;
  /** Level time when the latest and the first paint hit. */
  hitAt: number;
  bornAt: number;
}>;

/** A run of changed array elements that the GPU copy needs to pick up. */
export type DirtyRange = Readonly<{ start: number; count: number }>;

/** Both arrays are whole rows of a four-channel texture this many texels wide. */
export const TEXTURE_WIDTH = 1024;
const ELEMENTS_PER_ROW = TEXTURE_WIDTH * 4;

export const MAX_SPLATS = 16384;
export const FLOATS_PER_SPLAT = 16;
export const CELL_SIZE = 2;
/** The shader checks a pixel's cell until paint covers it, so this bounds the cost per pixel. */
export const SLOTS_PER_CELL = 32;

export const MAX_SPLAT_RADIUS = 1.1;
/** New paint this close to an old splat's centre (as a fraction of its radius) pools into it. */
const POOLING_DISTANCE = 0.3;
const POOLING_GROWTH = 0.25;
const SAME_FACING = 0.8;
/** Paint can land slightly outside the level's bounds, on its outer faces. */
const GRID_MARGIN = 1;

/** Seconds for paint to spread out once it hits. */
export const SPREAD_TIME = 0.18;
/** Drips run down surfaces at least this steep, as far as this many radii below the middle. */
export const DRIP_STEEPNESS = 0.7;
export const DRIP_REACH = 1.75;

/** Surfaces are looked up in the cell just in front of them. The shader does the same. */
export const LOOKUP_LIFT = 0.01;

/** Where to check whether a mark is hidden, in radii from its middle: all over it and its fingers. */
type Sample = Readonly<{ along: number; across: number; down: number }>;
const SAMPLE_SPACING = 0.4;
const SAMPLE_REACH = 1.2;
const DRIP_SAMPLE_DEPTH = 1.4;
const SAMPLES = createSamples();

/**
 * All the paint in a level, laid out so that it can be uploaded straight to the GPU.
 *
 * Space is divided into cells, each listing the splats that reach into it, newest first. A pixel
 * finds its paint by looking up its own cell. When a cell is full, whatever is best hidden by newer
 * paint makes way.
 */
export class SplatStore {
  /** Per splat, four texels: see `#write`. */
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
    const { position, normal, direction, radius, hue, at } = splat;
    // Neighbours should not point the same way, and this never lines up with itself.
    const turn = (index * Math.SQRT2) % 1;
    const axis = smearAxis(normal, direction, turn);
    this.#write(index, {
      ...{ position, normal, axis, radius, hue },
      ...{ reach: reachOfMark(normal, axis, radius), oldRadius: 0, oldHue: hue },
      ...{ hitAt: at, bornAt: at },
    });
  }

  /** Marks listed in the cell containing `p`, newest first. */
  marksNear(p: Vec3): Mark[] {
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

  #growPool(index: number, { radius: added, hue, at }: Splat): void {
    const pool = this.#read(index);
    const grown = Math.sqrt(pool.radius ** 2 + POOLING_GROWTH * added ** 2);
    const radius = Math.max(pool.radius, Math.min(grown, MAX_SPLAT_RADIUS));
    const reach = reachOfMark(pool.normal, pool.axis, radius);
    this.#write(index, {
      ...pool,
      ...{ radius, reach, hue, hitAt: at, oldRadius: pool.radius, oldHue: pool.hue },
    });
  }

  /** The shader reads this layout, so the two must change together. */
  #write(index: number, mark: Mark): void {
    const { position: p, reach, normal: n, radius, axis: a, hue } = mark;
    const start = index * FLOATS_PER_SPLAT;
    this.splatData.set([p.x, p.y, p.z, reach, n.x, n.y, n.z, radius], start);
    this.splatData.set([a.x, a.y, a.z, hue], start + 8);
    this.splatData.set([mark.oldRadius, mark.oldHue, mark.hitAt, mark.bornAt], start + 12);
    this.#dirtySplats.push({ start, count: FLOATS_PER_SPLAT });
    this.#listInCells(index + 1, p, reach);
  }

  #read(index: number): Mark {
    const at = (offset: number): number =>
      this.splatData[index * FLOATS_PER_SPLAT + offset] as number;
    return {
      position: vec3(at(0), at(1), at(2)),
      reach: at(3),
      normal: vec3(at(4), at(5), at(6)),
      radius: at(7),
      axis: vec3(at(8), at(9), at(10)),
      hue: at(11),
      oldRadius: at(12),
      oldHue: at(13),
      hitAt: at(14),
      bornAt: at(15),
    };
  }

  #listInCells(id: number, center: Vec3, reach: number): void {
    const lo = this.#cellOf(vec3(center.x - reach, center.y - reach, center.z - reach));
    const hi = this.#cellOf(vec3(center.x + reach, center.y + reach, center.z + reach));
    for (let y = lo.y; y <= hi.y; y++) {
      for (let z = lo.z; z <= hi.z; z++) {
        for (let x = lo.x; x <= hi.x; x++) {
          const cell = vec3(x, y, z);
          if (distanceBetween(this.#nearestIn(cell, center), center) < reach)
            this.#listInCell(id, cell);
        }
      }
    }
  }

  /** The nearest point to `p` that is looked up in a cell. Cells at the rim take in what is beyond. */
  #nearestIn(cell: Vec3, p: Vec3): Vec3 {
    const { gridOrigin: o, gridSize: n } = this;
    const nearest = (value: number, origin: number, index: number, count: number): number => {
      if (index === 0 || index === count - 1) return value;
      const start = origin + index * CELL_SIZE;
      return clamp(value, start - LOOKUP_LIFT, start + CELL_SIZE + LOOKUP_LIFT);
    };
    return vec3(
      nearest(p.x, o.x, cell.x, n.x),
      nearest(p.y, o.y, cell.y, n.y),
      nearest(p.z, o.z, cell.z, n.z),
    );
  }

  #listInCell(id: number, cell: Vec3): void {
    const start = this.#slotStart(cell);
    const slots = this.cellData.subarray(start, start + SLOTS_PER_CELL);
    if (slots.includes(id)) return;
    const now = this.#read(id - 1).hitAt;
    const listed = [...slots].filter((slot) => slot !== 0);
    const marks = listed.map((slot) => this.#read(slot - 1));
    const isFull = listed.length === SLOTS_PER_CELL;
    const showing = marks.map((mark, i) => {
      // New paint hides nothing until it has spread.
      const newer = marks.slice(0, i).filter((over) => now - over.hitAt > SPREAD_TIME);
      return this.#samplesShowing(mark, newer, cell, isFull ? SAMPLES.length : 1);
    });
    // Pixels search this list, so the fewer that are on it for no reason the better.
    const kept = listed.filter((_, i) => (showing[i] as number) > 0);
    if (kept.length === SLOTS_PER_CELL) kept.splice(showing.lastIndexOf(Math.min(...showing)), 1);
    slots.fill(0);
    slots.set([id, ...kept]);
    this.#dirtyCells.push({ start, count: SLOTS_PER_CELL });
  }

  /** How many samples of a mark, within a cell, are not under newer ones. Stops at `enough`. */
  #samplesShowing(mark: Mark, newer: readonly Mark[], cell: Vec3, enough: number): number {
    const over = newer.filter((other) => dot(other.normal, mark.normal) > SAME_FACING);
    if (over.length === 0) return enough;
    let showing = 0;
    for (let i = 0; i < SAMPLES.length && showing < enough; i++) {
      const sample = sampleOf(mark, SAMPLES[i] as Sample);
      // Samples just outside the cell stand for the paint along its border.
      const p = this.#nearestIn(cell, sample);
      if (distanceBetween(p, sample) > SAMPLE_SPACING * mark.radius) continue;
      if (!over.some((other) => isUnderBody(p, other.position, other.axis, other.radius)))
        showing++;
    }
    return showing;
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

function reachOfMark(normal: Vec3, axis: Vec3, radius: number): number {
  return radius * Math.max(reachOf(axis), isSteep(normal) ? DRIP_REACH : 0);
}

const isSteep = (normal: Vec3): boolean => Math.abs(normal.y) < DRIP_STEEPNESS;

function createSamples(): readonly Sample[] {
  const steps = Math.round(SAMPLE_REACH / SAMPLE_SPACING);
  const line = Array.from({ length: 2 * steps + 1 }, (_, i) => (i - steps) * SAMPLE_SPACING);
  const grid = line
    .flatMap((along) => line.map((across) => ({ along, across, down: 0 })))
    .filter(({ along, across }) => Math.hypot(along, across) <= SAMPLE_REACH);
  return [...grid, { along: 0, across: 0, down: DRIP_SAMPLE_DEPTH }];
}

/** Lifted into the cell that it is looked up in. */
function sampleOf({ position, normal, axis, radius }: Mark, sample: Sample): Vec3 {
  const along = normalize(axis);
  const middle = addScaled(position, normal, LOOKUP_LIFT);
  const forward = addScaled(middle, along, sample.along * radius);
  const point = addScaled(forward, cross(normal, along), sample.across * radius);
  return isSteep(normal) ? addScaled(point, UP, -sample.down * radius) : point;
}
