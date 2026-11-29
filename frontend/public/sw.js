/* Replace the legacy worker and discard any cached private API responses. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
    event.waitUntil((async () => {
        const names = await caches.keys();
        await Promise.all(names
            .filter((name) => name.startsWith("workbox-") || ["api-cache", "static-assets", "google-fonts"].includes(name))
            .map((name) => caches.delete(name)));
        await self.clients.claim();
    })());
});
