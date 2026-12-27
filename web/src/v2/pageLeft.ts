/** Runs `run` when the page is left for good. Not on `beforeunload`: a departure the user or a download cancels leaves
 * the page open. Not for a page the browser keeps for its Back button either. */
export function onPageLeft(run: () => void): void {
  globalThis.window?.addEventListener('pagehide', event => {
    if (!event.persisted) run();
  });
}
