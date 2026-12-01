import { nativeFetch } from '../../../../rust/bridge/nativeAvailability';
import type { ExecutionRuntime } from '../../ui/executionProfile';
import { MAX_TILE_CACHE_RECORD_BYTES } from './tileCacheRecord';
import type { TileCacheStorage } from './tileCacheStorage';

const PATH = '/terrain/material/cache/';
const IO_TIMEOUT_MS = 2000;

/** Use the producer's existing desktop engine and leave rendering health independent of cache failures. */
export async function openNativeTileCache(runtime: ExecutionRuntime): Promise<TileCacheStorage | undefined> {
  const post = (operation: string, body?: Blob, signal?: AbortSignal): Promise<Response> => nativeFetch(runtime, PATH + operation, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body, signal }, IO_TIMEOUT_MS, false);

  const probe = await post('probe');
  if (probe.status !== 204) {
    await probe.body?.cancel();
    return undefined;
  }
  return {
    async read(key, length, signal) {
      const response = await post('read', new Blob([key]), signal);
      if (response.status !== 200 || length > MAX_TILE_CACHE_RECORD_BYTES || Number(response.headers.get('Content-Length')) !== length) {
        await response.body?.cancel();
        return undefined;
      }
      return response.arrayBuffer();
    },
    async put(key, record) {
      const response = await post('write', new Blob([key, record]));
      if (response.status === 204) return;
      await response.body?.cancel();
      throw new Error(`Desktop tile cache write failed (HTTP ${response.status})`);
    },
  };
}
