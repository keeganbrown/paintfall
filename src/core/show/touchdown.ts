import { add, clamp, distanceBetween, rotateY, scale, type Vec3, vec3 } from '../math.ts';
import type { Rng } from '../rng.ts';
import type { Drop } from '../world/skyfall.ts';
import { type Solid, solidBounds } from '../world/solids.ts';
import type { Particle } from './particles.ts';

/** Parts whose underside is within this of the piece's base are what met the ground. */
const BASE_DEPTH = 0.4;
const PUFFS_PER_METRE = 1.1;
const MIN_PUFFS = 8;
const MAX_PUFFS = 34;
/** Metres round the base of a piece that counts as big. */
const BIG = 24;
/** Beyond this nobody would notice. */
const NOTICEABLE_WITHIN = 45;
const ALL_THERE_WITHIN = 12;

type EdgePoint = Readonly<{ position: Vec3; outward: Vec3 }>;

/** How much of a landing reaches someone at `watcher`: 1 up close, fading to nothing. */
export function nearness({ at }: Drop, watcher: Vec3): number {
  const distance = distanceBetween(at, watcher);
  return clamp((NOTICEABLE_WITHIN - distance) / (NOTICEABLE_WITHIN - ALL_THERE_WITHIN), 0, 1);
}

/** How big a landing is, from 0 to 1, going by what met the ground. */
export const heft = (drop: Drop): number =>
  clamp(baseOf(drop).reduce((sum, solid) => sum + girth(solid), 0) / BIG, 0, 1);

/** A low ring of dust, pushed out from under all round the edge of what has landed. */
export function dustRing(drop: Drop, strength: number, rng: Rng): Particle[] {
  const base = baseOf(drop);
  const total = base.reduce((sum, solid) => sum + girth(solid), 0);
  const count = clamp(Math.round(total * PUFFS_PER_METRE), MIN_PUFFS, MAX_PUFFS);
  const scaleUp = 0.6 + 0.4 * heft(drop);
  return base.flatMap((solid) => {
    const share = Math.max(3, Math.round((count * girth(solid)) / total));
    return Array.from({ length: share }, (_, i) => {
      const { position, outward } = edgeAt(solid, (i + rng.range(0, 0.8)) / share);
      return {
        position: vec3(position.x, drop.at.y, position.z),
        velocity: add(
          scale(outward, rng.range(2.2, 4.4) * scaleUp),
          vec3(0, rng.range(0, 0.35), 0),
        ),
        size: rng.range(0.7, 1.3) * scaleUp,
        life: rng.range(0.55, 0.95),
        strength,
      };
    });
  });
}

const baseOf = ({ solids, at }: Drop): readonly Solid[] => {
  const touching = solids.filter((solid) => solidBounds(solid).min.y < at.y + BASE_DEPTH);
  return touching.length > 0 ? touching : solids;
};

const girth = (solid: Solid): number =>
  solid.kind === 'box' ? 4 * (solid.half.x + solid.half.z) : 2 * Math.PI * solid.radius;

/** A point on the solid's outline as seen from above, `along` being from 0 to 1 all the way round. */
function edgeAt(solid: Solid, along: number): EdgePoint {
  const { center } = solid;
  if (solid.kind !== 'box') {
    const outward = vec3(Math.cos(2 * Math.PI * along), 0, Math.sin(2 * Math.PI * along));
    return { position: add(center, scale(outward, solid.radius)), outward };
  }
  const { x, z } = solid.half;
  let left = along * girth(solid);
  const sides: readonly (readonly [Vec3, Vec3, number])[] = [
    [vec3(x, 0, -z), vec3(0, 0, 1), 2 * z],
    [vec3(x, 0, z), vec3(-1, 0, 0), 2 * x],
    [vec3(-x, 0, z), vec3(0, 0, -1), 2 * z],
    [vec3(-x, 0, -z), vec3(1, 0, 0), 2 * x],
  ];
  for (const [corner, direction, length] of sides) {
    if (left <= length) {
      const local = add(corner, scale(direction, left));
      const outward = vec3(direction.z, 0, -direction.x);
      return {
        position: add(center, rotateY(local, solid.yaw)),
        outward: rotateY(outward, solid.yaw),
      };
    }
    left -= length;
  }
  return { position: center, outward: vec3(1, 0, 0) };
}
