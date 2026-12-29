import { expect, type Page, test } from '@playwright/test';
import type { GameEvent } from '../src/core/game.ts';
import type { Cue } from '../src/core/player/senses.ts';
import type { Hunter } from '../src/core/world/hunter.ts';
import {
  biggestJump,
  brightness,
  cut,
  loudest,
  loudnessOverTime,
  median,
  type Noticed,
  type Performance,
  peakOf,
  playGame,
  type Recording,
  record,
} from './listening.ts';

// Once in a while the browser's offline renderer stalls for good, whatever it is given to render.
test.describe.configure({ retries: 2, timeout: 240_000 });

test.beforeEach(({ page }) => page.goto('/e2e/quiet.html').then(() => {}));

const FAR_AWAY = 500;
const NO_SWARM = -1;
type Scene = Partial<{ exit: number; airspeed: number; doom: number; swarm: number }>;

/** What standing in an empty world sounds like, once it has settled down. */
async function surroundings(page: Page, scene: Scene): Promise<Recording> {
  const recording = await record(
    page,
    7,
    ({ stage, Soundscape, eachFrame }, { exit, airspeed, doom, swarm: intensity }) => {
      const soundscape = new Soundscape(stage);
      const level = { number: 1, exit: { x: 0, y: 0, z: -exit } } as Parameters<
        typeof soundscape.update
      >[0]['level'];
      const sky = { falling: [] } as unknown as Parameters<typeof soundscape.update>[0]['sky'];
      const swarm = { isLoose: intensity >= 0, intensity, hunters: [] };
      const head = { x: 0, y: 1.6, z: 0 };
      const ahead = { x: 0, y: 0, z: 0, w: 1 };
      eachFrame((time) =>
        soundscape.update({ level, sky, swarm, levelTime: time, doom }, head, ahead, airspeed),
      );
    },
    { exit: FAR_AWAY, airspeed: 0, doom: 0, swarm: NO_SWARM, ...scene },
  );
  return cut(recording, 4, 7);
}

const REPEATS = 5;

/** Plays an event several times over, in the middle of each second. */
const recordEvent = (page: Page, event: GameEvent | Cue): Promise<Recording> =>
  record(
    page,
    REPEATS,
    ({ stage, Kit, soundsOf, eachFrame }, event) => {
      const kit = new Kit(stage);
      let played = 0;
      eachFrame((time) => {
        if (time < played + 0.5) return;
        played++;
        for (const { recipe, ...playing } of soundsOf(event)) kit.play(recipe, playing);
      });
    },
    event,
  );

test('what the player does is heard in proportion, and never harshly', async ({ page }) => {
  const at = { x: 0, y: 0, z: -3 };
  const events = {
    shot: { type: 'fired', hand: 'right', hue: 0 },
    splat: { type: 'splatted', position: at, normal: at, radius: 0.65, hue: 0 },
    walk: { type: 'footfall', foot: 'left', vigour: 0.54 },
    run: { type: 'footfall', foot: 'left', vigour: 1 },
    grip: { type: 'gripped', hand: 'left' },
    jump: { type: 'jumped' },
    softLanding: { type: 'landed', speed: 1 },
    hardLanding: { type: 'landed', speed: 16 },
    throw: { type: 'thrown', speed: 7 },
    wings: { type: 'glideStarted' },
    warning: { type: 'warned', secondsLeft: 0.5, side: 0 },
    arrival: { type: 'levelCleared', level: 1 },
    laterArrival: { type: 'levelCleared', level: 12 },
    crushed: { type: 'died', level: 1, cause: 'crushed' },
    swarmed: { type: 'died', level: 1, cause: 'swarmed' },
    timeUp: { type: 'swarmBegan' },
    peel: { type: 'hunterLeft', hunter: { at } as Hunter },
    knock: { type: 'hunterKnocked', at },
    pop: { type: 'hunterBurst', burst: { at, course: at, hue: null } },
  } as const satisfies Record<string, GameEvent | Cue>;
  const loudness = {} as Record<keyof typeof events, number>;
  for (const [name, event] of Object.entries(events)) {
    const recording = await recordEvent(page, event);
    const plays = Array.from({ length: REPEATS }, (_, i) => cut(recording, i, i + 1));
    const typical = median(plays.map((play) => loudest(play)));
    loudness[name as keyof typeof events] = typical;
    expect(peakOf(recording), `${name} leaves headroom`).toBeLessThan(0.95);
    expect(typical, `${name} can be heard`).toBeGreaterThan(-42);
    expect(brightness(recording), `${name} is not shrill`).toBeLessThan(3000);
  }
  expect(loudness.run).toBeGreaterThan(loudness.walk + 2);
  expect(loudness.hardLanding).toBeGreaterThan(loudness.softLanding + 6);
  for (const own of [
    ...(['shot', 'splat', 'walk', 'run', 'grip', 'jump', 'throw'] as const),
    ...(['peel', 'knock', 'pop'] as const),
  ]) {
    expect(loudness.warning, `a warning over a ${own}`).toBeGreaterThan(loudness[own] + 2);
    expect(loudness.timeUp, `the swarm coming over a ${own}`).toBeGreaterThan(loudness[own] + 4);
    for (const end of ['crushed', 'swarmed'] as const) {
      expect(loudness[end], `${end} over a ${own}`).toBeGreaterThan(loudness[own] + 8);
    }
  }
  expect(Math.abs(loudness.arrival - loudness.laterArrival)).toBeLessThan(3);
});

test('no two shots are quite alike, and a burst is softer than its first', async ({ page }) => {
  const burst = await record(
    page,
    2,
    ({ stage, Kit, soundsOf, eachFrame }) => {
      const kit = new Kit(stage);
      // The browser's limiter takes a moment to settle when a recording starts.
      let next = 0.2;
      eachFrame((time) => {
        if (time < next) return;
        next += 0.14;
        for (const { recipe, ...playing } of soundsOf({ type: 'fired', hand: 'left', hue: 0 })) {
          kit.play(recipe, playing);
        }
      });
    },
    null,
  );
  const shots = Array.from({ length: 12 }, (_, i) => cut(burst, 0.2 + i * 0.14, 0.34 + i * 0.14));
  const [first, ...rest] = shots.map(peakOf);
  expect(first).toBeGreaterThan(1.2 * median(rest));
  expect(Math.max(...rest)).toBeGreaterThan(1.15 * Math.min(...rest));
});

test('the wind is silent at rest, and swells and brightens with speed', async ({ page }) => {
  const [still, gliding, falling] = [
    await surroundings(page, {}),
    await surroundings(page, { airspeed: 13 }),
    await surroundings(page, { airspeed: 30 }),
  ];
  expect(loudest(still)).toBeLessThan(-55);
  expect(loudest(still)).toBeGreaterThan(-80);
  expect(loudest(gliding)).toBeGreaterThan(loudest(still) + 15);
  expect(loudest(falling)).toBeGreaterThan(loudest(gliding) + 8);
  expect(brightness(falling)).toBeGreaterThan(1.3 * brightness(gliding));

  const doomed = await surroundings(page, { airspeed: 30, doom: 1 });
  expect(brightness(doomed)).toBeLessThan(0.5 * brightness(falling));
});

test('the door hums louder the nearer it is', async ({ page }) => {
  const [near, middle, far] = [
    await surroundings(page, { exit: 4 }),
    await surroundings(page, { exit: 15 }),
    await surroundings(page, { exit: 50 }),
  ].map((recording) => median(loudnessOverTime(recording)));
  expect(near).toBeGreaterThan((middle ?? 0) + 5);
  expect(middle).toBeGreaterThan((far ?? 0) + 5);
  expect(near).toBeLessThan(-28);
});

test('falling pieces are louder the closer they are, and land with a thump', async ({ page }) => {
  /** Loudness of the fall and of the landing, for a listener this many metres away. */
  const listen = (metres: number): Promise<{ falling: number; landing: number }> =>
    page.evaluate(async (metres) => {
      const [stagePath, skyPath] = ['/src/audio/stage.ts', '/src/audio/skySound.ts'];
      const { Stage } = (await import(stagePath)) as typeof import('../src/audio/stage.ts');
      const { SkySound } = (await import(skyPath)) as typeof import('../src/audio/skySound.ts');
      const [fallTime, seconds, rate] = [3, 5, 24000];
      const context = new OfflineAudioContext(2, seconds * rate, rate);
      const stage = new Stage(context);
      const sound = new SkySound(stage);
      const half = { x: 1, y: 2, z: 1 };
      const drop = {
        ...{ number: 1, shape: 0, at: { x: 0, y: 0, z: 0 }, startedAt: 0, fallTime },
        solids: [{ kind: 'box', center: { x: 0, y: 2, z: 0 }, half, yaw: 0 }] as const,
      };
      const sky = { falling: [drop] };
      const head = { x: metres, y: 1.6, z: 0 };
      const facing = { x: 0, y: 0, z: 0, w: 1 };
      const update = (time: number) => {
        if (time >= fallTime) sky.falling = [];
        stage.listenFrom(head, facing);
        sound.update(sky, time);
      };
      update(0);
      for (let time = 0.05; time < seconds; time += 0.05) {
        void context.suspend(time).then(() => {
          update(time);
          void context.resume();
        });
      }
      const samples = (await context.startRendering()).getChannelData(0);
      const loudness = (from: number, to: number): number => {
        const part = samples.subarray(from * rate, to * rate);
        return Math.sqrt(part.reduce((sum, v) => sum + v * v, 0) / part.length);
      };
      return { falling: loudness(2, 2.9), landing: loudness(3.05, 3.5) };
    }, metres);
  const [near, middle, far] = [await listen(3), await listen(15), await listen(60)];
  expect(near.falling).toBeGreaterThan(middle.falling * 1.3);
  expect(middle.falling).toBeGreaterThan(far.falling * 1.3);
  expect(near.landing).toBeGreaterThan(middle.landing * 1.5);
  expect(middle.landing).toBeGreaterThan(far.landing * 1.5);
  expect(near.landing).toBeGreaterThan(near.falling);
  expect(near.landing).toBeLessThan(0.7);
});

/** Pieces that all land beside the listener after two seconds, or vanish along with their level. */
const recordPieces = (
  page: Page,
  scene: { pieces: number; isReplaced: boolean },
): Promise<Recording> =>
  record(
    page,
    3,
    ({ stage, SkySound, eachFrame }, { pieces, isReplaced }) => {
      const sound = new SkySound(stage);
      const half = { x: 2, y: 2, z: 2 };
      const falling = Array.from({ length: pieces }, (_, i) => {
        const at = { x: 4 * Math.cos(i), y: 0, z: 4 * Math.sin(i) };
        const solids = [{ kind: 'box', center: { ...at, y: 2 }, half, yaw: 0 }] as const;
        return { number: 1, shape: 0, at, startedAt: 0, fallTime: isReplaced ? 4 : 2, solids };
      });
      const sky = { falling };
      eachFrame((time) => {
        stage.listenFrom({ x: 0, y: 1.6, z: 0 }, { x: 0, y: 0, z: 0, w: 1 });
        if (time < 2) sound.update(sky, time);
        else sound.update(isReplaced ? { falling: [] } : Object.assign(sky, { falling: [] }), time);
      });
    },
    scene,
  );

test('ten pieces landing at once do not distort', async ({ page }) => {
  const crash = await recordPieces(page, { pieces: 10, isReplaced: false });
  expect(peakOf(crash)).toBeLessThan(0.99);
  expect(loudest(cut(crash, 2, 2.5))).toBeGreaterThan(-18);
});

test('falling sounds fade out without a click when their level ends', async ({ page }) => {
  const recording = await recordPieces(page, { pieces: 3, isReplaced: true });
  const [during, ending, after] = [
    cut(recording, 1.5, 1.95),
    cut(recording, 1.98, 2.3),
    cut(recording, 2.9, 3),
  ];
  expect(biggestJump(ending)).toBeLessThan(1.5 * biggestJump(during));
  expect(loudest(after)).toBeLessThan(loudest(during) - 15);
});

/** How much of what is heard, while the game gives a warning, is the warning. In decibels. */
function shareOfWarnings(everything: Recording, warnings: Recording, log: Noticed[]): number {
  const warned = log.filter(({ type }) => type === 'warned');
  // The warning is made of two bands of pitch. In one or the other, it should be most of what is heard.
  const shares = warned.map(({ time }) => {
    const [warning, all] = [warnings, everything].map((part) => cut(part, time, time + 0.2));
    if (!warning || !all) throw new Error('Nothing was recorded');
    const share = (from: number, to: number) => loudest(warning, from, to) - loudest(all, from, to);
    return Math.max(share(150, 300), share(500, 900));
  });
  return median(shares);
}

const countOf = (log: unknown, wanted: string): number =>
  (log as Noticed[]).filter(({ type }) => type === wanted).length;

/**
 * Records the first world in which enough happens to be worth listening to. Which one that is changes
 * with the slightest change to how anything falls or moves.
 */
async function recordEventful(
  page: Page,
  seconds: number,
  game: Omit<Performance, 'seed'>,
  needed: Readonly<Record<string, number>>,
): Promise<{ everything: Recording & { log: unknown }; game: Performance }> {
  for (let seed = 1; seed <= 12; seed++) {
    const everything = await record(page, seconds, playGame, { ...game, seed });
    const isEventful = Object.entries(needed).every(
      ([type, count]) => countOf(everything.log, type) >= count,
    );
    if (isEventful) return { everything, game: { ...game, seed } };
  }
  throw new Error('No world was eventful enough');
}

test('half a minute of level 10 stays clean, and warnings stand out', async ({ page }) => {
  const seconds = 32;
  const { everything, game } = await recordEventful(page, seconds, { level: 10 }, { warned: 5 });
  const warnings = await record(page, seconds, playGame, { ...game, only: 'warned' });
  expect(peakOf(everything)).toBeLessThan(0.95);

  const levels = loudnessOverTime(everything).sort((a, b) => a - b);
  expect(median(levels), 'mostly quiet').toBeLessThan(-25);
  expect(levels.at(-1), 'never deafening').toBeLessThan(-12);

  const share = shareOfWarnings(everything, warnings, everything.log as Noticed[]);
  expect(share).toBeGreaterThan(-3);
});

test('the swarm hums, louder and higher the fiercer it is, but never loudly', async ({ page }) => {
  const [none, early, worst] = [
    await surroundings(page, {}),
    await surroundings(page, { swarm: 0 }),
    await surroundings(page, { swarm: 1 }),
  ];
  expect(loudest(early)).toBeGreaterThan(loudest(none) + 8);
  expect(loudest(worst)).toBeGreaterThan(loudest(early) + 6);
  expect(loudest(worst)).toBeLessThan(-28);
  expect(brightness(worst)).toBeGreaterThan(1.2 * brightness(early));
  expect(brightness(worst)).toBeLessThan(3000);
});

test('the swarm at its worst stays clean, and warnings stand out', async ({ page }) => {
  const seconds = 16;
  const { everything, game } = await recordEventful(
    page,
    seconds,
    { level: 3, swarm: 140 },
    { warned: 5, hunterBurst: 6 },
  );
  const warnings = await record(page, seconds, playGame, { ...game, only: 'warned' });
  expect(peakOf(everything)).toBeLessThan(0.95);
  expect(Math.max(...loudnessOverTime(everything)), 'never deafening').toBeLessThan(-12);
  expect(shareOfWarnings(everything, warnings, everything.log as Noticed[])).toBeGreaterThan(-3);
});

test('a hunter is heard to come closer: louder, higher, and from where it is', async ({ page }) => {
  // From 36 m away on the right, at 12 m/s.
  const recording = await record(
    page,
    3.2,
    ({ stage, HunterSound, eachFrame }) => {
      const sound = new HunterSound(stage);
      const head = { x: 0, y: 1.6, z: 0 };
      const at = { x: 36, y: 3, z: -4 };
      const hunter = { at, velocity: { x: -12, y: 0, z: 0 }, mood: 'hunting' };
      const hunters = [hunter] as unknown as Parameters<typeof sound.update>[0];
      eachFrame((time) => {
        at.x = 36 - 12 * time;
        stage.listenFrom(head, { x: 0, y: 0, z: 0, w: 1 });
        sound.update(time < 2.9 ? hunters : [], head);
      });
    },
    null,
  );
  const [far, near] = [cut(recording, 0.6, 1.2), cut(recording, 2.3, 2.85)];
  expect(loudest(near)).toBeGreaterThan(loudest(far) + 8);
  expect(loudest(near)).toBeLessThan(-14);
  expect(brightness(near)).toBeGreaterThan(1.6 * brightness(far));
  const [left, right] = near.channels.map((samples) => samples.reduce((sum, v) => sum + v * v, 0));
  expect(right).toBeGreaterThan(2 * (left ?? 0));
  expect(loudest(cut(recording, 3.05, 3.2)), 'gone when it is').toBeLessThan(loudest(near) - 15);
});
