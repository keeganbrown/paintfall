import { vec3, ZERO } from '../../math.ts';
import type { Rng } from '../../rng.ts';
import { type Solid, STANDING } from '../../terrain/solids.ts';
import { block, chance, drum, flutesFor, LIP, moved, RISER, spread, upTo } from '../masonry.ts';
import type { Shape } from '../placement.ts';

/** Columns, whole, broken and fallen, and things built out of them. */

/** How much wider a capital is at its top than the shaft it sits on. Any more could not be climbed. */
const CAPITAL = 1.35;

/** A shaft with a capital, or without one if it has broken off. */
function pillar(
  rng: Rng,
  x: number,
  z: number,
  y: number,
  radius: number,
  height: number,
  isWhole: boolean,
): Solid[] {
  const flutes = flutesFor(radius);
  if (!isWhole) {
    const stump = drum(vec3(x, y, z), radius, height, { flutes, taper: 0.93 });
    if (!chance(rng, 0.5)) return [stump];
    // The next drum up has been knocked askew.
    const slip = 0.25 * radius;
    const loose = vec3(x + rng.range(-slip, slip), y + height, z + rng.range(-slip, slip));
    return [
      stump,
      drum(loose, 0.93 * radius, rng.range(0.4, 0.9), { flutes, yaw: rng.range(0, 0.5) }),
    ];
  }
  const flare = 0.55 * radius;
  const slab = 0.4 * radius;
  const shaft = height - flare - slab;
  return [
    drum(vec3(x, y, z), radius, shaft, { flutes, taper: 0.85 }),
    drum(vec3(x, y + shaft, z), 0.85 * radius, flare, { taper: CAPITAL }),
    block(vec3(x, y + shaft + flare, z), CAPITAL * 0.85 * radius, slab, CAPITAL * 0.85 * radius),
  ];
}

export function column(rng: Rng, size: number): Shape {
  const radius = rng.range(0.45, 0.75) * size;
  const isWhole = chance(rng, 0.6);
  const height = radius * (isWhole ? rng.range(6, 9.5) : rng.range(2.5, 6));
  const foot = 0.45 * radius;
  return [
    block(ZERO, 1.45 * radius, foot, 1.45 * radius),
    drum(vec3(0, foot, 0), 1.25 * radius, 0.3 * radius),
    ...pillar(rng, 0, 0, foot + 0.3 * radius, radius, height, isWhole),
  ];
}

export function fallenColumn(rng: Rng, size: number): Shape {
  const radius = rng.range(0.45, 0.7) * size;
  const flutes = flutesFor(radius);
  const lengths = upTo(rng.int(2, 4)).map(() => radius * rng.range(1.5, 3.2));
  const gap = 0.35 * radius;
  const total = lengths.reduce((sum, length) => sum + length + gap, -gap);
  let x = -total / 2;
  const drums = lengths.map((length): Solid => {
    const middle = x + length / 2;
    x += length + gap;
    return {
      kind: 'cylinder',
      center: vec3(middle, radius, rng.range(-0.3, 0.3) * radius),
      yaw: Math.PI / 2 + rng.range(-0.16, 0.16),
      pitch: STANDING,
      ...{ radius, halfHeight: length / 2, flutes },
    };
  });
  const stump = drum(vec3(x + radius, 0, 0), radius, rng.range(1.2, 3) * radius, {
    flutes: 12,
  });
  return moved([...drums, stump], vec3(-radius, 0, 0));
}

export function colonnade(rng: Rng, size: number): Shape {
  const count = rng.int(3, 4);
  const radius = rng.range(0.3, 0.45) * size;
  const spacing = 2 * radius + rng.range(1, 1.5) * size;
  const height = rng.range(2.4, 4) * size;
  const covered = rng.int(2, count);
  const xs = spread(count, spacing);
  const half = (count * spacing) / 2;
  const depth = 1.7 * radius;
  const floor = 2 * RISER;
  const [first, last] = [xs[0] as number, xs[covered - 1] as number];
  const beam = block(
    vec3((first + last) / 2, floor + height, 0),
    (last - first) / 2 + 1.5 * radius,
    0.7 * size,
    1.2 * radius,
  );
  return [
    block(ZERO, half + 0.3, RISER, depth + 0.4),
    block(vec3(0, RISER, 0), half, RISER, depth + 0.05),
    ...xs.flatMap((x, i) => {
      const isWhole = i < covered;
      const share = isWhole ? 1 : rng.range(0.25, 0.7);
      return pillar(rng, x, 0, floor, radius, height * share, isWhole);
    }),
    beam,
    block(
      vec3(beam.center.x, floor + height + 0.7 * size, 0),
      beam.half.x + LIP,
      0.2 * size,
      beam.half.z + LIP,
    ),
  ];
}

export function tempietto(rng: Rng, size: number): Shape {
  const radius = rng.range(1.5, 2) * size;
  const column = 0.16 * radius;
  const height = rng.range(2.2, 3.4) * size;
  const count = rng.int(5, 6);
  const floor = 2 * RISER;
  const top = floor + height;
  const columns = upTo(count).map((i) => {
    const angle = (2 * Math.PI * i) / count;
    const base = vec3(radius * Math.cos(angle), floor, radius * Math.sin(angle));
    return drum(base, column, height, { flutes: flutesFor(column) });
  });
  const outer = radius + 1.15 * column;
  return [
    drum(ZERO, outer + 0.5, RISER),
    drum(vec3(0, RISER, 0), outer + 0.15, RISER),
    ...columns,
    // A flat ceiling, as nobody should be able to climb up into the dome.
    drum(vec3(0, top, 0), outer, 0.3 * radius),
    {
      ...{
        kind: 'shell',
        center: vec3(0, top + 0.3 * radius, 0),
        radius: radius - 0.4 * column,
      },
      ...{ halfThickness: 0.09 * radius, halfAngle: Math.PI / 2, isFilled: true },
    },
    drum(vec3(0, top + 1.3 * radius, 0), 0.12 * radius, 0.4 * radius, { taper: 0.3 }),
  ];
}

export function obelisk(rng: Rng, size: number): Shape {
  const half = rng.range(0.45, 0.75) * size;
  const height = half * rng.range(7, 10);
  const lean = chance(rng, 0.4) ? rng.range(0.1, 0.24) : 0;
  const taper = 0.62;
  const tip = 1.3 * half;
  const plinth = 0.8 * half;
  // Everything above the plinth leans together, pivoting about its foot.
  const along = (distance: number) =>
    vec3(
      0,
      plinth - 0.15 + distance * Math.cos(lean),
      distance * Math.sin(lean) - 0.3 * height * Math.sin(lean),
    );
  return [
    block(ZERO, 1.8 * half, 0.45 * plinth, 1.8 * half),
    block(vec3(0, 0.45 * plinth, 0), 1.4 * half, 0.55 * plinth, 1.4 * half),
    {
      ...{ kind: 'box', center: along(height / 2), pitch: lean, taper },
      half: vec3(half, height / 2, half),
    },
    {
      ...{ kind: 'box', center: along(height + tip / 2), pitch: lean, taper: 0.02 },
      half: vec3(half * taper, tip / 2, half * taper),
    },
  ];
}

export function pedestal(rng: Rng, size: number): Shape {
  const half = rng.range(0.5, 0.95) * size;
  const height = rng.range(0.9, 1.8) * size;
  const base = [
    block(ZERO, half + 0.3, RISER, half + 0.3),
    block(vec3(0, RISER, 0), half + 0.12, 0.18, half + 0.12),
    block(vec3(0, RISER + 0.18, 0), half, height, half),
    block(vec3(0, RISER + 0.18 + height, 0), half + LIP, 0.22, half + LIP),
  ];
  const top = RISER + 0.4 + height;
  const kind = rng.int(0, 3);
  if (kind === 0) return base;
  if (kind === 1) {
    const radius = 0.85 * half;
    return [...base, { kind: 'sphere', center: vec3(0, top + 0.92 * radius, 0), radius }];
  }
  if (kind === 2) {
    const cube = 0.62 * half;
    return [...base, block(vec3(0, top, 0), cube, 2 * cube, cube, { yaw: Math.PI / 4 })];
  }
  return [...base, drum(vec3(0, top, 0), 0.8 * half, 1.1 * half, { taper: 0.55, flutes: 12 })];
}
