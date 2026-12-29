import { vec3, ZERO } from '../../math.ts';
import type { Rng } from '../../rng.ts';
import type { Loop } from '../../terrain/outlines.ts';
import { type Solid, STANDING } from '../../terrain/solids.ts';
import {
  archedOpening,
  at,
  block,
  brokenEdge,
  chance,
  curved,
  drum,
  LIP,
  profiled,
  RISER,
  spread,
  upTo,
} from '../masonry.ts';
import type { Shape } from '../placement.ts';

/** Things made of upright walls: seen edge on they are thin, and most can be climbed through. */

export function arcade(rng: Rng, size: number): Shape {
  const bays = rng.int(1, 3);
  const pier = rng.range(0.5, 0.8) * size;
  const opening = rng.range(1.5, 2.3) * size;
  const springing = rng.range(1.7, 3) * size;
  const depth = rng.range(0.3, 0.55) * size;
  const top = springing + opening / 2 + rng.range(0.4, 0.8) * size;
  const bay = opening + pier;
  const left = -(bays * bay + pier) / 2;
  const feet = upTo(bays).flatMap((i): Loop => {
    const start = left + pier + i * bay;
    return archedOpening(start, start + opening, springing);
  });
  // What is left of the next arch along hangs in the air.
  const right = left + bays * bay + pier;
  const isBroken = chance(rng, 0.6);
  const stub = isBroken ? 0.55 * opening * rng.range(0.6, 1) : 0;
  const underStub = archedOpening(right, right + opening, springing).filter(
    ({ x }) => x < right + stub - 0.1,
  );
  const end = isBroken
    ? [
        ...underStub,
        at(right + stub, top - 0.35 * size),
        at(right + 0.5 * stub, top - 0.35 * size),
        at(right + 0.5 * stub, top),
      ]
    : [at(right, 0), at(right, top)];
  const wall: Loop = [at(left, 0), ...feet, ...end, at(left, top)];
  const cornice = bays * bay * (isBroken ? rng.range(0.55, 0.95) : 1) + pier;
  const piers = upTo(bays + 1).map((i) => left + pier / 2 + i * bay);
  return [
    profiled(ZERO, [wall], depth),
    block(vec3(left + cornice / 2, top, 0), cornice / 2 + LIP, 0.3 * size, depth + LIP),
    ...piers.map((x) => block(vec3(x, 0, 0), pier / 2 + 0.1, 0.4, depth + 0.1)),
    ...piers.map((x) => block(vec3(x, springing - 0.2, 0), pier / 2 + 0.08, 0.2, depth + 0.1)),
  ];
}

export function windowWall(rng: Rng, size: number): Shape {
  const count = rng.int(1, 3);
  const width = rng.range(0.9, 1.3) * size;
  const pier = rng.range(0.6, 1.1) * size;
  const sill = rng.range(0.7, 1.2);
  const head = sill + rng.range(0.7, 1.4) * size;
  const depth = rng.range(0.22, 0.4) * size;
  const half = (count * (width + pier) + pier) / 2;
  const top = head + width / 2 + rng.range(0.4, 1.4) * size;
  const middles = spread(count, width + pier);
  const isRound = chance(rng, 0.3);
  const isArched = chance(rng, 0.6);
  const holes = middles.map((x): Loop => {
    if (isRound) return circle(x, (sill + head) / 2 + width / 4, 0.55 * width);
    if (isArched) return archedOpening(x - width / 2, x + width / 2, head, sill);
    return [
      at(x - width / 2, sill),
      at(x - width / 2, head),
      at(x + width / 2, head),
      at(x + width / 2, sill),
    ];
  });
  const lowest = sill + rng.range(-0.3, 0.2);
  const kept = rng.range(-0.2, 0.5) * half;
  // The last window may have lost its head, leaving a notch in the skyline instead of a hole.
  const isOpen = (hole: Loop): boolean => hole.every(({ x }) => x < kept - 0.15);
  const edge = brokenEdge(rng, kept, half, top, lowest);
  const wall: Loop = [at(-half, 0), at(-half, top), ...edge, at(half, 0)];
  const whole = holes.filter(isOpen);
  return [
    profiled(ZERO, [wall, ...whole], depth),
    block(ZERO, half + 0.1, 0.35, depth + 0.12),
    ...middles
      .filter((_, i) => whole.includes(holes[i] as Loop) && !isRound)
      .map((x) => block(vec3(x, sill - 0.16, 0), width / 2 + 0.14, 0.16, depth + 0.14)),
  ];
}

export function trilithon(rng: Rng, size: number): Shape {
  const post = rng.range(0.4, 0.7) * size;
  const depth = post * rng.range(0.7, 1.1);
  const height = rng.range(2.4, 4.6) * size;
  const apart = post + rng.range(0.7, 1.3) * size;
  const lintel = rng.range(0.5, 0.9) * size;
  const posts = [-1, 1].flatMap((side) => [
    block(vec3(side * apart, 0, 0), post + 0.14, 0.3, depth + 0.14),
    block(vec3(side * apart, 0, 0), post, height, depth, { taper: 0.8 }),
  ]);
  // Each course reaches a little further than the last, so that the ends can be climbed out over.
  const courses = rng.int(2, 4);
  const thickness = lintel / courses;
  const beams = upTo(courses).map((i) =>
    block(
      vec3(0, height + i * thickness, 0),
      apart + 0.8 * post + (i + 1) * LIP,
      thickness,
      0.8 * depth + 0.06,
    ),
  );
  if (chance(rng, 0.45)) {
    const tie = block(vec3(0, 0.74 * height, 0), apart + 0.3 * post, 0.8 * lintel, 0.5 * depth);
    beams.push(tie);
  }
  return [...posts, ...beams];
}

export function moonGate(rng: Rng, size: number): Shape {
  const inner = rng.range(1, 1.7) * size;
  const outer = inner + rng.range(0.4, 0.75) * size;
  const depth = rng.range(0.25, 0.7) * size;
  const plinth = rng.range(0.3, 0.7);
  const middle = vec3(0, plinth + outer - 0.25, 0);
  // Whole, or open at the top like horns.
  const isWhole = chance(rng, 0.55);
  const ring: Solid = {
    ...{ kind: 'arc', center: middle, pitch: isWhole ? STANDING : -STANDING },
    ...{ inner, outer, halfHeight: depth },
    halfAngle: isWhole ? Math.PI : rng.range(1.6, 2.5),
  };
  return [
    block(ZERO, 0.62 * outer, plinth, depth + 0.25),
    block(ZERO, 0.62 * outer + 0.3, Math.min(RISER, plinth / 2), depth + 0.55),
    ring,
  ];
}

export function exedra(rng: Rng, size: number): Shape {
  const outer = rng.range(2, 3.2) * size;
  const thickness = rng.range(0.4, 0.6) * size;
  const halfAngle = rng.range(0.8, 1.7);
  const courses = rng.int(2, 4);
  const course = rng.range(0.6, 1) * size;
  const center = vec3(0, 0, 0.7 * outer);
  const wall = upTo(courses).map((i): Solid => {
    const shrunk = halfAngle * (1 - (0.55 * i) / courses);
    return curved(center, i * course, course, outer - thickness, outer, shrunk);
  });
  const seat = curved(
    center,
    0,
    0.45,
    outer - thickness - 0.55,
    outer - thickness,
    0.9 * halfAngle,
  );
  const coping = curved(
    center,
    courses * course,
    0.18,
    outer - thickness - 0.1,
    outer + 0.1,
    halfAngle * (1 - (0.55 * (courses - 1)) / courses),
  );
  return [...wall, seat, coping];
}

export function pediment(rng: Rng, size: number): Shape {
  const half = rng.range(1.9, 3) * size;
  const rise = half * rng.range(0.42, 0.7);
  const depth = rng.range(0.35, 0.6) * size;
  const rim = 0.24 * size;
  const base = rng.range(0.4, 0.9) * size;
  const slope = rise / half;
  // One end has broken away, unless this is a rare whole one.
  const cut = chance(rng, 0.65) ? rng.range(0.15, 0.6) * half : half;
  const triangle = (inset: number): Loop => {
    const apex = rise - inset * Math.hypot(1, slope);
    const reach = (apex - inset) / slope;
    const end = cut - inset;
    if (end > reach - 0.01) return [at(-reach, inset), at(0, apex), at(reach, inset)];
    return [at(-reach, inset), at(0, apex), at(end, apex - end * slope), at(end, inset)];
  };
  return [
    block(ZERO, half + 0.1, base, depth + 0.1),
    profiled(vec3(0, base, 0), [triangle(0), triangle(rim)], depth),
    profiled(vec3(0, base, 0), [triangle(0.6 * rim)], 0.45 * depth),
    drum(vec3(0, base + rise - 0.2, 0), 0.2 * size, 0.7 * size, { taper: 1.5 }),
    drum(vec3(0.15 - half, base, 0), 0.17 * size, 0.6 * size, { taper: 1.5 }),
  ];
}

export function cornice(rng: Rng, size: number): Shape {
  const half = rng.range(1.6, 3.2) * size;
  const unit = rng.range(0.24, 0.38) * size;
  // From the back, up over the top, and down the overhanging front in steps.
  const profile: Loop = [
    at(-1.6 * unit, 0),
    at(-1.6 * unit, 4 * unit),
    at(2.6 * unit, 4 * unit),
    at(2.6 * unit, 3.2 * unit),
    at(1.9 * unit, 3.2 * unit),
    at(1.9 * unit, 2.2 * unit),
    at(1.2 * unit, 1.6 * unit),
    at(1.2 * unit, 0),
  ];
  const beam = { ...profiled(ZERO, [profile], half), yaw: -Math.PI / 2 };
  // The bottom courses run on past where the rest has broken off.
  const stub = rng.range(0.4, 1.1) * size;
  const broken = [
    block(vec3(half + stub / 2, 0, -0.2 * unit), stub / 2, 1.5 * unit, 1.35 * unit),
    block(vec3(half + stub / 4, 1.5 * unit, -0.4 * unit), stub / 4, unit, 1.1 * unit),
  ];
  const teeth = Math.floor((2 * half) / (2.4 * unit));
  const dentils = spread(teeth, 2.4 * unit).map((x) =>
    block(vec3(x, 1.7 * unit, 1.75 * unit), 0.6 * unit, 0.75 * unit, 0.55 * unit),
  );
  return [beam, ...broken, ...dentils];
}

const CIRCLE_FACETS = 20;
const circle = (x: number, up: number, radius: number): Loop =>
  upTo(CIRCLE_FACETS).map((i) => {
    const angle = (2 * Math.PI * i) / CIRCLE_FACETS;
    return at(x + radius * Math.cos(angle), up + radius * Math.sin(angle));
  });
