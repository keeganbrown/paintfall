/**
 * Makes the icons, and the pictures the game is shown with elsewhere, out of the game itself. Run it
 * after changing how the title page, the door or paint look. Run with --help for usage.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { type Browser, chromium } from '@playwright/test';
import { createServer } from 'vite';

const USAGE = `Usage: npm run pictures -- <what>...

  icons    public/icons: for the manifest and home screens
  covers   docs/store: the title page, at the sizes stores ask for
  share    public/share.png: for links in messages`;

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

/** Seconds for the opening burst to land, spread and run. */
const OPENING = 6;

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
  await page.waitForTimeout(OPENING * 1000);
  await save(path, await page.screenshot());
  await page.close();
}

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
} finally {
  await browser.close();
  await server.close();
}
