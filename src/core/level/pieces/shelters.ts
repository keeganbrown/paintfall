import { vec3, ZERO } from '../../math.ts';
import type { Rng } from '../../rng.ts';
import type { Solid } from '../../terrain/solids.ts';
import { arch, block, chance, drum, spread, upTo } from '../masonry.ts';
import type { Shape } from '../placement.ts';

/** Vaults, bowls, frames and slabs: things with a hollow in them. */

export function vault(rng: Rng, size: number): Shape {
  const inner = rng.range(1.2, 2) * size;
  const shell = rng.range(0.22, 0.35) * size;
  const wall = rng.range(0.4, 1.6) * size;
  const bays = rng.int(2, 4);
  const bay = rng.range(0.9, 1.3) * size;
  const covered = rng.int(1, bays - 1);
  const back = (-bays * bay) / 2;
  const spine = vec3(0, wall, 0);
  const rib = 0.17 * size;
  // The shell has gone from the front bays, but the ribs that held it up still stand.
  return [
    ...[-1, 1].map((side) =>
      block(vec3(side * (inner + shell / 2), 0, 0), shell / 2 + 0.12, wall, -back + rib),
    ),
    arch(vec3(0, wall, back + (covered * bay) / 2), inner, inner + shell, (covered * bay) / 2),
    ...upTo(bays + 1).map((i) =>
      arch({ ...spine, z: back + i * bay }, inner - 0.06, inner + shell + 0.14, rib),
    ),
  ];
}

export function ribbedDome(rng: Rng, size: number): Shape {
  const radius = rng.range(1.4, 2.6) * size;
  const wall = rng.range(0.2, 0.9) * size;
  const middle = vec3(0, wall, 0);
  const lantern = 0.22 * radius;
  const crown = vec3(0, wall + 0.96 * radius, 0);
  return [
    drum(ZERO, radius + 0.2, wall),
    {
      ...{ kind: 'shell', center: middle, radius: radius - 0.15 },
      ...{ halfThickness: 0.15, halfAngle: Math.PI / 2, isFilled: true },
    },
    ...upTo(3).map((i) => ({
      ...arch(middle, radius - 0.2, radius + 0.14, 0.09 * radius),
      yaw: (i * Math.PI) / 3,
    })),
    drum(crown, lantern, 1.6 * lantern, { flutes: 8 }),
    drum(vec3(0, crown.y + 1.6 * lantern, 0), 1.35 * lantern, 1.2 * lantern, { taper: 0.05 }),
  ];
}

export function bowl(rng: Rng, size: number): Shape {
  const radius = rng.range(1.5, 2.6) * size;
  const halfAngle = rng.range(0.95, 1.3);
  const thickness = rng.range(0.1, 0.16) * size;
  const stem = rng.range(0.3, 1.1) * size;
  const foot = 0.45 * radius;
  const bowl: Solid = {
    ...{ kind: 'shell', center: vec3(0, stem + 0.2 + radius, 0), pitch: Math.PI },
    ...{ radius, halfThickness: thickness, halfAngle },
  };
  return [
    drum(ZERO, foot, 0.25),
    drum(vec3(0, 0.25, 0), 0.8 * foot, stem - 0.05, { taper: 0.6, flutes: 12 }),
    bowl,
  ];
}

export function leaningSlabs(rng: Rng, size: number): Shape {
  const length = rng.range(1.7, 2.6) * size;
  const half = rng.range(0.8, 1.5) * size;
  const thickness = rng.range(0.14, 0.22) * size;
  const lean = rng.range(0.42, 0.68);
  const reach = (length - thickness) * Math.sin(lean);
  const up = length * Math.cos(lean) + thickness * Math.sin(lean) - 0.1;
  return [-1, 1].flatMap((side): Solid[] => {
    const pose = { yaw: 0, pitch: -side * lean };
    const outward = vec3(0, Math.sin(lean), side * Math.cos(lean));
    const slab: Solid = {
      ...{
        kind: 'box',
        center: vec3(0, up, side * reach),
        half: vec3(half, length, thickness),
      },
      ...{ ...pose, bevel: 0.04 },
    };
    const battens = [-0.8, 0, 0.8].map((x): Solid => {
      const middle = vec3(
        x * half,
        up + outward.y * thickness,
        side * reach + outward.z * thickness,
      );
      return {
        ...{ kind: 'box', center: middle, half: vec3(0.12 * size, 0.96 * length, 0.09) },
        ...{ ...pose, bevel: 0.03 },
      };
    });
    return [slab, ...battens];
  });
}

export function lattice(rng: Rng, size: number): Shape {
  const cell = rng.range(1.3, 1.8) * size;
  const bar = rng.range(0.1, 0.16) * size;
  const [across, up, along] = [rng.int(1, 2), rng.int(1, 3), rng.int(1, 2)];
  const [xs, zs] = [spread(across + 1, cell), spread(along + 1, cell)];
  const ys = upTo(up + 1).map((i) => i * cell);
  const [halfX, halfZ] = [(across * cell) / 2 + bar, (along * cell) / 2 + bar];
  // Some of the upper beams are missing.
  const beams = ys.flatMap((y, level) => {
    const isKept = (): boolean => level === 0 || chance(rng, 0.8);
    return [
      ...zs.filter(isKept).map((z) => block(vec3(0, y, z), halfX, 2 * bar, bar)),
      ...xs.filter(isKept).map((x) => block(vec3(x, y, 0), bar, 2 * bar, halfZ)),
    ];
  });
  const posts = xs.flatMap((x) =>
    zs.map((z) => {
      const levels = chance(rng, 0.75) ? up : rng.int(1, up);
      return block(vec3(x, 0, z), bar, levels * cell + 2 * bar, bar);
    }),
  );
  return [...beams, ...posts];
}

export function cofferedSlab(rng: Rng, size: number): Shape {
  const thickness = rng.range(0.3, 0.7) * size;
  const cell = rng.range(0.85, 1.2) * size;
  const [across, along] = [rng.int(2, 4), rng.int(2, 3)];
  const rib = 0.13 * size;
  const [halfX, halfZ] = [(across * cell) / 2 + rib, (along * cell) / 2 + rib];
  // The last row has lost some of its cells, so that it reaches this much less far across.
  const lost = rng.int(0, across - 1) * cell;
  const front = halfZ - cell;
  const slab = (y: number, height: number): Solid[] => [
    block(vec3(0, y, -cell / 2), halfX, height, halfZ - cell / 2),
    block(vec3(-lost / 2, y, front + cell / 2 - rib), halfX - lost / 2, height, cell / 2 + rib),
  ];
  const ribs = [
    ...spread(across + 1, cell).map((x) => {
      const isCut = x > halfX - lost;
      const half = isCut ? halfZ - cell / 2 : halfZ;
      return block(vec3(x, thickness, half - halfZ), rib, 0.22, half);
    }),
    ...spread(along + 1, cell).map((z, i) => {
      const cut = i === along ? lost : 0;
      return block(vec3(-cut / 2, thickness, z), halfX - cut / 2, 0.22, rib);
    }),
  ];
  return [...slab(0, thickness), ...ribs];
}
