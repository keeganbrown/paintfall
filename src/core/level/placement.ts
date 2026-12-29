import { add, addScaled, distanceBetween, normalize, sub, type Vec3, vec3 } from '../math.ts';
import type { Rng } from '../rng.ts';
import { footprintDistance, footprintsOf, isFootprintKnown } from '../terrain/footprint.ts';
import { solidBottom } from '../terrain/heights.ts';
import { type Solid, solidBounds, solidDistance } from '../terrain/solids.ts';
import type { Terrain } from '../terrain/surface.ts';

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
/** Further than the roof reaches from the middle, by enough to stand in beside whatever has landed. */
const SHELTER_CLEARANCE = 3.3;
/** Parts higher than this above the floor are on the roof, however far they have sunk into it. */
const SHELTERED_BELOW = 2.3;
const ROUTE_CLEARANCE = 2.2;
const SIGHT_CLEARANCE = 1;
/** Pieces land within this fraction of the way to an island's edges. */
export const ISLAND_INTERIOR = 0.85;
/** Spacing of the points at which a shape's underside is checked against what is below. */
const FOOTPRINT_STEP = 0.4;
/** Parts this close to touching are taken to be touching. */
const CONTACT_TOLERANCE = 0.3;
/** The share of a shape's feet that must be on something. */
const MIN_SUPPORT = 0.12;

/**
 * How far a shape may sink, in metres, onto the tips of what it lands on, if that is what it takes for
 * enough of it to be held up. Ruins crumble where they meet; without this, few would find a footing.
 */
const SETTLING = [0, 0.25, 0.5, 0.75];

/** Where a shape would come to rest, and whether it would stay there rather than topple. */
export type Rest = Readonly<{ height: number; isSteady: boolean }>;

/** People climb up to each point of the route from within this far. */
const CLIMBING_ROOM = 4.6;
/** Gaps between these heights, beneath a piece, are ones that a climber could get wedged in. */
const SHALLOWEST_POCKET = 0.6;
const DEEPEST_POCKET = 2.4;

/** Whether a shape at rest would leave a low gap beneath itself where people climb a landmark. */
export function makesPocket(shape: Shape, at: Vec3, terrain: Terrain, { route }: Way): boolean {
  return undersideOf(shape).soles.some((sole) => {
    const [x, z] = [at.x + sole.x, at.z + sole.z];
    if (!route.some((point) => Math.hypot(point.x - x, point.z - z) < CLIMBING_ROOM)) return false;
    const gap = at.y + sole.bottom - (terrain.heightAt(x, z) ?? Number.NEGATIVE_INFINITY);
    return gap > SHALLOWEST_POCKET && gap < DEEPEST_POCKET;
  });
}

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
  return settle(undersideOf(shape), x, z, terrain, highest);
}

/**
 * Whether a few points on the underside of a large shape are enough to see that it would not rest
 * steadily. Checking all of them takes many times as long, and most spots are no good. It is wrong now
 * and then, which only costs a spot. Small shapes are quick to check properly.
 */
export function looksHopeless(
  shape: Shape,
  x: number,
  z: number,
  terrain: Terrain,
  highest: number,
): boolean {
  const { sample } = undersideOf(shape);
  return sample !== null && !settle(sample, x, z, terrain, highest)?.isSteady;
}

function settle(
  { soles, middleX, middleZ, feet }: Footing,
  x: number,
  z: number,
  terrain: Terrain,
  highest: number,
): Rest | null {
  const contacts: number[] = [];
  let top = Number.NEGATIVE_INFINITY;
  for (const sole of soles) {
    const ground = terrain.heightAt(x + sole.x, z + sole.z);
    const contactAt = ground === null ? Number.NEGATIVE_INFINITY : ground - sole.bottom;
    // Checking every point takes a while, so stop as soon as the answer is known.
    if (contactAt > highest) return null;
    top = Math.max(top, contactAt);
    contacts.push(contactAt);
  }
  if (top === Number.NEGATIVE_INFINITY) return null;

  const isSteadyAt = (height: number): boolean => {
    const touching = soles.filter((_, i) => (contacts[i] as number) > height - CONTACT_TOLERANCE);
    const isHeldUp = (side: (sole: Sole) => number): boolean =>
      touching.some((sole) => side(sole) <= 0) && touching.some((sole) => side(sole) >= 0);
    return (
      touching.length >= feet * MIN_SUPPORT &&
      isHeldUp((sole) => sole.x - middleX) &&
      isHeldUp((sole) => sole.z - middleZ)
    );
  };
  const sunk = SETTLING.find((depth) => isSteadyAt(top - depth));
  return { height: top - (sunk ?? 0), isSteady: sunk !== undefined };
}

/** A point on the underside of a shape, relative to its base. */
type Sole = Readonly<{ x: number; z: number; bottom: number }>;
type Footing = Readonly<{
  soles: readonly Sole[];
  middleX: number;
  middleZ: number;
  /** How many soles are low enough to stand on. */
  feet: number;
}>;
/** `sample` has only some of the soles, if there are many. */
type Underside = Footing & Readonly<{ sample: Footing | null }>;

/** A shape with more soles than this is large, and one in so many of them is a fair sample. */
const MANY_SOLES = 200;
const SAMPLE_EVERY = 5;

/**
 * Works out one of the things about a shape that finding a spot for it takes, so that it can be done
 * in advance and a little at a time. False if there is nothing left to do.
 */
export function study(shape: Shape): boolean {
  if (!isFootprintKnown(shape)) footprintsOf(shape);
  else if (!undersides.has(shape)) undersideOf(shape);
  else return false;
  return true;
}

const undersides = new WeakMap<Shape, Underside>();

/** Remembered, because it is needed again for every spot that is tried. */
function undersideOf(shape: Shape): Underside {
  const known = undersides.get(shape);
  if (known) return known;
  const soles = solesOf(shape);
  const mean = (axis: 'x' | 'z'): number =>
    soles.reduce((sum, sole) => sum + sole[axis], 0) / soles.length;
  const [middleX, middleZ] = [mean('x'), mean('z')];
  const footingOn = (some: readonly Sole[]): Footing => ({
    soles: some,
    middleX,
    middleZ,
    feet: some.filter(({ bottom }) => bottom < CONTACT_TOLERANCE).length,
  });
  const isLarge = soles.length > MANY_SOLES;
  const sample = isLarge ? footingOn(soles.filter((_, i) => i % SAMPLE_EVERY === 0)) : null;
  const underside = { ...footingOn(soles), sample };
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

/** Whether a shape put down at (x, z) leaves the route uncovered, however high up it is. */
export const keepsWayClear = (shape: Shape, x: number, z: number, { route }: Way): boolean =>
  route.every((point) => gapBetween(shape, x, z, point) > ROUTE_CLEARANCE);

/** Whether a shape put down at (x, z) leaves plenty of room around the start, for a level to begin with. */
export const keepsStartOpen = (shape: Shape, x: number, z: number, { spawn }: Way): boolean =>
  gapBetween(shape, x, z, spawn) > SPAWN_CLEARANCE;

/** Metres across the map from a shape put down at (x, z) to a point. */
const gapBetween = (shape: Shape, x: number, z: number, point: Vec3): number =>
  footprintsOf(shape).reduce(
    (gap, footprint) => Math.min(gap, footprintDistance(footprint, point.x - x, point.z - z)),
    Number.POSITIVE_INFINITY,
  );

/**
 * Whether a shape at rest leaves whoever is at the start alone. It may come right up to their shelter, and
 * land on its roof, but no part of it may be under there with them.
 */
export const sparesShelter = (shape: Shape, at: Vec3, { spawn }: Way): boolean =>
  footprintsOf(shape).every(
    (footprint) =>
      at.y + footprint.bottom > spawn.y + SHELTERED_BELOW ||
      footprintDistance(footprint, spawn.x - at.x, spawn.z - at.z) > SHELTER_CLEARANCE,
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
