/** Display quality under the page's performance policy, without a browser. */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());
async function quality() {
  vi.resetModules();
  return import('../src/render/displayQuality');
}

describe('display quality policy', () => {
  it('switches Ultra independently of navigation, keeps the tree choice and restores it after Light', async () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key), setItem: (key: string, value: string) => saved.set(key, value) });
    const q = await quality();
    q.setBuildingDetailPreference('crafted');
    const notify = vi.fn();
    q.onDisplayQualityChange(notify);
    q.setBuildingDetailPreference('ultra');
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ detail: 'ultra', changed: true, treeModel: 'billboard' }));
    expect(q.buildingDetailFor('light')).toBe('minimal');
    expect((await quality()).buildingDetailFor('full')).toBe('ultra');
    q.setBuildingDetailPreference('crafted');
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ detail: 'crafted', changed: true, treeModel: 'billboard' }));
  });

  it('follows detail until a tree model is pinned, including the current automatic model', async () => {
    const saved = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (key: string) => saved.get(key), setItem: (key: string, value: string) => saved.set(key, value) });
    const q = await quality();
    const notify = vi.fn();
    q.onDisplayQualityChange(notify);
    expect(q.getTreeModelPreference()).toBe('blob');
    q.setBuildingDetailPreference('crafted');
    expect(q.getTreeModelPreference()).toBe('billboard');
    expect(saved.has(q.TREE_MODEL_STORAGE_KEY)).toBe(false);
    q.setTreeModelPreference('billboard');
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ reason: 'tree-model', treeModel: 'billboard', changed: false }));
    q.setBuildingDetailPreference('minimal');
    expect(q.getTreeModelPreference()).toBe('billboard');
    const reopened = await quality();
    expect(reopened.getTreeModelPreference()).toBe('billboard');
    reopened.onDisplayQualityChange(notify);
    reopened.setTreeModelPreference('blob');
    expect(notify).toHaveBeenLastCalledWith(expect.objectContaining({ reason: 'tree-model', treeModel: 'blob', changed: true }));
    reopened.setBuildingDetailPreference('crafted');
    expect(reopened.getTreeModelPreference()).toBe('blob');
    reopened.setTreeModelPreference('auto');
    expect(reopened.getTreeModelPreference()).toBe('billboard');
    expect((await quality()).getTreeModelChoice()).toBe('auto');
  });

  it('keeps the tree selector usable when storage is denied or corrupt', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => 'unknown',
      setItem: () => {
        throw new Error('private');
      },
    });
    const q = await quality();
    expect(q.getTreeModelChoice()).toBe('auto');
    q.setTreeModelPreference('billboard');
    expect(q.getTreeModelPreference()).toBe('billboard');
  });

  it('resolves Auto to the policy, below an explicit preference, and keeps captures full', async () => {
    const q = await quality();
    expect(q.getDisplayQuality()).toBe('full');
    q.setDisplayQualityPolicy('light');
    expect(q.getDisplayQuality()).toBe('light');
    expect(q.displayQualityFor(false)).toBe('full');
    q.setDisplayQualityPreference('full');
    expect(q.getDisplayQuality()).toBe('full');
    q.setDisplayQualityPreference('auto');
    expect(q.getDisplayQuality()).toBe('light');
    q.setDisplayQualityPolicy(undefined);
    expect(q.getDisplayQuality()).toBe('full');
  });

  it('never demotes Auto on its own: Light is only ever chosen', async () => {
    const q = await quality();
    expect(q.getDisplayQuality()).toBe('full');
    expect('noteDisplayNavigation' in q || 'initializeDisplayQuality' in q).toBe(false);
  });

  it('caps the live pixel ratio', async () => {
    vi.stubGlobal('devicePixelRatio', 3);
    const q = await quality();
    expect(q.liveDevicePixelRatio()).toBe(1.5);
    expect(q.setDisplayPixelRatioCap(Infinity)).toBe(false);
    expect(q.setDisplayPixelRatioCap(1.25)).toBe(true);
    expect(q.setDisplayPixelRatioCap(1.25)).toBe(false);
    expect(q.liveDevicePixelRatio()).toBe(1.25);
    expect(q.setDisplayPixelRatioCap(Infinity)).toBe(true);
    expect(q.liveDevicePixelRatio()).toBe(1.5);
  });
});
