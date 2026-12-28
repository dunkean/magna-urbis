import type { UrbanSourceHandle } from './urbanSource';

export const URBAN_BUILDING_PAGE_BYTES = 24 * 1024 * 1024;
export interface UrbanBuildingPagesInput {
  source: UrbanSourceHandle;
  keys?: string[];
  seed: string;
  architectureCulture?: string;
}
const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Bound the response before decoding, including a small allowance for the JSON
 * envelope. A bad server cannot turn a small requested page into a full scene. */
export async function boundedSiteJson(response: Response, maxBytes: number): Promise<Record<string, unknown>> {
  const cap = maxBytes + 64 * 1024,
    reader = response.body?.getReader();
  if (!reader) throw new Error('Empty retained building-site response.');
  const decoder = new TextDecoder();
  let text = '',
    bytes = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      bytes += next.value.byteLength;
      if (bytes > cap) {
        await reader.cancel();
        throw new Error('Retained building-site response exceeds its byte budget.');
      }
      text += decoder.decode(next.value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }
  const decoded: unknown = JSON.parse(text);
  if (!record(decoded)) throw new Error('Invalid retained building-site response.');
  if (decoded.ok === false || decoded.error) throw new Error(String(decoded.error ?? 'Retained building-site read failed.'));
  const result = decoded.data ?? decoded;
  if (!record(result) || result.ok === false || result.error) throw new Error(String(record(result) ? (result.error ?? 'Retained building-site read failed.') : 'Invalid retained building-site response.'));
  return result;
}
