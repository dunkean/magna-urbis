/**
 * E15: a local edit (one house, lot, block or quarter of a built town) unlocks the page as soon as its revision is set
 * in the renderer. The progressive display (tiles, volumes, shadows) finishes behind, while the user can pan, inspect
 * or start the next edit. Captures and test scripts still wait for the exact end (`client.displaySettled`, test hook
 * `settled()`), which always follows the last revision asked of the renderer.
 *
 * Each run claims a token. A follow-up whose run was overtaken by a newer one reports itself stale: it closes its own
 * measurement but leaves shared work (the background queue of small places) to the newer run.
 */
export interface DisplayFollowUp {
  /** A new run starts: every earlier follow-up becomes stale. */
  claim(): number;
  /** Whether `token` is still the latest run. */
  current(token: number): boolean;
  /** Calls `done` once `display` settles or fails, with whether its run is still the latest. Never rejects. */
  follow(display: Promise<unknown>, token: number, done: (current: boolean, error?: unknown) => void): Promise<void>;
}

export function createDisplayFollowUp(): DisplayFollowUp {
  let serial = 0;
  const current = (token: number): boolean => token === serial;
  return {
    claim: () => ++serial,
    current,
    follow: (display, token, done) =>
      display.then(
        () => done(current(token)),
        error => done(current(token), error ?? new Error('display failed')),
      ),
  };
}
