import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Plugin, Rollup } from 'vite';

const WORKER = new URL('./serviceWorker.js', import.meta.url);

/** Publishes a service worker that knows this build's page and every file a player needs. */
export function offline(): Plugin {
  return {
    name: 'paintfall-offline',
    apply: 'build',
    // The page is only finished once Vite's own plugins have been over it.
    enforce: 'post',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const page = bundle['index.html'];
        if (page?.type !== 'asset') throw new Error('There is no index.html to keep.');
        const html = String(page.source);
        const files = playersFiles(bundle);
        const version = createHash('sha256').update(html).update(files.join()).digest('hex');
        const known = { VERSION: version.slice(0, 12), PAGE: html, FILES: files };
        const constants = Object.entries(known).map(
          ([name, value]) => `const ${name} = ${JSON.stringify(value)};\n`,
        );
        this.emitFile({
          type: 'asset',
          fileName: 'service-worker.js',
          source: constants.join('') + readFileSync(WORKER, 'utf8'),
        });
      },
    },
  };
}

/** Everything but the page itself, and what is only for agents, who load it when they need it. */
function playersFiles(bundle: Rollup.OutputBundle): string[] {
  const needed = new Set<string>();
  const need = (name: string): void => {
    const file = bundle[name];
    if (!file || needed.has(name)) return;
    needed.add(name);
    if (file.type === 'chunk') file.imports.forEach(need);
  };
  for (const [name, file] of Object.entries(bundle)) {
    if (file.type === 'chunk' ? file.isEntry : name !== 'index.html') need(name);
  }
  return [...needed].sort();
}
