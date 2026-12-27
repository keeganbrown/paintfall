import { BufferGeometry, Float32BufferAttribute } from 'three';
import type { Point } from '../core/doorway.ts';

/** Corners gentler than this are part of a curve, and are shaded as one. */
const CURVE = Math.cos(Math.PI / 5);

/** One straight piece of a line, with the direction it faces at each end: to the left of its travel. */
type Piece = Readonly<{ a: Point; b: Point; facingA: Point; facingB: Point }>;

/**
 * Carries a moulding round an opening, as a joiner would, with mitred corners. The profile's x is how
 * far out from the opening it is, and its y how far forward. Both lines must turn their left side to
 * whoever is looking at them.
 */
export function sweep(profile: readonly Point[], outline: readonly Point[]): BufferGeometry {
  const profilePieces = piecesOf(profile);
  const outlinePieces = piecesOf(outline);
  const mitres = outline.map((_, i) => mitreAt(outline, i));
  const positions: number[] = [];
  const normals: number[] = [];

  outlinePieces.forEach((along, i) => {
    const ends = [
      { at: along.a, mitre: mitres[i] as Point, facing: along.facingA },
      { at: along.b, mitre: mitres[i + 1] as Point, facing: along.facingB },
    ] as const;
    for (const across of profilePieces) {
      const sides = [
        { at: across.a, facing: across.facingA },
        { at: across.b, facing: across.facingB },
      ] as const;
      for (const [end, side] of TWO_TRIANGLES) {
        const { at, mitre, facing } = ends[end];
        const { at: out, facing: turned } = sides[side];
        positions.push(at.x + mitre.x * out.x, at.y + mitre.y * out.x, out.y);
        normals.push(facing.x * turned.x, facing.y * turned.x, turned.y);
      }
    }
  });

  return new BufferGeometry()
    .setAttribute('position', new Float32BufferAttribute(positions, 3))
    .setAttribute('normal', new Float32BufferAttribute(normals, 3));
}

/** Corners of a quad as [end of the outline piece, side of the profile piece]. */
const TWO_TRIANGLES = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 0],
  [1, 1],
  [0, 1],
] as const;

function piecesOf(line: readonly Point[]): Piece[] {
  const facing = line.slice(1).map((b, i) => leftOf(line[i] as Point, b));
  return facing.map((own, i): Piece => {
    const smooth = (neighbour: Point | undefined): Point =>
      neighbour && dot(own, neighbour) > CURVE ? unit(sum(own, neighbour)) : own;
    return {
      a: line[i] as Point,
      b: line[i + 1] as Point,
      facingA: smooth(facing[i - 1]),
      facingB: smooth(facing[i + 1]),
    };
  });
}

/** Which way, and how far per metre of width, a corner of the outline moves outward. */
function mitreAt(outline: readonly Point[], i: number): Point {
  const here = outline[i] as Point;
  const before = outline[i - 1];
  const after = outline[i + 1];
  if (before && after) {
    const a = leftOf(before, here);
    const b = leftOf(here, after);
    const both = sum(a, b);
    const share = 1 / (1 + dot(a, b));
    return { x: both.x * share, y: both.y * share };
  }
  // The feet are cut level with the ground.
  const facing = after ? leftOf(here, after) : leftOf(before as Point, here);
  return { x: 1 / facing.x, y: 0 };
}

const sum = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const dot = (a: Point, b: Point): number => a.x * b.x + a.y * b.y;
const unit = ({ x, y }: Point): Point => ({ x: x / Math.hypot(x, y), y: y / Math.hypot(x, y) });
const leftOf = (a: Point, b: Point): Point => unit({ x: a.y - b.y, y: b.x - a.x });
