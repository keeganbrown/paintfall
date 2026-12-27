import { defineConfig } from '@playwright/test';

/** Checkouts being tested at the same time each need a port, or they will test each other's code. */
const PORT = Number(process.env.E2E_PORT ?? 5187);
/** CI machines have no GPU, so they draw the same frames several times more slowly. */
const onCi = Boolean(process.env.CI);

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // Several GPU-rendered pages at once starve each other of frames.
  workers: 3,
  timeout: onCi ? 400_000 : 240_000,
  expect: { timeout: onCi ? 120_000 : 20_000 },
  reporter: 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 960, height: 540 },
    // Without a GPU, time goes on pixels: this draws a quarter of them. Tests measure in CSS pixels.
    deviceScaleFactor: onCi ? 0.5 : 1,
    channel: 'chromium',
    launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: true,
  },
});
