/* Service worker of embed.html alone. Static hosting sends no headers of ours, so the town preview's document takes its
 * Document-Isolation-Policy from here: Chrome 137 and later (desktop) then isolates the frame inside another site's page,
 * which allows the WASM threads. It never claims an open frame nor reloads it: the next one is isolated from its start. */
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('fetch', event => {
  if (event.request.mode !== 'navigate') return;
  event.respondWith(
    fetch(event.request).then(response => {
      if (!response.status) return response;
      const headers = new Headers(response.headers);
      headers.set('Document-Isolation-Policy', 'isolate-and-credentialless');
      return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
    }),
  );
});
