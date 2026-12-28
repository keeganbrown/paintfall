import { describe, expect, it } from 'vitest';
import {
  add,
  distanceBetween,
  dot,
  FORWARD,
  fromYawPitch,
  normalize,
  rotate,
  sub,
  UP,
  vec3,
  ZERO,
} from '../../src/core/math.ts';
import { RESTING_INPUT } from '../../src/core/player/bodyInput.ts';
import { STANDING } from '../../src/core/player/gait.ts';
import { GRAB_REACH } from '../../src/core/player/tuning.ts';
import {
  FINGERS,
  type Fingers,
  fingersFor,
  flexFingers,
  type HandSituation,
  stepDip,
  withLife,
} from '../../src/core/show/fingers.ts';
import {
  applyHandover,
  beginHandover,
  elbowFor,
  type FlatPose,
  type FlatView,
  liftOff,
  placeInVr,
  placeOnFlat,
} from '../../src/core/show/handPlacement.ts';
import { landHard, type Movement, STILL, type Sway, stepSway } from '../../src/core/show/sway.ts';

const DT = 1 / 60;
const LEFT = vec3(-1, 0, 0);

const IDLE: HandSituation = {
  isGripping: false,
  isSqueezing: false,
  hasGun: false,
  isGliding: false,
  falling: 0,
  surfaceDistance: 2,
  holdsController: false,
};

describe('fingers', () => {
  const curl = (fingers: Fingers): number => FINGERS.reduce((sum, f) => sum + fingers[f], 0);

  it('open toward something they could grab, close on it, and lie flat to glide', () => {
    const idle = fingersFor(IDLE);
    const reaching = fingersFor({ ...IDLE, surfaceDistance: GRAB_REACH });
    const gripping = fingersFor({ ...IDLE, surfaceDistance: 0, isGripping: true });
    const gliding = fingersFor({ ...IDLE, isGliding: true });
    expect(curl(reaching)).toBeLessThan(curl(idle));
    expect(reaching.spread).toBeGreaterThan(idle.spread);
    expect(curl(gripping)).toBeGreaterThan(curl(idle));
    expect(curl(gliding)).toBeLessThan(0.3);
  });

  it('make a fist when squeezed on nothing, unlike a hold, and without letting go of the gun', () => {
    const missed: HandSituation = { ...IDLE, isSqueezing: true, holdsController: true };
    const fist = fingersFor(missed);
    expect(curl(fist)).toBeGreaterThan(curl(fingersFor({ ...IDLE, holdsController: true })) + 1.2);
    expect(curl(fist)).toBeGreaterThan(curl(fingersFor({ ...missed, isGripping: true })) + 1);
    expect(stepDip(0, missed, 1)).toBeCloseTo(0);
    expect(fingersFor({ ...missed, hasGun: true })).toEqual(fingersFor({ ...IDLE, hasGun: true }));
  });

  it('move smoothly, and arrive', () => {
    const target = fingersFor({ ...IDLE, isGripping: true });
    let fingers = fingersFor(IDLE);
    for (let t = 0; t < 0.5; t += DT) {
      const next = flexFingers(fingers, target, DT);
      expect(Math.abs(next.index - fingers.index)).toBeLessThan(0.12);
      fingers = next;
    }
    expect(fingers.little).toBeCloseTo(target.little, 2);
  });

  it('stir a little at rest, each in its own time, but hold still to hold on', () => {
    const rest = fingersFor(IDLE);
    const times = Array.from({ length: 60 }, (_, i) => i);
    for (const finger of FINGERS) {
      const strays = times.map((time) => withLife(rest, IDLE, time)[finger] - rest[finger]);
      expect(Math.max(...strays)).toBeGreaterThan(0.01);
      expect(Math.max(...strays.map(Math.abs))).toBeLessThan(0.04);
    }
    const holding = { ...IDLE, isGripping: true };
    expect(withLife(rest, holding, 3)).toEqual(rest);
  });

  it('are dipped in paint only when there is something to grab', () => {
    const settle = (hand: HandSituation): number => {
      let dip = 0.5;
      for (let t = 0; t < 1; t += DT) dip = stepDip(dip, hand, DT);
      return dip;
    };
    const inReach = settle({ ...IDLE, surfaceDistance: GRAB_REACH - 0.01 });
    expect(settle({ ...IDLE, surfaceDistance: GRAB_REACH + 0.01 })).toBeCloseTo(0);
    expect(inReach).toBeGreaterThan(0.2);
    expect(settle({ ...IDLE, isGripping: true })).toBeGreaterThan(inReach);
  });
});

describe('hands in a headset', () => {
  it('stay where they are held, thumbs up and palms facing each other', () => {
    for (const name of ['left', 'right'] as const) {
      const aim = fromYawPitch(0.8, -0.4);
      const held = { ...RESTING_INPUT.hands[name], aim };
      const { position, glove, aim: gun } = placeInVr(held, name);
      expect(position).toEqual(held.position);
      expect(gun).toEqual(aim);
      const outward = name === 'left' ? -1 : 1;
      const thumb = rotate(glove, vec3(-outward, 0, 0));
      const backOfHand = rotate(glove, UP);
      expect(dot(thumb, rotate(aim, UP))).toBeGreaterThan(0.8);
      expect(dot(backOfHand, rotate(aim, vec3(outward, 0, 0)))).toBeGreaterThan(0.95);
      expect(dot(rotate(glove, FORWARD), rotate(aim, FORWARD))).toBeGreaterThan(0.85);
    }
  });
});

describe('a hand near a surface', () => {
  it('is only lifted off what its fingers would sink into, and only so far', () => {
    expect(liftOff(0.5, UP)).toEqual(ZERO);
    expect(liftOff(0.02, UP).y).toBeGreaterThan(0.05);
    expect(liftOff(-2, UP).y).toBeLessThan(0.15);
  });
});

const WALL = { normal: vec3(0, 0, 1), heading: FORWARD };

describe('hands on a flat screen', () => {
  const flat = (sway: Sway = STILL, halfWidth = 1.36): FlatView => ({
    input: RESTING_INPUT,
    sway,
    halfWidth,
  });
  const place = (name: 'left' | 'right', pose: FlatPose, view = flat()) =>
    placeOnFlat(name, pose, false, WALL, view);

  /** How far from the middle of the view, where 1 is the edge. */
  const across = (position: ReturnType<typeof vec3>, halfWidth: number): number => {
    const seen = sub(position, RESTING_INPUT.head.position);
    return Math.abs(seen.x) / (-seen.z * halfWidth);
  };

  it('mirror each other', () => {
    for (const pose of ['resting', 'ready', 'gliding'] as const) {
      const left = place('left', pose);
      const right = place('right', pose);
      expect(left.position.x).toBeCloseTo(-right.position.x);
      expect(left.position.y).toBeCloseTo(right.position.y);
      expect(rotate(left.glove, FORWARD).x).toBeCloseTo(-rotate(right.glove, FORWARD).x);
      expect(rotate(left.glove, UP).y).toBeCloseTo(rotate(right.glove, UP).y);
    }
  });

  it('stay in view in any shape of window, however fast the player turns', () => {
    for (const halfWidth of [0.36, 0.8, 1.36, 1.8]) {
      for (const pose of ['resting', 'ready', 'gliding'] as const) {
        let sway = STILL;
        for (let i = 1; i < 30; i++)
          sway = stepSway(sway, { ...STANDING_BY, look: { yaw: i, pitch: 0 } }, DT);
        const { position } = place('right', pose, flat(sway, halfWidth));
        expect(across(position, halfWidth)).toBeLessThan(1.15);
      }
    }
  });

  it('stay above the buttons of a phone held upright', () => {
    const PHONE = 0.355;
    /** The top of the Jump button, below the middle of the view, one metre away. */
    const BUTTONS = 0.385;
    /** From the middle of the fist to the heel of the gun. */
    const HANDLE = 0.06;
    for (const name of ['left', 'right'] as const) {
      const { position } = placeOnFlat(name, 'resting', true, WALL, flat(STILL, PHONE));
      const seen = sub(position, RESTING_INPUT.head.position);
      expect((HANDLE - seen.y) / -seen.z).toBeLessThan(BUTTONS);
    }
  });

  it('lie flat on what they hold, reaching up a wall and forward over a ledge', () => {
    const wall = placeOnFlat('right', 'holding', false, WALL, flat());
    expect(rotate(wall.glove, UP).z).toBeCloseTo(1);
    expect(rotate(wall.glove, FORWARD).y).toBeGreaterThan(0.9);
    const ledge = placeOnFlat('right', 'holding', false, { ...WALL, normal: UP }, flat());
    expect(rotate(ledge.glove, UP).y).toBeCloseTo(1);
    expect(rotate(ledge.glove, FORWARD).z).toBeLessThan(-0.9);
  });

  it('never bend a wrist so far that the sleeve would be wrung', () => {
    const hand = placeOnFlat('right', 'holding', false, WALL, flat());
    for (const elbow of [vec3(0, 3, 0), vec3(0.3, 1, 0.5), vec3(0, 0, -2), hand.position]) {
      const forearm = normalize(sub(hand.position, elbowFor(hand, elbow)));
      expect(dot(forearm, rotate(hand.glove, FORWARD))).toBeGreaterThan(0.3);
    }
    const easy = add(hand.position, vec3(0.2, -0.8, 0.1));
    expect(distanceBetween(elbowFor(hand, easy), easy)).toBeCloseTo(0);
  });

  it('swing from one pose to the next without a jump', () => {
    const from = place('right', 'resting');
    const to = place('right', 'gliding');
    const handover = beginHandover(from, to);
    const start = applyHandover(to, handover);
    expect(distanceBetween(start.position, from.position)).toBeCloseTo(0);
    expect(dot(rotate(start.glove, LEFT), rotate(from.glove, LEFT))).toBeCloseTo(1);
    let last = start.position;
    for (let age = 0; age < 0.3; age += DT) {
      const { position } = applyHandover(to, { ...handover, age });
      expect(distanceBetween(position, last)).toBeLessThan(0.08);
      last = position;
    }
    expect(last).toEqual(to.position);
  });
});

const STANDING_BY: Movement = {
  look: { yaw: 0, pitch: 0 },
  rightward: 0,
  upward: 0,
  mode: 'grounded',
  gait: STANDING,
};

describe('sway', () => {
  const live = (movement: Partial<Movement>, seconds: number, from: Sway = STILL): Sway => {
    let sway = from;
    for (let t = 0; t < seconds; t += DT)
      sway = stepSway(sway, { ...STANDING_BY, ...movement }, DT);
    return sway;
  };

  it('trails behind a turn, then catches up', () => {
    const turning = stepSway(STILL, { ...STANDING_BY, look: { yaw: 0.3, pitch: 0 } }, DT);
    expect(turning.yawLag.value).toBeLessThan(-0.1);
    expect(live({ look: { yaw: 0.3, pitch: 0 } }, 2, turning).yawLag.value).toBeCloseTo(0, 3);
  });

  it('does not notice the player facing the same way by a full turn', () => {
    const turned = live({ look: { yaw: 2 * Math.PI, pitch: 0 } }, DT);
    expect(turned.yawLag.value).toBeCloseTo(0);
  });

  it('floats up in a fall and settles on the ground', () => {
    const falling = live({ mode: 'airborne', upward: -12 }, 1);
    expect(falling.float.value).toBeGreaterThan(0.9);
    expect(live({}, 1.5, falling).float.value).toBeCloseTo(0, 2);
  });

  it('dips further after a harder landing', () => {
    const dipAfter = (speed: number): number => live({}, 0.08, landHard(STILL, speed)).dip.value;
    expect(dipAfter(8)).toBeGreaterThan(dipAfter(3));
    expect(dipAfter(3)).toBeGreaterThan(0.01);
    expect(dipAfter(100)).toBeLessThan(0.1);
  });

  it('swings the arms once for every two steps, and not at all when still', () => {
    let sway = STILL;
    const strides: number[] = [];
    for (let i = 0; i < 40; i++) {
      sway = stepSway(
        sway,
        { ...STANDING_BY, gait: { ...STANDING, phase: (i * 0.1) % 1, vigour: 1 } },
        DT,
      );
      strides.push(sway.stride);
    }
    const wraps = strides.filter((stride, i) => i > 0 && stride < (strides[i - 1] as number));
    expect(wraps.length).toBeLessThanOrEqual(2);
    expect(Math.max(...strides)).toBeGreaterThan(0.9);
    const still = { ...STANDING_BY, gait: { ...STANDING, phase: 0.3 } };
    const stopped = stepSway(sway, still, DT);
    expect(stepSway(stopped, still, DT).stride).toBeCloseTo(stopped.stride);
  });
});

it('adds nothing of its own to a hand that is holding on', () => {
  const hold = placeOnFlat('left', 'holding', false, WALL, {
    input: RESTING_INPUT,
    sway: landHard(STILL, 9),
    halfWidth: 1,
  });
  expect(hold.position).toEqual(add(RESTING_INPUT.hands.left.position, ZERO));
});
