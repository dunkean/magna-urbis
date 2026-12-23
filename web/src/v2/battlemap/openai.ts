/**
 * GPT Image called straight from the page with the user's own key: no service, local or remote, stands in between. The key
 * goes to api.openai.com only; it is kept for this tab, or in this browser when the user asks for it, never in a project.
 */
import { translate } from '../i18n';
import { T } from './messages';

const ENDPOINT = 'https://api.openai.com/v1/images/edits',
  MODELS = 'https://api.openai.com/v1/models';
const KEY = 'magna-urbis-openai-key';
export const IMAGE_MODELS = [
  ['gpt-image-2.6-sunburst', 'GPT Image 2.6 Sunburst'],
  ['gpt-image-2.6-flare', 'GPT Image 2.6 Flare'],
  ['gpt-image-2.5-sunburst', 'GPT Image 2.5 Sunburst'],
] as const;
export const IMAGE_SIDES = [1536, 2304, 3072] as const;
/** The API's limits for custom sizes: multiples of 16, 3840 px a side, a ratio of 3:1, so many pixels in all. */
const STEP = 16,
  MAX_SIDE = 3840,
  MAX_RATIO = 3,
  PIXELS = [655360, 8294400] as const;

export function savedKey(): { key: string; remembered: boolean } {
  try {
    const remembered = localStorage.getItem(KEY);
    return { key: remembered ?? sessionStorage.getItem(KEY) ?? '', remembered: remembered !== null };
  } catch {
    return { key: '', remembered: false };
  }
}
export function saveKey(key: string, remember: boolean): void {
  try {
    localStorage.removeItem(KEY);
    sessionStorage.removeItem(KEY);
    if (key) (remember ? localStorage : sessionStorage).setItem(KEY, key);
  } catch {
    /* Without storage the key serves this window only. */
  }
}

/** The picture size asked for a source of `width` × `height`, its longest side near `side`. */
export function imageSize(width: number, height: number, side: number): { width: number; height: number } {
  if (Math.max(width, height) / Math.min(width, height) > MAX_RATIO) throw new Error(translate(T.tooNarrow));
  const longest = Math.min(side, MAX_SIDE) / Math.max(width, height),
    area = width * height,
    scale = Math.min(Math.sqrt(PIXELS[1] / area), Math.max(Math.sqrt(PIXELS[0] / area) * 1.03, longest)),
    fit = (v: number): number => Math.max(STEP, Math.floor((v * scale) / STEP + 1e-6) * STEP);
  return { width: fit(width), height: fit(height) };
}

export interface PaintRequest {
  key: string;
  model: string;
  quality: string;
  prompt: string;
  source: Blob;
  size: { width: number; height: number };
  signal?: AbortSignal;
}
const REFUSALS: Record<number, string> = { 401: T.keyRefused, 403: T.modelRefused, 429: T.quotaReached };

/** Some refusals of the image endpoint carry no CORS header: the browser hides them as a network failure. The list of models, free to ask, does say whether the key is good. */
async function silentReason(key: string, send: typeof fetch): Promise<string> {
  const check = await send(MODELS, { headers: { Authorization: `Bearer ${key}` } }).catch(() => undefined);
  return !check ? T.unreachable : check.status === 401 ? T.keyRefused : T.unread;
}

/** The painted picture (PNG). Throws the reason in the page's language. */
export async function paintWithOpenAi({ key, model, quality, prompt, source, size, signal }: PaintRequest, send: typeof fetch = fetch): Promise<Blob> {
  const form = new FormData();
  for (const [name, value] of Object.entries({ model, prompt, quality, size: `${size.width}x${size.height}`, n: '1' })) form.append(name, value);
  form.append('image[]', source, 'source.png');
  let response: Response;
  try {
    response = await send(ENDPOINT, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal });
  } catch {
    if (signal?.aborted) throw new Error(translate(T.paintCancelled));
    throw new Error(translate(await silentReason(key, send)));
  }
  const body = (await response.json().catch(() => ({}))) as { data?: { b64_json?: string }[]; error?: { message?: string } };
  if (!response.ok) {
    // OpenAI's own words say what a refusal is about; those of a refused key repeat a part of the key.
    const reason = response.status === 401 ? '' : (body.error?.message ?? '').slice(0, 300);
    throw new Error([translate(REFUSALS[response.status] ?? T.paintRefused), reason, `(HTTP ${response.status})`].filter(Boolean).join(' '));
  }
  const picture = body.data?.[0]?.b64_json;
  if (!picture) throw new Error(translate(T.noPicture));
  return new Blob([Uint8Array.from(atob(picture), c => c.charCodeAt(0))], { type: 'image/png' });
}
