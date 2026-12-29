/**
 * Runs in the browser: plays to a moment worth a picture, in the emulated headset. Everything seen is what
 * the player would see, painted by firing at it. A change to levels or movement will spoil these; look
 * at what comes out, and find new places.
 */
import type { PilotApi } from '../../src/agent/pilotApi.ts';

export type SceneName = 'paint' | 'climb' | 'glide' | 'sky' | 'door';
export type Scene = Readonly<{
  seed: number;
  level: number;
  play: (pilot: PilotApi) => Promise<void>;
}>;
type State = ReturnType<PilotApi['state']>;

/** Seconds, and degrees. */
const SETTLING = 1.4;
const WOBBLE = 1.5;
const TOWER_HEIGHT = 9;
const PATIENCE = 200;
const RADIANS = Math.PI / 180;

const HANDS_FREE = {
  walk: { x: 0, y: 0 },
  ...{ run: false, jump: false, turn: 0 },
  left: { x: -0.25, y: 0.8, z: -0.1, yaw: 0, pitch: 0, grip: false },
  right: { x: 0.2, y: 1.3, z: -0.42, yaw: 0, pitch: 0, grip: false, trigger: false },
};

export const SCENES: Readonly<Record<SceneName, Scene>> = {
  paint: {
    ...{ seed: 4, level: 3 },
    play: async (pilot) => {
      await pilot.run(1.2);
      await paint(pilot, { from: 42, to: -42, strokes: 22, low: -11, high: 24 });
      await pilot.move({ right: { x: 0.18, y: 1.24, z: -0.42, yaw: 10, pitch: 6 } }, 0.4);
      await pilot.move({ head: { yaw: -8, pitch: 4 } }, SETTLING);
    },
  },
  climb: {
    ...{ seed: 12, level: 1 },
    play: async (pilot) => {
      const facing = 60;
      await pilot.run(1.2);
      await pilot.move({ head: { yaw: facing, pitch: 0 } }, 0.2);
      await walkUpTo(pilot, 3.6);
      const from = facing + 42;
      await paint(pilot, { from, to: facing - 42, strokes: 8, low: -4, high: 48 });
      await walkUpTo(pilot, 0.62);
      await pilot.move({ head: { yaw: facing, pitch: 26 } }, 0.2);
      await reachWall(pilot, 'left', { side: -0.22, y: 1.66, facing });
      await reachWall(pilot, 'right', { side: 0.2, y: 1.82, facing });
      await pilot.run(0.3);
    },
  },
  glide: {
    ...{ seed: 4, level: 3 },
    play: async (pilot) => {
      const facing = await climbTower(pilot);
      await paint(pilot, { from: facing + 38, to: facing - 38, strokes: 20, low: -50, high: -4 });
      await leap(pilot, facing);
      await pilot.run(0.45);
    },
  },
  sky: {
    ...{ seed: 5, level: 8 },
    play: async (pilot) => {
      await pilot.run(1.2);
      await paint(pilot, { from: 40, to: -40, strokes: 12, low: -14, high: 20 });
      await pilot.move({ right: { x: 0.18, y: 1.24, z: -0.42, yaw: 10, pitch: 10 } }, 0.3);
      await pilot.move({ head: { pitch: 7 } }, 0.3);
      await playUntil(pilot, isSomethingComingDown, 0.05);
    },
  },
  door: {
    ...{ seed: 7, level: 1 },
    play: async (pilot) => {
      pilot.autopilot();
      const isAtTheDoor = ({ mode, exit, feet }: State): boolean =>
        mode === 'grounded' && exit.distance < 7 && Math.abs(exit.position.y - feet.y) < 1.5;
      await playUntil(pilot, isAtTheDoor, 0.05);
      const { exit } = await pilot.move({ ...HANDS_FREE, head: { yaw: 0, pitch: 0 } }, 0.1);
      const facing = exit.bearing;
      // No stepping back for a better view: there is a drop behind.
      await pilot.move({ head: { yaw: facing, pitch: 0 } }, 0.3);
      await paint(pilot, { from: facing + 34, to: facing - 34, strokes: 11, low: -42, high: -4 });
      const right = { x: 0.24, y: 1.3, z: -0.42, yaw: facing + 6, pitch: 2 };
      await pilot.move({ right }, SETTLING);
    },
  },
};

/** Low enough to be in view with its shadow, and not so near that it fills it. */
const isSomethingComingDown = ({ sky, eye }: State): boolean =>
  sky.falling.some(({ height, distance, landsAt }) => {
    const aside = Math.atan2(landsAt.x - eye.x, eye.z - landsAt.z) / RADIANS;
    return height > 4 && height < 6 && distance > 11 && distance < 18 && Math.abs(aside) < 20;
  });

type Strokes = Readonly<{ from: number; to: number; strokes: number; low: number; high: number }>;

/** Up and down strokes from left to right, so that the colours go across, and not too neatly. */
export async function paint(
  pilot: PilotApi,
  { from, to, strokes, low, high }: Strokes,
): Promise<void> {
  pilot.draw(false);
  for (let i = 0; i < strokes; i++) {
    const yaw = from + ((to - from) * i) / (strokes - 1);
    const [start, end] = i % 2 === 0 ? [low, high] : [high, low];
    const trigger = true;
    const lean = WOBBLE * Math.sin(i * 2.4);
    await pilot.move({ right: { yaw: yaw + lean, pitch: start, trigger } }, 0.12);
    await pilot.move({ right: { yaw: yaw - lean, pitch: end, trigger } }, 1.5);
  }
  await pilot.move({ right: { trigger: false } }, SETTLING);
  pilot.draw(true);
}

/** Straight ahead, until whatever is there is `distance` metres away. */
async function walkUpTo(pilot: PilotApi, distance: number): Promise<void> {
  await pilot.move({ walk: { y: 1 } }, 0.1);
  await playUntil(pilot, () => (pilot.probe() ?? Number.POSITIVE_INFINITY) <= distance);
  await pilot.move({ walk: { y: 0 } }, 0.2);
}

type Reach = Readonly<{ side: number; y: number; facing: number }>;

/** Puts a hand out until it is on the wall, `side` metres to the right of the way the player faces. */
async function reachWall(
  pilot: PilotApi,
  hand: 'left' | 'right',
  { side, y, facing }: Reach,
): Promise<void> {
  const touching = 0.03;
  for (let forward = 0.2; forward < 1; forward += 0.04) {
    const pose = { ...beside(facing, side, forward), y, yaw: facing, pitch: 55 };
    const { hands } = await pilot.move({ [hand]: pose }, 0.05);
    if (hands[hand].surfaceDistance <= touching) return;
  }
}

/** A place in the player's room, given from the way they face. */
function beside(facing: number, right: number, forward: number): { x: number; z: number } {
  const angle = facing * RADIANS;
  return {
    x: right * Math.cos(angle) - forward * Math.sin(angle),
    z: -right * Math.sin(angle) - forward * Math.cos(angle),
  };
}

/** Looks every `step` seconds. */
async function playUntil(
  pilot: PilotApi,
  isReached: (state: State) => boolean,
  step = 0.2,
): Promise<State> {
  pilot.draw(false);
  const { time: startedAt, level } = pilot.state();
  let state = pilot.state();
  while (!isReached(state)) {
    state = await pilot.run(step);
    if (state.level !== level || state.time > startedAt + PATIENCE) {
      throw new Error('The game has changed, and this scene no longer comes about.');
    }
  }
  pilot.draw(true);
  await pilot.run(0.05);
  return state;
}

/** Leaves the player on top of a launch tower, looking at the exit, and says which way that is. */
export async function climbTower(pilot: PilotApi): Promise<number> {
  const { feet: ground } = await pilot.run(0.5);
  pilot.autopilot();
  await playUntil(
    pilot,
    ({ mode, feet }) => mode === 'grounded' && feet.y > ground.y + TOWER_HEIGHT,
  );
  const { exit } = await pilot.move({ ...HANDS_FREE, head: { yaw: 0, pitch: -10 } }, 0.1);
  await pilot.move({ head: { yaw: exit.bearing, pitch: -10 } }, 0.2);
  return exit.bearing;
}

/** Off the edge with a run and a jump, and arms out. */
export async function leap(pilot: PilotApi, facing: number): Promise<void> {
  const wing = (side: 1 | -1) => ({
    ...beside(facing, side * 0.6, 0.45),
    ...{ y: 1.3, yaw: facing, pitch: 0 },
  });
  await pilot.move({ walk: { y: 1 }, run: true }, 0.6);
  await pilot.move({ jump: true }, 0.1);
  await pilot.move({ jump: false }, 0.2);
  await pilot.move({ head: { pitch: -12 }, left: wing(-1), right: wing(1) }, 0.2);
}
