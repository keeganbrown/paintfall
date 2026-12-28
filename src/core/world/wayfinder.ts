import type { Vec3 } from '../math.ts';
import type { Bounds } from './solids.ts';
import type { Terrain } from './surface.ts';

/** A place that is written to over and over, so that nothing is thrown away. */
export type MutableVec = { x: number; y: number; z: number };

/** Metres from one place on the map to the next. Smaller finds narrower gaps, and takes longer. */
const CELL = 0.6;
/** The map covers this many cells each way from whoever is to be reached. */
const ACROSS = 16;
const BELOW = 6;
const ABOVE = 15;
const WIDTH = 2 * ACROSS + 1;
const HEIGHT = BELOW + ABOVE + 1;
const LAYER = WIDTH * WIDTH;
const CELLS = LAYER * HEIGHT;
/** Room there must be around the middle of a cell, and halfway to the next. */
const ROOM = 0.3;
const SQUEEZE = 0.2;
/** With this much, there is plenty in the cells around it as well. */
const VAST = CELL * Math.SQRT2 + CELL + SQUEEZE;

/** Cells to look at per step, each time counting for much more if its room has yet to be measured. */
const WORK_PER_STEP = 600;
const MEASURING = 7;

/** How far along the way to look for somewhere that can be flown to directly, in cells. */
const STRIDES = [7, 4, 2, 1];

/** What is known of a cell: whether there is room in it, and then, two bits each, of its joins. */
const UNKNOWN = 0;
const SHUT = 1;
const OPEN = 2;
/** With so much room that nothing can be between it and the next. */
const WIDE = 3;

/** Each way from a cell, with the bits that say whether it is joined to the cell above it that way. */
const X_BITS = 2;
const Y_BITS = 4;
const Z_BITS = 6;

/** Steps from the goal, plus one. Nothing on the map is further than a byte can hold, or else it waits. */
const FURTHEST = 250;

/**
 * Whether something small can fly from one place straight to another, keeping `room` clear of the world.
 */
export function isClear(terrain: Terrain, from: Vec3, to: Vec3, room: number): boolean {
  const [dx, dy, dz] = [to.x - from.x, to.y - from.y, to.z - from.z];
  const reach = Math.hypot(dx, dy, dz);
  for (let flown = 0; flown <= reach; ) {
    const share = reach === 0 ? 0 : flown / reach;
    probe.x = from.x + dx * share;
    probe.y = from.y + dy * share;
    probe.z = from.z + dz * share;
    const gap = terrain.distance(probe);
    if (gap < room) return false;
    flown += Math.max(gap - room, room / 2);
  }
  return true;
}
const probe: MutableVec = { x: 0, y: 0, z: 0 };

/** Steps to the goal from everywhere around it, spreading outward like water. */
class Flood {
  readonly steps = new Uint8Array(CELLS);
  /** The cell in the world that the map's first cell is. */
  readonly corner: MutableVec = { x: 0, y: 0, z: 0 };
  isReady = false;
}

/**
 * Finds the way to one place, for many things flying there from anywhere around it. The way is worked out
 * from the goal outward, a little per step, and afresh whenever the goal has moved, so that it is never
 * more than a moment old. What room there is where is measured only once, as the world must not change.
 */
export class Wayfinder {
  readonly #terrain: Terrain;
  /** What is known of each cell of the world. */
  readonly #cells: Uint8Array;
  readonly #from: MutableVec;
  readonly #size: MutableVec;
  readonly #queue = new Int32Array(CELLS);
  #head = 0;
  #tail = 0;
  /** The one to go by, and the one being worked out. */
  #current = new Flood();
  #next = new Flood();
  #isSpreading = false;

  constructor(terrain: Terrain, { min, max }: Bounds) {
    this.#terrain = terrain;
    const cellOf = (v: number): number => Math.floor(v / CELL);
    this.#from = { x: cellOf(min.x) - 1, y: cellOf(min.y) - 1, z: cellOf(min.z) - 1 };
    this.#size = {
      x: cellOf(max.x) + 2 - this.#from.x,
      y: cellOf(max.y) + 2 - this.#from.y,
      z: cellOf(max.z) + 2 - this.#from.z,
    };
    this.#cells = new Uint8Array(this.#size.x * this.#size.y * this.#size.z);
  }

  /** Call every step that a way is wanted. */
  update(goal: Vec3): void {
    if (!this.#isSpreading) {
      // The world stands still, so the way is good for as long as they do.
      if (this.#current.isReady && isMiddleOf(this.#current, goal)) return;
      this.#begin(goal);
    }
    let work = WORK_PER_STEP;
    while (work > 0 && this.#head < this.#tail) {
      work -= this.#spread(this.#queue[this.#head++] as number);
    }
    if (this.#head < this.#tail) return;
    this.#isSpreading = false;
    this.#next.isReady = true;
    [this.#current, this.#next] = [this.#next, this.#current];
  }

  /** Whether the way from here would be known by now, if there were one. */
  covers(p: Vec3): boolean {
    return this.#current.isReady && indexOf(this.#current, p) >= 0;
  }

  /** Whether there is a way from here. */
  reaches(p: Vec3): boolean {
    return this.#nearestOnWay(p) >= 0;
  }

  /** Finds a place further along the way that can be flown to directly. False if there is no way. */
  lead(p: Vec3, out: MutableVec): boolean {
    const start = this.#nearestOnWay(p);
    if (start < 0) return false;
    for (const strides of STRIDES) {
      let cell = start;
      for (let i = 0; i < strides; i++) cell = this.#onward(cell);
      this.#middleOf(this.#best, cell, out);
      if (isClear(this.#terrain, p, out, SQUEEZE)) return true;
    }
    this.#middleOf(this.#best, start, out);
    return true;
  }

  #begin(goal: Vec3): void {
    const { steps, corner } = this.#next;
    steps.fill(0);
    corner.x = Math.floor(goal.x / CELL) - ACROSS;
    corner.y = Math.floor(goal.y / CELL) - BELOW;
    corner.z = Math.floor(goal.z / CELL) - ACROSS;
    this.#next.isReady = false;
    this.#isSpreading = true;
    this.#head = 0;
    this.#tail = 0;
    // Whoever it is may be up against a wall, so that the way begins beside them.
    if (this.#roomIn(MIDDLE) !== SHUT) {
      this.#reach(MIDDLE, 1);
      return;
    }
    for (const dy of BESIDE) {
      for (const dz of BESIDE) {
        for (const dx of BESIDE) {
          const cell = MIDDLE + dx + WIDTH * dz + LAYER * dy;
          if (this.#roomIn(cell) === SHUT) continue;
          this.#middleOf(this.#next, cell, spot);
          if (isClear(this.#terrain, spot, goal, TOUCHING)) this.#reach(cell, 1);
        }
      }
    }
  }

  /** Goes on to whatever is next to a cell, and says how much work that was. */
  #spread(cell: number): number {
    this.#work = 1;
    const reached = this.#next.steps[cell] as number;
    if (reached >= FURTHEST) return 1;
    const x = cell % WIDTH;
    const y = Math.floor(cell / LAYER);
    const z = Math.floor(cell / WIDTH) % WIDTH;
    if (y > 0) this.#tryJoin(cell - LAYER, cell - LAYER, cell, Y_BITS, reached);
    if (y < HEIGHT - 1) this.#tryJoin(cell + LAYER, cell, cell + LAYER, Y_BITS, reached);
    if (x > 0) this.#tryJoin(cell - 1, cell - 1, cell, X_BITS, reached);
    if (x < WIDTH - 1) this.#tryJoin(cell + 1, cell, cell + 1, X_BITS, reached);
    if (z > 0) this.#tryJoin(cell - WIDTH, cell - WIDTH, cell, Z_BITS, reached);
    if (z < WIDTH - 1) this.#tryJoin(cell + WIDTH, cell, cell + WIDTH, Z_BITS, reached);
    return this.#work;
  }
  #work = 0;

  /** Goes on to `to` if there is room there, and between it and its neighbour. */
  #tryJoin(to: number, lower: number, upper: number, bits: number, reached: number): void {
    if (this.#next.steps[to] !== 0) return;
    const [a, b] = [this.#roomIn(lower), this.#roomIn(upper)];
    if (a === SHUT || b === SHUT) return;
    if (a !== WIDE && b !== WIDE && !this.#isJoined(lower, upper, bits)) return;
    this.#reach(to, reached + 1);
  }

  #reach(cell: number, steps: number): void {
    if (this.#next.steps[cell] !== 0) return;
    this.#next.steps[cell] = steps;
    this.#queue[this.#tail++] = cell;
  }

  /** How much room there is in a cell of the map being worked out. */
  #roomIn(cell: number): number {
    const world = this.#worldCell(cell);
    // Beyond the bounds of the world there is only air.
    if (world < 0) return WIDE;
    const known = (this.#cells[world] as number) & 3;
    if (known !== UNKNOWN) return known;
    this.#work += MEASURING;
    this.#middleOf(this.#next, cell, spot);
    const gap = this.#terrain.distance(spot);
    const room = gap < ROOM ? SHUT : gap > CELL + SQUEEZE ? WIDE : OPEN;
    this.#cells[world] = (this.#cells[world] as number) | room;
    if (gap > VAST) this.#markAround(world);
    return room;
  }

  /** In the open, one look is enough for everything next to a cell too. */
  #markAround(world: number): void {
    const { x: width, y: height } = this.#size;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 2) continue;
          const near = world + dx + width * (dy + height * dz);
          if (((this.#cells[near] ?? OPEN) & 3) === UNKNOWN) {
            this.#cells[near] = (this.#cells[near] as number) | WIDE;
          }
        }
      }
    }
  }

  #isJoined(lower: number, upper: number, bits: number): boolean {
    const world = this.#worldCell(lower);
    if (world < 0) return true;
    const known = ((this.#cells[world] as number) >> bits) & 3;
    if (known !== UNKNOWN) return known === OPEN;
    this.#work += MEASURING;
    this.#middleOf(this.#next, lower, spot);
    this.#middleOf(this.#next, upper, probe);
    spot.x = (spot.x + probe.x) / 2;
    spot.y = (spot.y + probe.y) / 2;
    spot.z = (spot.z + probe.z) / 2;
    const isOpen = this.#terrain.distance(spot) > SQUEEZE;
    this.#cells[world] = (this.#cells[world] as number) | ((isOpen ? OPEN : SHUT) << bits);
    return isOpen;
  }

  /** Where a cell of the map being worked out is in `#cells`, or -1 if it is outside the world. */
  #worldCell(cell: number): number {
    const { corner } = this.#next;
    const x = corner.x + (cell % WIDTH) - this.#from.x;
    const y = corner.y + Math.floor(cell / LAYER) - this.#from.y;
    const z = corner.z + (Math.floor(cell / WIDTH) % WIDTH) - this.#from.z;
    const size = this.#size;
    if (x < 0 || y < 0 || z < 0 || x >= size.x || y >= size.y || z >= size.z) return -1;
    return x + size.x * (y + size.y * z);
  }

  #middleOf({ corner }: Flood, cell: number, out: MutableVec): void {
    out.x = (corner.x + (cell % WIDTH) + 0.5) * CELL;
    out.y = (corner.y + Math.floor(cell / LAYER) + 0.5) * CELL;
    out.z = (corner.z + (Math.floor(cell / WIDTH) % WIDTH) + 0.5) * CELL;
  }

  /** The cell on the way that is nearest its end, out of those here and next to here, or -1. */
  #nearestOnWay(p: Vec3): number {
    const flood = this.#best;
    const here = indexOf(flood, p);
    if (here < 0) return -1;
    if (flood.steps[here] !== 0) return here;
    return this.#onward(here);
  }

  /** The first way ever worked out is of use as far as it has got. */
  get #best(): Flood {
    return this.#current.isReady ? this.#current : this.#next;
  }

  /** The best of a cell and those that share a face with it. */
  #onward(cell: number): number {
    const { steps } = this.#best;
    const x = cell % WIDTH;
    const y = Math.floor(cell / LAYER);
    const z = Math.floor(cell / WIDTH) % WIDTH;
    let best = steps[cell] === 0 ? -1 : cell;
    const consider = (other: number): void => {
      const left = steps[other] as number;
      if (left !== 0 && (best < 0 || left < (steps[best] as number))) best = other;
    };
    if (y > 0) consider(cell - LAYER);
    if (y < HEIGHT - 1) consider(cell + LAYER);
    if (x > 0) consider(cell - 1);
    if (x < WIDTH - 1) consider(cell + 1);
    if (z > 0) consider(cell - WIDTH);
    if (z < WIDTH - 1) consider(cell + WIDTH);
    return best;
  }
}

const BESIDE = [0, -1, 1];
/** Less than this between two places would mean that they are on either side of something. */
const TOUCHING = 0.05;
const spot: MutableVec = { x: 0, y: 0, z: 0 };

/** The cell that the way leads to. */
const MIDDLE = ACROSS + WIDTH * ACROSS + LAYER * BELOW;
const isMiddleOf = (flood: Flood, p: Vec3): boolean => indexOf(flood, p) === MIDDLE;

/** Where a place is on a map, or -1 if it is off it. */
function indexOf({ corner }: Flood, p: Vec3): number {
  const x = Math.floor(p.x / CELL) - corner.x;
  const y = Math.floor(p.y / CELL) - corner.y;
  const z = Math.floor(p.z / CELL) - corner.z;
  const isOn = x >= 0 && x < WIDTH && y >= 0 && y < HEIGHT && z >= 0 && z < WIDTH;
  return isOn ? x + WIDTH * z + LAYER * y : -1;
}
