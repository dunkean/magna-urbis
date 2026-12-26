/** Longest wait for the service worker of a first visit; past it the frame goes on with one thread, and the next one gets the others. */
const PATIENCE_MS = 600;
/** Gives an embedded preview its WASM threads (public/embed-isolation.js). On a visitor's first frame it installs the worker, then
 * reloads that frame once, before anything heavy is asked for: `true` when the reload is on its way. A frame that finds the worker
 * already installed is never reloaded, isolated or not. Other browsers, blocked storage and sandboxes keep the single thread. */
export async function isolateFrame(): Promise<boolean> {
  const url = new URL(location.href),
    agent = (navigator as { userAgentData?: { mobile: boolean; brands: { brand: string; version: string }[] } }).userAgentData;
  if (crossOriginIsolated || url.searchParams.get('profile') === 'local' || url.searchParams.get('threads') === 'off' || !agent || agent.mobile) return false;
  if (!agent.brands.some(({ brand, version }) => brand === 'Chromium' && Number(version) >= 137)) return false;
  try {
    const scope = new URL('./embed.html', url).pathname,
      workers = navigator.serviceWorker;
    if ((await workers.getRegistration(scope))?.active) return false;
    const registration = await workers.register(new URL('./embed-isolation.js', url), { scope }),
      installed = registration.active ?? registration.waiting ?? registration.installing;
    if (!installed) return false;
    const active = await new Promise<boolean>(done => {
      const look = () => {
        if (installed.state === 'activated') done(true);
        else if (installed.state === 'redundant') done(false);
      };
      installed.addEventListener('statechange', look);
      look();
      setTimeout(() => done(false), PATIENCE_MS);
    });
    if (active) location.reload();
    return active;
  } catch {
    return false;
  }
}
