import type { Rng } from '../rng.ts';
import { turned } from './masonry.ts';
import * as columns from './pieces/columns.ts';
import * as heaps from './pieces/heaps.ts';
import * as shelters from './pieces/shelters.ts';
import * as walls from './pieces/walls.ts';
import type { Shape } from './placement.ts';

/**
 * Pieces of architecture that have come loose from somewhere. Each kind is told apart in the air by its
 * silhouette alone, and has steps, sills, flutes or hollows to find with paint once it is down. They
 * are built around the origin, standing on the ground, and none can shut anyone in.
 */
export const FAMILIES = { ...columns, ...walls, ...heaps, ...shelters } satisfies Record<
  string,
  (rng: Rng, size: number) => Shape
>;

/** Kinds that turn up less often than the rest, because they are the biggest or the plainest. */
const RARE: readonly (keyof typeof FAMILIES)[] = ['tempietto', 'bowl', 'pedestal'];
const everyKind = Object.keys(FAMILIES) as (keyof typeof FAMILIES)[];
/** Each kind is in here twice, except for the rare ones. */
const DECK = [...everyKind, ...everyKind.filter((kind) => !RARE.includes(kind))] as [
  keyof typeof FAMILIES,
];

/** Most pieces are about as big as each other, and a few are enormous. */
const HUGE_SHARE = 0.08;
const sizeOf = (rng: Rng): number =>
  rng.next() < HUGE_SHARE ? rng.range(1.7, 2.2) : rng.range(0.85, 1.4);

export function buildPiece(rng: Rng): Shape {
  const build = FAMILIES[rng.pick(DECK)];
  return turned(build(rng, sizeOf(rng)), rng.range(0, 2 * Math.PI));
}
