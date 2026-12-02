/** Display quality under the page's performance policy, without a browser. */
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());
async function quality() {
  vi.resetModules();
  return import('../src/render/displayQuality');
}

describe('display quality policy', () => {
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
