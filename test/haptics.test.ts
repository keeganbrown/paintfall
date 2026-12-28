import { describe, expect, it, vi } from 'vitest';
import type { GameEvent } from '../src/core/game.ts';
import { vec3 } from '../src/core/math.ts';
import type { Cue } from '../src/core/player/senses.ts';
import type { Drop } from '../src/core/world/skyfall.ts';
import { Haptics, pulseOf } from '../src/input/haptics.ts';

const HEAD = vec3(0, 1.6, 0);
const strengthOf = (event: GameEvent | Cue): number => pulseOf(event, HEAD)?.strength ?? 0;
const landingAt = (x: number): GameEvent => ({
  type: 'pieceLanded',
  drop: { at: vec3(x, 0, 0) } as Drop,
});
const burstAt = (x: number): GameEvent => ({
  type: 'hunterBurst',
  burst: { at: vec3(x, 0, 0), course: vec3(0, -1, 0), hue: null },
});

describe('what the hands feel', () => {
  it('is light for reaching, firmer for shooting, and firmest for taking hold', () => {
    const reached = strengthOf({ type: 'reached', hand: 'left' });
    const fired = strengthOf({ type: 'fired', hand: 'left', hue: 0 });
    const gripped = strengthOf({ type: 'gripped', hand: 'left' });
    expect(reached).toBeGreaterThan(0.1);
    expect(fired).toBeGreaterThan(reached);
    expect(gripped).toBeGreaterThan(fired);
  });

  it('is only felt by the hand it happened to', () => {
    expect(pulseOf({ type: 'reached', hand: 'left' }, HEAD)?.hand).toBe('left');
    expect(pulseOf({ type: 'jumped' }, HEAD)?.hand).toBe('both');
  });

  it('grows with the speed of a landing, and as a threat comes closer', () => {
    expect(strengthOf({ type: 'landed', speed: 12 })).toBeGreaterThan(
      strengthOf({ type: 'landed', speed: 2 }),
    );
    expect(strengthOf({ type: 'warned', secondsLeft: 0.2, side: 0 })).toBeGreaterThan(
      strengthOf({ type: 'warned', secondsLeft: 3, side: 0 }),
    );
  });

  it('tells a near miss from something landing far away', () => {
    expect(strengthOf(landingAt(2))).toBeGreaterThan(strengthOf(landingAt(8)));
    expect(strengthOf(landingAt(8))).toBeGreaterThan(0);
    expect(pulseOf(landingAt(40), HEAD)).toBeNull();
  });

  it('taps for hunters that burst nearby, more lightly than for pieces, and not for the rest', () => {
    expect(strengthOf(burstAt(2))).toBeGreaterThan(strengthOf(burstAt(5)));
    expect(strengthOf(burstAt(2))).toBeLessThan(strengthOf(landingAt(2)));
    expect(pulseOf(burstAt(10), HEAD)).toBeNull();
  });

  it('warns the hand on the side that something is coming from', () => {
    const warnedOn = (side: number) =>
      pulseOf({ type: 'warned', secondsLeft: 0.5, side }, HEAD)?.hand;
    expect([-0.9, 0, 0.9].map(warnedOn)).toEqual(['left', 'both', 'right']);
  });

  it('leaves footsteps to the ears', () => {
    expect(pulseOf({ type: 'footfall', foot: 'left', vigour: 1 }, HEAD)).toBeNull();
  });

  it('is always brief, and within what a motor can do', () => {
    const extremes: (GameEvent | Cue)[] = [
      { type: 'landed', speed: 99 },
      { type: 'thrown', speed: 99 },
      { type: 'buffeted', airspeed: 99 },
      { type: 'warned', secondsLeft: -1, side: 0 },
      { type: 'died', level: 1, cause: 'crushed' },
      landingAt(0),
    ];
    for (const event of extremes) {
      const pulse = pulseOf(event, HEAD);
      expect(pulse?.strength).toBeLessThanOrEqual(1);
      expect(pulse?.ms).toBeLessThanOrEqual(250);
    }
  });
});

describe('the controllers', () => {
  function createSession() {
    const [left, right] = [vi.fn(), vi.fn()];
    const inputSources = [
      { handedness: 'left', gamepad: { hapticActuators: [{ pulse: left }] } },
      { handedness: 'right', gamepad: { hapticActuators: [{ pulse: right }] } },
      { handedness: 'none' },
    ];
    return { left, right, session: { inputSources } as unknown as XRSession };
  }

  it('do not let a faint buzz cut a firm one short', () => {
    const { left, right, session } = createSession();
    const haptics = new Haptics();
    haptics.feel({ type: 'gripped', hand: 'left' }, session, HEAD);
    haptics.feel({ type: 'buffeted', airspeed: 13 }, session, HEAD);
    expect(left).toHaveBeenCalledTimes(1);
    expect(right).toHaveBeenCalledTimes(1);
    haptics.feel({ type: 'died', level: 1, cause: 'crushed' }, session, HEAD);
    expect(left).toHaveBeenCalledTimes(2);
  });
});
