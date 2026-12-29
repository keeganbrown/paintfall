/**
 * Makes the icons, and the pictures the game is shown with elsewhere, out of the game itself. Run it
 * after changing how the title page, the door or paint look. Run with --help for usage.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { type Browser, chromium } from '@playwright/test';
import { createServer } from 'vite';
import type { SceneName } from './pictures/scenes.ts';
import { steadyFrames } from './pictures/steadyFrames.ts';

const USAGE = `Usage: npm run pictures -- <what>...

  icons    public/icons: for the manifest and home screens
  covers   docs/store: the title page, at the sizes stores ask for
  share    public/share.png: for links in messages, and public/screenshots: for the manifest,
           from the scenes in docs/store
  scenes   docs/store: five moments of play, as seen in the headset (a few minutes)
  scene:<name>   only that one of them
  film     docs/store/film.mp4: a few silent seconds of painting and gliding (minutes)`;

/** Published with the site. */
const ICONS = [
  { file: 'icon-192', size: 192, scale: 1 },
  { file: 'icon-512', size: 512, scale: 1 },
  { file: 'apple-touch-icon', size: 180, scale: 0.92 },
  // Only a circle four fifths as wide as the icon is sure to be seen.
  { file: 'maskable-192', size: 192, scale: 0.78 },
  { file: 'maskable-512', size: 512, scale: 0.78 },
] as const;

type Cover = Readonly<{
  path: string;
  width: number;
  height: number;
  /** Half of a big picture's size is laid out, and drawn twice as fine. */
  density: 1 | 2;
  /** How much of the width the word takes. It breaks in two when that is under 560 CSS pixels. */
  word: number;
  /** Where the middle of the word is, as a share of the height. */
  middle: number;
}>;

const COVERS: readonly Cover[] = [
  cover('docs/store/cover-landscape.png', 2560, 1440, 2, { word: 0.78, middle: 0.55 }),
  cover('docs/store/cover-square.png', 1440, 1440, 2, { word: 0.74, middle: 0.58 }),
  cover('docs/store/cover-portrait.png', 1008, 1440, 2, { word: 0.82, middle: 0.58 }),
  cover('docs/store/hero.png', 3000, 900, 2, { word: 0.5, middle: 0.58 }),
  cover('docs/store/mini-landscape.png', 1080, 360, 1, { word: 0.7, middle: 0.6 }),
];
const SHARE = cover('public/share.png', 1200, 630, 1, { word: 0.8, middle: 0.58 });

/** In the order that stores should show them. */
const SCENE_NAMES: readonly SceneName[] = ['paint', 'climb', 'glide', 'sky', 'door'];
/** Those that say most in a small picture. */
const INSTALL_SCENES: readonly SceneName[] = ['paint', 'glide'];
const SCENE_SIZE = { width: 2560, height: 1440 };
/** Eyes see further round than is comfortable on a flat screen, so pictures are cut from the middle. */
const EYE_MARGIN = 1.3;
/** Getting to a scene takes minutes at full size. */
const PLAYED_SMALLER = 8;

/** Milliseconds for the title page to be drawn, however slow the machine. */
const SETTLED = 1500;

function cover(
  path: string,
  width: number,
  height: number,
  density: 1 | 2,
  place: Pick<Cover, 'word' | 'middle'>,
): Cover {
  return { path, width, height, density, ...place };
}

async function makeIcons(browser: Browser, site: string): Promise<void> {
  const page = await browser.newPage();
  // Somewhere to import modules without the game starting.
  await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await page.goto(`${site}blank`);
  await mkdir('public/icons', { recursive: true });
  for (const { file, size, scale } of ICONS) {
    const url = await page.evaluate(
      async ([size, scale]) => {
        const module: string = '/scripts/pictures/icon.ts';
        const { drawIcon } = (await import(module)) as typeof import('./pictures/icon.ts');
        return drawIcon(size, scale);
      },
      [size, scale] as const,
    );
    await save(`public/icons/${file}.png`, Buffer.from(url.split(',')[1] ?? '', 'base64'));
  }
  await page.close();
}

/** The title page, with everything but the word, its paint and the door's smoke taken away. */
async function makeCover(browser: Browser, site: string, cover: Cover): Promise<void> {
  const { path, width, height, density, word, middle } = cover;
  const page = await browser.newPage({
    viewport: { width: width / density, height: height / density },
    deviceScaleFactor: density,
    // The paint has then landed and run already, so that the picture is the same every time.
    reducedMotion: 'reduce',
  });
  const style = `<style>
    #menu > :not(#title-paint, #title) { display: none !important }
    #title { position: fixed; width: ${word * 100}vw; left: ${(1 - word) * 50}vw;
      top: ${middle * 100}vh; translate: 0 -50%; margin: 0 }
  </style>`;
  await page.route(site, async (route) => {
    const html = await (await route.fetch()).text();
    await route.fulfill({ contentType: 'text/html', body: html.replace('</head>', `${style}$&`) });
  });
  await page.goto(site);
  await page.waitForTimeout(SETTLED);
  await save(path, await page.screenshot());
  await page.close();
}

/** What one eye sees. The headset is emulated; everything else is the game as it is played. */
async function makeScene(browser: Browser, site: string, name: SceneName): Promise<void> {
  const { width, height } = SCENE_SIZE;
  const eye = { width: Math.round(width * EYE_MARGIN), height: Math.round(height * EYE_MARGIN) };
  const whole = { width: eye.width * 2, height: eye.height };
  const small = { width: whole.width / PLAYED_SMALLER, height: whole.height / PLAYED_SMALLER };
  const page = await browser.newPage({ viewport: small, deviceScaleFactor: 1 });
  const module = '/scripts/pictures/scenes.ts';
  await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await page.goto(`${site}blank`);
  const { seed, level } = await page.evaluate(
    async ([module, name]) => {
      const { SCENES } = (await import(module)) as typeof import('./pictures/scenes.ts');
      return { seed: SCENES[name].seed, level: SCENES[name].level };
    },
    [module, name] as const,
  );
  await page.goto(`${site}?agent=vr&seed=${seed}&level=${level}`);
  await page.waitForFunction(() => window.pilot !== undefined);
  await page.evaluate(
    async ([module, name]) => {
      const { pilot } = window;
      if (!pilot) throw new Error('Nobody is playing.');
      const { SCENES } = (await import(module)) as typeof import('./pictures/scenes.ts');
      await pilot.enterVr();
      await SCENES[name].play(pilot);
      // A session keeps the size it began with, and no time passes between two of them.
      await pilot.exitVr();
    },
    [module, name] as const,
  );
  await page.setViewportSize(whole);
  await page.waitForFunction(
    (width) => document.querySelector<HTMLCanvasElement>('#view')?.width === width,
    whole.width,
  );
  await page.evaluate(() => window.pilot?.enterVr());
  const x = Math.round((eye.width - width) / 2);
  const y = Math.round((eye.height - height) / 2);
  const picture = await page.screenshot({ clip: { x, y, width, height } });
  await save(sceneFile(name), picture);
  await page.close();
}

async function makeFilm(browser: Browser, site: string): Promise<void> {
  const page = await browser.newPage();
  await page.route('**/blank', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await page.goto(`${site}blank`);
  const module = '/scripts/pictures/film.ts';
  const FILM = await page.evaluate(
    async (module) => ((await import(module)) as typeof import('./pictures/film.ts')).FILM,
    module,
  );
  const { width, height, seed, level } = FILM;
  await page.setViewportSize({
    width: width * EYE_MARGIN * 2,
    height: height * EYE_MARGIN,
  });
  await page.goto(`${site}?agent=vr&seed=${seed}&level=${level}`);
  await page.waitForFunction(() => window.pilot !== undefined);
  const { movie, seconds } = await page.evaluate(
    async ([module, margin]) => {
      const { pilot } = window;
      if (!pilot) throw new Error('Nobody is playing.');
      const { film } = (await import(module)) as typeof import('./pictures/film.ts');
      await pilot.enterVr();
      return film(pilot, margin);
    },
    [module, EYE_MARGIN] as const,
  );
  const file = Buffer.from(movie, 'base64');
  steadyFrames(file, seconds);
  console.log(`${seconds.toFixed(1)} seconds`);
  await save('docs/store/film.mp4', file);
  await page.close();
}

/** Small copies for browsers to show when they offer to install the game. */
async function shrinkScenes(browser: Browser): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await mkdir('public/screenshots', { recursive: true });
  for (const name of INSTALL_SCENES) {
    const picture = (await readFile(sceneFile(name))).toString('base64');
    await page.setContent(
      `<body style="margin:0"><img width="1280" src="data:image/png;base64,${picture}">`,
    );
    const small = await page.screenshot({ type: 'jpeg', quality: 82 });
    await save(`public/screenshots/${name}.jpg`, small);
  }
  await page.close();
}

const sceneFile = (name: SceneName): string =>
  `docs/store/screenshot-${SCENE_NAMES.indexOf(name) + 1}-${name}.png`;

async function save(path: string, picture: Buffer): Promise<void> {
  await writeFile(path, picture);
  console.log(`${path}  ${Math.round(picture.length / 1024)} kB`);
}

const wanted = new Set(process.argv.slice(2));
if (wanted.size === 0 || wanted.has('--help')) {
  console.log(USAGE);
  process.exit(wanted.size === 0 ? 1 : 0);
}

const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
await server.listen();
const site = server.resolvedUrls?.local[0] ?? '';
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  await mkdir('docs/store', { recursive: true });
  if (wanted.has('icons')) await makeIcons(browser, site);
  const covers = [...(wanted.has('covers') ? COVERS : []), ...(wanted.has('share') ? [SHARE] : [])];
  for (const each of covers) await makeCover(browser, site, each);
  for (const name of SCENE_NAMES) {
    if (wanted.has('scenes') || wanted.has(`scene:${name}`)) await makeScene(browser, site, name);
  }
  if (wanted.has('film')) await makeFilm(browser, site);
  if (wanted.has('share')) await shrinkScenes(browser);
} finally {
  await browser.close();
  await server.close();
}
