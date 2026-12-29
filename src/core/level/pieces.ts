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

export type Kind = keyof typeof FAMILIES;
export const KINDS = Object.keys(FAMILIES) as Kind[];

/**
 * How often each kind turns up, and how big it is compared to what it is modelled at. Slender things
 * are enlarged and sprawling ones reduced, so that all are about as likely to find a place to land, and
 * about as hard to dodge.
 */
const MIX: Readonly<Record<Kind, Readonly<{ share: number; scale: number }>>> = {
  column: { share: 1, scale: 1.6 },
  fallenColumn: { share: 3, scale: 1 },
  colonnade: { share: 1, scale: 0.8 },
  tempietto: { share: 2, scale: 0.85 },
  obelisk: { share: 2, scale: 1.7 },
  pedestal: { share: 2, scale: 1.7 },
  arcade: { share: 3, scale: 1 },
  windowWall: { share: 2, scale: 1.4 },
  trilithon: { share: 2, scale: 1.1 },
  moonGate: { share: 2, scale: 1.3 },
  exedra: { share: 2, scale: 1.1 },
  pediment: { share: 3, scale: 1 },
  cornice: { share: 3, scale: 1.05 },
  stairs: { share: 4, scale: 1.1 },
  spiralStair: { share: 4, scale: 1.3 },
  ziggurat: { share: 3, scale: 0.85 },
  turret: { share: 4, scale: 1.35 },
  vault: { share: 2, scale: 1 },
  ribbedDome: { share: 4, scale: 1.05 },
  bowl: { share: 3, scale: 1.25 },
  leaningSlabs: { share: 2, scale: 1.1 },
  lattice: { share: 1, scale: 1.3 },
  cofferedSlab: { share: 4, scale: 1.25 },
};
const DECK = KINDS.flatMap((kind) => Array.from({ length: MIX[kind].share }, () => kind)) as [
  Kind,
  ...Kind[],
];

const SIZES = { smallest: 0.67, largest: 1.32 };
/** Now and then, something enormous. */
const HUGE = { share: 0.08, smallest: 1.6, largest: 2.1 };

/** Every doubling in size is as likely as any other. */
function pickSize(rng: Rng, hugeShare: number): number {
  const { smallest, largest } = rng.next() < hugeShare ? HUGE : SIZES;
  return smallest * (largest / smallest) ** rng.next();
}

export function buildPiece(rng: Rng, hugeShare = HUGE.share): Shape {
  const kind = rng.pick(DECK);
  return buildKind(rng, kind, pickSize(rng, hugeShare));
}

/** A piece of a chosen kind. `size` is 1 for a middling one. */
export const buildKind = (rng: Rng, kind: Kind, size: number): Shape =>
  turned(FAMILIES[kind](rng, size * MIX[kind].scale), rng.range(0, 2 * Math.PI));
