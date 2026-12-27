import {
  addScaled,
  clamp,
  cross,
  distanceBetween,
  dot,
  length,
  normalize,
  scale,
  UP,
  type Vec3,
  vec3,
  ZERO,
} from '../math.ts';
import type { Bounds } from '../world/solids.ts';
import { coversLayer, type Layer } from './layers.ts';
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
  /** Which pieces of the world it is on. */
  layer: Layer;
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
  layer: Layer;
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
export const SLOTS_PER_CELL = 64;

/** Hues share a number with layers, so they must not be rounded up to the next one. */
const LAST_HUE = 0.999;

export const MAX_SPLAT_RADIUS = 1.1;
/** New paint this close to an old splat's centre (as a fraction of its radius) pools into it. */
const POOLING_DISTANCE = 0.3;
const POOLING_GROWTH = 0.25;
const SAME_FACING = 0.8;
/** Only paint that lies this flat against other paint is sure to hide it where they fold over edges. */
const SAME_PLANE = 0.97;
const PLANE_THICKNESS = 0.05;
/** Paint can land slightly outside the level's bounds, on its outer faces. */
const GRID_MARGIN = 1;

/** Seconds for paint to spread out once it hits. */
export const SPREAD_TIME = 0.18;
/** Drips run down surfaces at least this steep, as far as this many radii below the middle. */
export const DRIP_STEEPNESS = 0.7;
export const DRIP_REACH = 1.75;

/** Surfaces are looked up in the cell just in front of them. The shader does the same. */
export const LOOKUP_LIFT = 0.01;

/** Where to check whether a mark is hidden, in radii from its middle: all over it, and its drips. */
type Sample = Readonly<{ along: number; across: number; down: number }>;
const SAMPLE_SPACING = 0.3;
const SAMPLE_REACH = 1.25;
/** Samples count as hidden only well within newer paint, or there could be a gap between two of them. */
const SURE = 0.9;
const DRIP_SAMPLES = { depths: [1.1, 1.4, 1.7], sides: [-0.5, 0, 0.5] };
const SAMPLES = createSamples();
/** Which samples are hidden is kept in the bits of this many whole numbers, 32 in each. */
const WORDS = Math.ceil(SAMPLES.length / 32);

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
  readonly #hidden = new Uint32Array(MAX_SPLATS * WORDS);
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
    this.settle(splat.at);
    const pool = this.#findPool(splat);
    if (pool !== null) {
      this.#growPool(pool, splat);
      return;
    }
    const index = this.#total % MAX_SPLATS;
    this.#total++;
    const { position, normal, direction, radius, hue, layer, at } = splat;
    // Neighbours should not point the same way, and this never lines up with itself.
    const turn = (index * Math.SQRT2) % 1;
    const axis = smearAxis(normal, direction, turn);
    this.#write(index, {
      ...{ position, normal, axis, radius, hue, layer },
      ...{ reach: reachOfMark(normal, axis, radius), oldRadius: 0, oldHue: hue },
      ...{ hitAt: at, bornAt: at },
    });
  }

  /**
   * Finds out what is hidden by paint that has finished spreading since last time. Doing it only once
   * for each mark, and only for what is right underneath, keeps shots cheap however much paint there is. Call it
   * every step, and it is not done in the same one as the next shot.
   */
  settle(now: number): void {
    const isSpread = (id: number): boolean => now - this.#read(id - 1).hitAt > SPREAD_TIME;
    while (this.#spreading[0] !== undefined && isSpread(this.#spreading[0])) {
      this.#hideUnder(this.#spreading.shift() as number);
    }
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
  #findPool({ position, normal, layer }: Splat): number | null {
    for (const id of this.#idsNear(position)) {
      const { position: middle, normal: facing, axis, radius, layer: old } = this.#read(id - 1);
      if (dot(facing, normal) <= SAME_FACING) continue;
      // The pool would have to be on pieces that one or the other is not.
      if (old !== layer) continue;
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
    const { position: p, reach, normal: n, radius, axis: a, hue, layer } = mark;
    const start = index * FLOATS_PER_SPLAT;
    this.splatData.set([p.x, p.y, p.z, reach], start);
    // The whole part is the layer, and the rest is the hue.
    this.splatData.set([n.x, n.y, n.z, layer + Math.min(hue, LAST_HUE)], start + 4);
    this.splatData.set([a.x, a.y, a.z, radius], start + 8);
    this.splatData.set([mark.oldRadius, mark.oldHue, mark.hitAt, mark.bornAt], start + 12);
    this.#dirtySplats.push({ start, count: FLOATS_PER_SPLAT });
    // A pool that grows has its samples in new places, so what was known of them no longer holds.
    this.#hidden.fill(0, index * WORDS, (index + 1) * WORDS);
    this.#spreading.push(index + 1);
    for (const cell of this.#cellsWithin(p, reach)) this.#listInCell(index + 1, cell);
  }

  #read(index: number): Mark {
    const at = (offset: number): number =>
      this.splatData[index * FLOATS_PER_SPLAT + offset] as number;
    const layer = Math.floor(at(7));
    return {
      position: vec3(at(0), at(1), at(2)),
      reach: at(3),
      normal: vec3(at(4), at(5), at(6)),
      layer,
      hue: at(7) - layer,
      axis: vec3(at(8), at(9), at(10)),
      radius: at(11),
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
          if (this.#isNear(cell, center, reach)) cells.push(cell);
        }
      }
    }
    return cells;
  }

  /** Whether anything looked up in a cell is within `reach` of `p`. Cells at the rim take in what is beyond. */
  #isNear(cell: Vec3, p: Vec3, reach: number): boolean {
    const { gridOrigin: o, gridSize: n } = this;
    const x = gapTo(cell.x, n.x, p.x - o.x);
    const y = gapTo(cell.y, n.y, p.y - o.y);
    const z = gapTo(cell.z, n.z, p.z - o.z);
    return x * x + y * y + z * z < reach * reach;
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
   * Pixels search the lists of their cells, so the fewer that are on them for no reason the better. But
   * a mark is forgotten only once all of it is hidden, and then everywhere at once. If just the part in
   * one cell is hidden, there may yet be something there that another part of it folds onto.
   */
  #hideUnder(id: number): void {
    const over = this.#read(id - 1);
    const seen = new Set<number>([id]);
    for (const cell of this.#cellsWithin(over.position, over.reach)) {
      for (const other of olderThan(id, this.#idsIn(cell))) {
        if (seen.has(other)) continue;
        seen.add(other);
        if (!this.#isFlatOn(over, other)) continue;
        const mark = this.#read(other - 1);
        if (this.#hideSamples(other, mark, over)) this.#forget(other, mark);
      }
    }
  }

  /**
   * Whether one mark is on all that another is on, and against it, so that it hides what it is over.
   * This is asked of a great many, so it reads no more than it needs.
   */
  #isFlatOn(over: Mark, id: number): boolean {
    const at = (id - 1) * FLOATS_PER_SPLAT;
    const read = (offset: number): number => this.splatData[at + offset] as number;
    const { position: p, normal: n } = over;
    const [x, y, z] = [p.x - read(0), p.y - read(1), p.z - read(2)];
    const touching = read(3) + over.radius;
    return (
      x * x + y * y + z * z < touching * touching &&
      Math.abs(x * n.x + y * n.y + z * n.z) < PLANE_THICKNESS * over.radius &&
      n.x * read(4) + n.y * read(5) + n.z * read(6) > SAME_PLANE &&
      coversLayer(over.layer, Math.floor(read(7)))
    );
  }

  #forget(id: number, { position, reach }: Mark): void {
    for (const cell of this.#cellsWithin(position, reach)) {
      const listed = this.#idsIn(cell);
      const kept = listed.filter((other) => other !== id);
      if (kept.length < listed.length) this.#relist(cell, kept);
    }
  }

  /** Notes which samples of a mark are under another. Returns whether all of them now are. */
  #hideSamples(id: number, mark: Mark, over: Mark): boolean {
    const frame = frameOf(mark);
    const first = (id - 1) * WORDS;
    let isAllHidden = true;
    for (let i = 0; i < SAMPLES.length; i++) {
      const word = first + (i >> 5);
      const known = this.#hidden[word] as number;
      if (known & (1 << (i & 31))) continue;
      if (isUnderBody(sampleAt(frame, i), over.position, over.axis, SURE * over.radius)) {
        this.#hidden[word] = known | (1 << (i & 31));
      } else isAllHidden = false;
    }
    return isAllHidden;
  }

  /**
   * Which place on a full list to give up. Of those that show equally little it is the newest, since
   * what that uncovers is more likely to be older paint than a bare gap.
   */
  #leastShowing(ids: readonly number[], cell: Vec3): number {
    let [least, place] = [Number.POSITIVE_INFINITY, 0];
    for (let i = 0; i < ids.length && least > 0; i++) {
      const showing = this.#samplesShowing(ids[i] as number, cell, least);
      if (showing < least) [least, place] = [showing, i];
    }
    return place;
  }

  /** How many samples of a mark, within a cell, are not under newer ones. Stops at `enough`. */
  #samplesShowing(id: number, cell: Vec3, enough: number): number {
    const mark = this.#read(id - 1);
    const frame = frameOf(mark);
    const first = (id - 1) * WORDS;
    let showing = 0;
    for (let i = 0; i < SAMPLES.length && showing < enough; i++) {
      if ((this.#hidden[first + (i >> 5)] as number) & (1 << (i & 31))) continue;
      // Samples just outside the cell stand for the paint along its border.
      if (this.#isNear(cell, sampleAt(frame, i), SAMPLE_SPACING * mark.radius)) showing++;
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
  const steps = Math.floor(SAMPLE_REACH / SAMPLE_SPACING);
  const line = Array.from({ length: 2 * steps + 1 }, (_, i) => (i - steps) * SAMPLE_SPACING);
  const grid = line
    .flatMap((along) => line.map((across) => ({ along, across, down: 0 })))
    .filter(({ along, across }) => Math.hypot(along, across) <= SAMPLE_REACH);
  const { depths, sides } = DRIP_SAMPLES;
  return [
    ...grid,
    ...depths.flatMap((down) => sides.map((across) => ({ along: 0, across, down }))),
  ];
}

/** Along one axis, metres from a value to the nearest that is looked up in a cell. */
function gapTo(cell: number, count: number, value: number): number {
  if (cell === 0 || cell === count - 1) return 0;
  const start = cell * CELL_SIZE;
  return Math.max(start - value, value - start - CELL_SIZE, LOOKUP_LIFT) - LOOKUP_LIFT;
}

/** Whatever comes after a mark on a list, if it is on it. */
function olderThan(id: number, ids: readonly number[]): readonly number[] {
  const place = ids.indexOf(id);
  return place === -1 ? [] : ids.slice(place + 1);
}

/** What a mark's samples are measured from, and along, in metres. */
type Frame = Readonly<{ middle: Vec3; along: Vec3; across: Vec3; side: Vec3; fall: Vec3 }>;

function frameOf({ position, normal, axis, radius }: Mark): Frame {
  const stretch = Math.sqrt(length(axis));
  const forward = normalize(axis);
  const fallLine = isSteep(normal) ? addScaled(scale(UP, -1), normal, normal.y) : ZERO;
  const fall = scale(normalize(fallLine), radius);
  return {
    // Lifted into the cell that it is looked up in.
    middle: addScaled(position, normal, LOOKUP_LIFT),
    along: scale(forward, radius * stretch),
    across: scale(cross(normal, forward), radius / stretch),
    side: cross(normal, fall),
    fall,
  };
}

function sampleAt({ middle, along, across, side, fall }: Frame, index: number): Vec3 {
  const sample = SAMPLES[index] as Sample;
  if (sample.down > 0) return addScaled(addScaled(middle, fall, sample.down), side, sample.across);
  return addScaled(addScaled(middle, along, sample.along), across, sample.across);
}
