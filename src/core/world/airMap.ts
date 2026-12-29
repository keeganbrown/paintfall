import type { Vec3 } from '../math.ts';
import type { Bounds } from './solids.ts';
import type { Terrain } from './surface.ts';

/** A place that is written to over and over, so that nothing is thrown away. */
export type MutableVec = { x: number; y: number; z: number };

/** How finely a map is drawn, and how much of the air around someone it covers. */
export type Scale = Readonly<{
  /** Metres from one place to the next. Smaller finds narrower gaps, and takes longer. */
  cell: number;
  /** How many cells it covers each way from the goal. */
  across: number;
  below: number;
  above: number;
  /** Room there must be around the middle of a cell, and halfway to the next. */
  room: number;
  squeeze: number;
}>;

/** What is known of a cell: whether there is room in it, and then, two bits each, of its joins. */
const UNKNOWN = 0;
const SHUT = 1;
const OPEN = 2;
/** With so much room that nothing can be between it and the next. */
const WIDE = 3;

/** The bits that say whether a cell is joined to the one above it, each way. */
const X_BITS = 2;
const Y_BITS = 4;
const Z_BITS = 6;

/** Steps from the goal, plus one. Nothing on a map is further than a byte can hold, or else it waits. */
const FURTHEST = 250;
/** Measuring the room somewhere counts for this many looks at places already measured. */
const MEASURING = 7;
/** How far along the way to look for somewhere that can be flown to directly, in cells. */
const STRIDES = [7, 4, 2, 1];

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

/** Steps to the goal from everywhere around it. */
type Flood = {
  readonly steps: Uint8Array;
  /** The cell in the world that the map's first cell is. */
  readonly corner: MutableVec;
  isReady: boolean;
  /** Whether it got as far as the edge of the map. If not, the goal is shut in, as far as it can tell. */
  isOpen: boolean;
};

/**
 * A map of the air around one place, with the way there from everywhere on it. It spreads outward from
 * the goal like water, a little at a time. What room there is where is measured only once, as the world
 * must not change.
 */
export class AirMap {
  readonly #terrain: Terrain;
  readonly #scale: Scale;
  readonly #width: number;
  readonly #height: number;
  readonly #layer: number;
  /** The cell that the way leads to. */
  readonly #middle: number;
  /** Around the middle, all is known of anything that has more room than this. */
  readonly #vast: number;
  /** What is known of each cell of the world, or if it is not kept, of the map. */
  readonly #cells: Uint8Array;
  readonly #isKept: boolean;
  readonly #from: MutableVec;
  readonly #size: MutableVec;
  readonly #queue: Int32Array;
  #head = 0;
  #tail = 0;
  #work = 0;
  /** The one to go by, and the one being worked out. */
  #current: Flood;
  #next: Flood;
  #isSpreading = false;
  /** The last place that it looked at, if it was asked to stop somewhere. */
  readonly end: MutableVec = { x: 0, y: 0, z: 0 };

  /**
   * Given the bounds of the world, it remembers all that it measures, which takes memory. Given another
   * map of the same scale, it shares what that one knows.
   */
  constructor(terrain: Terrain, scale: Scale, memory: Bounds | AirMap | null) {
    const { cell, across, below, above, squeeze } = scale;
    this.#terrain = terrain;
    this.#scale = scale;
    this.#width = 2 * across + 1;
    this.#height = below + above + 1;
    this.#layer = this.#width ** 2;
    this.#middle = across + this.#width * across + this.#layer * below;
    this.#vast = cell * (Math.SQRT2 + 1) + squeeze;
    this.#isKept = memory !== null;
    if (memory instanceof AirMap) {
      this.#from = memory.#from;
      this.#size = memory.#size;
      this.#cells = memory.#cells;
    } else {
      const { from, size } = memory ? extentOf(memory, cell) : NOWHERE;
      this.#from = { ...from };
      this.#size = memory ? size : { x: this.#width, y: this.#height, z: this.#width };
      this.#cells = new Uint8Array(this.#size.x * this.#size.y * this.#size.z);
    }
    const cells = this.#layer * this.#height;
    this.#queue = new Int32Array(cells);
    this.#current = createFlood(cells);
    this.#next = createFlood(cells);
  }

  /**
   * Works out a little more of the way, and says how much of `work` is left over. It need go no further
   * than the first place, going outward, that is `farEnough`.
   */
  update(goal: Vec3, work: number, farEnough?: (p: Vec3) => boolean): number {
    if (!this.#isSpreading) {
      // The world stands still, so the way is good for as long as the goal does.
      if (this.isFor(goal)) return work;
      this.#begin(goal);
    }
    let left = work;
    while (this.#head < this.#tail) {
      if (left <= 0) return 0;
      const cell = this.#queue[this.#head++] as number;
      left -= this.#spread(cell);
      if (!farEnough) continue;
      this.#middleOf(this.#next, cell, this.end);
      if (!farEnough(this.end)) continue;
      this.#next.isOpen = true;
      break;
    }
    this.#isSpreading = false;
    this.#next.isReady = true;
    [this.#current, this.#next] = [this.#next, this.#current];
    return Math.max(0, left);
  }

  /** Whether it is finished, and leads to the cell that a place is in. */
  isFor(goal: Vec3): boolean {
    return this.#current.isReady && this.#indexOf(this.#current, goal) === this.#middle;
  }

  /** Whether there is anything to go by yet. */
  get isKnown(): boolean {
    return this.#current.isReady;
  }

  /** Whether the goal is shut in, as far as something that needs this much room is concerned. */
  get isShutIn(): boolean {
    return this.#current.isReady && !this.#current.isOpen;
  }

  /** Whether the way from here would be known by now, if there were one. */
  covers(p: Vec3): boolean {
    return this.#current.isReady && this.#indexOf(this.#current, p) >= 0;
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
      if (isClear(this.#terrain, p, out, this.#scale.squeeze)) return true;
    }
    this.#middleOf(this.#best, start, out);
    return true;
  }

  /** Whether there is room on this map at a place that its way does not lead to. */
  isCutOff(p: Vec3): boolean {
    const cell = this.#indexOf(this.#current, p);
    if (cell < 0 || this.#current.steps[cell] !== 0) return false;
    this.#middleOf(this.#current, cell, spot);
    if (this.#terrain.distance(spot) < this.#scale.room) return false;
    return isClear(this.#terrain, p, spot, TOUCHING);
  }

  #begin(goal: Vec3): void {
    const { steps, corner } = this.#next;
    const { cell: size, across, below } = this.#scale;
    steps.fill(0);
    corner.x = Math.floor(goal.x / size) - across;
    corner.y = Math.floor(goal.y / size) - below;
    corner.z = Math.floor(goal.z / size) - across;
    this.#next.isReady = false;
    this.#next.isOpen = false;
    if (!this.#isKept) {
      this.#cells.fill(UNKNOWN);
      Object.assign(this.#from, corner);
    }
    this.#isSpreading = true;
    this.#head = 0;
    this.#tail = 0;
    // Whoever it is may be up against a wall, so that the way begins beside them.
    if (this.#roomIn(this.#middle) !== SHUT) {
      this.#reach(this.#middle, 1);
      return;
    }
    for (const dy of BESIDE) {
      for (const dz of BESIDE) {
        for (const dx of BESIDE) {
          const cell = this.#middle + dx + this.#width * dz + this.#layer * dy;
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
    const width = this.#width;
    const layer = this.#layer;
    const x = cell % width;
    const y = Math.floor(cell / layer);
    const z = Math.floor(cell / width) % width;
    const isEdge = x === 0 || z === 0 || x === width - 1 || z === width - 1;
    if (isEdge || y === this.#height - 1) this.#next.isOpen = true;
    if (y > 0) this.#tryJoin(cell - layer, cell - layer, cell, Y_BITS, reached);
    if (y < this.#height - 1) this.#tryJoin(cell + layer, cell, cell + layer, Y_BITS, reached);
    if (x > 0) this.#tryJoin(cell - 1, cell - 1, cell, X_BITS, reached);
    if (x < width - 1) this.#tryJoin(cell + 1, cell, cell + 1, X_BITS, reached);
    if (z > 0) this.#tryJoin(cell - width, cell - width, cell, Z_BITS, reached);
    if (z < width - 1) this.#tryJoin(cell + width, cell, cell + width, Z_BITS, reached);
    return this.#work;
  }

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
    const { cell: size, room: least, squeeze } = this.#scale;
    const room = gap < least ? SHUT : gap > size + squeeze ? WIDE : OPEN;
    this.#cells[world] = (this.#cells[world] as number) | room;
    if (gap > this.#vast) this.#markAround(world);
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
    const isOpen = this.#terrain.distance(spot) > this.#scale.squeeze;
    this.#cells[world] = (this.#cells[world] as number) | ((isOpen ? OPEN : SHUT) << bits);
    return isOpen;
  }

  /** Where a cell of the map being worked out is in `#cells`, or -1 if it is outside the world. */
  #worldCell(cell: number): number {
    const { corner } = this.#next;
    const x = corner.x + (cell % this.#width) - this.#from.x;
    const y = corner.y + Math.floor(cell / this.#layer) - this.#from.y;
    const z = corner.z + (Math.floor(cell / this.#width) % this.#width) - this.#from.z;
    const size = this.#size;
    if (x < 0 || y < 0 || z < 0 || x >= size.x || y >= size.y || z >= size.z) return -1;
    return x + size.x * (y + size.y * z);
  }

  #middleOf({ corner }: Flood, cell: number, out: MutableVec): void {
    const { cell: size } = this.#scale;
    const width = this.#width;
    out.x = (corner.x + (cell % width) + 0.5) * size;
    out.y = (corner.y + Math.floor(cell / this.#layer) + 0.5) * size;
    out.z = (corner.z + (Math.floor(cell / width) % width) + 0.5) * size;
  }

  /** The cell on the way that is nearest its end, out of those here and next to here, or -1. */
  #nearestOnWay(p: Vec3): number {
    const flood = this.#best;
    const here = this.#indexOf(flood, p);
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
    const width = this.#width;
    const layer = this.#layer;
    const x = cell % width;
    const y = Math.floor(cell / layer);
    const z = Math.floor(cell / width) % width;
    let best = steps[cell] === 0 ? -1 : cell;
    const consider = (other: number): void => {
      const left = steps[other] as number;
      if (left !== 0 && (best < 0 || left < (steps[best] as number))) best = other;
    };
    if (y > 0) consider(cell - layer);
    if (y < this.#height - 1) consider(cell + layer);
    if (x > 0) consider(cell - 1);
    if (x < width - 1) consider(cell + 1);
    if (z > 0) consider(cell - width);
    if (z < width - 1) consider(cell + width);
    return best;
  }

  /** Where a place is on the map, or -1 if it is off it. */
  #indexOf({ corner }: Flood, p: Vec3): number {
    const { cell: size } = this.#scale;
    const width = this.#width;
    const x = Math.floor(p.x / size) - corner.x;
    const y = Math.floor(p.y / size) - corner.y;
    const z = Math.floor(p.z / size) - corner.z;
    const isOn = x >= 0 && x < width && y >= 0 && y < this.#height && z >= 0 && z < width;
    return isOn ? x + width * z + this.#layer * y : -1;
  }
}

const NOWHERE = { from: { x: 0, y: 0, z: 0 }, size: { x: 0, y: 0, z: 0 } };

/** Which cells the world takes up, and one more all round. */
function extentOf({ min, max }: Bounds, cell: number): { from: MutableVec; size: MutableVec } {
  const cellOf = (v: number): number => Math.floor(v / cell);
  const from = { x: cellOf(min.x) - 1, y: cellOf(min.y) - 1, z: cellOf(min.z) - 1 };
  const size = {
    x: cellOf(max.x) + 2 - from.x,
    y: cellOf(max.y) + 2 - from.y,
    z: cellOf(max.z) + 2 - from.z,
  };
  return { from, size };
}

const createFlood = (cells: number): Flood => ({
  steps: new Uint8Array(cells),
  corner: { x: 0, y: 0, z: 0 },
  isReady: false,
  isOpen: false,
});

const BESIDE = [0, -1, 1];
/** Less than this between two places would mean that they are on either side of something. */
const TOUCHING = 0.05;
/** Written to over and over, so that nothing is thrown away. */
const probe: MutableVec = { x: 0, y: 0, z: 0 };
const spot: MutableVec = { x: 0, y: 0, z: 0 };
