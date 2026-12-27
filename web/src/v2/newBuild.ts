/**
 * A publication replaces the scripts of the site: a page opened before it can no longer load the parts it had not needed
 * yet, in the page or in its engine worker. The map is kept (autosave.ts) and the page opens again on the new build, once.
 */
import { saveAutosaveNow } from './autosave';

const GUARD = 'magna-chunk-reload';
/** What browsers say of a module script that is not there (Chrome, Firefox, Safari). */
const MISSING = /dynamically imported module|Importing a module script failed|error loading dynamically imported/i;
export const missingScript = (message: string | undefined): boolean => !!message && MISSING.test(message);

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
  saveAutosaveNow();
  // The page itself may still be in the browser's cache, with the names of the scripts that are gone.
  void fetch(location.href.split('#')[0], { cache: 'reload' })
    .catch(() => undefined)
    .then(() => location.reload());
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
