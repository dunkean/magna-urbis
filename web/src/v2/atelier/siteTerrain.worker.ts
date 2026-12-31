import { loadSingleWasm } from '../../../../rust/bridge/wasmRuntime';
import { generateSite, type SiteInput } from './siteTerrain';

// One synchronous Rust settlement at a time per worker. No Rayon pool.
self.onmessage = async ({ data }: MessageEvent<SiteInput>) => {
  try {
    const { requests } = generateSite(await loadSingleWasm(), data);
    self.postMessage({ requests });
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : String(e) });
  }
};
