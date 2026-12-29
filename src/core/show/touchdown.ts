import {
  add,
  clamp,
  distanceBetween,
  length,
  rotateY,
  scale,
  sub,
  type Vec3,
  vec3,
} from '../math.ts';
import type { Rng } from '../rng.ts';
import type { Drop } from '../sky/skyfall.ts';
import { type Footprint, footprintsOf } from '../terrain/footprint.ts';
import { mergeBounds, solidBounds } from '../terrain/solids.ts';
import type { Particle } from './particles.ts';

/** Parts whose underside is within this of the piece's base are what met the ground. */
const BASE_DEPTH = 0.4;
const FEWEST_PUFFS = 12;
const MOST_PUFFS = 48;
/** Metres from corner to corner of a piece that counts as big. */
const BIG = 12;
/** Beyond this nobody would notice. */
const NOTICEABLE_WITHIN = 45;
const ALL_THERE_WITHIN = 12;

type EdgePoint = Readonly<{ position: Vec3; outward: Vec3 }>;

/** How much of a landing reaches someone at `watcher`: 1 up close, fading to nothing. */
export function nearness({ at }: Drop, watcher: Vec3): number {
  const distance = distanceBetween(at, watcher);
  return clamp((NOTICEABLE_WITHIN - distance) / (NOTICEABLE_WITHIN - ALL_THERE_WITHIN), 0, 1);
}

/** How weighty a landing is, from 0 to 1, going by the size of the whole piece. */
export function heft({ solids }: Drop): number {
  const { min, max } = mergeBounds(solids.map(solidBounds));
  return clamp(length(sub(max, min)) / BIG, 0, 1);
}

/**
 * A low ring of dust, pushed out from under all round the edge of what has landed. A gate stands on
 * small feet, but comes down with all its weight, so that is what decides how much there is.
 */
export function dustRing(drop: Drop, strength: number, rng: Rng): Particle[] {
  const base = baseOf(drop);
  const total = base.reduce((sum, patch) => sum + girth(patch), 0);
  const weight = heft(drop);
  const count = FEWEST_PUFFS + (MOST_PUFFS - FEWEST_PUFFS) * weight;
  const scaleUp = 0.4 + 0.6 * weight;
  return base.flatMap((patch) => {
    const share = Math.max(3, Math.round((count * girth(patch)) / total));
    return Array.from({ length: share }, (_, i) => {
      const { position, outward } = edgeAt(patch, (i + rng.range(0, 0.8)) / share);
      return {
        position: vec3(position.x, drop.at.y, position.z),
        velocity: scale(outward, rng.range(3, 9) * scaleUp),
        size: rng.range(1.8, 3.6) * scaleUp,
        life: rng.range(1.1, 1.7) * (0.6 + 0.4 * weight),
        strength,
      };
    });
  });
}

/** Landing slower than this, as from any jump, raises nothing. */
const SOFT_LANDING = 6;
const HARD_LANDING = 16;
const LANDING_PUFFS = 22;

/** Dust thrown out from under a player's feet by landing at `speed`. */
export function landingRing(feet: Vec3, speed: number, rng: Rng): Particle[] {
  const force = clamp((speed - SOFT_LANDING) / (HARD_LANDING - SOFT_LANDING), 0, 1);
  if (force === 0) return [];
  return Array.from({ length: LANDING_PUFFS }, (_, i) => {
    const { outward } = curveAt(1, ((i + rng.range(0, 0.7)) / LANDING_PUFFS) * 2 * Math.PI);
    return {
      position: add(feet, scale(outward, 0.35)),
      velocity: scale(outward, rng.range(2.5, 3.6) * (0.6 + 0.8 * force)),
      size: rng.range(0.8, 1.3) * (0.6 + 0.5 * force),
      life: rng.range(0.8, 1.2),
      strength: 0.5 + 0.5 * force,
    };
  });
}

const baseOf = ({ solids, at }: Drop): readonly Footprint[] => {
  const patches = footprintsOf(solids);
  const touching = patches.filter(({ bottom }) => bottom < at.y + BASE_DEPTH);
  return touching.length > 0 ? touching : patches;
};

/** Metres round the outside of a patch. */
function girth(patch: Footprint): number {
  switch (patch.kind) {
    case 'rect':
      return 4 * (patch.halfX + patch.halfZ);
    case 'disc':
      return 2 * Math.PI * patch.radius;
    case 'sector':
      return 2 * patch.halfAngle * patch.outer;
  }
}

/** A point on the outside of a patch, `along` being from 0 to 1 all the way round. */
function edgeAt(patch: Footprint, along: number): EdgePoint {
  const { position, outward } = localEdgeAt(patch, along);
  return {
    position: add(vec3(patch.x, 0, patch.z), rotateY(position, patch.yaw)),
    outward: rotateY(outward, patch.yaw),
  };
}

function localEdgeAt(patch: Footprint, along: number): EdgePoint {
  switch (patch.kind) {
    case 'rect':
      return rectEdgeAt(patch.halfX, patch.halfZ, along * girth(patch));
    case 'disc':
      return curveAt(patch.radius, 2 * Math.PI * along);
    case 'sector':
      return curveAt(patch.outer, patch.halfAngle * (2 * along - 1));
  }
}

function curveAt(radius: number, angle: number): EdgePoint {
  const outward = vec3(Math.sin(angle), 0, -Math.cos(angle));
  return { position: scale(outward, radius), outward };
}

function rectEdgeAt(x: number, z: number, distance: number): EdgePoint {
  const sides: readonly (readonly [Vec3, Vec3, number])[] = [
    [vec3(x, 0, -z), vec3(0, 0, 1), 2 * z],
    [vec3(x, 0, z), vec3(-1, 0, 0), 2 * x],
    [vec3(-x, 0, z), vec3(0, 0, -1), 2 * z],
    [vec3(-x, 0, -z), vec3(1, 0, 0), 2 * x],
  ];
  let left = distance;
  for (const [corner, direction, long] of sides) {
    if (left <= long) {
      const outward = vec3(direction.z, 0, -direction.x);
      return { position: add(corner, scale(direction, left)), outward };
    }
    left -= long;
  }
  return { position: vec3(x, 0, -z), outward: vec3(1, 0, 0) };
}
