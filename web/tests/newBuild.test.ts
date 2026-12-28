import { afterEach, describe, expect, it, vi } from 'vitest';

const { save, take } = vi.hoisted(() => ({ save: vi.fn(), take: vi.fn() }));
vi.mock('../src/v2/autosave', () => ({ saveAutosaveNow: save, takeAutosave: take }));

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe('a page opened before a publication', () => {
  it('knows a script that is no longer there from another failure', async () => {
    const { missingScript } = await import('../src/v2/newBuild');
    expect(missingScript('Failed to fetch dynamically imported module: https://magna-urbis.org/assets/urbanRoadRebuild-OWYsv6Oi.js')).toBe(true);
    expect(missingScript('error loading dynamically imported module: https://magna-urbis.org/assets/a.js')).toBe(true);
    expect(missingScript('Importing a module script failed.')).toBe(true);
    expect(missingScript('No parcel here')).toBe(false);
    expect(missingScript(undefined)).toBe(false);
  });

  it('retries a Vite failure before reopening and keeps speculative loads silent', async () => {
    const { loadEditScript, pageScriptError, scriptMessage } = await import('../src/v2/newBuild');
    const fail = async () => {
      const error = new Error('Failed to fetch dynamically imported module: https://example.org/edit.js');
      pageScriptError(error);
      throw error;
    };
    const load = vi.fn(fail);
    await expect(loadEditScript(load, true)).rejects.toThrow(scriptMessage());
    expect(load).toHaveBeenCalledTimes(2);
    const transient = vi.fn<() => Promise<string>>().mockImplementationOnce(fail).mockResolvedValue('ready');
    await expect(loadEditScript(transient)).resolves.toBe('ready');
    expect(transient).toHaveBeenCalledTimes(2);
    const other = vi.fn().mockRejectedValue(new Error('Invalid lot'));
    await expect(loadEditScript(other)).rejects.toThrow('Invalid lot');
    expect(other).toHaveBeenCalledOnce();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps the live map on a failed connection or missing autosave', async () => {
    const { openNewBuild, openedForNewBuild } = await import('../src/v2/newBuild');
    const storage = new Map<string, string>();
    const reload = vi.fn();
    vi.stubGlobal('window', { document: { getElementById: () => ({ hidden: true }) } });
    vi.stubGlobal('navigator', { onLine: true });
    vi.stubGlobal('location', { href: 'https://magna-urbis.org/', hash: '', reload });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({ ok: true }));
    vi.stubGlobal('sessionStorage', { getItem: storage.get.bind(storage), setItem: storage.set.bind(storage), removeItem: storage.delete.bind(storage) });
    expect(openNewBuild()).toBe(true);
    await vi.waitFor(() => expect(openedForNewBuild()).toBe(false));
    expect(openNewBuild()).toBe(true);
    await vi.waitFor(() => expect(openedForNewBuild()).toBe(false));
    expect(reload).not.toHaveBeenCalled();
    take.mockImplementationOnce(async () => ({ world: {}, savedAt: Date.now() }));
    expect(openNewBuild()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledOnce());
  });

  it('opens again once, never offline', async () => {
    const stored = new Map<string, string>(),
      reload = vi.fn(),
      online = { onLine: false };
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('navigator', online);
    vi.stubGlobal('location', { href: 'https://magna-urbis.org/#map', reload });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true }));
    vi.stubGlobal('sessionStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value), removeItem: (key: string) => stored.delete(key) });
    let build = await import('../src/v2/newBuild');
    expect(build.openNewBuild()).toBe(false);
    online.onLine = true;
    expect(build.openNewBuild()).toBe(true);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(save).toHaveBeenCalledTimes(1);
    // The page opened again: its map comes back, and a script still missing does not reload it for ever.
    vi.resetModules();
    build = await import('../src/v2/newBuild');
    expect(build.openedForNewBuild()).toBe(true);
    expect(build.openNewBuild()).toBe(false);
    build.forgetNewBuild();
    expect(build.openedForNewBuild()).toBe(false);
  });
});
