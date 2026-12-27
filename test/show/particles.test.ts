import { expect, it } from 'vitest';
import { vec3, ZERO } from '../../src/core/math.ts';
import { type Particle, Particles } from '../../src/core/show/particles.ts';

const SPECK: Particle = { position: ZERO, velocity: ZERO, size: 1, life: 1 };
const pool = (rules = {}) => new Particles({ capacity: 4, gravity: 0, drag: 0, ...rules });

it('lets each one live out its time, and keeps the living together at the front', () => {
  const particles = pool();
  for (const life of [0.1, 1, 0.1, 1]) particles.add({ ...SPECK, life, size: life });
  particles.step(0.2);
  expect(particles.count).toBe(2);
  expect([...particles.sizes.slice(0, 2)]).toEqual([1, 1]);
  particles.step(1);
  expect(particles.count).toBe(0);
});

it('falls and slows down', () => {
  const particles = pool({ gravity: 10, drag: 2 });
  particles.add({ ...SPECK, velocity: vec3(4, 0, 0) });
  for (let i = 0; i < 50; i++) particles.step(0.01);
  const [x = 0, y = 0] = particles.positions;
  expect(y).toBeLessThan(-0.5);
  expect(x).toBeGreaterThan(1);
  expect(x).toBeLessThan(2);
});

it('reuses the most spent when full, rather than growing', () => {
  const particles = pool();
  for (const life of [1, 0.3, 1, 1]) particles.add({ ...SPECK, life });
  particles.step(0.1);
  particles.add({ ...SPECK, size: 7 });
  expect(particles.count).toBe(4);
  expect([...particles.sizes]).toEqual([1, 7, 1, 1]);
});
