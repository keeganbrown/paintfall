import { dot } from '../math.ts';
import { coversLayer } from './layers.ts';
import { frameOf, type Mark } from './mark.ts';
import { BODY_RADIUS } from './splatShape.ts';

/**
 * Splats that meet run together, and have a lip only around the outside of them all. To know where that
 * is, pixels would have to look for other paint under every lip, so it is worked out here instead: at this
 * many places around a splat, whether just outside its edge is well inside another.
 */
export const JOINS = 12;
const ALL_JOINED = (1 << JOINS) - 1;
/** Just outside the edge of a splat, in radii, fingers aside. */
const JOIN_RADIUS = 0.92;
const JOIN_PLACES = Array.from({ length: JOINS }, (_, i) => {
  const angle = (i / JOINS) * 2 * Math.PI;
  return { x: JOIN_RADIUS * Math.cos(angle), y: JOIN_RADIUS * Math.sin(angle) };
});
/** How far inside, as a share of the other splat's body, whose lobes go further than it. */
const JOIN_DEPTH = 1.05;
/** How far apart, in radii, the surfaces of two splats may be, as on a dome, for them to join. */
export const JOIN_GAP = 0.35;

/**
 * Bits for the places around a mark where another is, along with those `already` known. Measured flat, as
 * a surface may have curved away between the two. This is worked out for every pair that meets, so it is
 * done with plain numbers.
 */
export function joinsOf(mark: Mark, other: Mark, already: number): number {
  if (already === ALL_JOINED || !coversLayer(other.layer, mark.layer)) return already;
  const { position: q, normal: m, axis: b } = other;
  const [x, y, z] = [mark.position.x - q.x, mark.position.y - q.y, mark.position.z - q.z];
  const { along: u, across: v } = frameOf(mark);
  const stretch = Math.sqrt(dot(b, b));
  const furthest = (JOIN_DEPTH * BODY_RADIUS * other.radius) ** 2;
  // Everything about a place around the mark is a sum of what the middle and the two directions give.
  const along = [(x * b.x + y * b.y + z * b.z) / stretch, dot(u, b) / stretch, dot(v, b) / stretch];
  const height = [x * m.x + y * m.y + z * m.z, dot(u, m), dot(v, m)];
  let joins = already;
  for (let i = 0; i < JOINS; i++) {
    const { x: s, y: t } = JOIN_PLACES[i] as { x: number; y: number };
    const [px, py, pz] = [x + s * u.x + t * v.x, y + s * u.y + t * v.y, z + s * u.z + t * v.z];
    const l = (along[0] as number) + s * (along[1] as number) + t * (along[2] as number);
    const h = (height[0] as number) + s * (height[1] as number) + t * (height[2] as number);
    const acrossSquared = px * px + py * py + pz * pz - l * l - h * h;
    if ((l * l) / stretch + acrossSquared * stretch < furthest) joins |= 1 << i;
  }
  return joins;
}
