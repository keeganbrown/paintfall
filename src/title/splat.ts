import { createRng } from '../core/rng.ts';

/** A burst of paint about to be drawn: one ragged body, flecks thrown clear of it, and runs. */
export type Splat = Readonly<{
  x: number;
  y: number;
  radius: number;
  colour: string;
  /** The same paint where it is thickest, at the rim. */
  rimColour: string;
  /** Distances from the middle, evenly spaced round it, as shares of the radius. */
  edge: readonly number[];
  flecks: readonly Readonly<{ x: number; y: number; radius: number }>[];
  runs: readonly Readonly<{ x: number; width: number; length: number }>[];
}>;

type Paint = Readonly<Pick<Splat, 'x' | 'y' | 'radius' | 'colour' | 'rimColour'>>;

const EDGE_POINTS = 26;
const RIM = 0.94;

export function createSplat(paint: Paint, seed: number): Splat {
  const rng = createRng(seed);
  const [a, b, c] = [rng.range(0, 6.3), rng.range(0, 6.3), rng.range(0, 6.3)];
  const edge = Array.from({ length: EDGE_POINTS }, (_, i) => {
    const angle = (i / EDGE_POINTS) * 2 * Math.PI;
    const lobes = 0.09 * Math.sin(3 * angle + a) + 0.07 * Math.sin(5 * angle + b);
    const spike = rng.next() < 0.2 ? rng.range(0.1, 0.32) : 0;
    return 0.82 + lobes + 0.05 * Math.sin(11 * angle + c) + spike;
  });
  const flecks = Array.from({ length: 7 }, () => {
    const angle = rng.range(0, 2 * Math.PI);
    const distance = rng.range(1.05, 1.55);
    const x = distance * Math.cos(angle);
    return { x, y: distance * Math.sin(angle), radius: rng.range(0.02, 0.09) / distance };
  });
  const runs = Array.from({ length: 3 }, () => ({
    x: rng.range(-0.6, 0.6),
    width: rng.range(0.05, 0.1),
    length: rng.range(0.3, 1.5),
  }));
  return { ...paint, edge, flecks, runs };
}

/** `size` and `run` go from 0 to 1 as the paint spreads, and then trickles down. */
export function drawSplat(
  context: CanvasRenderingContext2D,
  { x, y, radius, colour, rimColour, edge, flecks, runs }: Splat,
  size: number,
  run: number,
): void {
  context.save();
  context.translate(x, y);
  context.scale(radius * size, radius * size);
  for (const [fill, share] of [
    [rimColour, 1],
    [colour, RIM],
  ] as const) {
    context.fillStyle = fill;
    context.beginPath();
    traceEdge(context, edge, share);
    for (const fleck of flecks) {
      context.moveTo(fleck.x + fleck.radius, fleck.y);
      context.arc(fleck.x, fleck.y, fleck.radius * share, 0, 2 * Math.PI);
    }
    context.fill();
    for (const { x: at, width, length } of runs) {
      const inset = 1 - share;
      context.beginPath();
      context.roundRect(
        at - width / 2 + inset / 4,
        0,
        width - inset / 2,
        0.7 + length * run,
        width,
      );
      context.fill();
    }
  }
  context.restore();
}

/** A smooth closed curve through the points halfway between neighbours. */
function traceEdge(
  context: CanvasRenderingContext2D,
  edge: readonly number[],
  share: number,
): void {
  const point = (i: number): readonly [number, number] => {
    const angle = (i / edge.length) * 2 * Math.PI;
    const distance = (edge[i % edge.length] ?? 1) * share;
    return [distance * Math.cos(angle), distance * Math.sin(angle)];
  };
  const between = (i: number): readonly [number, number] => {
    const [[ax, ay], [bx, by]] = [point(i), point(i + 1)];
    return [(ax + bx) / 2, (ay + by) / 2];
  };
  context.moveTo(...between(edge.length - 1));
  for (let i = 0; i < edge.length; i++) context.quadraticCurveTo(...point(i), ...between(i));
}
