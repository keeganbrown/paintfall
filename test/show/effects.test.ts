import { describe, expect, it } from 'vitest';
import { dot, sub, UP, type Vec3, vec3 } from '../../src/core/math.ts';
import { createRng } from '../../src/core/rng.ts';
import type { Particle } from '../../src/core/show/particles.ts';
import { splash } from '../../src/core/show/splash.ts';
import { dustRing, heft, landingRing, nearness } from '../../src/core/show/touchdown.ts';
import type { Drop } from '../../src/core/world/skyfall.ts';
import { type Solid, solidDistance } from '../../src/core/world/solids.ts';

const MAX_SPLASH_LIFE = 0.5;

describe('a splash of paint', () => {
  it.each([UP, vec3(1, 0, 0), vec3(0, -1, 0)])(
    'flies off the surface facing %o',
    (normal: Vec3) => {
      const droplets = splash(
        { position: vec3(5, 5, 5), normal, radius: 0.6, hue: 0.3 },
        createRng(1),
      );
      expect(droplets.length).toBeGreaterThan(4);
      for (const { position, velocity, life, hue } of droplets) {
        expect(dot(velocity, normal)).toBeGreaterThan(0);
        expect(dot(sub(position, vec3(5, 5, 5)), normal)).toBeGreaterThan(0);
        expect(life).toBeLessThanOrEqual(MAX_SPLASH_LIFE);
        expect(hue).toBe(0.3);
      }
    },
  );
});

describe('dust from a landing', () => {
  const slab: Solid = { kind: 'box', center: vec3(10, 3, 0), half: vec3(4, 1, 1), yaw: 0.6 };
  const upperPart: Solid = { kind: 'sphere', center: vec3(10, 9, 0), radius: 1 };
  const pillar: Solid = { kind: 'cylinder', center: vec3(10, 3, 0), radius: 0.5, halfHeight: 1 };
  const landing = (...solids: Solid[]): Drop => ({
    shape: 0,
    at: vec3(10, 2, 0),
    solids,
    startedAt: 0,
    fallTime: 1,
    paintBefore: 0,
  });
  const ring = (...solids: Solid[]): Particle[] => dustRing(landing(...solids), 1, createRng(2));

  it.each([slab, pillar])('starts at the edge of what touched down, and moves away', (solid) => {
    for (const { position, velocity } of ring(solid, upperPart)) {
      const ground = vec3(position.x, 3, position.z);
      expect(solidDistance(solid, ground)).toBeCloseTo(0);
      const later = vec3(position.x + velocity.x * 0.1, 3, position.z + velocity.z * 0.1);
      expect(solidDistance(solid, later)).toBeGreaterThan(0.1);
      expect(position.y).toBe(2);
    }
  });

  it('is greater for something greater', () => {
    expect(ring(slab).length).toBeGreaterThan(ring(pillar).length);
    expect(heft(landing(slab))).toBeGreaterThan(heft(landing(pillar)));
  });

  it('goes unnoticed from far away', () => {
    expect(nearness(landing(slab), vec3(12, 2, 0))).toBe(1);
    expect(nearness(landing(slab), vec3(40, 2, 0))).toBeLessThan(0.6);
    expect(nearness(landing(slab), vec3(90, 2, 0))).toBe(0);
  });
});

describe('dust from the player landing', () => {
  const FEET = vec3(1, 2, 3);
  const JUMP_LANDING = 4.2;
  const total = (speed: number): number =>
    landingRing(FEET, speed, createRng(3)).reduce((sum, { strength = 1 }) => sum + strength, 0);

  it('is not raised by jumps, and grows with speed', () => {
    expect(total(JUMP_LANDING)).toBe(0);
    expect(total(9)).toBeGreaterThan(0);
    expect(total(15)).toBeGreaterThan(total(9));
  });

  it('spreads along the ground away from the feet', () => {
    for (const { position, velocity } of landingRing(FEET, 12, createRng(3))) {
      expect(position.y).toBe(FEET.y);
      expect(velocity.y).toBe(0);
      expect(dot(velocity, sub(position, FEET))).toBeGreaterThan(0);
    }
  });
});
