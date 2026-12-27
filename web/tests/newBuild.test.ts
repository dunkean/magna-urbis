import { afterEach, describe, expect, it, vi } from 'vitest';

const save = vi.hoisted(() => vi.fn());
vi.mock('../src/v2/autosave', () => ({ saveAutosaveNow: save }));

afterEach(() => {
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

  it('opens again once, never offline', async () => {
    const stored = new Map<string, string>(),
      reload = vi.fn(),
      online = { onLine: false };
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('navigator', online);
    vi.stubGlobal('location', { href: 'https://magna-urbis.org/#map', reload });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(undefined));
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
