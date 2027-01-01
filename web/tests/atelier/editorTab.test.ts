import { expect, it, vi } from 'vitest';
import { reserveEditor, trackEditor, transferKey, plotKey, targetKey } from '../../src/v2/atelier/editorTab';

it('reuses one tab, cancels stale loads, protects edits and disconnects the previous building', () => {
  const items = new Map<string, string>();
  const tab = { sessionStorage: { getItem: (k: string) => items.get(k) ?? null, setItem: (k: string, v: string) => items.set(k, v), removeItem: (k: string) => items.delete(k) }, location: { replace: vi.fn() }, focus: vi.fn(), workshopStatus: () => 'clean' };
  const open = vi.fn(() => tab),
    release = vi.fn(),
    confirm = vi.fn(() => false);
  vi.stubGlobal('window', { open, confirm });
  vi.stubGlobal('document', { documentElement: { lang: 'fr' } });
  try {
    const url = new URL('http://localhost/v2.html?atelier=1');
    const first = reserveEditor()!,
      second = reserveEditor()!;
    expect(second.load(url, { [transferKey]: 'fort', [plotKey]: 'lot', [targetKey]: 'channel' }, release)).toBe(true);
    expect(first.load(url, { [transferKey]: 'inn' })).toBe(false);
    tab.workshopStatus = () => 'edited';
    expect(reserveEditor()!.load(url, { [transferKey]: 'tower' })).toBe(false);
    expect(items.get(transferKey)).toBe('fort');
    expect(release).not.toHaveBeenCalled();
    confirm.mockReturnValue(true);
    expect(reserveEditor()!.load(url, { [transferKey]: 'tower' })).toBe(true);
    expect(release).toHaveBeenCalledOnce();
    expect(open).toHaveBeenCalledOnce();
    expect(Object.fromEntries(items)).toEqual({ [transferKey]: 'tower' });
  } finally {
    vi.unstubAllGlobals();
  }
});

it('asks before leaving unsaved work only', () => {
  const page = new EventTarget();
  vi.stubGlobal('window', page);
  try {
    let status: 'clean' | 'edited' = 'clean';
    trackEditor(() => status);
    const leave = () => page.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(leave()).toBe(true);
    status = 'edited';
    expect(leave()).toBe(false);
  } finally {
    vi.unstubAllGlobals();
  }
});
