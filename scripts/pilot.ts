/**
 * Plays the game from the command line. Starts the game in a hidden browser, then works through its
 * arguments in order. Run with --help for usage.
 */
import { mkdir } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { createServer } from 'vite';

const USAGE = `Usage: npm run pilot -- [options] <step>...

Steps run in order. Each is either
  shot:<name>      save a screenshot to .pilot/<name>.png
  <javascript>     run in the page with \`pilot\` in scope; prints whatever it returns

Options
  --vr             play in an emulated Quest 3 (enters VR for you); default is flat screen
  --seed <n>       world seed (default 1)
  --level <n>      starting level (default 1)
  --headed         show the browser

Example
  npm run pilot -- --vr --seed 7 \\
    'return pilot.move({ right: { pitch: -20, trigger: true } }, 1)' shot:painted`;

const SHOT_PREFIX = 'shot:';
const OUTPUT_FOLDER = '.pilot';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    vr: { type: 'boolean', default: false },
    seed: { type: 'string', default: '1' },
    level: { type: 'string', default: '1' },
    headed: { type: 'boolean', default: false },
    help: { type: 'boolean', default: false },
  },
});

if (values.help || positionals.length === 0) {
  console.log(USAGE);
  process.exit(values.help ? 0 : 1);
}

const server = await createServer({ server: { port: 0 }, logLevel: 'error' });
await server.listen();
const browser = await chromium.launch({
  channel: 'chromium',
  headless: !values.headed,
  args: ['--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (error) => console.error('Page error:', error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') console.error('Console error:', message.text());
  });

  const query = new URLSearchParams({
    agent: values.vr ? 'vr' : 'flat',
    seed: values.seed,
    level: values.level,
  });
  await page.goto(`${server.resolvedUrls?.local[0]}?${query}`);
  await page.waitForFunction(() => window.pilot !== undefined);
  if (values.vr) await page.evaluate(() => window.pilot?.enterVr());

  for (const step of positionals) {
    if (step.startsWith(SHOT_PREFIX)) {
      const path = `${OUTPUT_FOLDER}/${step.slice(SHOT_PREFIX.length)}.png`;
      await mkdir(OUTPUT_FOLDER, { recursive: true });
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
