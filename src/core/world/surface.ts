import { addScaled, normalize, UP, type Vec3, vec3 } from '../math.ts';
import { type Piece, type PieceState, pieceStateAt } from './pieces.ts';
import { type Solid, solidBounds, solidDistance } from './solids.ts';

/** Everything the game needs to know about geometry: how far away it is, and which way it faces. */
export interface Surface {
  /** Signed distance to the nearest surface, capped at MAX_DISTANCE. */
  distance(p: Vec3): number;
  /** Unit direction away from the nearest surface. Only meaningful within MAX_DISTANCE. */
  normal(p: Vec3): Vec3;
  /** Whether `p` is inside something that will never move out of the way. */
  isInsidePermanent(p: Vec3): boolean;
  /** Which moving piece the nearest surface belongs to; null if it is permanent. */
  pieceAt(p: Vec3): number | null;
  /** How far a piece is from fully risen (never positive), or null while it is gone. */
  liftOf(piece: number): number | null;
  /** Where the bit of surface nearest `p` will be once its piece is fully risen. */
  toRest(p: Vec3): Vec3;
}

/** Distances beyond this are not resolved, which lets each lookup consider only nearby solids. */
export const MAX_DISTANCE = 2;

const CELL_SIZE = 4;
const NORMAL_EPSILON = 1e-3;

const cellOf = (v: number): number => Math.floor(v / CELL_SIZE);
const cellKey = (cx: number, cz: number): string => `${cx},${cz}`;

/** A solid, and which moving piece it belongs to, if any. */
type Part = Readonly<{ solid: Solid; piece: number | null }>;

/**
 * The union of permanent solids and moving pieces, bucketed into vertical columns for fast lookup.
 * Pieces only move vertically, so they never leave their columns.
 */
export class Terrain implements Surface {
  readonly #pieces: readonly Piece[];
  readonly #columns = new Map<string, Part[]>();
  #states: readonly PieceState[] = [];

  constructor(solids: readonly Solid[], pieces: readonly Piece[] = []) {
    this.#pieces = pieces;
    for (const solid of solids) this.#fileUnderColumns({ solid, piece: null });
    pieces.forEach((piece, index) => {
      for (const solid of piece.solids) this.#fileUnderColumns({ solid, piece: index });
    });
    this.advance(0);
  }

  /** What each piece is doing now, in the order they were given. */
  get pieceStates(): readonly PieceState[] {
    return this.#states;
  }

  /** Moves every piece to where it belongs at `time`, in seconds since the level began. */
  advance(time: number): void {
    this.#states = this.#pieces.map((piece) => pieceStateAt(piece, time));
  }

  distance(p: Vec3): number {
    return this.#nearest(p).distance;
  }

  normal(p: Vec3): Vec3 {
    const e = NORMAL_EPSILON;
    const at = (x: number, y: number, z: number): number =>
      this.distance(vec3(p.x + x, p.y + y, p.z + z));
    return normalize(
      vec3(at(e, 0, 0) - at(-e, 0, 0), at(0, e, 0) - at(0, -e, 0), at(0, 0, e) - at(0, 0, -e)),
      UP,
    );
  }

  isInsidePermanent(p: Vec3): boolean {
    return this.#columnAt(p).some(
      ({ solid, piece }) => piece === null && solidDistance(solid, p) < 0,
    );
  }

  pieceAt(p: Vec3): number | null {
    return this.#nearest(p).piece;
  }

  liftOf(piece: number): number | null {
    const state = this.#states[piece];
    return state?.isPresent ? state.lift : null;
  }

  toRest(p: Vec3): Vec3 {
    const piece = this.pieceAt(p);
    const lift = piece === null ? null : this.liftOf(piece);
    return lift === null ? p : vec3(p.x, p.y - lift, p.z);
  }

  #nearest(p: Vec3): { distance: number; piece: number | null } {
    let distance = MAX_DISTANCE;
    let nearest: number | null = null;
    for (const { solid, piece } of this.#columnAt(p)) {
      const lift = piece === null ? 0 : this.liftOf(piece);
      if (lift === null) continue;
      const d = solidDistance(solid, lift === 0 ? p : vec3(p.x, p.y - lift, p.z));
      if (d < distance) {
        distance = d;
        nearest = piece;
      }
    }
    return { distance, piece: nearest };
  }

  #columnAt(p: Vec3): readonly Part[] {
    return this.#columns.get(cellKey(cellOf(p.x), cellOf(p.z))) ?? [];
  }

  #fileUnderColumns(part: Part): void {
    const { min, max } = solidBounds(part.solid);
    for (let cx = cellOf(min.x - MAX_DISTANCE); cx <= cellOf(max.x + MAX_DISTANCE); cx++) {
      for (let cz = cellOf(min.z - MAX_DISTANCE); cz <= cellOf(max.z + MAX_DISTANCE); cz++) {
        const key = cellKey(cx, cz);
        const column = this.#columns.get(key);
        if (column) column.push(part);
        else this.#columns.set(key, [part]);
      }
    }
  }
}

/** Terrain where nothing moves. */
export const createSurface = (solids: readonly Solid[]): Terrain => new Terrain(solids);

const HIT_TOLERANCE = 1e-3;
const MIN_MARCH_STEP = 2e-3;

/** Distance along the ray to the first surface, or null if nothing is hit within `maxDistance`. */
export function raycast(
  surface: Surface,
  origin: Vec3,
  direction: Vec3,
  maxDistance: number,
): number | null {
  let travelled = 0;
  while (travelled <= maxDistance) {
    const d = surface.distance(addScaled(origin, direction, travelled));
    if (d < HIT_TOLERANCE) return travelled;
    travelled += Math.max(d, MIN_MARCH_STEP);
  }
  return null;
}
