/**
 * A publication replaces the scripts of the site: a page opened before it can no longer load the parts it had not needed
 * yet, in the page or in its engine worker. The map is kept (autosave.ts) and the page opens again on the new build, once.
 */
import { saveAutosaveNow, takeAutosave } from './autosave';
import { registerMessages, translate } from './i18n';

const CONNECTION = 'A part of the editor could not load. Check your connection and try again.';
registerMessages({ [CONNECTION]: { en: CONNECTION, fr: 'Une partie de l’éditeur n’a pas pu se charger. Vérifiez votre connexion et réessayez.' } });
export const scriptMessage = (): string => translate(CONNECTION);

const GUARD = 'magna-chunk-reload';
/** What browsers say of a module script that is not there (Chrome, Firefox, Safari). */
const MISSING = /dynamically imported module|Importing a module script failed|Unable to preload CSS|Failed to load module script/i;
export const missingScript = (message: string | undefined): boolean => !!message && MISSING.test(message);

export function whenIdle(load: () => void): void {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(load, { timeout: 8000 });
  else setTimeout(load, 2000);
}

// Vite dispatches its event before rejecting the import. Give the import's own retry handler the first turn.
const handled = new WeakSet<Error>();
export function pageScriptError(error: Error): void {
  if (!missingScript(error.message)) return;
  error.message = scriptMessage();
  setTimeout(() => {
    if (!handled.has(error)) openNewBuild();
  });
}

export async function loadEditScript<T>(load: () => Promise<T>, ahead = false): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (error) {
      if (!(error instanceof Error) || (!missingScript(error.message) && error.message !== scriptMessage())) throw error;
      handled.add(error);
      if (attempt) {
        if (!ahead) openNewBuild();
        throw new Error(scriptMessage());
      }
    }
  }
}

/** Whether this page was just opened again for a new build: its map comes back without a question. */
export function openedForNewBuild(): boolean {
  try {
    return sessionStorage.getItem(GUARD) === '1';
  } catch {
    return false;
  }
}
let leaving = false;
/** Opens the page again on the build now published; false when it was just done, or when the network is what is missing. */
export function openNewBuild(): boolean {
  if (leaving) return true;
  if (typeof window === 'undefined' || navigator.onLine === false) return false;
  try {
    if (sessionStorage.getItem(GUARD) === '1') return false;
    sessionStorage.setItem(GUARD, '1');
  } catch {
    // Without storage nothing would stop a second reload.
    return false;
  }
  leaving = true;
  const savedAt = Date.now();
  saveAutosaveNow();
  // Never trade the live map for a network error page or an older save.
  void (async () => {
    try {
      const response = await fetch(location.href.split('#')[0], { cache: 'reload' });
      if (!response.ok) throw new Error();
      if (window.document?.getElementById('empty-map')?.hidden) {
        const saved = await takeAutosave();
        if (!saved?.world || !saved.savedAt || saved.savedAt < savedAt) throw new Error();
        // An explicit city link would take precedence over the committed map on startup.
        if (new URLSearchParams(location.hash.slice(1)).has('city')) history.replaceState(history.state, '', location.pathname + location.search);
      }
      location.reload();
    } catch {
      leaving = false;
      forgetNewBuild();
    }
  })();
  return true;
}
/** The fresh page has run a while: a later publication is handled again. */
export function forgetNewBuild(): void {
  try {
    sessionStorage.removeItem(GUARD);
  } catch {
    /* Storage blocked. */
  }
}
