// One destination per map. Opening the window must stay synchronous with
// the click, but loading its document can take longer than the next click.
export const transferKey = 'mu-atelier:copy:1';
export const plotKey = 'mu-atelier:plot';
/** The building of this tab, kept across a reload with its unsaved mark. */
export const draftKey = 'mu-atelier:draft:2';
export const targetKey = 'mu-atelier:target';

type Editor = Window & { workshopStatus?: () => 'saving' | 'edited' | 'clean' };
let active: Editor | undefined;
let serial = 0;
let release: (() => void) | undefined;

/** The browser asks before closing or reloading unsaved work. */
export function trackEditor(status: NonNullable<Editor['workshopStatus']>) {
  const editor = window as Editor;
  editor.workshopStatus = status;
  editor.addEventListener('beforeunload', event => {
    if ((editor.workshopStatus?.() ?? 'clean') !== 'clean') event.preventDefault();
  });
}

export function reserveEditor() {
  const request = ++serial;
  if (active?.closed) active = undefined;
  const tab: Editor | null = active ?? window.open('', 'mu-building-workshop');
  if (!tab) return;
  active = tab;
  const current = () => request === serial && !tab.closed;
  const fail = () => {
    if (!current()) return;
    try {
      if (tab.location.href === 'about:blank') tab.close();
    } catch {
      active = undefined;
    }
  };
  const load = (url: URL, values: Record<string, string>, dispose?: () => void) => {
    if (!current()) return false;
    tab.focus();
    const report = tab.workshopStatus;
    const status = report?.();
    if (status === 'saving') return false;
    if (status === 'edited' && !window.confirm(document.documentElement.lang === 'fr' ? 'Remplacer le bâtiment ouvert et perdre les modifications non enregistrées ?' : 'Replace the open building and discard unsaved changes?')) return false;
    const store = tab.sessionStorage;
    const previous = new Map([transferKey, plotKey, targetKey, draftKey].map(k => [k, store.getItem(k)]));
    try {
      for (const k of previous.keys()) store.removeItem(k);
      for (const [k, v] of Object.entries(values)) store.setItem(k, v);
      tab.opener = null;
      // The question above replaces the browser's own.
      tab.workshopStatus = undefined;
      tab.location.replace(url.href);
    } catch (e) {
      tab.workshopStatus = report;
      for (const [k, v] of previous) v === null ? store.removeItem(k) : store.setItem(k, v);
      throw e;
    }
    release?.();
    release = dispose;
    return true;
  };
  return { tab, current, load, fail };
}
