import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { GraphicsProgress } from '../src/v2/desktopGraphics';
import { warmDefaultTerrainPrograms } from '../src/v2/display/warmDefaultTerrainPrograms';

const mocks = vi.hoisted(() => ({ renderer: 'ANGLE (NVIDIA, RTX 4090, Direct3D11)', quality: 'full', requested: 'webgl', gpuPipeline: vi.fn(), link: vi.fn(), failed: vi.fn(), compiler: vi.fn(), context: vi.fn() }));

vi.mock('../src/v2/machineTier', () => ({ machineWebglRenderer: () => mocks.renderer }));
vi.mock('../src/render/displayQuality', () => ({ getDisplayQuality: () => mocks.quality }));
vi.mock('../src/ui/rendererOverride', () => ({ rendererOverride: () => mocks.requested, bakedGroundRequested: false }));
vi.mock('../../rust/bridge/webGpuAdapter', () => ({ requestWebGpuAdapter: async () => ({ info: { vendor: 'nvidia', architecture: 'lovelace', device: '0x2684' } }) }));
vi.mock('../src/ui/terrain/gpu/device', () => ({
  sharedGpu: async () => ({
    device: { adapterInfo: { vendor: 'nvidia', architecture: 'lovelace', device: '0x2684' } },
    terrainKey: (variant: { mode: number }, pass: string, blend: string) => `${pass}.${variant.mode}.${blend}`,
    pipeline: mocks.gpuPipeline,
    settled: async () => true,
  }),
}));
vi.mock('../src/v2/i18n', () => ({ registerMessages: vi.fn(), setText: vi.fn() }));
vi.mock('../src/v2/settings', () => ({ defaultSettings: () => ({ options: { seed: 'test' } }) }));
vi.mock('../src/v2/nativeProducts', () => ({ worldCapabilities: () => ({}) }));
vi.mock('../src/v2/terrainProjection', () => ({ projectEngineTerrain: () => ({}) }));
vi.mock('../src/v2/display/mapState', () => ({ MapState: class {} }));
vi.mock('../src/v2/display/groundProducts', () => ({
  GroundProducts: class {
    constructor(private map: { resolved: { id: number } }) {}
    mode = () => 'gpu';
    terrainLook = () => ({ mode: this.map.resolved.id });
  },
}));
vi.mock('../src/render/composition', () => ({ PRESET_IDS: ['atlas', 'satellite'], isHiddenPreset: () => false, presetComposition: (id: string) => id }));
vi.mock('../src/render/style/resolve', () => ({ resolveStyle: ({ composition }: { composition: string }) => ({ id: composition === 'atlas' ? 1 : 2, path: 'composite' }) }));
vi.mock('../src/ui/terrain/variant', () => ({ lookVariant: (look: unknown) => look, variantKey: ({ mode }: { mode: number }) => String(mode), hasAuxPass: () => false, mapPasses: () => ['map'] }));
vi.mock('../src/ui/terrain/redraw', () => ({ needsPaintedWater: () => false }));
vi.mock('../src/ui/terrain/gl/programs', () => ({
  bakedGroundLook: () => false,
  GlPrograms: class {
    constructor() {
      mocks.compiler();
    }
    map = mocks.link;
    failed = mocks.failed;
    dispose = vi.fn();
  },
}));

const gl = {
  getExtension: (name: string) => {
    if (name === 'WEBGL_debug_renderer_info') return { UNMASKED_RENDERER_WEBGL: 1 };
    if (name === 'KHR_parallel_shader_compile') return {};
    return null;
  },
  getParameter: () => mocks.renderer,
  isContextLost: () => false,
};
const environment = { app: '0.3.11', webview: '158.0', drivers: 'stable' };
const store = new Map<string, string>();

beforeEach(() => {
  vi.clearAllMocks();
  mocks.quality = 'full';
  mocks.requested = 'webgl';
  mocks.context.mockReturnValue(gl);
  mocks.link.mockReturnValue({});
  mocks.failed.mockReturnValue(false);
  store.clear();
  vi.stubGlobal('requestAnimationFrame', (callback: () => void) => setTimeout(callback, 0));
  vi.stubGlobal('requestIdleCallback', (callback: (deadline: Partial<IdleDeadline>) => void) => setTimeout(() => callback({ timeRemaining: () => 10 }), 0));
  vi.stubGlobal('window', Object.assign(new EventTarget(), { __TAURI_INTERNALS__: { invoke: async () => environment } }));
  vi.stubGlobal('document', { getElementById: () => ({ before: vi.fn() }), createElement: () => Object.assign(new EventTarget(), { setAttribute: vi.fn(), append: vi.fn(), remove: vi.fn(), getContext: mocks.context }) });
  vi.stubGlobal('localStorage', { getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value) });
});

afterEach(() => vi.unstubAllGlobals());

it('skips speculative WebGL compilation when the actual context lacks parallel completion', async () => {
  mocks.context.mockReturnValue({ ...gl, getExtension: () => null });
  const cache: GraphicsProgress = { finished: false, variants: new Set(), record: vi.fn(), complete: vi.fn() };
  await warmDefaultTerrainPrograms({ quality: 'full', renderer: mocks.renderer, webgpu: false, forceWebGpu: false, signal: new AbortController().signal, busy: () => false, glProgress: () => cache, gpuProgress: () => cache, progress: vi.fn() });
  expect(mocks.compiler).not.toHaveBeenCalled();
  expect(mocks.link).not.toHaveBeenCalled();
  expect(cache.complete).not.toHaveBeenCalled();
});

it('rechecks foreground work between program submissions', async () => {
  const { prepareDesktopGraphics } = await import('../src/v2/desktopGraphics');
  let foregroundChecks = 0;
  const result = prepareDesktopGraphics(() => {
    if (mocks.link.mock.calls.length !== 1) return false;
    return ++foregroundChecks <= 2;
  });
  await result;
  expect(mocks.link.mock.calls.map(([variant]) => variant.mode)).toEqual([1, 2]);
  expect(foregroundChecks).toBe(3);
});

it('resumes the missing program, skips a completed sweep without a new context, and keeps light quality separate', async () => {
  const { prepareDesktopGraphics } = await import('../src/v2/desktopGraphics');
  mocks.link.mockReturnValueOnce({}).mockReturnValueOnce(undefined);
  mocks.failed.mockReturnValueOnce(true);
  await expect(prepareDesktopGraphics(() => false)).rejects.toThrow('WebGL program 2 did not link');
  const key = 'magna-desktop-graphics:webgl:full';
  expect(JSON.parse(store.get(key)!)).toMatchObject({ finished: false, variants: ['1'] });
  mocks.link.mockClear();
  await prepareDesktopGraphics(() => false);
  expect(mocks.link.mock.calls.map(([variant]) => variant.mode)).toEqual([2]);
  expect(JSON.parse(store.get(key)!)).toMatchObject({ finished: true, variants: ['1', '2'] });
  mocks.context.mockClear();
  await prepareDesktopGraphics(() => false);
  expect(mocks.context).not.toHaveBeenCalled();
  mocks.quality = 'light';
  mocks.link.mockClear();
  await prepareDesktopGraphics(() => false);
  expect(mocks.link.mock.calls.map(([variant]) => variant.mode)).toEqual([1, 2]);
  expect(store.has('magna-desktop-graphics:webgl:light')).toBe(true);
});

it('keeps Dawn pipeline completions separate from WebGL programs', async () => {
  const { prepareDesktopGraphics } = await import('../src/v2/desktopGraphics');
  await prepareDesktopGraphics(() => false);
  mocks.requested = 'webgpu';
  await prepareDesktopGraphics(() => false);
  expect(mocks.gpuPipeline.mock.calls.map(([key]) => key)).toEqual(['map.1.none', 'map.2.none']);
  expect(JSON.parse(store.get('magna-desktop-graphics:webgpu:full')!)).toMatchObject({ finished: true, variants: ['map.1.none', 'map.2.none'] });
  await prepareDesktopGraphics(() => false);
  expect(mocks.gpuPipeline).toHaveBeenCalledTimes(2);
});
