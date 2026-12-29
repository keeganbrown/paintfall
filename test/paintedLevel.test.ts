import { expect, it } from 'vitest';
import { generateLevel } from '../src/core/level/level.ts';
import { addScaled, dot, length, normalize, sub, type Vec3, vec3 } from '../src/core/math.ts';
import { LOOKUP_LIFT, type Mark } from '../src/core/paint/mark.ts';
import { isInBody, unfold } from '../src/core/paint/splatShape.ts';
import { SplatStore } from '../src/core/paint/splatStore.ts';
import { createRng } from '../src/core/rng.ts';
import { broadNormal, nearestOf, raycast, Terrain } from '../src/core/terrain/surface.ts';

const SHOTS = 400;
const LOOKS_PER_SHOT = 15;
const RANGE = 60;

/** Whether the part of a mark that is always covered is over a point, much as the shader has it. */
function covers({ position, normal, axis, radius }: Mark, p: Vec3, facing: Vec3): boolean {
  if (dot(normal, facing) < 0) return false;
  const flat = unfold(sub(p, position), normal, facing);
  const { x, y, z } = addScaled(flat, normal, -dot(flat, normal));
  return isInBody(x, y, z, axis, radius);
}

it('stays painted, however much paint there is and whatever it is on', () => {
  const level = generateLevel(7, 20);
  const terrain = new Terrain(level.solids);
  const store = new SplatStore(level.bounds);
  const rng = createRng(1);
  const island = level.islands[1]?.center ?? level.spawn;
  const eye = vec3(island.x, (terrain.heightAt(island.x, island.z + 6) ?? 0) + 1.6, island.z + 6);

  /** Where a line of sight ends, and which way the surface there faces. */
  const look = (spread: number): { p: Vec3; facing: Vec3; direction: Vec3 } | null => {
    const sway = (): number => spread * (rng.next() - 0.5);
    const direction = normalize(vec3(sway(), sway() - 0.1, -1));
    const distance = raycast(terrain, eye, direction, RANGE);
    if (distance === null) return null;
    const p = addScaled(eye, direction, distance);
    const solid = nearestOf(terrain.solidsNear(p), p);
    return solid && { p, facing: broadNormal(solid, p), direction };
  };

  const everything = new Map<string, Mark>();
  for (let i = 0; i < SHOTS; i++) {
    const hit = look(1);
    if (!hit) continue;
    const { p, facing: normal, direction } = hit;
    const radius = rng.range(0.5, 0.8);
    store.add({ position: p, normal, direction, radius, hue: 0, at: i, layer: 0 });
    // A pool replaces what it grew from.
    for (const mark of store.marksNear(p)) {
      if (length(sub(mark.position, p)) < 1) everything.set(JSON.stringify(mark.position), mark);
    }
  }

  let [painted, lost] = [0, 0];
  for (let i = 0; i < SHOTS * LOOKS_PER_SHOT; i++) {
    const seen = look(1.4);
    if (!seen) continue;
    const { p, facing } = seen;
    if (![...everything.values()].some((mark) => covers(mark, p, facing))) continue;
    painted++;
    const listed = store.marksNear(addScaled(p, facing, LOOKUP_LIFT));
    if (!listed.some((mark) => covers(mark, p, facing))) lost++;
  }
  expect(painted).toBeGreaterThan(1000);
  expect(lost / painted).toBeLessThan(0.0005);
});
