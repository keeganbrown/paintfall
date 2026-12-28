import { mkdtemp, readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { extname, join } from 'node:path';
import { build } from 'vite';

/** The folder of the address that the site is published in. */
export const FOLDER = '/paintfall/';
/** Where it was when the game had another name. */
export const OLD_FOLDER = '/whiteout/';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webmanifest': 'application/manifest+json',
};

/** Builds the site as it is published. Each `release` differs from others as real ones do, in its files' names. */
export async function buildRelease(release: string): Promise<string> {
  const outDir = await mkdtemp(join(tmpdir(), `paintfall-${release}-`));
  const pattern = `assets/${release}-[name]-[hash]`;
  await build({
    logLevel: 'error',
    build: {
      outDir,
      rolldownOptions: {
        output: { entryFileNames: `${pattern}.js`, chunkFileNames: `${pattern}.js` },
      },
    },
  });
  return outDir;
}

/** Serves one release at a time from under one folder, as GitHub Pages does, until its plug is pulled. */
export class PublishedSite {
  readonly #server: Server;
  #release: string;
  #folder: string;
  #port = 0;

  private constructor(server: Server, release: string, folder: string) {
    this.#server = server;
    this.#release = release;
    this.#folder = folder;
  }

  get url(): string {
    return `http://localhost:${this.#port}${this.#folder}`;
  }

  static async open(release: string, folder = FOLDER): Promise<PublishedSite> {
    const server = createServer((request, response) => {
      const { pathname } = new URL(request.url ?? '/', 'http://localhost');
      site
        .#read(pathname)
        .then((body) => {
          // Pages lets browsers keep everything for ten minutes, the page and the worker included.
          const type = CONTENT_TYPES[extname(pathname)] ?? CONTENT_TYPES['.html'];
          response.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'max-age=600' });
          response.end(body);
        })
        .catch(() => response.writeHead(404).end('Nothing here'));
    });
    const site = new PublishedSite(server, release, folder);
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    site.#port = (server.address() as AddressInfo).port;
    return site;
  }

  publish(release: string): void {
    this.#release = release;
  }

  /** As when its repository is given another name. The old address is then nowhere. */
  moveTo(folder: string): void {
    this.#folder = folder;
  }

  async close(): Promise<void> {
    this.#server.closeAllConnections();
    await new Promise((resolve) => this.#server.close(resolve));
  }

  async #read(pathname: string): Promise<Buffer> {
    if (!pathname.startsWith(this.#folder)) throw new Error('Outside the site.');
    const path = pathname.slice(this.#folder.length) || 'index.html';
    return readFile(join(this.#release, path));
  }
}
