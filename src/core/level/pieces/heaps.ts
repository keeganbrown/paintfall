import { vec3, ZERO } from '../../math.ts';
import type { Rng } from '../../rng.ts';
import type { Loop } from '../../terrain/outlines.ts';
import type { Solid } from '../../terrain/solids.ts';
import {
  at,
  block,
  chance,
  drum,
  flight,
  flutesFor,
  LIP,
  profiled,
  RISER,
  upTo,
} from '../masonry.ts';
import type { Shape } from '../placement.ts';

/** Things to climb: stairs, terraces and towers. */

export function stairs(rng: Rng, size: number): Shape {
  const count = rng.int(6, 12);
  const tread = rng.range(0.34, 0.44);
  const half = rng.range(0.8, 1.4) * size;
  const landing = rng.range(0.8, 1.6) * size;
  const length = (count - 1) * tread + landing;
  const steps = flight(vec3(0, 0, length / 2), half, count, tread, landing);
  const height = count * RISER;
  const cheek = 0.16 * size;
  const side = chance(rng, 0.5) ? 1 : -1;
  const posts = [
    block(vec3(side * (half + cheek), 0, length / 2 - cheek), cheek, 1.1, cheek),
    block(vec3(side * (half + cheek), 0, -length / 2 + cheek), cheek, height + 1, cheek),
  ];
  const rail: Loop = [
    at(-length / 2, 0),
    at(-length / 2, 0.45),
    at(length / 2 - landing, height + 0.45),
    at(length / 2, height + 0.45),
    at(length / 2, 0),
  ];
  const wall = profiled(vec3(side * (half + cheek), 0, 0), [rail], 0.7 * cheek);
  return [...steps, { ...wall, yaw: Math.PI / 2 }, ...posts];
}

export function spiralStair(rng: Rng, size: number): Shape {
  const radius = rng.range(1.4, 2.1) * size;
  const turn = rng.range(0.36, 0.44);
  const count = rng.int(9, Math.floor((2 * Math.PI) / turn));
  const hand = chance(rng, 0.5) ? 1 : -1;
  const plinth = 0.16;
  const wedges = upTo(count).map((i): Solid => {
    const height = plinth + (i + 1) * RISER;
    return {
      ...{ kind: 'arc', center: vec3(0, height / 2, 0), halfHeight: height / 2 },
      ...{ inner: 0, outer: radius, halfAngle: turn / 2, yaw: hand * i * turn },
    };
  });
  const newel = 0.16 * radius + 0.1;
  const height = count * RISER + rng.range(0.9, 2.4) * size;
  return [
    drum(ZERO, radius + 0.12, plinth),
    ...wedges,
    drum(ZERO, newel, height),
    drum(vec3(0, height, 0), newel, 0.25, { taper: 1.25 }),
  ];
}

export function ziggurat(rng: Rng, size: number): Shape {
  const isWalkable = chance(rng, 0.4);
  const tiers = isWalkable ? rng.int(5, 9) : rng.int(3, 5);
  const rise = isWalkable ? RISER : rng.range(0.6, 1.1) * size;
  const inset = isWalkable ? rng.range(0.28, 0.36) : rng.range(0.4, 0.6);
  const crown = rng.range(0.5, 1) * size;
  const longer = rng.range(1, 1.5);
  const halfAt = (tier: number): number => crown + (tiers - 1 - tier) * inset;
  const steps = upTo(tiers).map((tier) =>
    block(vec3(0, tier * rise, 0), halfAt(tier) * longer, rise, halfAt(tier)),
  );
  if (isWalkable) return steps;
  // A stair straight up the front, steeper than most.
  const count = Math.round((tiers * rise) / RISER);
  const tread = 0.27;
  const foot = vec3(0, 0, crown + (count - 1) * tread);
  return [...steps, ...flight(foot, 0.4 * crown + 0.3, count - 1, tread, crown)];
}

export function turret(rng: Rng, size: number): Shape {
  const tiers = rng.int(1, 3);
  const tier = rng.range(1.4, 3) * size;
  const crown = rng.range(0.7, 1.2) * size;
  const isRound = chance(rng, 0.4);
  const stones: Solid[] = [];
  for (const i of upTo(tiers)) {
    const half = crown + (tiers - 1 - i) * 0.5 * size;
    const base = vec3(0, i * tier, 0);
    const lip = vec3(0, (i + 1) * tier - 0.24, 0);
    if (isRound) {
      stones.push(drum(base, half, tier, { flutes: flutesFor(half) }), drum(lip, half + LIP, 0.24));
    } else {
      stones.push(
        block(base, half, tier, half, { taper: 0.9 }),
        block(lip, 0.9 * half + LIP, 0.24, 0.9 * half + LIP),
      );
    }
  }
  if (chance(rng, 0.3)) {
    const tooth = 0.24 * size;
    const out = isRound ? 0.68 * crown : 0.9 * crown - tooth + 0.1;
    for (const [x, z] of [
      [-1, -1],
      [1, -1],
      [-1, 1],
      [1, 1],
    ] as const) {
      stones.push(block(vec3(x * out, tiers * tier, z * out), tooth, 0.6 * size, tooth));
    }
  }
  return stones;
}
