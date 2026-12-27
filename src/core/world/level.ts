import { add, lerp, rotateY, sub, type Vec3, vec3, ZERO } from '../math.ts';
import { createRng, type Rng } from '../rng.ts';
import {
  findRest,
  type Island,
  keepsExitInView,
  keepsWayClear,
  type Shape,
  spotOn,
  viewOfExit,
  type Way,
} from './placement.ts';
import { type Bounds, mergeBounds, moveSolid, type Solid, solidBounds } from './solids.ts';
import { stormOf } from './storm.ts';
import { Terrain } from './surface.ts';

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

const ISLAND_THICKNESS = 14;
/** A short enough drop that dying is quick, but long enough to see it coming. */
const KILL_DEPTH = 15;
const MAX_ISLANDS = 6;
const MAX_CHASM = 26;
/**
 * Launch towers are tall enough to cross from while covering only this many metres forward for each
 * metre down. A good glide goes more than twice as far, which leaves room for error or for overshooting
 * to somewhere better.
 */
const PLANNED_GLIDE = 2.75;
const LAUNCH_TOWER_OFFSET = 7;
/** Room for paint on whatever piles up above the original skyline. */
const PILE_HEADROOM = 12;

export function generateLevel(seed: number, number = 1): Level {
  const rng = createRng(seed * 7919 + number);
  const chasm = Math.min(11 + 2 * number, MAX_CHASM);
  const islands = layOutIslands(rng, Math.min(2 + number, MAX_ISLANDS), chasm);
  const first = islands[0];
  const last = islands[islands.length - 1] as Island;

  const spawn = vec3(first.center.x, first.center.y, first.center.z + first.halfLength - 4);
  const summit = buildSummit(rng, last);
  const exit = summit.top;
  const { eye, door } = viewOfExit(spawn, exit);

  const launchTowers = islands.slice(0, -1).map((island, i) => {
    const next = islands[i + 1] as Island;
    return buildLaunchTower(rng, island, next, chasm, sightLineX(eye, door, farEdge(island)));
  });

  const route = [...launchTowers.map((tower) => tower.top), exit];
  const permanent = [
    ...islands.map(islandSolid),
    ...summit.structure,
    ...launchTowers.flatMap((tower) => tower.structure),
  ];
  const solids = [...permanent, ...scatter(rng, islands, permanent, { spawn, exit, route })];
  const bounds = mergeBounds(solids.map(solidBounds));
  return {
    seed,
    number,
    solids,
    shapes: Array.from({ length: stormOf(number).pieces }, () => buildShape(rng)),
    islands,
    spawn,
    exit,
    route,
    bounds: { ...bounds, max: add(bounds.max, vec3(0, PILE_HEADROOM, 0)) },
    killY: bounds.min.y - KILL_DEPTH,
  };
}

function layOutIslands(rng: Rng, count: number, chasm: number): [Island, ...Island[]] {
  const islands: Island[] = [];
  let nearEdgeZ = 0;
  let x = 0;
  for (let i = 0; i < count; i++) {
    const halfLength = rng.range(12, 16);
    const y = i === 0 ? 0 : rng.range(-4, 1.5);
    islands.push({
      center: vec3(x, y, nearEdgeZ - halfLength),
      halfWidth: rng.range(14, 18),
      halfLength,
    });
    nearEdgeZ -= 2 * halfLength + chasm;
    x += rng.range(-6, 6);
  }
  return islands as [Island, ...Island[]];
}

const farEdge = (island: Island): number => island.center.z - island.halfLength;

const sightLineX = (eye: Vec3, door: Vec3, z: number): number =>
  lerp(eye, door, (z - eye.z) / (door.z - eye.z)).x;

const islandSolid = (island: Island): Solid => ({
  kind: 'box',
  center: sub(island.center, vec3(0, ISLAND_THICKNESS / 2, 0)),
  half: vec3(island.halfWidth, ISLAND_THICKNESS / 2, island.halfLength),
  yaw: 0,
});

/** `bottom` is the centre of the box's underside. */
const boxOn = (bottom: Vec3, half: Vec3, yaw = 0): Solid => ({
  kind: 'box',
  center: add(bottom, vec3(0, half.y, 0)),
  half,
  yaw,
});

interface Tower {
  readonly structure: Shape;
  readonly top: Vec3;
}

/** A stack of ever-smaller blocks: ledges to rest on, and a flat top to stand on. */
function buildTower(rng: Rng, base: Vec3, height: number, tiers: number, topHalf: number): Tower {
  const structure: Solid[] = [];
  let y = base.y;
  for (let tier = 0; tier < tiers; tier++) {
    const halfY = height / tiers / 2;
    const half = topHalf + (tiers - 1 - tier) * rng.range(0.7, 1.2);
    structure.push(boxOn(vec3(base.x, y, base.z), vec3(half, halfY, half), rng.range(-0.4, 0.4)));
    y += 2 * halfY;
  }
  return { structure, top: vec3(base.x, y, base.z) };
}

function buildSummit(rng: Rng, island: Island): Tower {
  const base = vec3(island.center.x, island.center.y, island.center.z - island.halfLength * 0.4);
  return buildTower(rng, base, rng.range(16, 22), 4, 2.4);
}

function buildLaunchTower(
  rng: Rng,
  island: Island,
  next: Island,
  chasm: number,
  sightX: number,
): Tower {
  const setback = 4;
  const glideDistance = chasm + setback;
  const climbToNext = Math.max(0, next.center.y - island.center.y);
  const height = climbToNext + glideDistance / PLANNED_GLIDE + rng.range(2, 4);
  // Stand on whichever side of the sight line has more room, so the exit stays in view.
  const side = sightX > island.center.x ? -1 : 1;
  const base = vec3(
    sightX + side * LAUNCH_TOWER_OFFSET,
    island.center.y,
    farEdge(island) + setback,
  );
  return buildTower(rng, base, height, 2, 1.8);
}

/** What has already fallen by the time the player arrives. */
function scatter(rng: Rng, islands: readonly Island[], permanent: Shape, way: Way): Solid[] {
  const terrain = new Terrain(permanent);
  const scattered: Solid[] = [];
  for (const island of islands) {
    const count = rng.int(8, 12);
    for (let i = 0; i < count; i++) {
      const shape = buildShape(rng);
      const { x, z } = spotOn(rng, island);
      const rest = findRest(shape, x, z, terrain);
      if (!rest?.isSteady) continue;
      const solids = shape.map((solid) => moveSolid(solid, vec3(x, rest.height, z)));
      if (!keepsWayClear(shape, x, z, way) || !keepsExitInView(solids, way)) continue;
      terrain.add(solids);
      scattered.push(...solids);
    }
  }
  return scattered;
}

const buildShape = (rng: Rng): Shape => rng.pick(STRUCTURE_BUILDERS)(rng, ZERO);

type StructureBuilder = (rng: Rng, spot: Vec3) => Shape;

const STRUCTURE_BUILDERS: readonly [StructureBuilder, ...StructureBuilder[]] = [
  function tower(rng, spot) {
    return buildTower(rng, spot, rng.range(3, 11), rng.int(1, 3), rng.range(0.8, 1.8)).structure;
  },
  function pillar(rng, spot) {
    const halfHeight = rng.range(1.5, 6);
    const center = add(spot, vec3(0, halfHeight, 0));
    return [{ kind: 'cylinder', center, radius: rng.range(0.5, 1.6), halfHeight }];
  },
  function dome(rng, spot) {
    const radius = rng.range(1.5, 4);
    const center = sub(spot, vec3(0, radius * rng.range(0, 0.5), 0));
    return [{ kind: 'sphere', center, radius }];
  },
  function wall(rng, spot) {
    const half = vec3(rng.range(2, 5), rng.range(1, 3), rng.range(0.2, 0.5));
    return [boxOn(spot, half, rng.range(0, Math.PI))];
  },
  function arch(rng, spot) {
    const yaw = rng.range(0, Math.PI);
    const halfSpan = rng.range(1.5, 3);
    const halfHeight = rng.range(1.5, 3.5);
    const legHalf = vec3(0.4, halfHeight, 0.5);
    const legAt = (side: number): Vec3 => add(spot, rotateY(vec3(side * halfSpan, 0, 0), yaw));
    return [
      boxOn(legAt(-1), legHalf, yaw),
      boxOn(legAt(1), legHalf, yaw),
      boxOn(add(spot, vec3(0, 2 * halfHeight, 0)), vec3(halfSpan + 0.8, 0.4, 0.6), yaw),
    ];
  },
  function stairs(rng, spot) {
    const yaw = rng.range(0, 2 * Math.PI);
    return Array.from({ length: rng.int(4, 9) }, (_, i) =>
      boxOn(add(spot, rotateY(vec3(0, 0, -i * 0.6), yaw)), vec3(1.2, 0.15 * (i + 1), 0.3), yaw),
    );
  },
  function slab(rng, spot) {
    const half = vec3(rng.range(1.5, 3), rng.range(0.25, 0.7), rng.range(1.5, 3));
    return [boxOn(spot, half, rng.range(0, Math.PI))];
  },
];
