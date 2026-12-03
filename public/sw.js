self.addEventListener("install", (event) => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      const oldCaches = keys.filter((key) => key.startsWith("byaj-khata-"));
      return Promise.all(oldCaches.map((key) => caches.delete(key)));
    }),
  );
  self.clients.claim();
});
