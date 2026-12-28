import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vitest/config';
import { offline } from './offline/plugin.ts';

export default defineConfig(({ mode }) => ({
  // Relative URLs, so a build can be hosted from any folder.
  base: './',
  // Headsets only allow WebXR over HTTPS, so `npm run dev:quest` serves a self-signed certificate.
  plugins: [offline(), ...(mode === 'quest' ? [basicSsl()] : [])],
  build: { target: 'es2022' },
  // Some tests play out many minutes of a level, which outlasts the usual 5 s on a busy machine.
  test: { include: ['test/**/*.test.ts'], testTimeout: 30_000 },
}));
