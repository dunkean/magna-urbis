import { afterEach, describe, expect, it, vi } from 'vitest';
import { gpuSetupDeadline, loadTerrainRuntime, type TerrainWorkProgress } from '../../rust/bridge/terrainProgress';
import { translateRuntimeMessage } from '../src/v2/runtimeMessages';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
describe('observable terrain startup and bounded driver setup', () => {
  it('hands the compiler the response as it came, so that the browser can keep the compiled engine', async () => {
    const events: (TerrainWorkProgress | undefined)[] = [];
    const served = new Response(new Uint8Array([1, 2, 3, 4]), { headers: { 'content-type': 'application/wasm' } });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => served),
    );
    await loadTerrainRuntime(
      'https://local.test/engine.wasm',
      async response => {
        expect(response).toBe(served);
        expect(response.bodyUsed).toBe(false);
        expect(events.map(work => work?.stage)).toEqual(['runtime-download']);
      },
      (_message, work) => events.push(work),
    );
    expect(events.map(work => work?.stage)).toEqual(['runtime-download', 'runtime-ready']);
  });
  it('reports a failed download before attempting to compile HTML/error bytes', async () => {
    const initialize = vi.fn();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('missing', { status: 404 })),
    );
    await expect(loadTerrainRuntime('/missing.wasm', initialize)).rejects.toThrow('HTTP 404');
    expect(initialize).not.toHaveBeenCalled();
  });
  it('bounds only unresolved GPU setup and cancels its watchdog after success', async () => {
    vi.useFakeTimers();
    const pending = gpuSetupDeadline(new Promise(() => {}), 40);
    const refused = expect(pending).rejects.toThrow('WebGPU');
    await vi.advanceTimersByTimeAsync(40);
    await refused;
    await expect(gpuSetupDeadline(Promise.resolve('ready'), 40)).resolves.toBe('ready');
    expect(vi.getTimerCount()).toBe(0);
  });
  it('translates measured and indeterminate phase messages in both UI languages', () => {
    const pairs = [
      ['Moteur Rust/WASM · 13.0 / 13.0 Mio reçus', 'Rust/WASM engine · 13.0 / 13.0 MiB received'],
      ['Moteur Rust/WASM · 13.0 Mio reçus', 'Rust/WASM engine · 13.0 MiB received'],
      ['GPU · shaders d’érosion prêts 12/37', 'GPU · erosion shaders ready 12/37'],
      ['CPU · échantillonnage du relief 512 × 512…', 'CPU · sampling the terrain 512 × 512…'],
      ['GPU · encodage de 60 cycles de relief et 3 passes d’érosion…', 'GPU · encoding 60 terrain cycles and 3 erosion passes…'],
      ['CPU · génération du relief et érosion…', 'CPU · generating terrain and erosion…'],
    ] as const;
    for (const [fr, en] of pairs) {
      expect(translateRuntimeMessage(fr, 'en')).toBe(en);
      expect(translateRuntimeMessage(en, 'fr')).toBe(fr);
    }
  });
});
