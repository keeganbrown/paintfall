import { describe, expect, it } from 'vitest';
import { type Vec3, vec3 } from '../src/core/math.ts';
import { type BodyInput, RESTING_INPUT } from '../src/core/player/bodyInput.ts';
import { STANDING, stepGait } from '../src/core/player/gait.ts';
import { type Player, spawnPlayer } from '../src/core/player/player.ts';
import { WALK_SPEED } from '../src/core/player/tuning.ts';
import { type Cue, Senses } from '../src/core/senses.ts';
import type { Drop } from '../src/core/sky/drop.ts';
import type { Skyfall } from '../src/core/sky/skyfall.ts';
import type { Hunter } from '../src/core/swarm/hunter.ts';
import type { Solid } from '../src/core/terrain/solids.ts';
import { createSurface } from '../src/core/terrain/surface.ts';

const DT = 1 / 72;
const floor: Solid = { kind: 'box', center: vec3(0, -1, 0), half: vec3(50, 1, 50), yaw: 0 };
/** Its near face is at z = -1. */
const wall: Solid = { kind: 'box', center: vec3(0, 2, -4), half: vec3(3, 2, 3), yaw: 0 };
const surface = createSurface([floor, wall]);
const player = spawnPlayer(vec3(0, 0, 0));

type Sky = Pick<Skyfall, 'warningTo'>;
const clearSky: Sky = { warningTo: () => null };
const skyWithThreat = (secondsLeft: number): Sky => ({
  warningTo: () => ({ drop: {} as Drop, height: 10, secondsLeft }),
});

const rightHandAt = (position: Vec3): BodyInput => ({
  ...RESTING_INPUT,
  hands: { ...RESTING_INPUT.hands, right: { ...RESTING_INPUT.hands.right, position } },
});

/** None. */
const swarm = { warningTo: () => null };
type Situation = Partial<{ player: Player; sky: Sky; input: BodyInput }>;

/** What is noticed over some time in which `at` says how things stand. */
function notice(seconds: number, at: (t: number) => Situation, senses = new Senses()): Cue[] {
  const cues: Cue[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const { input = RESTING_INPUT, ...changed } = at(i * DT);
    cues.push(
      ...senses.step({ player, surface, sky: clearSky, swarm, ...changed }, input, STANDING, DT),
    );
  }
  return cues;
}

const only = <T extends Cue['type']>(type: T, cues: Cue[]): Extract<Cue, { type: T }>[] =>
  cues.filter((cue): cue is Extract<Cue, { type: T }> => cue.type === type);

it('notices nothing while standing in the open', () => {
  expect(notice(3, () => ({}))).toEqual([]);
});

it('hears footsteps when walking', () => {
  const senses = new Senses();
  let gait = STANDING;
  const cues: Cue[] = [];
  for (let t = 0; t < 2; t += DT) {
    gait = stepGait(gait, WALK_SPEED, DT);
    cues.push(...senses.step({ player, surface, sky: clearSky, swarm }, RESTING_INPUT, gait, DT));
  }
  expect(only('footfall', cues).length).toBeGreaterThan(3);
});

describe('a hand near something to hold', () => {
  const near = rightHandAt(vec3(0, 1.2, -0.9));
  const away = rightHandAt(vec3(0, 1.2, -0.4));

  it('is felt once, however long it stays', () => {
    expect(notice(2, (t) => ({ input: t < 0.5 ? away : near }))).toEqual([
      { type: 'reached', hand: 'right' },
    ]);
  });

  it('is not felt again for a hand that trembles at the limit of its reach', () => {
    const trembling = (t: number) => rightHandAt(vec3(0, 1.2, -0.85 + 0.03 * Math.sin(40 * t)));
    expect(notice(2, (t) => ({ input: trembling(t) }))).toHaveLength(1);
  });

  it('is felt again after leaving and coming back', () => {
    const cues = notice(2, (t) => ({ input: t % 1 < 0.5 ? away : near }));
    expect(cues).toHaveLength(2);
  });

  it('is not felt by a hand that has already taken hold', () => {
    const holding: Player = { ...player, gripping: { left: false, right: true } };
    expect(notice(1, () => ({ input: near, player: holding }))).toEqual([]);
  });
});

describe('something about to land on the player', () => {
  const warnings = (seconds: number, secondsLeft: number): number =>
    only(
      'warned',
      notice(seconds, () => ({ sky: skyWithThreat(secondsLeft) })),
    ).length;

  it('is noticed at once', () => {
    expect(warnings(DT, 3)).toBe(1);
  });

  it('beats faster the less time is left', () => {
    expect(warnings(2, 3)).toBeGreaterThanOrEqual(4);
    expect(warnings(2, 1.5)).toBeGreaterThan(warnings(2, 3) * 1.3);
    expect(warnings(2, 0.2)).toBeGreaterThan(warnings(2, 1.5) * 1.3);
    expect(warnings(2, 0)).toBeLessThanOrEqual(20);
  });

  it('does not rattle when the player hovers at the edge of the shadow', () => {
    let isUnder = false;
    const cues = notice(1, () => {
      isUnder = !isUnder;
      return { sky: isUnder ? skyWithThreat(3) : clearSky };
    });
    expect(cues.length).toBeLessThanOrEqual(3);
  });
});

describe('moving through the air', () => {
  const VELOCITY = vec3(0, -2, -13);
  const glidingAt = (z: number): Player => ({
    ...player,
    mode: 'gliding',
    velocity: VELOCITY,
    origin: vec3(0, 50, z),
  });

  it('feels the wind at the speed really travelled', () => {
    const senses = new Senses();
    notice(1, (t) => ({ player: glidingAt(-13 * t) }), senses);
    expect(senses.airspeed).toBeCloseTo(13, 0);
    notice(1, () => ({ player: glidingAt(-13) }), senses);
    expect(senses.airspeed).toBe(0);
  });

  it('feels no wind on foot, on a wall, or on being put somewhere new', () => {
    const senses = new Senses();
    for (const mode of ['grounded', 'climbing'] as const) {
      notice(0.5, (t) => ({ player: { ...glidingAt(-13 * t), mode } }), senses);
      expect(senses.airspeed).toBe(0);
    }
    notice(DT, () => ({ player: { ...glidingAt(-900), velocity: vec3(0, 0, 0) } }), senses);
    expect(senses.airspeed).toBe(0);
  });

  it('is buffeted now and then at speed, and notices the wings fold', () => {
    const cues = notice(2, (t) => ({ player: t < 1 ? glidingAt(-13 * t) : player }));
    expect(only('buffeted', cues).length).toBeGreaterThan(2);
    expect(only('buffeted', cues).length).toBeLessThan(10);
    expect(only('wingsFolded', cues)).toHaveLength(1);
  });
});

it('says which side something that hunts the player is on, whichever way they face', () => {
  const hunted = {
    warningTo: () => ({ hunter: { at: vec3(6, 1.6, 0) } as Hunter, secondsLeft: 0.5 }),
  };
  const sideOf = (yaw: number): number => {
    const [cue] = new Senses()
      .step(
        { player: { ...player, yaw }, surface, sky: clearSky, swarm: hunted },
        RESTING_INPUT,
        STANDING,
        DT,
      )
      .filter(({ type }) => type === 'warned');
    return cue?.type === 'warned' ? cue.side : Number.NaN;
  };
  expect(sideOf(0)).toBeCloseTo(1);
  expect(sideOf(Math.PI)).toBeCloseTo(-1);
  expect(sideOf(-Math.PI / 2)).toBeCloseTo(0);
});
