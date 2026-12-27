import { expect, it } from 'vitest';
import {
  cross,
  dot,
  FORWARD,
  facing,
  fromYawPitch,
  normalize,
  rollBy,
  rotate,
  rotateY,
  UP,
  type Vec3,
  vec3,
  yawOf,
} from '../src/core/math.ts';

it('positive yaw turns left and positive pitch looks up', () => {
  expect(rotate(fromYawPitch(Math.PI / 2, 0), FORWARD).x).toBeCloseTo(-1);
  expect(rotate(fromYawPitch(0, Math.PI / 4), FORWARD).y).toBeCloseTo(Math.SQRT1_2);
});

it('rotateY agrees with the equivalent quaternion', () => {
  const v = vec3(1, 2, 3);
  const a = rotateY(v, 0.7);
  const b = rotate(fromYawPitch(0.7, 0), v);
  expect(a.x).toBeCloseTo(b.x);
  expect(a.z).toBeCloseTo(b.z);
});

it('yawOf recovers heading at any pitch, including straight up and down', () => {
  for (const pitch of [0, 1, -1, Math.PI / 2, -Math.PI / 2]) {
    expect(yawOf(fromYawPitch(0.6, pitch))).toBeCloseTo(0.6);
  }
});

it('positive roll leans left', () => {
  expect(rotate(rollBy(Math.PI / 2), UP).x).toBeCloseTo(-1);
});

it('faces along a direction with its top toward another, even straight up', () => {
  const directions = [vec3(1, 2, 3), vec3(0, 1, 0), vec3(0, -1, 0), vec3(-4, 0.1, 0)].map((v) =>
    normalize(v),
  );
  for (const forward of directions) {
    const top = normalize(cross(forward, vec3(0.3, 0.1, 0.9)));
    const q = facing(forward, top);
    const matches = (a: Vec3, b: Vec3): void => expect(dot(a, b)).toBeCloseTo(1);
    matches(rotate(q, FORWARD), forward);
    matches(rotate(q, UP), top);
  }
});
