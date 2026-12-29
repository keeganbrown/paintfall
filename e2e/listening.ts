import type { Page } from '@playwright/test';

/**
 * Nobody can hear a test, so these record what the game would play and measure it. Loudness is in
 * decibels below the loudest a speaker can go, weighted for how the ear hears each pitch.
 */
export type Recording = Readonly<{ rate: number; channels: readonly [Float32Array, Float32Array] }>;

const SOURCES = [
  ['/src/audio/stage.ts', 'Stage'],
  ['/src/audio/kit.ts', 'Kit'],
  ['/src/audio/foley.ts', 'soundsOf'],
  ['/src/audio/skySound.ts', 'SkySound'],
  ['/src/audio/hunterSound.ts', 'HunterSound'],
  ['/src/audio/soundscape.ts', 'Soundscape'],
  ['/src/core/game.ts', 'Game'],
  ['/src/core/player/senses.ts', 'Senses'],
  ['/src/core/player/gait.ts', 'stepGait'],
  ['/src/core/player/player.ts', 'headPosition'],
  ['/src/core/player/bodyInput.ts', 'RESTING_INPUT'],
  ['/src/core/pilot/autopilot.ts', 'Autopilot'],
  ['/src/core/pilot/flatPilot.ts', 'FlatPilot'],
] as const;

/** What a script run by `record` has to work with. */
export type Studio = Readonly<{
  stage: import('../src/audio/stage.ts').Stage;
  /** Calls back once a frame while the recording is made, starting at zero. */
  eachFrame: (callback: (time: number, dt: number) => void) => void;
  Stage: typeof import('../src/audio/stage.ts').Stage;
  Kit: typeof import('../src/audio/kit.ts').Kit;
  soundsOf: typeof import('../src/audio/foley.ts').soundsOf;
  SkySound: typeof import('../src/audio/skySound.ts').SkySound;
  HunterSound: typeof import('../src/audio/hunterSound.ts').HunterSound;
  Soundscape: typeof import('../src/audio/soundscape.ts').Soundscape;
  Game: typeof import('../src/core/game.ts').Game;
  Senses: typeof import('../src/core/player/senses.ts').Senses;
  stepGait: typeof import('../src/core/player/gait.ts').stepGait;
  headPosition: typeof import('../src/core/player/player.ts').headPosition;
  RESTING_INPUT: typeof import('../src/core/player/bodyInput.ts').RESTING_INPUT;
  Autopilot: typeof import('../src/core/pilot/autopilot.ts').Autopilot;
  FlatPilot: typeof import('../src/core/pilot/flatPilot.ts').FlatPilot;
}>;

/** As the game plays it. */
const RATE = 32000;
const FRAME = 1 / 72;

/** Milliseconds. Even without a GPU to spare, nothing here takes half as long as this. */
const STALLED = 60_000;
const ATTEMPTS = 3;

/** Once in a while the browser's offline renderer stops for good, whatever it is given to render. */
async function evaluateDespiteStalls(page: Page, script: string): Promise<unknown> {
  for (let attempt = 1; ; attempt++) {
    let timer: NodeJS.Timeout | undefined;
    const stall = new Promise<'stalled'>((resolve) => {
      timer = setTimeout(() => resolve('stalled'), STALLED);
    });
    const evaluation = page.evaluate(script);
    // Reloading the page breaks off one that has stalled, which is then no longer of interest.
    evaluation.catch(() => {});
    const outcome = await Promise.race([evaluation, stall]);
    clearTimeout(timer);
    if (outcome !== 'stalled') return outcome;
    if (attempt === ATTEMPTS) throw new Error('The offline renderer keeps stalling');
    console.warn(`The offline renderer stalled on attempt ${attempt}`);
    await page.reload();
  }
}

/** Records `seconds` of whatever `play` sets going. It runs in the page, so it can use only its arguments. */
export async function record<T>(
  page: Page,
  seconds: number,
  play: (studio: Studio, argument: T) => void,
  argument: T,
): Promise<Recording & { log: unknown; renderedIn: number }> {
  const run = async (
    sources: typeof SOURCES,
    { seconds, rate, frame }: { seconds: number; rate: number; frame: number },
    play: (studio: unknown, argument: unknown) => unknown,
    argument: unknown,
  ) => {
    const { createRng } = await import('/src/core/rng.ts' as string);
    // Sounds vary at random. Tests need the same variations every time.
    Math.random = createRng(1).next;
    const studio: Record<string, unknown> = {};
    for (const [path, name] of sources) studio[name] = (await import(path))[name];
    const context = new OfflineAudioContext(2, seconds * rate, rate);
    studio.stage = new (studio.Stage as Studio['Stage'])(context);
    let callback: (time: number, dt: number) => void = () => {};
    studio.eachFrame = (given: typeof callback) => {
      callback = given;
    };
    const log = play(studio, argument);
    callback(0, frame);
    const next = (i: number): void => {
      if (i * frame >= seconds) return;
      void context.suspend(i * frame).then(() => {
        callback(i * frame, frame);
        next(i + 1);
        void context.resume();
      });
    };
    next(1);
    const began = performance.now();
    const buffer = await context.startRendering();
    const renderedIn = (performance.now() - began) / 1000;
    const encoded = [0, 1].map((channel) => {
      const bytes = new Uint8Array(buffer.getChannelData(channel).buffer);
      let text = '';
      for (let i = 0; i < bytes.length; i += 32768) {
        text += String.fromCharCode(...bytes.subarray(i, i + 32768));
      }
      return btoa(text);
    });
    return { encoded, log, renderedIn };
  };
  const setup = { seconds, rate: RATE, frame: FRAME };
  const script = `(${run})(${JSON.stringify(SOURCES)}, ${JSON.stringify(setup)}, ${play}, ${JSON.stringify(argument)})`;
  const { encoded, log, renderedIn } = (await evaluateDespiteStalls(page, script)) as {
    encoded: [string, string];
    log: unknown;
    renderedIn: number;
  };
  const decode = (text: string): Float32Array =>
    new Float32Array(new Uint8Array(Buffer.from(text, 'base64')).buffer);
  return { rate: RATE, channels: [decode(encoded[0]), decode(encoded[1])], log, renderedIn };
}

/** Part of a recording, by seconds. */
export const cut = ({ rate, channels }: Recording, from: number, to: number): Recording => ({
  rate,
  channels: [
    channels[0].subarray(from * rate, to * rate),
    channels[1].subarray(from * rate, to * rate),
  ],
});

export const peakOf = ({ channels }: Recording): number =>
  channels.reduce((peak, samples) => samples.reduce((p, v) => Math.max(p, Math.abs(v)), peak), 0);

/** The root mean square of what the left ear hears. */
export const averageOf = ({ channels: [samples] }: Recording): number =>
  Math.sqrt(samples.reduce((sum, v) => sum + v * v, 0) / samples.length);

/** The biggest jump between one sample and the next. A click is a jump out of nowhere. */
export function biggestJump({ channels }: Recording): number {
  let jump = 0;
  for (const samples of channels) {
    for (let i = 1; i < samples.length; i++) {
      jump = Math.max(jump, Math.abs((samples[i] as number) - (samples[i - 1] as number)));
    }
  }
  return jump;
}

const WINDOW = 4096;
const decibels = (power: number): number => 10 * Math.log10(power + 1e-20);

/** Power at each frequency over a tenth of a second or so, both channels together. */
function spectrumAt({ channels }: Recording, start: number): Float64Array {
  const size = WINDOW;
  const power = new Float64Array(size / 2);
  for (const samples of channels) {
    const re = new Float64Array(size);
    const im = new Float64Array(size);
    for (let i = 0; i < size; i++) {
      re[i] = (samples[start + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));
    }
    transform(re, im);
    // Scaled so that the total is the mean square of the samples, making up for the window's shape.
    const scale = (2 * 8) / 3 / size ** 2;
    for (let i = 1; i < size / 2; i++) {
      power[i] = (power[i] as number) + scale * ((re[i] as number) ** 2 + (im[i] as number) ** 2);
    }
  }
  return power;
}

/** How much of a pitch the ear takes in, as a share of power: the standard "A" curve. */
function heard(hertz: number): number {
  const f = hertz ** 2;
  const gain =
    (12194 ** 2 * f ** 2) /
    ((f + 20.6 ** 2) * Math.sqrt((f + 107.7 ** 2) * (f + 737.9 ** 2)) * (f + 12194 ** 2));
  return (1.2589 * gain) ** 2;
}

/** Loudness between two pitches, moment by moment, about 94 times a second. */
export function loudnessOverTime(recording: Recording, lowest = 20, highest = 20000): number[] {
  const { rate, channels } = recording;
  const levels: number[] = [];
  for (let start = 0; start + WINDOW / 2 <= channels[0].length; start += WINDOW / 8) {
    const spectrum = spectrumAt(recording, start);
    let total = 0;
    spectrum.forEach((power, i) => {
      const hertz = (i * rate) / WINDOW;
      if (hertz >= lowest && hertz < highest) total += power * heard(hertz);
    });
    levels.push(decibels(total));
  }
  return levels;
}

export const median = (values: readonly number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** How loud the loudest moment is. */
export const loudest = (recording: Recording, lowest?: number, highest?: number): number =>
  Math.max(...loudnessOverTime(recording, lowest, highest));

/** The pitch, in hertz, around which a sound is centred as the ear hears it. */
export function brightness(recording: Recording): number {
  const { rate, channels } = recording;
  let [sum, weighted] = [0, 0];
  for (let start = 0; start < channels[0].length; start += WINDOW / 2) {
    spectrumAt(recording, start).forEach((power, i) => {
      const hertz = (i * rate) / WINDOW;
      sum += power * heard(hertz);
      weighted += power * heard(hertz) * hertz;
    });
  }
  return weighted / sum;
}

/** The fast Fourier transform, in place. */
function transform(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j] as number, re[i] as number];
      [im[i], im[j]] = [im[j] as number, im[i] as number];
    }
  }
  for (let size = 2; size <= n; size *= 2) {
    for (let k = 0; k < size / 2; k++) {
      const angle = (-2 * Math.PI * k) / size;
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      for (let a = k; a < n; a += size) {
        const b = a + size / 2;
        const [x, y] = [re[b] as number, im[b] as number];
        const [tx, ty] = [x * c - y * s, x * s + y * c];
        re[b] = (re[a] as number) - tx;
        im[b] = (im[a] as number) - ty;
        re[a] = (re[a] as number) + tx;
        im[a] = (im[a] as number) + ty;
      }
    }
  }
}

export type Performance = Readonly<{
  seed: number;
  level: number;
  only?: string;
  /** Has it begin with the swarm, as fierce as after this many seconds. */
  swarm?: number;
}>;
export type Noticed = Readonly<{ time: number; type: string; secondsLeft?: number }>;

/**
 * For `record`: the autopilot plays the game, painting as it goes. Its log is all that happened.
 * Given `only` one type of event, nothing else is heard.
 */
export function playGame(studio: Studio, { seed, level, only, swarm }: Performance): Noticed[] {
  const { stage, Soundscape, Game, Senses, stepGait, headPosition, Autopilot, FlatPilot } = studio;
  const game = new Game(seed, level);
  if (swarm !== undefined) game.skipToSwarm(studio.RESTING_INPUT, swarm);
  const [soundscape, senses] = [new Soundscape(stage), new Senses()];
  const [autopilot, body] = [new Autopilot(), new FlatPilot()];
  const noticed: Noticed[] = [];
  let gait: Parameters<typeof stepGait>[0] = { phase: 0, vigour: 0, foot: 'right' };
  studio.eachFrame((time, dt) => {
    const isPainting = time % 3 < 1.5;
    const controls = { ...autopilot.steer(game, dt), fire: isPainting };
    const input = body.pose(controls, game.player, game.surface, dt);
    const events = game.step(input, dt);
    const { mode, velocity } = game.player;
    const speed = mode === 'grounded' ? Math.hypot(velocity.x, velocity.z) : 0;
    gait = stepGait(gait, speed, dt);
    for (const event of [...events, ...senses.step(game, input, gait, dt)]) {
      noticed.push({ time, type: event.type, ...('secondsLeft' in event && event) });
      if (!only || event.type === only) soundscape.hear(event);
    }
    const head = headPosition(game.player, input);
    const angle = game.player.yaw / 2;
    const facing = { x: 0, y: Math.sin(angle), z: 0, w: Math.cos(angle) };
    if (!only) soundscape.update(game, head, facing, senses.airspeed);
  });
  return noticed;
}
