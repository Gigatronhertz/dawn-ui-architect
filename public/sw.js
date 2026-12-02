/**
 * Push notifications were removed. Browsers that installed the old worker
 * fetch this file on their next update check; it unregisters itself so
 * nothing is left running.
 */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => {
  event.waitUntil(self.registration.unregister());
});
