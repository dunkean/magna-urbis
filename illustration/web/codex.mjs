/** Pictures painted by the Codex program of this computer, through the native engine (rust/crates/local/src/codex.rs): it
 * uses the account Codex is signed in with, no key passes here. */
import { t } from './text.mjs';
/** Only a page served by this computer may ask: the engine refuses the others. */
const local = () => ['localhost', '127.0.0.1', '[::1]', 'tauri.localhost'].includes(location.hostname) || location.protocol === 'tauri:';

/** Whether the engine finds Codex. A page of the web never asks. */
export async function codexReady(engine) {
  if (!local()) return false;
  try { const response = await fetch(`${engine}/codex/status`, { signal: AbortSignal.timeout(8000) }); return response.ok && !!(await response.json()).found; } catch { return false; }
}
/** The painted picture (PNG). `images` are [name, blob] pairs in the order the prompt gives them. Aborting ends Codex. */
export async function paintWithCodex({ engine, prompt, images, signal }) {
  const parts = [];
  for (const block of [new Blob([prompt]), ...images.map(([, blob]) => blob)]) { const size = new DataView(new ArrayBuffer(4)); size.setUint32(0, block.size, true); parts.push(size.buffer, block); }
  let response;
  try { response = await fetch(`${engine}/codex/paint`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: new Blob(parts), signal }); }
  catch (error) { if (signal?.aborted) throw error; throw Error(t('Le service local de Magna Urbis ne répond pas : Codex passe par lui.')); }
  if (!response.ok) {
    const { error } = await response.json().catch(() => ({}));
    throw Error(t('Codex n’a pas pu peindre cette image : {reason}', { reason: error ? t(error) : `HTTP ${response.status}` }));
  }
  return { image: new Blob([await response.arrayBuffer()], { type: 'image/png' }) };
}
