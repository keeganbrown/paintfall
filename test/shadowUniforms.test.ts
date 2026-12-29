import { expect, it } from 'vitest';
import { buildKind, type Kind } from '../src/core/level/pieces.ts';
import { vec3 } from '../src/core/math.ts';
import { createRng } from '../src/core/rng.ts';
import type { Drop } from '../src/core/sky/skyfall.ts';
import { footprintsOf } from '../src/core/terrain/footprint.ts';
import { ShadowUniforms } from '../src/render/world/shadowUniforms.ts';

const dropOf = (kind: Kind, seed: number): Drop => ({
  ...{ number: seed + 1, shape: seed, at: vec3(0, 0, 0), startedAt: 0, fallTime: 2 },
  solids: buildKind(createRng(seed), kind, 1),
});

it('always shades the piece over the player, however many others are falling', () => {
  // Vaults have the most complicated shadows of all.
  const crowd = Array.from({ length: 12 }, (_, seed) => dropOf('vault', seed));
  const threat = dropOf('arcade', 99);
  const shadows = new ShadowUniforms();
  shadows.update([...crowd, threat], 1.8, threat);

  const { uCasterCount, uCasterLook } = shadows.uniforms;
  expect(uCasterCount.value).toBeGreaterThan(2);
  const reddened = uCasterLook.value.slice(0, uCasterCount.value).filter(({ w }) => w === 1);
  expect(reddened).toHaveLength(1);
  const { x: first = 0, y: end = 0 } = reddened[0] ?? {};
  expect(end - first).toBe(footprintsOf(threat.solids).length);
});
