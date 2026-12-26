import { defineConfig } from '@playwright/test';

const PORT = 5187;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  // Several GPU-rendered pages at once starve each other of frames.
  workers: 3,
  timeout: 120_000,
  use: {
    baseURL: `http://localhost:${PORT}`,
    viewport: { width: 960, height: 540 },
    channel: 'chromium',
    launchOptions: { args: ['--enable-gpu', '--ignore-gpu-blocklist'] },
  },
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    port: PORT,
    reuseExistingServer: true,
  },
});
