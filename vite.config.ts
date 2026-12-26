import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  // Relative URLs, so a build can be hosted from any folder.
  base: './',
  // Headsets only allow WebXR over HTTPS, so `npm run dev:quest` serves a self-signed certificate.
  plugins: mode === 'quest' ? [basicSsl()] : [],
  build: { target: 'es2022' },
  test: { include: ['test/**/*.test.ts'] },
}));
