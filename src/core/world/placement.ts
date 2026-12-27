import { add, addScaled, distanceBetween, normalize, sub, type Vec3, vec3 } from '../math.ts';
import type { Rng } from '../rng.ts';
import { type Solid, solidBottom, solidBounds, solidDistance } from './solids.ts';
import type { Terrain } from './surface.ts';

/** Solids that belong together and move as one. */
export type Shape = readonly Solid[];

export interface Island {
  /** Middle of its top. */
  readonly center: Vec3;
  readonly halfWidth: number;
  readonly halfLength: number;
}

/** The places that must never be covered, so that every level can be finished. */
export interface Way {
  readonly spawn: Vec3;
  /** Floor position of the exit door. */
  readonly exit: Vec3;
  /** Points that lead from spawn to exit: each launch tower top, then the exit. */
  readonly route: readonly Vec3[];
}

export const SPAWN_EYE_HEIGHT = 1.6;
const EXIT_EYE_LINE = 1.2;
const SPAWN_CLEARANCE = 4;
const ROUTE_CLEARANCE = 2.2;
const SIGHT_CLEARANCE = 1;
/** Pieces land within this fraction of the way to an island's edges. */
export const ISLAND_INTERIOR = 0.85;
/** Spacing of the points at which a shape's underside is checked against what is below. */
const FOOTPRINT_STEP = 0.4;
/** Parts this close to touching are taken to be touching. */
const CONTACT_TOLERANCE = 0.3;
/** The share of a shape's feet that must be on something. */
const MIN_SUPPORT = 0.2;

/** Where a shape would come to rest, and whether it would stay there rather than topple. */
export type Rest = Readonly<{ height: number; isSteady: boolean }>;

/**
 * Drops a shape at (x, z) until the first part of its underside meets something. Null if there is
 * nothing below, or if it would come to rest higher than `highest`. Whatever a shape has below its
 * base is allowed to bury itself.
 */
export function findRest(
  shape: Shape,
  x: number,
  z: number,
  terrain: Terrain,
  highest = Number.POSITIVE_INFINITY,
): Rest | null {
  const soles: { x: number; z: number; bottom: number; contactAt: number | null }[] = [];
  for (const { x: dx, z: dz, bottom } of undersideOf(shape)) {
    const ground = terrain.heightAt(x + dx, z + dz);
    const contactAt = ground === null ? null : ground - bottom;
    // Checking every point takes a while, so stop as soon as the answer is known.
    if (contactAt !== null && contactAt > highest) return null;
    soles.push({ x: dx, z: dz, bottom, contactAt });
  }
  const heights = soles.flatMap(({ contactAt }) => (contactAt === null ? [] : [contactAt]));
  if (heights.length === 0) return null;
  const height = heights.reduce((a, b) => Math.max(a, b));

  const touching = soles.filter(
    ({ contactAt }) => contactAt !== null && contactAt > height - CONTACT_TOLERANCE,
  );
  const feet = soles.filter(({ bottom }) => bottom < CONTACT_TOLERANCE);
  const isBalanced = (['x', 'z'] as const).every((axis) => {
    const middle = soles.reduce((sum, sole) => sum + sole[axis], 0) / soles.length;
    return (
      touching.some((sole) => sole[axis] <= middle) && touching.some((sole) => sole[axis] >= middle)
    );
  });
  return { height, isSteady: isBalanced && touching.length >= feet.length * MIN_SUPPORT };
}

/** Points across the underside of a shape, relative to its base. */
function undersideOf(shape: Shape): { x: number; z: number; bottom: number }[] {
  return shape.flatMap((solid) => {
    const { min, max } = solidBounds(solid);
    const points = [];
    for (const x of samples(min.x, max.x)) {
      for (const z of samples(min.z, max.z)) {
        const bottom = solidBottom(solid, x, z);
        if (bottom !== null) points.push({ x, z, bottom: Math.max(0, bottom) });
      }
    }
    return points;
  });
}

/** Evenly spaced values from the middle of each step between two limits. */
function samples(min: number, max: number): number[] {
  const count = Math.max(1, Math.round((max - min) / FOOTPRINT_STEP));
  return Array.from({ length: count }, (_, i) => min + ((i + 0.5) * (max - min)) / count);
}

/** A random spot on an island, not too near its edges. */
export const spotOn = (rng: Rng, { center, halfWidth, halfLength }: Island): Vec3 =>
  add(
    center,
    vec3(
      rng.range(-ISLAND_INTERIOR, ISLAND_INTERIOR) * halfWidth,
      0,
      rng.range(-ISLAND_INTERIOR, ISLAND_INTERIOR) * halfLength,
    ),
  );

/** The line from a player at the start to the middle of the door. */
export const viewOfExit = (spawn: Vec3, exit: Vec3): { eye: Vec3; door: Vec3 } => ({
  eye: add(spawn, vec3(0, SPAWN_EYE_HEIGHT, 0)),
  door: add(exit, vec3(0, EXIT_EYE_LINE, 0)),
});

/** Whether solids leave the start and the route uncovered. */
export function keepsWayClear(solids: Shape, { spawn, route }: Way): boolean {
  // Measured level with each solid's middle, so that nothing hangs over these places either.
  const gapBeside = (solid: Solid, { x, z }: Vec3): number =>
    solidDistance(solid, vec3(x, solid.center.y, z));
  return solids.every(
    (solid) =>
      gapBeside(solid, spawn) > SPAWN_CLEARANCE &&
      route.every((point) => gapBeside(solid, point) > ROUTE_CLEARANCE),
  );
}

/** Whether solids leave the exit in plain view of a player at the start. */
export function keepsExitInView(solids: Shape, { spawn, exit }: Way): boolean {
  const { eye, door } = viewOfExit(spawn, exit);
  return !solids.some((solid) => blocksSegment(solid, eye, door, SIGHT_CLEARANCE));
}

/** Sphere-marches one solid's distance field along a segment. */
function blocksSegment(solid: Solid, from: Vec3, to: Vec3, clearance: number): boolean {
  const direction = normalize(sub(to, from));
  const total = distanceBetween(from, to);
  const minStep = 0.05;
  for (let t = 0; t < total; ) {
    const gap = solidDistance(solid, addScaled(from, direction, t)) - clearance;
    if (gap <= 0) return true;
    t += Math.max(gap, minStep);
  }
  return false;
}
