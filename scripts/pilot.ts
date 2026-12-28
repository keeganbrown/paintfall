/**
 * Plays the game from the command line. Starts the game in a hidden browser, then works through its
 * arguments in order. Run with --help for usage.
 */
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chromium, type Page } from '@playwright/test';
import { createServer } from 'vite';

const USAGE = `Usage: npm run pilot -- [options] <step>...

Steps run in order. Each is either
  shot:<name>      save a screenshot to .pilot/<name>.png
  strip:<name>:<seconds>:<frames>
                   let that much game time pass, and save evenly spaced frames as one picture
  <javascript>     run in the page with \`pilot\` in scope; prints whatever it returns

Options
  --vr             play in an emulated Quest 3 (enters VR for you); default is flat screen
  --seed <n>       world seed (default 1)
  --level <n>      starting level (default 1)
  --comfort <how>  narrow the view while moving in VR: off (default), light or strong
  --size <w>x<h>   size of the window (default 1280x720)
  --headed         show the browser

Example
  npm run pilot -- --vr --seed 7 \\
    'return pilot.move({ right: { pitch: -20, trigger: true } }, 1)' shot:painted`;

const SHOT_PREFIX = 'shot:';
const STRIP_PREFIX = 'strip:';
const STRIP_COLUMNS = 4;
/** Strips of a big window would otherwise be too large to look at. */
const STRIP_FRAME_WIDTH = 640;
const OUTPUT_FOLDER = '.pilot';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    vr: { type: 'boolean', default: false },
    seed: { type: 'string', default: '1' },
    level: { type: 'string', default: '1' },
    comfort: { type: 'string', default: 'off' },
    size: { type: 'string', default: '1280x720' },
    headed: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

if (values.help || positionals.length === 0) {
  console.log(USAGE);
  process.exit(values.help ? 0 : 1);
}

const [width = 1280, height = 720] = values.size.split('x').map(Number);

/** Motion cannot be judged from one picture, so this lays out several moments side by side. */
async function saveStrip(page: Page, path: string, seconds: number, frames: number): Promise<void> {
  const images: string[] = [];
  for (let i = 0; i < frames; i++) {
    await page.evaluate((s) => window.pilot?.run(s), seconds / frames);
    images.push((await page.screenshot()).toString('base64'));
  }
  const columns = Math.min(STRIP_COLUMNS, frames);
  const rows = Math.ceil(frames / columns);
  // The window has to fit the whole sheet from the start; growing it for the picture garbles it.
  const sheet = await browser.newPage({
    viewport: {
      width: STRIP_FRAME_WIDTH * columns,
      height: Math.ceil((rows * STRIP_FRAME_WIDTH * height) / width),
    },
  });
  const pictures = images.map((data) => `<img src="data:image/png;base64,${data}">`).join('');
  await sheet.setContent(
    `<style>body{margin:0;display:flex;flex-wrap:wrap}
    img{width:${STRIP_FRAME_WIDTH}px;box-sizing:border-box;border:1px solid #888}</style>${pictures}`,
  );
  await sheet.screenshot({ path, fullPage: true });
  await sheet.close();
}

const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  channel: 'chromium',
  headless: !values.headed,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: { width, height } });
  page.on('pageerror', (error) => console.error('Page error:', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.error('Console error:', message.text());
  });

  const query = new URLSearchParams({
    agent: values.vr ? 'vr' : 'flat',
    seed: values.seed,
    level: values.level,
    comfort: values.comfort,
  });
  await page.goto(`${server.resolvedUrls?.local[0]}?${query}`);
  await page.waitForFunction(() => window.pilot !== undefined);
  if (values.vr) await page.evaluate(() => window.pilot?.enterVr());

  await mkdir(OUTPUT_FOLDER, { recursive: true });
  for (const step of positionals) {
    if (step.startsWith(STRIP_PREFIX)) {
      const [name, seconds, frames] = step.slice(STRIP_PREFIX.length).split(':');
      const path = `${OUTPUT_FOLDER}/${name}.png`;
      await saveStrip(page, path, Number(seconds ?? 1), Number(frames ?? 8));
      console.log(`Saved ${path}`);
    } else if (step.startsWith(SHOT_PREFIX)) {
      const path = `${OUTPUT_FOLDER}/${step.slice(SHOT_PREFIX.length)}.png`;
      await page.screenshot({ path });
      console.log(`Saved ${path}`);
    } else {
      const result = await page.evaluate(`(async (pilot) => { ${step} })(window.pilot)`);
      if (result !== undefined) console.log(JSON.stringify(result, null, 2));
    }
  }
} finally {
  await browser.close();
  await server.close();
}
