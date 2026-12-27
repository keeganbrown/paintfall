import { add, addScaled, distanceBetween, normalize, sub, type Vec3, vec3 } from '../math.ts';
import type { Rng } from '../rng.ts';
import { footprintDistance, footprintsOf } from './footprint.ts';
import { solidBottom } from './heights.ts';
import { type Solid, solidBounds, solidDistance } from './solids.ts';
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
  const { soles, middleX, middleZ, feet } = undersideOf(shape);
  const contacts: number[] = [];
  let height = Number.NEGATIVE_INFINITY;
  for (const sole of soles) {
    const ground = terrain.heightAt(x + sole.x, z + sole.z);
    const contactAt = ground === null ? Number.NEGATIVE_INFINITY : ground - sole.bottom;
    // Checking every point takes a while, so stop as soon as the answer is known.
    if (contactAt > highest) return null;
    height = Math.max(height, contactAt);
    contacts.push(contactAt);
  }
  if (height === Number.NEGATIVE_INFINITY) return null;

  const touching = soles.filter((_, i) => (contacts[i] as number) > height - CONTACT_TOLERANCE);
  const isHeldUp = (side: (sole: Sole) => number): boolean =>
    touching.some((sole) => side(sole) <= 0) && touching.some((sole) => side(sole) >= 0);
  const isBalanced = isHeldUp((sole) => sole.x - middleX) && isHeldUp((sole) => sole.z - middleZ);
  return { height, isSteady: isBalanced && touching.length >= feet * MIN_SUPPORT };
}

/** A point on the underside of a shape, relative to its base. */
type Sole = Readonly<{ x: number; z: number; bottom: number }>;
type Underside = Readonly<{
  soles: readonly Sole[];
  middleX: number;
  middleZ: number;
  /** How many soles are low enough to stand on. */
  feet: number;
}>;

/** Works out in advance what `findRest` needs to know about a shape, which takes a while. */
export const studyUnderside = (shape: Shape): void => void undersideOf(shape);

const undersides = new WeakMap<Shape, Underside>();

/** Remembered, because it is needed again for every spot that is tried. */
function undersideOf(shape: Shape): Underside {
  const known = undersides.get(shape);
  if (known) return known;
  const soles = solesOf(shape);
  const mean = (axis: 'x' | 'z'): number =>
    soles.reduce((sum, sole) => sum + sole[axis], 0) / soles.length;
  const underside = {
    soles,
    middleX: mean('x'),
    middleZ: mean('z'),
    feet: soles.filter(({ bottom }) => bottom < CONTACT_TOLERANCE).length,
  };
  undersides.set(shape, underside);
  return underside;
}

/** More steps than any shape is long. */
const MAX_ACROSS = 1 << 12;

/** At most one point for each square of the map: the lowest of all the parts there. */
function solesOf(shape: Shape): readonly Sole[] {
  const lowest = new Map<number, Sole>();
  for (const solid of shape) {
    const { min, max } = solidBounds(solid);
    const [countX, countZ] = [stepsAcross(min.x, max.x), stepsAcross(min.z, max.z)];
    for (let i = 0; i < countX; i++) {
      const x = min.x + ((i + 0.5) * (max.x - min.x)) / countX;
      for (let j = 0; j < countZ; j++) {
        const z = min.z + ((j + 0.5) * (max.z - min.z)) / countZ;
        const square = Math.floor(x / FOOTPRINT_STEP) * MAX_ACROSS + Math.floor(z / FOOTPRINT_STEP);
        const known = lowest.get(square);
        if (known && known.bottom <= Math.max(0, min.y)) continue;
        const underside = solidBottom(solid, x, z);
        if (underside === null) continue;
        const bottom = Math.max(0, underside);
        if (!known || bottom < known.bottom) lowest.set(square, { x, z, bottom });
      }
    }
  }
  return [...lowest.values()];
}

const stepsAcross = (min: number, max: number): number =>
  Math.max(1, Math.round((max - min) / FOOTPRINT_STEP));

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

/** Whether a shape put down at (x, z) leaves the start and the route uncovered, however high up it is. */
export const keepsWayClear = (shape: Shape, x: number, z: number, { spawn, route }: Way): boolean =>
  footprintsOf(shape).every(
    (footprint) =>
      footprintDistance(footprint, spawn.x - x, spawn.z - z) > SPAWN_CLEARANCE &&
      route.every(
        (point) => footprintDistance(footprint, point.x - x, point.z - z) > ROUTE_CLEARANCE,
      ),
  );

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
