/**
 * Has the browser keep the game, so that it starts quickly and without a connection: see
 * offline/serviceWorker.js. Development has nothing to keep, and agents must see only what is new.
 */
const isForAgent = new URLSearchParams(location.search).has('agent');

if (import.meta.env.PROD && 'serviceWorker' in navigator && !isForAgent) {
  // Not before the game itself has loaded, as they would compete for the connection.
  addEventListener('load', () => {
    navigator.serviceWorker
      .register('./service-worker.js', { updateViaCache: 'none' })
      .catch(() => {}); // Some browsers refuse, such as in private windows. The game does not need it.
  });
}
