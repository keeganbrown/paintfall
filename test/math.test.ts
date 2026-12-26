import { expect, it } from 'vitest';
import { FORWARD, fromYawPitch, rotate, rotateY, vec3, yawOf } from '../src/core/math.ts';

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
