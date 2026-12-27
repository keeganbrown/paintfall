import {
  addScaled,
  clamp,
  cross,
  distanceBetween,
  dot,
  normalize,
  scale,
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
/** No more than 32, as which of them are hidden is kept in the bits of one number. */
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
  /** Per splat: a bit for each of its samples that is under newer paint. */
  readonly #hidden = new Uint32Array(MAX_SPLATS);
  /** Ids of paint that is still spreading, and so hides nothing yet. Oldest first. */
  #spreading: number[] = [];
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
    this.#settle(splat.at);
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

  /** Paint pools into what it lands on, but not into anything buried, where nobody would see it. */
  #findPool({ position, normal }: Splat): number | null {
    for (const id of this.#idsNear(position)) {
      const { position: middle, normal: facing, axis, radius } = this.#read(id - 1);
      if (dot(facing, normal) <= SAME_FACING) continue;
      if (distanceBetween(middle, position) < radius * POOLING_DISTANCE) return id - 1;
      if (isUnderBody(position, middle, axis, radius)) return null;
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
    // A pool that grows has its samples in new places, so what was known of them no longer holds.
    this.#hidden[index] = 0;
    this.#spreading.push(index + 1);
    for (const cell of this.#cellsWithin(p, reach)) this.#listInCell(index + 1, cell);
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

  #cellsWithin(center: Vec3, reach: number): Vec3[] {
    const lo = this.#cellOf(vec3(center.x - reach, center.y - reach, center.z - reach));
    const hi = this.#cellOf(vec3(center.x + reach, center.y + reach, center.z + reach));
    const cells: Vec3[] = [];
    for (let y = lo.y; y <= hi.y; y++) {
      for (let z = lo.z; z <= hi.z; z++) {
        for (let x = lo.x; x <= hi.x; x++) {
          const cell = vec3(x, y, z);
          if (distanceBetween(this.#nearestIn(cell, center), center) < reach) cells.push(cell);
        }
      }
    }
    return cells;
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
    const listed = this.#idsIn(cell);
    if (listed.includes(id)) return;
    if (listed.length === SLOTS_PER_CELL) listed.splice(this.#leastShowing(listed, cell), 1);
    this.#relist(cell, [id, ...listed]);
  }

  #relist(cell: Vec3, ids: readonly number[]): void {
    const start = this.#slotStart(cell);
    this.cellData.fill(0, start, start + SLOTS_PER_CELL);
    this.cellData.set(ids, start);
    this.#dirtyCells.push({ start, count: SLOTS_PER_CELL });
  }

  /**
   * Finds out what is hidden by paint that has finished spreading since last time. Doing it only once
   * for each mark, and only for what is right underneath, keeps shots cheap however much paint there is.
   */
  #settle(now: number): void {
    const isSpread = (id: number): boolean => now - this.#read(id - 1).hitAt > SPREAD_TIME;
    while (this.#spreading[0] !== undefined && isSpread(this.#spreading[0])) {
      this.#hideUnder(this.#spreading.shift() as number);
    }
  }

  /** Pixels search the lists of their cells, so the fewer that are on them for no reason the better. */
  #hideUnder(id: number): void {
    const over = this.#read(id - 1);
    const cells = this.#cellsWithin(over.position, over.reach);
    const newlyHidden = new Set<number>();
    for (const other of new Set(cells.flatMap((cell) => olderThan(id, this.#idsIn(cell))))) {
      const mark = this.#read(other - 1);
      const isTouching = distanceBetween(mark.position, over.position) < mark.reach + over.radius;
      if (!isTouching || dot(mark.normal, over.normal) <= SAME_FACING) continue;
      const before = this.#hidden[other - 1] as number;
      this.#hidden[other - 1] = samplesUnder(over, mark, before);
      if (this.#hidden[other - 1] !== before) newlyHidden.add(other);
    }
    for (const cell of cells) {
      const listed = this.#idsIn(cell);
      const kept = listed.filter(
        (other) => !newlyHidden.has(other) || this.#isShowing(other, cell),
      );
      if (kept.length < listed.length) this.#relist(cell, kept);
    }
  }

  /**
   * Which place on a full list to give up. Of those that show equally little it is the newest, since
   * what that uncovers is more likely to be older paint than a bare gap.
   */
  #leastShowing(ids: readonly number[], cell: Vec3): number {
    let [least, place] = [Number.POSITIVE_INFINITY, 0];
    ids.forEach((id, i) => {
      const showing = this.#samplesShowing(id, cell, least);
      if (showing < least) [least, place] = [showing, i];
    });
    return place;
  }

  #isShowing(id: number, cell: Vec3): boolean {
    return this.#samplesShowing(id, cell, 1) > 0;
  }

  /** How many samples of a mark, within a cell, are not under newer ones. Stops at `enough`. */
  #samplesShowing(id: number, cell: Vec3, enough: number): number {
    const hidden = this.#hidden[id - 1] as number;
    const mark = this.#read(id - 1);
    const frame = frameOf(mark);
    let showing = 0;
    for (let i = 0; i < SAMPLES.length && showing < enough; i++) {
      if (hidden & (1 << i)) continue;
      const p = sampleAt(frame, i);
      // Samples just outside the cell stand for the paint along its border.
      const isInCell = distanceBetween(this.#nearestIn(cell, p), p) <= SAMPLE_SPACING * mark.radius;
      if (isInCell) showing++;
    }
    return showing;
  }

  #idsNear(p: Vec3): number[] {
    return this.#idsIn(this.#cellOf(p));
  }

  /** The marks listed in a cell, newest first. */
  #idsIn(cell: Vec3): number[] {
    const start = this.#slotStart(cell);
    const ids: number[] = [];
    for (let slot = start; slot < start + SLOTS_PER_CELL; slot++) {
      const id = this.cellData[slot] as number;
      if (id === 0) break;
      ids.push(id);
    }
    return ids;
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

/** Whatever comes after a mark on a list, if it is on it. */
function olderThan(id: number, ids: readonly number[]): readonly number[] {
  const place = ids.indexOf(id);
  return place === -1 ? [] : ids.slice(place + 1);
}

/** Bits for the samples of `mark` that are hidden: those that already were, and those under `over`. */
function samplesUnder(over: Mark, mark: Mark, already: number): number {
  const frame = frameOf(mark);
  let hidden = already;
  for (let i = 0; i < SAMPLES.length; i++) {
    if (hidden & (1 << i)) continue;
    if (isUnderBody(sampleAt(frame, i), over.position, over.axis, over.radius)) hidden |= 1 << i;
  }
  return hidden;
}

/** What a mark's samples are measured from, and along, in metres. */
type Frame = Readonly<{ middle: Vec3; forward: Vec3; sideways: Vec3; fall: number }>;

function frameOf({ position, normal, axis, radius }: Mark): Frame {
  // Lifted into the cell that it is looked up in.
  const middle = addScaled(position, normal, LOOKUP_LIFT);
  const forward = scale(normalize(axis), radius);
  return { middle, forward, sideways: cross(normal, forward), fall: isSteep(normal) ? radius : 0 };
}

function sampleAt({ middle, forward, sideways, fall }: Frame, index: number): Vec3 {
  const { along, across, down } = SAMPLES[index] as Sample;
  return vec3(
    middle.x + along * forward.x + across * sideways.x,
    middle.y + along * forward.y + across * sideways.y - down * fall,
    middle.z + along * forward.z + across * sideways.z,
  );
}
