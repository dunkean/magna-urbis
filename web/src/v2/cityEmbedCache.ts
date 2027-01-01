/** The finished plans this browser keeps (urbanResultCache.ts: 300 MiB at most, the least recently opened leave first). */
import { cacheValueBytes, devUrbanBuild, digestValue, readUrbanCache, tryWriteUrbanCache } from '../../../rust/bridge/urbanResultCache';
import type { CityPreviewResult } from './cityPreviewMap';

const build = import.meta.env.VITE_BUILD_COMMIT + ':' + import.meta.env.VITE_BUILD_DATE;
/** Version the generation recipe and the cached preview geometry. */
const EMBED_GENERATION = 47;

/** `source`: the burg of the link (cityEmbedFrame.ts cityEmbedSource), its options included. The threads change no town. */
export async function compactPreviewKey(source: string, local = false): Promise<string | undefined> {
  // The built artifact identifies its renderer, generator and geometry format.
  if (!globalThis.crypto?.subtle) return undefined;
  let engine = local ? 'native' : ((await devUrbanBuild()) ?? 'web');
  if (local) {
    const response = await fetch('http://127.0.0.1:8791/status', { cache: 'no-store', signal: AbortSignal.timeout(1200) });
    const status = await response.json();
    if (!response.ok || typeof status.build !== 'string') return undefined;
    engine = 'native:' + status.build;
  }
  return 'fmg-preview:' + (await digestValue([build, EMBED_GENERATION, engine, source]));
}

export async function readCompactPreview(key: string): Promise<CityPreviewResult | undefined> {
  // Third-party storage can be unavailable or slow. Do not hold up a cold generation.
  let timeout: number | undefined;
  try {
    return await Promise.race([
      readUrbanCache<CityPreviewResult>(key),
      new Promise<undefined>(resolve => {
        timeout = window.setTimeout(resolve, 300);
      }),
    ]);
  } finally {
    window.clearTimeout(timeout);
  }
}

export function saveCompactPreview(key: string, view: CityPreviewResult): Promise<boolean> {
  return tryWriteUrbanCache(key, view, cacheValueBytes(view));
}
