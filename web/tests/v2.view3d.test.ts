/** Page lock and view defaults without a browser: exercise capability changes against retained user choices. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Viewer } from '../src/ui/viewer';

vi.mock('../src/v2/i18n', async importOriginal => ({ ...(await importOriginal<typeof import('../src/v2/i18n')>()), insertHTML: vi.fn() }));

class Control {
  disabled = false;
  onclick?: () => void;
  attributes = new Map<string, string>();
  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    this.attributes.delete(name);
  }
  querySelector() {
    return new Control();
  }
}

async function setup(tier: string, stored: string | null = null) {
  vi.resetModules();
  const lock = new Control(),
    button = new Control();
  const storage = { getItem: vi.fn(() => stored), setItem: vi.fn() };
  vi.stubGlobal('localStorage', storage);
  vi.stubGlobal('location', { search: `?test=1&machine=${tier}`, hash: '', hostname: 'localhost' });
  vi.stubGlobal('navigator', { hardwareConcurrency: 16, deviceMemory: 8 });
  vi.stubGlobal('window', { setTimeout, clearTimeout, location });
  vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '#view3d' ? button : lock), createElement: () => ({ getContext: () => ({ getExtension: () => null, getParameter: () => 'Hardware GPU' }) }) });
  const policy = await import('../src/v2/machineTier');
  await policy.inspectMachine();
  const { mountViewLock } = await import('../src/v2/page/viewLock');
  const setTiltLocked = vi.fn();
  mountViewLock({ setTiltLocked } as unknown as Viewer);
  return { policy, lock, button, storage, setTiltLocked };
}

afterEach(() => vi.unstubAllGlobals());

describe('3D machine capability in the page', () => {
  it.each([null, '0', '1'])('preserves the saved padlock preference (%s) through capability changes', async stored => {
    const { policy, lock, button, storage, setTiltLocked } = await setup('veryslow', stored);
    expect(setTiltLocked).toHaveBeenLastCalledWith(true);
    expect(lock.disabled).toBe(true);
    expect(button.disabled).toBe(true);
    expect(lock.attributes.get('title')).toBe(button.attributes.get('title'));
    expect(button.attributes.get('title')).toContain('graphics card');
    const { translate } = await import('../src/v2/i18n');
    expect(translate(button.attributes.get('data-i18n-title')!, 'fr')).toContain('carte graphique');
    lock.onclick!(); // A scripted call must not write a disabled preference either.
    expect(storage.setItem).not.toHaveBeenCalled();
    location.search = '?machine=capable';
    await policy.inspectMachine();
    expect(lock.disabled).toBe(false);
    expect(button.disabled).toBe(stored === '1');
    expect(setTiltLocked).toHaveBeenLastCalledWith(stored === '1');
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('keeps the padlock usable on slow machines and saves only explicit changes', async () => {
    const { lock, button, storage, setTiltLocked } = await setup('slow');
    expect(lock.disabled).toBe(false);
    expect(button.disabled).toBe(false);
    lock.onclick!();
    expect(setTiltLocked).toHaveBeenLastCalledWith(true);
    expect(storage.setItem).toHaveBeenLastCalledWith('magna-urbis-v2-lock-2d', '1');
    lock.onclick!();
    expect(setTiltLocked).toHaveBeenLastCalledWith(false);
    expect(storage.setItem).toHaveBeenLastCalledWith('magna-urbis-v2-lock-2d', '0');
  });

  it('uses light defaults for the displayed view, preserves saved tree settings, and leaves exports unchanged', async () => {
    await setup('slow');
    const { defaultSettings } = await import('../src/v2/settings');
    const { resolveSettingsAppearance } = await import('../src/v2/appearance');
    const settings = defaultSettings(),
      before = structuredClone(settings);
    for (const target of ['view2d', 'view3d'] as const) expect(resolveSettingsAppearance(settings, undefined, target).city).toMatchObject({ trees3d: false, treeDistance: 200 });
    expect(resolveSettingsAppearance(settings, undefined, 'export').city.treeDistance).toBe(600);
    expect(settings).toEqual(before);
    settings.appearance!.city = { trees3d: true, treeDistance: 1400 };
    expect(resolveSettingsAppearance(settings, undefined, 'view3d').city).toMatchObject({ trees3d: true, treeDistance: 1400 });
  });

  it('keeps the saved view depth ahead of machine defaults without writing storage', async () => {
    const { storage } = await setup('slow', '4');
    const slider = { value: '' };
    vi.stubGlobal('document', { querySelector: () => ({ querySelector: () => slider }) });
    const { mountWorldDepthControl } = await import('../src/v2/page/worldDepth');
    const { getViewDepth } = await import('../src/render/world/viewDepth');
    mountWorldDepthControl({} as never);
    expect(getViewDepth()).toBe(4);
    expect(slider.value).toBe('4');
    expect(storage.setItem).not.toHaveBeenCalled();
  });

  it('exposes 3D availability with the resolved tier in the existing script hook', async () => {
    await setup('veryslow');
    const { mountV2TestHook } = await import('../src/v2/testHook');
    mountV2TestHook({} as never);
    expect((window as unknown as { __v2Test: { machine(): unknown } }).__v2Test.machine()).toEqual({ tier: 'veryslow', level: 'minimal', reason: 'forced', handheld: false, available3d: false });
  });

  it('shows the saved relief multiplier and persists toolbar changes in the shared appearance', async () => {
    await setup('capable');
    const { defaultSettings } = await import('../src/v2/settings');
    const settings = defaultSettings();
    settings.appearance!.city = { exaggeration: 2.4 };
    const slider = { value: '', oninput: undefined as (() => void) | undefined },
      output = { textContent: '' },
      bar = { querySelector: (selector: string) => (selector === '[data-world-relief]' ? slider : output) };
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '#world-bar' ? bar : { addEventListener: vi.fn() }) });
    const scheduleAppearance = vi.fn(),
      state = { settings, projectRevision: 0, client: { viewer: { onCamera: vi.fn() } } };
    const { mountWorldReliefControl } = await import('../src/v2/page/worldRelief');
    mountWorldReliefControl(state as never, { scheduleAppearance } as never);
    expect(slider.value).toBe('2.4');
    expect(output.textContent).toBe('×2.4');
    slider.value = '1';
    slider.oninput!();
    expect(settings.appearance!.city!.exaggeration).toBe(1);
    expect(output.textContent).toBe('×1');
    expect(state.projectRevision).toBe(1);
    expect(scheduleAppearance).toHaveBeenCalledOnce();
  });

  it('keeps the tree selector and switch together when the camera bar moves between interfaces', async () => {
    await setup('capable');
    const { defaultSettings } = await import('../src/v2/settings');
    const settings = defaultSettings();
    settings.appearance!.city = { trees3d: false, treeDistance: 1400 };
    vi.doMock('../src/v2/display/worldVolumes', () => ({ worldTreesAvailable: () => true }));
    const { mountWorldTreeControls, showModelledTrees } = await import('../src/v2/page/worldTrees');
    vi.doUnmock('../src/v2/display/worldVolumes');
    const quality = await import('../src/render/displayQuality');
    const automatic = Object.assign(new Control(), { textContent: '' });
    const field = () => {
      const label = { dataset: {}, hidden: true };
      return { value: '', checked: false, disabled: false, onchange: () => {}, closest: () => label, querySelector: () => automatic };
    };
    const on = field(),
      model = field(),
      distance = field(),
      lock = field();
    const fields: Record<string, unknown> = { '[data-trees]': on, '[data-tree-model]': model, '[data-tree-distance]': distance, '[data-trees-lock]': lock, '[data-tree-distance-label]': distance.closest() };
    const bar = { querySelector: (selector: string) => fields[selector] };
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '#world-bar' ? bar : new EventTarget()) });
    const events = new EventTarget();
    vi.stubGlobal('window', events);
    const stopCamera = vi.fn(),
      onCamera = vi.fn((_listener: (view: { pitch: number; yaw: number }) => void) => stopCamera),
      actions = { scheduleAppearance: vi.fn() };
    const state = { settings, projectRevision: 0, client: { viewer: { onCamera } } };
    mountWorldTreeControls(state as never, actions as never);
    const camera = onCamera.mock.calls[0][0];
    camera({ pitch: 1, yaw: 0 });
    expect(model.value).toBe('realistic');
    // A choice already made is kept; a map without one stands its trees where the machine carries them.
    settings.appearance!.city = { treeDistance: 1400 };
    events.dispatchEvent(new Event('v2-interface'));
    expect(on.checked).toBe(true);
    settings.appearance!.city = { trees3d: false, treeDistance: 1400 };
    state.projectRevision = 0;
    events.dispatchEvent(new Event('v2-interface'));
    expect(on.checked).toBe(false);
    expect(model.closest().hidden).toBe(false);
    showModelledTrees(state as never, actions as never, true);
    expect(on.checked).toBe(true);
    expect(distance.closest().hidden).toBe(false);
    expect(settings.appearance!.city).toMatchObject({ trees3d: true, treeDistance: 1400 });
    expect(quality.getTreeModelPreference()).toBe('realistic');
    model.value = 'stylised';
    model.onchange();
    expect(state.projectRevision).toBe(1); // The second choice changed only this browser.
    showModelledTrees(state as never, actions as never, false);
    expect(on.checked).toBe(false);
    expect(model.value).toBe('stylised');
    settings.appearance!.city!.trees3d = false;
    events.dispatchEvent(new Event('v2-interface'));
    expect(on.checked).toBe(false);
    expect(distance.closest().hidden).toBe(true);
    const { presetComposition } = await import('../src/render/composition');
    settings.appearance!.composition = presetComposition('satellite-2');
    events.dispatchEvent(new Event('v2-interface'));
    expect(model.closest().hidden).toBe(false);
    model.value = 'realistic';
    model.onchange();
    expect(on.checked).toBe(false); // The style alone changes.
    expect(quality.getTreeModelPreference()).toBe('realistic');
    for (const style of ['painted-map', 'parchment', 'engraving'] as const) {
      settings.appearance!.composition = presetComposition(style);
      events.dispatchEvent(new Event('v2-interface'));
      expect(model.closest().hidden).toBe(true);
      expect(on.closest().hidden).toBe(false);
    }
    quality.setDisplayQualityPolicy('light');
    expect(model.disabled).toBe(true);
    expect(on.disabled).toBe(true);
    camera({ pitch: 0, yaw: 0 });
    expect(model.closest().hidden).toBe(true);
    events.dispatchEvent(new Event('pagehide'));
    expect(stopCamera).toHaveBeenCalledOnce();
    quality.setDisplayQualityPolicy('full');
    expect(on.disabled).toBe(true);
  });
});
