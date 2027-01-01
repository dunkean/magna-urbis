/* Service worker of embed.html alone. Static hosting sends no headers of ours, so the town preview's document takes its
 * Document-Isolation-Policy from here: Chrome 137 and later (desktop) then isolates the frame inside another site's page,
 * which allows the WASM threads. It claims no open frame: a visitor's first one reloads itself once (src/v2/embedIsolation.ts). */
self.addEventListener('install', () => self.skipWaiting());
// The document is asked for while this worker starts.
self.addEventListener('activate', event => event.waitUntil(self.registration.navigationPreload?.enable()));
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    Promise.resolve(event.preloadResponse).then(async preloaded => {
      const response = preloaded ?? (await fetch(event.request));
      if (!response.status) return response;
      const headers = new Headers(response.headers);
      headers.set('Document-Isolation-Policy', 'isolate-and-credentialless');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }),
  );
});
