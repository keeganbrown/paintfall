import { add, type Vec3, vec3, ZERO } from '../math.ts';
import type { Rng } from '../rng.ts';
import type { Solid } from '../terrain/solids.ts';
import {
  arch,
  block,
  chance,
  drum,
  flight,
  flutesFor,
  LIP,
  moved,
  RISER,
  spread,
  turned,
  upTo,
} from './masonry.ts';
import { FAMILIES } from './pieces.ts';
import type { Shape } from './placement.ts';

/**
 * The shelter that every level starts under, the towers that lead from island to island, and the summit
 * that the exit stands on.
 */
export interface Landmark {
  readonly structure: Shape;
  /** Middle of the flat top. */
  readonly top: Vec3;
}

/** Each stage is this much wider all round than the one it carries, which leaves a ledge to rest on. */
const LEDGE = 1.1;
/** How much narrower each stage is at its top than at its foot. */
const BATTER = 0.95;
/** The middle of each face stands this far forward of its corners. */
const RELIEF = 0.08;
/** How much of each face stands forward. */
const RELIEF_SHARE = 0.62;
/** A band around the top of each stage, only just proud of it so that climbers can get past. */
const BAND = { height: 0.32, out: 0.04 };

/** A tapering stack of stages with a flat top of half width `crown`. */
function stagedTower(height: number, stages: number, crown: number, isRound: boolean): Solid[] {
  const stage = height / stages;
  return upTo(stages).flatMap((i) =>
    moved(buildStage(stage, crown + (stages - 1 - i) * LEDGE, isRound), vec3(0, i * stage, 0)),
  );
}

/** `top` is half its width there. */
function buildStage(height: number, top: number, isRound: boolean): Shape {
  const foot = top / BATTER;
  const lip = vec3(0, height - BAND.height, 0);
  if (isRound) {
    return [
      drum(ZERO, foot, height, { taper: BATTER, flutes: flutesFor(foot) }),
      drum(lip, top + BAND.out, BAND.height),
    ];
  }
  const narrow = RELIEF_SHARE * foot;
  const look = { taper: BATTER };
  return [
    block(ZERO, foot - RELIEF, height, foot - RELIEF, look),
    block(ZERO, foot, height, narrow, look),
    block(ZERO, narrow, height, foot, look),
    block(lip, top + BAND.out, BAND.height, top + BAND.out),
  ];
}

const FOUNDATION = 0.8;
const LAUNCH = { stages: 2, crown: 1.8, prow: 2 };
/** Space a launch tower needs around it. */
export const LAUNCH_TOWER_REACH = 3.6;

/** A tower to glide from. A stone prow at the top points the way to go. */
export function buildLaunchTower(rng: Rng, spot: Vec3, height: number, heading: number): Landmark {
  const isRound = chance(rng, 0.4);
  const { stages, crown, prow } = LAUNCH;
  const footing = (crown + LEDGE) / BATTER + 0.35;
  // Goes down past the steps at the edge of the island, as its corners reach out over them.
  const base = vec3(0, -FOUNDATION, 0);
  const plinth = isRound
    ? drum(base, footing, FOUNDATION + RISER)
    : block(base, footing, FOUNDATION + RISER, footing);
  // Shorter underneath than on top, like the bow of a ship.
  const beam = upTo(3).map((i) => {
    const length = prow - 0.75 * i;
    const thickness = 0.3;
    const front = crown + length;
    return block(
      vec3(0, height - (i + 1) * thickness, -front / 2),
      0.7 - 0.12 * i,
      thickness,
      front / 2,
    );
  });
  const tower = [plinth, ...stagedTower(height, stages, crown, isRound), ...beam];
  return { structure: moved(turned(tower, heading), spot), top: { ...spot, y: spot.y + height } };
}

const SUMMIT = { stages: 4, crown: 2.4 };
const STAIR = { tread: 0.36, halfWidth: 1.7 };
/** Space the summit needs around it, not counting its stair. */
export const SUMMIT_REACH = (SUMMIT.crown + (SUMMIT.stages - 1) * LEDGE) / BATTER + 0.6;

/** The highest thing in a level: four great stages, with a stair up to the first. */
export function buildSummit(rng: Rng, base: Vec3, height: number): Landmark {
  const { stages, crown } = SUMMIT;
  const isRound = chance(rng, 0.35);
  const stage = height / stages;
  const footTop = crown + (stages - 1) * LEDGE;
  const foot = footTop / BATTER;

  const steps = Math.round(stage / RISER) - 1;
  const front = footTop + steps * STAIR.tread - 0.3;
  const stair = flight(vec3(0, 0, front), STAIR.halfWidth, steps, STAIR.tread, 0.9);
  const cheeks = [-1, 1].flatMap((side) => {
    const x = side * (STAIR.halfWidth + 0.35);
    return [
      block(vec3(x, 0, foot), 0.35, 1.3, front - foot),
      ...moved(FAMILIES.pedestal(rng, 0.6), vec3(side * (STAIR.halfWidth + 1.1), 0, front + 0.3)),
    ];
  });
  return {
    structure: moved([...stagedTower(height, stages, crown, isRound), ...stair, ...cheeks], base),
    top: { ...base, y: base.y + height },
  };
}

/** Clear height inside the shelter. Nothing that lands on its roof comes down anywhere near as far as a head. */
export const SHELTER_HEADROOM = 3.2;
const SHELTER = {
  /** From the middle to each column, across and along. */
  column: 2.05,
  radius: 0.26,
  beam: 0.45,
  dome: 1.72,
};

/**
 * Four columns and a roof, over the place where a level starts, that no piece can come through. It is the
 * first thing there is to discover: aim straight up.
 */
export function buildShelter(rng: Rng, spot: Vec3, heading: number): Shape {
  const { column, radius, beam } = SHELTER;
  const isRound = chance(rng, 0.5);
  const columns = [-1, 1].flatMap((x) =>
    [-1, 1].flatMap((z) => shelterColumn(vec3(x * column, 0, z * column), radius, isRound)),
  );
  const half = column + radius + LIP;
  const top = vec3(0, SHELTER_HEADROOM + beam, 0);
  const roof = chance(rng, 0.6) ? domed(top, half) : stepped(top, half);
  return moved(turned([...columns, ...roof], heading), spot);
}

function shelterColumn(base: Vec3, radius: number, isRound: boolean): Shape {
  const foot = 0.22;
  const cap = 0.18;
  const shaft = SHELTER_HEADROOM - foot - cap;
  const wide = radius + 0.09;
  const middle = add(base, vec3(0, foot, 0));
  return [
    block(base, wide, foot, wide),
    isRound
      ? drum(middle, radius, shaft, { flutes: flutesFor(radius), taper: 0.88 })
      : block(middle, 0.92 * radius, shaft, 0.92 * radius, { taper: 0.88 }),
    block(add(middle, vec3(0, shaft, 0)), wide - 0.03, cap, wide - 0.03),
  ];
}

const RIBS = 4;

/** Open underneath, so that whoever looks up looks into a dome with ribs that meet over their head. */
function domed(top: Vec3, half: number): Shape {
  const { beam, dome } = SHELTER;
  // Narrower than the dome, so that the ribs have something to stand on.
  const opening = dome - 0.3;
  const crown = vec3(0, top.y + 0.2 + dome, 0);
  const middle = vec3(0, top.y + 0.2, 0);
  return [
    slabWithHole(vec3(0, top.y - beam, 0), half, beam, opening),
    slabWithHole(top, half + LIP, 0.2, opening),
    { kind: 'shell', center: middle, radius: dome, halfThickness: 0.14, halfAngle: Math.PI / 2 },
    ...upTo(RIBS).map((i) => ({
      ...arch(middle, dome - 0.27, dome + 0.24, 0.1),
      yaw: (i * Math.PI) / RIBS,
    })),
    // Where the ribs meet, a boss hangs inside, and a finial stands outside.
    drum(add(crown, vec3(0, -0.4, 0)), 0.3, 0.3),
    drum(add(crown, vec3(0, 0.1, 0)), 0.3, 0.3),
    drum(add(crown, vec3(0, 0.4, 0)), 0.2, 0.45, { taper: 0.4 }),
  ];
}

const COFFERS = 3;
/** Stones go this far into those they hang from, so that no groove shows between them. */
const BEDDED = 0.06;

/** A coffered ceiling, under steps that lead up to a flat top. */
function stepped(top: Vec3, half: number): Shape {
  const { beam } = SHELTER;
  const rib = 0.12;
  const spacing = (2 * (half - rib)) / COFFERS;
  const deep = 0.2;
  const under = vec3(0, top.y - beam, 0);
  return [
    block(vec3(0, top.y - beam + deep, 0), half, beam - deep, half),
    ...spread(COFFERS + 1, spacing).flatMap((at) => [
      block(vec3(at, under.y, 0), rib, deep + BEDDED, half),
      block(vec3(0, under.y, at), half, deep + BEDDED, rib),
    ]),
    block(top, half + LIP, 0.2, half + LIP),
    ...upTo(3).map((i) => {
      const reach = half - 0.45 * (i + 1);
      return block(vec3(0, top.y + 0.2 + i * RISER, 0), reach, RISER, reach);
    }),
  ];
}

const HOLE_FACETS = 24;

/** A square slab standing on `base`, with a round hole through it. */
function slabWithHole(base: Vec3, half: number, height: number, radius: number): Solid {
  const corners = [
    { x: -half, z: half },
    { x: -half, z: -half },
    { x: half, z: -half },
    { x: half, z: half },
  ];
  const hole = upTo(HOLE_FACETS).map((i) => {
    const angle = (2 * Math.PI * i) / HOLE_FACETS;
    return { x: radius * Math.cos(angle), z: radius * Math.sin(angle) };
  });
  return {
    ...{ kind: 'prism', center: add(base, vec3(0, height / 2, 0)) },
    ...{ loops: [corners, hole], halfHeight: height / 2 },
  };
}
