import { type Vec3, vec3 } from '../math.ts';
import type { Rng } from '../rng.ts';
import {
  block,
  chance,
  drum,
  flight,
  flutesFor,
  moved,
  RISER,
  spread,
  turned,
  upTo,
} from './masonry.ts';
import { FAMILIES } from './pieces.ts';
import type { Shape } from './placement.ts';
import type { Solid } from './solids.ts';

/** The towers that lead from island to island, and the summit that the exit stands on. */
export interface Landmark {
  readonly structure: Shape;
  /** Middle of the flat top. */
  readonly top: Vec3;
}

/** Each stage is this much wider all round than the one it carries, which leaves a ledge to rest on. */
const LEDGE = 1.1;
/** How much narrower each stage is at its top than at its foot. */
const BATTER = 0.95;
/** A band around the top of each stage, only just proud of it so that climbers can get past. */
const BAND = { height: 0.32, out: 0.07 };

/** A tapering stack of stages with a flat top of half width `crown`. */
function stagedTower(height: number, stages: number, crown: number, isRound: boolean): Solid[] {
  const stage = height / stages;
  return upTo(stages).flatMap((i): Solid[] => {
    const top = crown + (stages - 1 - i) * LEDGE;
    const foot = top / BATTER;
    const base = vec3(0, i * stage, 0);
    const band = vec3(0, (i + 1) * stage - BAND.height, 0);
    const out = top + BAND.out;
    if (isRound) {
      const flutes = flutesFor(foot);
      return [drum(base, foot, stage, { taper: BATTER, flutes }), drum(band, out, BAND.height)];
    }
    return [block(base, foot, stage, foot, { taper: BATTER }), block(band, out, BAND.height, out)];
  });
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
  const pilasters = isRound ? [] : relief(stage, footTop);
  return {
    structure: moved(
      [...stagedTower(height, stages, crown, isRound), ...stair, ...cheeks, ...pilasters],
      base,
    ),
    top: { ...base, y: base.y + height },
  };
}

/** Shallow half columns on the sides and front of the lowest stage, clear of the stair. */
function relief(stage: number, reach: number): Solid[] {
  const column = (x: number, z: number): Solid =>
    drum(vec3(x, 0, z), 0.42, stage - BAND.height, { taper: 0.85, flutes: 10 });
  const across = spread(3, reach * 0.8);
  const lean = 0.97 * reach;
  return [
    ...[-1, 1].map((side) => column(side * (reach - 0.9), lean)),
    ...[-1, 1].flatMap((side) => across.map((z) => column(side * lean, z))),
  ];
}
