import {
  add,
  addScaled,
  distanceBetween,
  lerp,
  normalize,
  rotateY,
  sub,
  type Vec3,
  vec3,
} from '../math.ts';
import { GLIDE_RATIO } from '../player/tuning.ts';
import { createRng, type Rng } from '../rng.ts';
import { createSchedule, type Piece } from './pieces.ts';
import { type Bounds, mergeBounds, type Solid, solidBounds, solidDistance } from './solids.ts';

/**
 * A level is a chain of islands running toward -Z, separated by bottomless chasms. Each chasm has
 * a launch tower on its near side tall enough to glide across from. The exit stands on a summit
 * on the last island and is always in view from the spawn point.
 */
export interface Level {
  readonly seed: number;
  /** 1 for the first level; later levels are longer with wider chasms. */
  readonly number: number;
  /** The permanent parts: islands, launch towers and the summit, so there is always a way out. */
  readonly solids: readonly Solid[];
  /** Everything else, which comes and goes. */
  readonly pieces: readonly Piece[];
  readonly spawn: Vec3;
  /** Floor position of the exit door. */
  readonly exit: Vec3;
  /** Points that lead from spawn to exit: each launch tower top, then the exit. */
  readonly route: readonly Vec3[];
  readonly bounds: Bounds;
  /** Falling below this height kills the player. */
  readonly killY: number;
}

interface Island {
  readonly center: Vec3;
  readonly halfWidth: number;
  readonly halfLength: number;
}

/** Solids that belong together, so that removing one never leaves the others floating oddly. */
type Structure = readonly Solid[];

export const SPAWN_EYE_HEIGHT = 1.6;
const EXIT_EYE_LINE = 1.2;

const ISLAND_THICKNESS = 14;
/** A short enough drop that dying is quick, but long enough to see it coming. */
const KILL_DEPTH = 15;
const MAX_ISLANDS = 6;
const MAX_CHASM = 26;
/** Fraction of the ideal glide a player needs to make it across. */
const GLIDE_MARGIN = 0.55;
/** Kept clear around the spawn point and around the line of sight to the exit. */
const SPAWN_CLEARANCE = 4;
const SIGHT_CLEARANCE = 1;
const LAUNCH_TOWER_OFFSET = 7;
/** Pieces stop this far below the ground when they sink. */
const BURIAL = 0.1;

export function generateLevel(seed: number, number = 1): Level {
  const rng = createRng(seed * 7919 + number);
  const chasm = Math.min(11 + 2 * number, MAX_CHASM);
  const islands = layOutIslands(rng, Math.min(2 + number, MAX_ISLANDS), chasm);
  const first = islands[0] as Island;
  const last = islands[islands.length - 1] as Island;

  const spawn = vec3(first.center.x, first.center.y, first.center.z + first.halfLength - 4);
  const summit = buildSummit(rng, last);
  const exit = summit.top;
  const eye = add(spawn, vec3(0, SPAWN_EYE_HEIGHT, 0));
  const door = add(exit, vec3(0, EXIT_EYE_LINE, 0));

  const launchTowers = islands.slice(0, -1).map((island, i) => {
    const next = islands[i + 1] as Island;
    return buildLaunchTower(rng, island, next, chasm, sightLineX(eye, door, farEdge(island)));
  });

  const isClear = ({ solids, depth }: Piece): boolean =>
    solids
      .map((solid) => sweepDown(solid, depth))
      .every(
        (swept) =>
          solidDistance(swept, eye) > SPAWN_CLEARANCE &&
          !blocksSegment(swept, eye, door, SIGHT_CLEARANCE),
      );
  const pieces = islands.flatMap((island) => scatterPieces(rng, island, number)).filter(isClear);

  const solids = [
    ...islands.map(islandSolid),
    ...summit.structure,
    ...launchTowers.flatMap((tower) => tower.structure),
  ];
  const bounds = mergeBounds(
    [...solids, ...pieces.flatMap((piece) => piece.solids)].map(solidBounds),
  );
  return {
    seed,
    number,
    solids,
    pieces,
    spawn,
    exit,
    route: [...launchTowers.map((tower) => tower.top), exit],
    bounds,
    killY: bounds.min.y - KILL_DEPTH,
  };
}

function layOutIslands(rng: Rng, count: number, chasm: number): Island[] {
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
  return islands;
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
  readonly structure: Structure;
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
  const height = climbToNext + glideDistance / (GLIDE_RATIO * GLIDE_MARGIN) + rng.range(2, 4);
  // Stand on whichever side of the sight line has more room, so the exit stays in view.
  const side = sightX > island.center.x ? -1 : 1;
  const base = vec3(
    sightX + side * LAUNCH_TOWER_OFFSET,
    island.center.y,
    farEdge(island) + setback,
  );
  return buildTower(rng, base, height, 2, 1.8);
}

/** Pieces spend about a third of their lives underground, so there are more than there is room for. */
function scatterPieces(rng: Rng, island: Island, levelNumber: number): Piece[] {
  const count = rng.int(14, 21);
  return Array.from({ length: count }, () => {
    const spot = add(
      island.center,
      vec3(
        rng.range(-0.85, 0.85) * island.halfWidth,
        0,
        rng.range(-0.85, 0.85) * island.halfLength,
      ),
    );
    const solids = rng.pick(STRUCTURE_BUILDERS)(rng, spot);
    const top = mergeBounds(solids.map(solidBounds)).max.y;
    const depth = top - island.center.y + BURIAL;
    return { solids, depth, schedule: createSchedule(rng, levelNumber, depth) };
  });
}

type StructureBuilder = (rng: Rng, spot: Vec3) => Structure;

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
  function floatingSlab(rng, spot) {
    const half = vec3(rng.range(1.5, 3), 0.25, rng.range(1.5, 3));
    return [boxOn(add(spot, vec3(0, rng.range(3, 8), 0)), half, rng.range(0, Math.PI))];
  },
];

/** Everywhere a solid passes through while sinking by `depth`. */
function sweepDown(solid: Solid, depth: number): Solid {
  const center = sub(solid.center, vec3(0, depth / 2, 0));
  switch (solid.kind) {
    case 'box':
      return { ...solid, center, half: add(solid.half, vec3(0, depth / 2, 0)) };
    case 'cylinder':
      return { ...solid, center, halfHeight: solid.halfHeight + depth / 2 };
    case 'sphere':
      // Domes sit on the ground, so what sinks below their widest point is out of sight.
      return solid;
  }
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
