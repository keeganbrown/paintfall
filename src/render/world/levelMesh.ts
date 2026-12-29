import type { Level } from '../../core/level/level.ts';
import { type Solid, solidBounds } from '../../core/terrain/solids.ts';
import { MeshBuilder, type MeshData } from './solidMesh.ts';

/** Column, in the texture of where pieces are, for what was there from the start. */
export const PERMANENT = 0;

/** Everything in a level, as one mesh. Shapes that fall come after what was there from the start. */
export type LevelMesh = Readonly<{
  data: MeshData;
  /** Per column of the texture of where pieces are: where in the mesh that piece ends. */
  drawnUpTo: readonly number[];
}>;

export function buildLevelMesh({ solids, shapes }: Level): LevelMesh {
  const builder = new MeshBuilder();
  for (const solid of highestFirst(solids)) builder.add(solid, PERMANENT);
  const drawnUpTo = [builder.indexCount];
  shapes.forEach((shape, i) => {
    for (const solid of shape) builder.add(solid, i + 1);
    drawnUpTo.push(builder.indexCount);
  });
  return { data: builder.finish(), drawnUpTo };
}

/**
 * What stands on an island hides a lot of it, and an island hides its own underside. Drawing in this
 * order, whatever is hidden costs next to nothing.
 */
function highestFirst(solids: readonly Solid[]): readonly Solid[] {
  const topOf = new Map(solids.map((solid) => [solid, solidBounds(solid).max.y]));
  return [...solids].sort((a, b) => (topOf.get(b) as number) - (topOf.get(a) as number));
}
