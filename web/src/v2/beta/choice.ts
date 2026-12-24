/** Which face of the page is shown: the full interface, the simple one, or the new one (`?ui=full|simple|beta`). */
export type Interface = 'full' | 'simple' | 'beta';

const STORAGE_KEY = 'magna-urbis-interface';
export const INTERFACE_EVENT = 'v2-interface';
const known = (value: string | null): Interface | undefined => (value === 'full' || value === 'simple' || value === 'beta' ? value : undefined);

/** The address wins, then the choice this browser remembers. */
export function wantedInterface(search = location.search, storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): Interface {
  const asked = new URLSearchParams(search).get('ui');
  if (asked) return known(asked) ?? 'full';
  try {
    return known(storage?.getItem(STORAGE_KEY) ?? null) ?? 'full';
  } catch {
    return 'full';
  }
}
function safeStorage(): Storage | undefined {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}

/** Remembers the choice and tells every interface; the map, its settings and its edits stay. */
export function chooseInterface(next: Interface): void {
  try {
    localStorage.setItem(STORAGE_KEY, next);
  } catch {
    /* Private mode: the choice lasts as long as the page. */
  }
  const url = new URL(location.href);
  if (url.searchParams.has('ui')) {
    // The address would win over the choice at the next load.
    url.searchParams.set('ui', next);
    history.replaceState(history.state, '', url);
  }
  window.dispatchEvent(new CustomEvent<Interface>(INTERFACE_EVENT, { detail: next }));
}
