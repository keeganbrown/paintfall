import { add, lerp, type Vec3, vec3 } from '../math.ts';
import { createRng, type Rng } from '../rng.ts';
import { type Bounds, mergeBounds, moveSolid, type Solid, solidBounds } from '../terrain/solids.ts';
import { Terrain } from '../terrain/surface.ts';
import { buildIsland, groundAlong, KINDS_OF_PLACE } from './islands.ts';
import {
  buildLaunchTower,
  buildShelter,
  buildSummit,
  LAUNCH_TOWER_REACH,
  type Landmark,
  SUMMIT_REACH,
} from './landmarks.ts';
import { upTo } from './masonry.ts';
import { buildPiece } from './pieces.ts';
import {
  findRest,
  type Island,
  keepsExitInView,
  keepsStartOpen,
  keepsWayClear,
  makesPocket,
  type Shape,
  spotOn,
  viewOfExit,
  type Way,
} from './placement.ts';
import { landscapeOf, stormOf } from './storm.ts';

/**
 * A level is a chain of islands running toward -Z, separated by bottomless chasms. Each chasm has
 * a launch tower on its near side tall enough to glide across from. The exit stands on a summit
 * on the last island and is always in view from the spawn point.
 */
export interface Level extends Way {
  readonly seed: number;
  /** 1 for the first level; later levels are longer with wider chasms. */
  readonly number: number;
  /** What is there from the start. */
  readonly solids: readonly Solid[];
  /** What will fall from the sky, in order, each with its base at the origin. */
  readonly shapes: readonly Shape[];
  readonly islands: readonly [Island, ...Island[]];
  readonly bounds: Bounds;
  /** Falling below this height kills the player. */
  readonly killY: number;
}

/** A short enough drop that dying is quick, but long enough to see it coming. */
const KILL_DEPTH = 15;
const MAX_ISLANDS = 6;
/**
 * Launch towers are tall enough to cross from while covering only this many metres forward for each
 * metre down. A good glide goes more than twice as far, which leaves room for error or for overshooting
 * to somewhere better.
 */
const PLANNED_GLIDE = 2.75;
const LAUNCH_TOWER_OFFSET = 7;
/** How far a launch tower stands from the edge of its island. */
const LAUNCH_SETBACK = 4;
const SPAWN_SETBACK = 4;
/** Nothing starts out higher than this above its island, so that the skyline belongs to the landmarks. */
const MAX_START_PILE = 5;
/** Room for paint on whatever piles up above the original skyline. */
const PILE_HEADROOM = 12;

export function generateLevel(seed: number, number = 1): Level {
  const rng = createRng(seed * 7919 + number);
  const { chasm, breadth } = landscapeOf(number);
  const { pieces, hugeShare } = stormOf(number);
  const islands = layOutIslands(rng, Math.min(2 + number, MAX_ISLANDS), chasm, breadth);
  const first = islands[0];
  const last = islands[islands.length - 1] as Island;

  const spawn = vec3(first.center.x, first.center.y, nearEdge(first) - SPAWN_SETBACK);
  const summit = placeSummit(rng, last);
  const exit = summit.top;
  const { eye, door } = viewOfExit(spawn, exit);
  const launchTowers = islands.slice(0, -1).map((island, i) => {
    const next = islands[i + 1] as Island;
    return placeLaunchTower(rng, island, next, chasm, sightLineX(eye, door, farEdge(island)));
  });
  const route = [...launchTowers.map((tower) => tower.top), exit];
  const way = { spawn, exit, route };

  const landmarks = [
    ...placeShelter(seed, number, spawn, exit),
    ...[...launchTowers, summit].flatMap((landmark) => landmark.structure),
  ];
  const grounds = layGround(rng, islands, way, number);
  const permanent = [...grounds, ...landmarks];
  const solids = [...permanent, ...scatter(rng, islands, permanent, way)];
  const bounds = mergeBounds(solids.map(solidBounds));
  return {
    seed,
    number,
    solids,
    shapes: Array.from({ length: pieces }, () => buildPiece(rng, hugeShare)),
    islands,
    ...way,
    bounds: { ...bounds, max: add(bounds.max, vec3(0, PILE_HEADROOM, 0)) },
    killY: bounds.min.y - KILL_DEPTH,
  };
}

function layOutIslands(
  rng: Rng,
  count: number,
  chasm: number,
  breadth: number,
): [Island, ...Island[]] {
  const islands: Island[] = [];
  let nearEdgeZ = 0;
  let x = 0;
  for (let i = 0; i < count; i++) {
    const halfLength = rng.range(12, 16);
    const y = i === 0 ? 0 : rng.range(-4, 1.5);
    islands.push({
      center: vec3(x, y, nearEdgeZ - halfLength),
      halfWidth: rng.range(14, 18) * breadth,
      halfLength,
    });
    nearEdgeZ -= 2 * halfLength + chasm;
    // Narrow islands stray less, so that the next is always straight ahead of a launch tower.
    x += rng.range(-6, 6) * breadth ** 2;
  }
  return islands as [Island, ...Island[]];
}

const nearEdge = (island: Island): number => island.center.z + island.halfLength;
const farEdge = (island: Island): number => island.center.z - island.halfLength;

const sightLineX = (eye: Vec3, door: Vec3, z: number): number =>
  lerp(eye, door, (z - eye.z) / (door.z - eye.z)).x;

/** Has dice of its own, so that the rest of the level does not depend on it. */
function placeShelter(seed: number, number: number, spawn: Vec3, exit: Vec3): Shape {
  const heading = Math.atan2(spawn.x - exit.x, spawn.z - exit.z);
  return buildShelter(createRng(seed * 6151 + number), spawn, heading);
}

function placeSummit(rng: Rng, island: Island): Landmark {
  const { x, y, z } = island.center;
  return buildSummit(rng, vec3(x, y, z - island.halfLength * 0.4), rng.range(16, 22));
}

function placeLaunchTower(
  rng: Rng,
  island: Island,
  next: Island,
  chasm: number,
  sightX: number,
): Landmark {
  const climbToNext = Math.max(0, next.center.y - island.center.y);
  const height = climbToNext + (chasm + LAUNCH_SETBACK) / PLANNED_GLIDE + rng.range(2, 4);
  // Stand on whichever side of the sight line has more room, so the exit stays in view.
  const side = sightX > island.center.x ? -1 : 1;
  const x = sightX + side * LAUNCH_TOWER_OFFSET;
  const base = vec3(x, island.center.y, farEdge(island) + LAUNCH_SETBACK);
  const heading = Math.atan2(x - next.center.x, base.z - next.center.z);
  return buildLaunchTower(rng, base, height, heading);
}

/** How far a player may stray from the straight line between two landmarks and still find ground. */
const PATH_RADIUS = 2.6;
/** The path begins this far in from the edge that a player glides in over. */
const LANDING_SETBACK = 3.5;
/** Later levels are more broken up. This many levels in, they are half as broken as they get. */
const RUIN_HALFWAY = 5;

function layGround(rng: Rng, islands: readonly Island[], way: Way, number: number): Solid[] {
  const kinds = shuffled(rng, KINDS_OF_PLACE);
  const ruin = (number - 1) / (number - 1 + RUIN_HALFWAY);
  const canStand = (shape: Shape): boolean => keepsExitInView(shape, way);
  return islands.flatMap((island, i) => {
    const goal = way.route[i] as Vec3;
    const isLast = i === islands.length - 1;
    const stand = { x: goal.x, z: goal.z, radius: isLast ? SUMMIT_REACH : LAUNCH_TOWER_REACH };
    if (i === 0) {
      const start = { x: way.spawn.x, z: way.spawn.z, radius: 3.6 };
      const ways = {
        level: [start, stand],
        open: groundAlong(way.spawn, goal, PATH_RADIUS),
        canStand,
      };
      return buildIsland(rng, island, ways, kinds[i] as number, ruin);
    }
    const from = way.route[i - 1] as Vec3;
    const z = nearEdge(island) - LANDING_SETBACK;
    const landing = lerp(from, goal, (z - from.z) / (goal.z - from.z));
    const ways = { level: [stand], open: groundAlong(landing, goal, PATH_RADIUS), canStand };
    return buildIsland(rng, island, ways, kinds[i % KINDS_OF_PLACE] as number, ruin);
  });
}

/** The numbers below `count`, in any order. */
function shuffled(rng: Rng, count: number): number[] {
  const left = upTo(count);
  return upTo(count).map(() => left.splice(rng.int(0, left.length - 1), 1)[0] as number);
}

/** What has already fallen by the time the player arrives. */
function scatter(rng: Rng, islands: readonly Island[], permanent: Shape, way: Way): Solid[] {
  const terrain = new Terrain(permanent);
  const scattered: Solid[] = [];
  for (const island of islands) {
    const count = rng.int(5, 8);
    for (let i = 0; i < count; i++) {
      const shape = buildPiece(rng);
      const { x, z } = spotOn(rng, island);
      if (!keepsWayClear(shape, x, z, way) || !keepsStartOpen(shape, x, z, way)) continue;
      const rest = findRest(shape, x, z, terrain, island.center.y + MAX_START_PILE);
      if (!rest?.isSteady) continue;
      if (makesPocket(shape, vec3(x, rest.height, z), terrain, way)) continue;
      const solids = shape.map((solid) => moveSolid(solid, vec3(x, rest.height, z)));
      if (!keepsExitInView(solids, way)) continue;
      terrain.add(solids);
      scattered.push(...solids);
    }
  }
  return scattered;
}
