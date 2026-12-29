/**
 * Has the browser keep the game, so that it starts quickly and without a connection: see
 * offline/serviceWorker.js. Development has nothing to keep, and agents must see only what is new.
 */
const isForAgent = new URLSearchParams(location.search).has('agent');

/** The folder the game was in when it had another name. All that belongs there now is a way here. */
const OLD_FOLDER = '/whiteout/';

/** Sends away the worker that kept the game there, so that nobody goes on being shown the old one. */
async function dismissOldWorker(): Promise<void> {
  if (location.pathname.startsWith(OLD_FOLDER)) return;
  const workers = await navigator.serviceWorker.getRegistrations();
  const old = workers.filter(({ scope }) => new URL(scope).pathname === OLD_FOLDER);
  await Promise.all(old.map((worker) => worker.unregister()));
}

if (import.meta.env.PROD && 'serviceWorker' in navigator && !isForAgent) {
  // Not before the game itself has loaded, as they would compete for the connection.
  addEventListener('load', () => {
    navigator.serviceWorker
      .register('./service-worker.js', { updateViaCache: 'none' })
      .catch(() => {}); // Some browsers refuse, such as in private windows. The game does not need it.
    dismissOldWorker().catch(() => {});
  });
}
