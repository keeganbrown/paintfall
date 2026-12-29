import { describe, expect, it } from 'vitest';
import { generateLevel, type Level } from '../src/core/level/level.ts';
import { add, type Vec3, vec3, ZERO } from '../src/core/math.ts';
import { RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { spawnPlayer, stepPlayer } from '../src/core/player/player.ts';
import { BODY_RADIUS } from '../src/core/player/tuning.ts';
import { Skyfall } from '../src/core/sky/skyfall.ts';
import { footprintDistance, footprintsOf } from '../src/core/terrain/footprint.ts';
import { isShutIn } from '../src/core/terrain/shutIn.ts';
import { createSurface } from '../src/core/terrain/surface.ts';

const DT = 1 / 60;
/** Where someone may be standing, in metres from the start: in the middle, or off to one side of their room. */
const STANCES = [vec3(0, 0, 0), vec3(1, 0, 0), vec3(-0.7, 0, 0.7), vec3(0, 0, -1)];
/** Seated, and as tall as people come. */
const EYES = [1.1, 1.6, 1.95];

const levels = [1, 4, 9, 16, 30, 50].map((number, i) => ({ seed: 11 * i + 1, number }));

describe.each(levels)(
  'the shelter at the start of level $number, seed $seed',
  ({ seed, number }) => {
    const level = generateLevel(seed, number);
    const surface = createSurface(level.solids);
    const above = (from: Vec3, eyes: number): Vec3 => add(add(level.spawn, from), vec3(0, eyes, 0));

    it('has a roof over anyone there, high enough not to feel it', () => {
      for (const stance of STANCES) {
        const { x, z } = above(stance, 0);
        const top = surface.heightAt(x, z);
        expect(top).toBeGreaterThan(level.spawn.y + 3.3);
        expect(surface.distance(above(stance, 2.4))).toBeGreaterThan(0.6);
      }
    });

    it('leaves room for arms and a gun, even from a metre off centre', () => {
      for (const stance of STANCES) {
        for (let angle = 0; angle < 6.3; angle += 0.3) {
          const reach = vec3(0.95 * Math.sin(angle), 1.2, 0.95 * Math.cos(angle));
          expect(surface.distance(above(add(stance, reach), 0))).toBeGreaterThan(0);
        }
      }
    });

    it('can be walked out of in nearly any direction', () => {
      let open = 0;
      for (let i = 0; i < 24; i++) {
        let player = spawnPlayer(level.spawn, (i * Math.PI) / 12);
        const walking = { ...RESTING_INPUT, move: { x: 0, y: 1 } };
        for (let t = 0; t < 1.1; t += DT) player = stepPlayer(player, walking, surface, DT);
        const { x, z } = player.origin;
        if (Math.hypot(x - level.spawn.x, z - level.spawn.z) > 3) open++;
      }
      expect(open).toBeGreaterThanOrEqual(20);
    });

    it('keeps them alive and free for as long as they stay, and never alarms them', () => {
      const sky = new Skyfall(level);
      const heads = STANCES.flatMap((stance) => EYES.map((eyes) => ({ stance, eyes })));
      const player = { mode: 'grounded', velocity: ZERO, origin: level.spawn } as const;
      let steps = 0;
      for (let t = DT; t < 300; t += DT) {
        sky.advance(t, player);
        if (sky.falling.length === 0 && sky.landed.length === 0) continue;
        // Hits have to be looked for on every step, but a warning lasts for many.
        const isWarningDue = ++steps % 10 === 0;
        for (const { stance, eyes } of heads) {
          const body = [0.15, 0.6, 1].map((share) => above(stance, share * eyes));
          if (sky.hits(body)) expect.fail(`hit at ${t}`);
          const warning = isWarningDue && sky.warningTo(above(stance, eyes), player);
          if (warning) expect.fail(`warned at ${t}`);
        }
      }
      for (const stance of STANCES) {
        expect(isShutIn(sky.terrain, above(stance, 1.6), BODY_RADIUS + 0.05)).toBe(false);
      }
    });
  },
);

/** Pieces that land while someone stands this far in front of the start, on a fierce level. */
const piecesNear = (seed: number, ahead: number) => {
  const level: Level = generateLevel(seed, 9);
  const sky = new Skyfall(level);
  const player = { origin: add(level.spawn, vec3(0, 0, -ahead)), velocity: ZERO };
  for (let t = DT; t < 100; t += DT) sky.advance(t, player);
  return sky.drops.map(({ at, solids }) => ({
    isOnRoof: at.y > level.spawn.y + 2.9,
    away: Math.min(
      ...footprintsOf(solids).map((part) => footprintDistance(part, level.spawn.x, level.spawn.z)),
    ),
  }));
};

it('pieces land on its roof, and close beside it, rather than keeping their distance', () => {
  const [inside, outside] = [1, 2, 3, 4, 5, 6]
    .map((seed) => [piecesNear(seed, 0), piecesNear(seed, 5)])
    .reduce(([a = [], b = []], [c = [], d = []]) => [
      [...a, ...c],
      [...b, ...d],
    ]) as [ReturnType<typeof piecesNear>, ReturnType<typeof piecesNear>];
  expect(inside.filter(({ isOnRoof, away }) => isOnRoof && away < 1).length).toBeGreaterThan(2);
  expect(outside.filter(({ isOnRoof, away }) => !isOnRoof && away < 4).length).toBeGreaterThan(0);
});
