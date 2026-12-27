import { describe, expect, it } from 'vitest';
import { vec3, ZERO } from '../../src/core/math.ts';
import { drawShot, FULL_HOPPER, stepHopper } from '../../src/core/show/hopper.ts';
import { NO_RECOIL, recoilFrom, stepRecoil } from '../../src/core/show/recoil.ts';
import { CALM, shake, stepTremor } from '../../src/core/show/tremor.ts';

const DT = 1 / 72;

describe('the hopper', () => {
  it('drains as the gun is fired, never quite empties, and wells up again', () => {
    let hopper = FULL_HOPPER;
    for (let i = 0; i < 200; i++) hopper = stepHopper(drawShot(hopper), ZERO, DT);
    expect(hopper.level).toBeLessThan(FULL_HOPPER.level);
    expect(hopper.level).toBeGreaterThan(0.2);
    for (let t = 0; t < 4; t += DT) hopper = stepHopper(hopper, ZERO, DT);
    expect(hopper.level).toBeCloseTo(FULL_HOPPER.level, 1);
  });

  it('slops when the gun is jolted, however hard, then settles', () => {
    let hopper = stepHopper(FULL_HOPPER, vec3(100, 0, 0), DT);
    expect(Math.abs(hopper.leanX.value)).toBeGreaterThan(0.01);
    for (let t = 0; t < 4; t += DT) {
      hopper = stepHopper(hopper, ZERO, DT);
      expect(Math.abs(hopper.leanX.value)).toBeLessThan(1);
    }
    expect(hopper.leanX.value).toBeCloseTo(0, 2);
  });
});

describe('recoil', () => {
  it('kicks back at once, and has settled in time for a deliberate second shot', () => {
    let recoil = recoilFrom(NO_RECOIL);
    let most = 0;
    for (let t = 0; t < 0.25; t += DT) {
      recoil = stepRecoil(recoil, DT);
      most = Math.max(most, recoil.value);
    }
    expect(most).toBeGreaterThan(0.8);
    expect(Math.abs(recoil.value)).toBeLessThan(0.05);
  });

  it('does not build up while the trigger is held', () => {
    let recoil = NO_RECOIL;
    for (let i = 0; i < 400; i++) {
      recoil = stepRecoil(i % 10 === 0 ? recoilFrom(recoil) : recoil, DT);
      expect(recoil.value).toBeLessThan(1.35);
    }
  });
});

it('shakes harder for something heavier or nearer, only a little, and not for long', () => {
  const most = (strength: number): number => {
    let tremor = shake(CALM, strength, 1);
    let lift = 0;
    for (let t = 0; t < 1; t += DT) {
      tremor = stepTremor(tremor, DT);
      lift = Math.max(lift, Math.abs(tremor.lift.value));
    }
    expect(Math.abs(tremor.lift.value)).toBeLessThan(0.0005);
    return lift;
  };
  expect(most(1)).toBeGreaterThan(most(0.3));
  expect(most(1)).toBeLessThan(0.03);
});
