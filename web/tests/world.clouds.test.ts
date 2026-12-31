import { afterEach, describe, expect, it, vi } from 'vitest';
import { cloudsEnabled, setCloudsEnabled } from '../src/render/world/cloudPreference';
import { cloudNoise, cloudResolution, cloudStrip, CloudWind } from '../src/render/world/clouds';
import { FIELD_OF_VIEW, MAX_PITCH } from '../src/render/world/camera';
import { mountWorldCloudControl } from '../src/v2/page/worldClouds';

vi.mock('../src/v2/i18n', () => ({ insertHTML: vi.fn(), registerMessages: vi.fn() }));

afterEach(() => {
  setCloudsEnabled(false);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Volumetric sky', () => {
  it('can admit a compact sky after a temporary budget refusal', () => {
    const noise = 256 * 256 * 2,
      compact = 384 * 192 * 4;
    expect(cloudResolution(noise + compact - 1)).toBe(0);
    expect(cloudResolution(noise + compact)).toBe(0.5);
    expect(cloudResolution(noise + 4 * compact)).toBe(1);
  });
  it('starts off and persists the shared 3D control without changing map content', () => {
    const input = { checked: true, onchange: () => {} };
    const storage = new Map<string, string>();
    const invalidate = vi.fn();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key), setItem: (key: string, value: string) => storage.set(key, value) });
    vi.stubGlobal('document', { querySelector: () => ({ querySelector: () => input }) });
    const mount = () => mountWorldCloudControl({ client: { viewer: { invalidate } } } as never);
    mount();
    expect(input.checked).toBe(false);
    expect(cloudsEnabled('render-v2')).toBe(false);
    input.checked = true;
    input.onchange();
    expect(invalidate).toHaveBeenCalledOnce();
    expect(storage.size).toBe(1);
    input.checked = false;
    mount();
    expect(input.checked).toBe(true);
    for (const style of ['render-v2', 'parchment-render']) expect(cloudsEnabled(style)).toBe(true);
    for (const style of ['parchment', 'painted-map', 'render-v2-snow', 'blueprint', undefined]) expect(cloudsEnabled(style)).toBe(false);
    input.checked = false;
    input.onchange();
    mount();
    expect(cloudsEnabled('render-v2')).toBe(false);
  });

  it('excludes the ground and caps the march even for a free eye looking up in 4K', () => {
    const strip = (pitch: number, light = false) => cloudStrip(3840, 2160, 1080 / Math.tan(FIELD_OF_VIEW / 2), pitch, light);
    expect(strip(0)).toBeUndefined();
    expect(strip(1)).toBeUndefined();
    expect(strip(MAX_PITCH)!.bottom).toBeGreaterThan(1900);
    expect(strip(MAX_PITCH)!.bottom).toBeLessThan(2160);
    expect(strip(Math.PI / 2)).toEqual({ bottom: 1080, w: 768, h: 384 });
    expect(strip(2.4, true)).toEqual({ bottom: 0, w: 384, h: 192 });
  });

  it('keeps neighbouring slices of the volume continuous across both texture seams', () => {
    const values = cloudNoise();
    for (const x of [0, 19, 255])
      for (const y of [0, 200, 255]) {
        const current = (x + y * 256) * 2;
        const next = (((x + 37) % 256) + ((y + 17) % 256) * 256) * 2;
        expect(values[current + 1]).toBe(values[next]);
      }
  });

  it('coalesces idle compositions, stops below the horizon and respects hidden tabs and reduced motion', () => {
    vi.useFakeTimers();
    const page = Object.assign(new EventTarget(), { hidden: false });
    const media = Object.assign(new EventTarget(), { matches: false });
    vi.stubGlobal('document', page);
    vi.stubGlobal('matchMedia', () => media);
    const wind = new CloudWind(),
      draw = vi.fn();
    expect(wind.advance(100, draw)).toBe(0);
    expect(wind.advance(200, draw)).toBeCloseTo(0.1);
    vi.advanceTimersByTime(499);
    expect(draw).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(draw).toHaveBeenCalledOnce();
    wind.advance(700, draw);
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    vi.advanceTimersByTime(500);
    expect(draw).toHaveBeenCalledOnce();
    page.hidden = false;
    page.dispatchEvent(new Event('visibilitychange'));
    expect(draw).toHaveBeenCalledTimes(2);
    media.matches = true;
    expect(wind.advance(9000, draw)).toBeCloseTo(0.6);
    expect(vi.getTimerCount()).toBe(0);
    media.matches = false;
    wind.advance(9100, draw);
    wind.pause();
    expect(vi.getTimerCount()).toBe(0);
    expect(wind.advance(20000, draw)).toBeCloseTo(0.6);
    wind.pause();
  });
});
