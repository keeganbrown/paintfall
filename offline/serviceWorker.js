// Lets the game start quickly and without a connection. `offline/plugin.ts` puts VERSION, PAGE and
// FILES in front of this and publishes the result as service-worker.js.
//
// The site changes many times a day, so the rule is: whoever has a connection gets the page from the
// site, always. Only the files it asks for, whose names change with their contents, come from here. A
// mistake in here must never be able to keep anyone on an old release.

const PREFIX = 'paintfall-';
/** What was kept when the game had another name, at another address on the same site. */
const OLD_PREFIX = 'whiteout-';
const CACHE = PREFIX + VERSION;

/** The address of the game's page, whatever folder the site is in. */
const HOME = new URL('./', self.location).href;
const KEPT = new Set(FILES.map((file) => new URL(file, self.location).href));

self.addEventListener('install', (event) => event.waitUntil(keepThisRelease()));
self.addEventListener('activate', (event) => event.waitUntil(forgetOtherReleases()));
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') {
    if (isHome(request.url)) event.respondWith(freshPage(request));
  } else if (KEPT.has(request.url)) {
    event.respondWith(keptFile(request));
  }
});

/** The page and its files are kept together or not at all, so that what is kept always works. */
async function keepThisRelease() {
  const cache = await caches.open(CACHE);
  await cache.addAll([...KEPT]);
  // The page comes with this script: fetched, it might be that of the release before.
  const headers = { 'Content-Type': 'text/html; charset=utf-8' };
  await cache.put(HOME, new Response(PAGE, { headers }));
}

/** Other projects may share this address, and their caches are theirs. */
async function forgetOtherReleases() {
  const names = await caches.keys();
  const ours = names.filter((name) => name.startsWith(PREFIX) || name.startsWith(OLD_PREFIX));
  const old = ours.filter((name) => name !== CACHE);
  await Promise.all(old.map((name) => caches.delete(name)));
}

function isHome(address) {
  const { origin, pathname } = new URL(address);
  return [HOME, `${HOME}index.html`].includes(origin + pathname);
}

async function freshPage(request) {
  try {
    const response = await fetch(request);
    if (response.status < 500) return response;
    return (await keptPage()) ?? response;
  } catch (problem) {
    const page = await keptPage();
    if (page) return page;
    throw problem;
  }
}

const keptPage = async () => (await caches.open(CACHE)).match(HOME);

const keptFile = async (request) =>
  (await caches.match(request, { ignoreVary: true })) ?? fetch(request);
