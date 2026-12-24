/** GPT Image called straight from the page with the user's own key: no service stands in between. The key goes to
 * api.openai.com only; it is kept for this tab, or in this browser when the user asks for it, never beside an illustration. */
import { msg, t } from './text.mjs';
const EDITS = 'https://api.openai.com/v1/images/edits', MODELS = 'https://api.openai.com/v1/models';
export const DEFAULT_MODEL = 'gpt-image-2.6-sunburst';
export const IMAGE_MODELS = [DEFAULT_MODEL, 'gpt-image-2.6-flare', 'gpt-image-2.5-sunburst', 'gpt-image-2.5-flare'];
const KEY = 'magna-urbis-openai-key';

export function savedKey() {
  try {
    const remembered = localStorage.getItem(KEY);
    return { key: remembered ?? sessionStorage.getItem(KEY) ?? '', remembered: remembered !== null };
  } catch { return { key: '', remembered: false }; }
}
export function saveKey(key, remember) {
  try {
    localStorage.removeItem(KEY); sessionStorage.removeItem(KEY);
    if (key) (remember ? localStorage : sessionStorage).setItem(KEY, key);
  } catch { /* Without storage the key serves this window only. */ }
}

/** Custom sizes: multiples of 16, at most 3840 px a side, a ratio of 3:1, 655,360 to 8,294,400 pixels (illustration/resolution.py). */
export function openAiDimensions(width, height, pixels) {
  const scale = Math.min(Math.sqrt(Math.max(786432, pixels) / (width * height)), 3840 / Math.max(width, height));
  const fit = side => Math.max(16, Math.floor(side * scale / 16) * 16), w = fit(width), h = fit(height);
  if (Math.max(w, h) / Math.min(w, h) > 3 || w * h < 655360) throw Error(t('Format OpenAI incompatible : conservez un rapport inférieur ou égal à 3:1.'));
  return { width: w, height: h };
}

const REFUSALS = { 400: msg('OpenAI a refusé la demande.'), 401: msg('OpenAI a refusé cette clé API.'), 403: msg('Cette clé n’a pas accès à ce modèle d’image.'), 429: msg('Quota ou limite de débit OpenAI atteint.') };
/** Some refusals of the image endpoint carry no CORS header: the browser hides them as a network failure. The list of
 * models, free to ask, does say whether the key is good. */
async function silentReason(key, send) {
  const check = await send(MODELS, { headers: { Authorization: `Bearer ${key}` } }).catch(() => undefined);
  if (!check) return t('OpenAI est injoignable : vérifiez la connexion.');
  return check.status === 401 ? t(REFUSALS[401]) : t('OpenAI accepte cette clé mais n’a pas donné de réponse lisible. Vérifiez le crédit du compte et son accès à GPT Image.');
}

/** The painted picture (PNG). `images` are [name, blob] pairs, the source first; `mask` leaves its transparent part to paint. */
export async function paintWithOpenAi({ key, model, prompt, size, quality, images, mask, signal }, send = (...args) => fetch(...args)) {
  if (!key) throw Error(t('Renseignez votre clé API OpenAI.'));
  const form = new FormData();
  for (const [name, value] of Object.entries({ model: model || DEFAULT_MODEL, prompt, size: `${size.width}x${size.height}`, quality: quality || 'high', n: '1' })) form.append(name, value);
  for (const [name, blob] of images) form.append('image[]', blob, `${name}.png`);
  if (mask) form.append('mask', mask, 'mask.png');
  let response;
  try { response = await send(EDITS, { method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form, signal }); }
  catch (error) { if (signal?.aborted) throw error; throw Error(await silentReason(key, send)); }
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    // OpenAI's own words say what a refusal is about; those of a refused key repeat a part of the key.
    const reason = response.status === 401 ? '' : String(body.error?.message ?? '').slice(0, 300);
    throw Error([t(REFUSALS[response.status] ?? msg('Erreur d’OpenAI.')), reason, `(HTTP ${response.status})`].filter(Boolean).join(' '));
  }
  const picture = body.data?.find(entry => entry.b64_json)?.b64_json;
  if (!picture) throw Error(t('OpenAI n’a renvoyé aucune image.'));
  return { image: new Blob([Uint8Array.from(atob(picture), c => c.charCodeAt(0))], { type: 'image/png' }), usage: body.usage };
}
