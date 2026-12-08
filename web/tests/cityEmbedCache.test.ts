import { afterEach, expect, it, vi } from 'vitest';
import { readUrbanCache, tryWriteUrbanCache } from '../../rust/bridge/urbanResultCache';
import { readCompactPreview, saveCompactPreview } from '../src/v2/cityEmbedCache';
import type { CityPreviewResult } from '../src/v2/cityPreviewMap';

vi.mock('../../rust/bridge/urbanResultCache', async importOriginal => ({ ...(await importOriginal<typeof import('../../rust/bridge/urbanResultCache')>()), readUrbanCache: vi.fn(), tryWriteUrbanCache: vi.fn().mockResolvedValue(true) }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('waits for cached plans whose storage read takes longer than one animation frame', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  const cached = { type: 'city-preview' } as CityPreviewResult;
  vi.mocked(readUrbanCache).mockImplementation(() => new Promise(resolve => setTimeout(() => resolve(cached), 200)));
  const result = readCompactPreview('city');
  await vi.advanceTimersByTimeAsync(200);
  await expect(result).resolves.toBe(cached);
});

it('does not block a cold generation indefinitely when storage stalls', async () => {
  vi.useFakeTimers();
  vi.stubGlobal('window', globalThis);
  vi.mocked(readUrbanCache).mockImplementation(() => new Promise(() => {}));
  const result = readCompactPreview('city');
  await vi.advanceTimersByTimeAsync(1500);
  await expect(result).resolves.toBeUndefined();
});

it('stores plans larger than 2 MiB within the shared cache budget and accounts for relief bytes', async () => {
  const coords = new Float64Array(300_000),
    shade = new Uint8Array(512 * 512);
  const view = { type: 'city-preview', map: { geometry: { coords, rings: new Uint32Array(2), layers: [] }, ground: { relief: { n: 512, shade } } } } as unknown as CityPreviewResult;
  await expect(saveCompactPreview('large-city', view)).resolves.toBe(true);
  expect(tryWriteUrbanCache).toHaveBeenCalledWith('large-city', view, expect.any(Number));
  expect(vi.mocked(tryWriteUrbanCache).mock.calls[0][2]).toBeGreaterThan(coords.byteLength + shade.byteLength);
});
