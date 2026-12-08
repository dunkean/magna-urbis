/** A standard, passive iframe preview. Generation and painting stay in Magna Urbis; the host owns navigation. */
import CityWorker from './cityEmbed.worker?worker';
import { cityEmbedHints, cityEmbedSource, cityEmbedView } from './cityEmbedInput';
import { compactPreviewKey, readCityView, readCityWorld, saveCityView, saveCityWorld, type SavedCityView } from './cityEmbedCache';
import { payloadOptions } from './cityEmbedOptions';
import { embedLocale, loadEmbedLocale, cityEmbedText } from './cityEmbedMessages';
import { cityEmbedStartsWithBlocks, type CityPreviewRequest, type CityPreviewResponse } from './cityPreviewMap';
import type { Rect4, View } from '../render/view';

const root = document.documentElement, host = document.getElementById('map')!, status = document.getElementById('status')!;
const label = document.getElementById('progress-label')!, bar = document.querySelector<HTMLProgressElement>('#city-progress')!;
for (const node of Array.from(document.body.children)) if (node !== host && node !== status && node.tagName !== 'SCRIPT') node.remove();
host.style.cursor = 'default';
host.removeAttribute('tabindex');
host.setAttribute('aria-label', 'City preview');
const url = new URL(location.href), language = embedLocale(url.searchParams.get('lang') ?? '', ...navigator.languages);
await loadEmbedLocale(language);
root.lang = language;
const text = (value: string) => cityEmbedText(value, language);
const progress = (value: string) => { label.textContent = text(value); };
bar.removeAttribute('value');
let worker: Worker | undefined, disposed = false, drawFrame = 0;
type Renderer = { element: HTMLElement; drawLive(view: View, w: number, h: number, dpr: number): void; dispose(): void };
let renderer: Renderer | undefined, bounds: Rect4 | undefined;
const draw = () => {
  if (!renderer || !bounds || disposed) return;
  const { width, height } = host.getBoundingClientRect();
  if (width && height) renderer.drawLive(cityEmbedView(bounds, width, height), width, height, devicePixelRatio || 1);
};
const schedule = () => {
  if (!drawFrame && !disposed) drawFrame = requestAnimationFrame(() => { drawFrame = 0; draw(); });
};
const resize = new ResizeObserver(schedule);
resize.observe(host);
const install = (next: Renderer, area: Rect4) => {
  renderer?.dispose(); renderer = next; bounds = area;
  host.append(next.element); draw();
};
const ready = (trees: string) => {
  root.dataset.state = root.dataset.detail = 'ready';
  root.dataset.detailStyle = 'painted-map'; root.dataset.trees = trees;
  root.dataset.readyMs = String(Math.round(performance.now()));
  status.hidden = true;
};
const fail = (error: unknown) => {
  if (disposed) return;
  worker?.terminate(); worker = undefined;
  root.dataset.state = 'error'; bar.hidden = true;
  status.hidden = false; progress(error instanceof Error ? error.message : String(error));
  console.error(error);
};

async function start() {
  const source = cityEmbedSource(url), hints = cityEmbedHints(source), options = payloadOptions(source) ?? {};
  document.title = hints.name || text('City preview');
  const local = url.searchParams.get('profile') === 'local' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const threaded = !local && crossOriginIsolated && typeof SharedArrayBuffer === 'function' && url.searchParams.get('threads') !== 'off';
  const key = await compactPreviewKey(hints, threaded, local, options).catch(() => undefined);
  const saved = key ? await readCityView(key).catch(() => undefined) : undefined;
  if (disposed) return;
  if (saved?.style === 'painted-map') {
    const { savedCityRenderer } = await import('./cityEmbedSaved');
    try {
      const picture = await savedCityRenderer(saved);
      if (disposed) { picture.dispose(); return; }
      install(picture, saved.bounds); root.dataset.previewCache = 'render';
      root.dataset.runtime = local ? 'native' : 'wasm';
      root.dataset.wasmMode = threaded ? 'threads' : 'single';
      ready('ready'); return;
    } catch { /* A missing/corrupt picture is regenerated from the retained city. */ }
  }
  root.dataset.previewCache = 'miss';
  const run = (mode: CityPreviewRequest['mode'], base?: CityPreviewRequest['base']): Promise<CityPreviewResponse> => new Promise((resolve, reject) => {
    const active = new CityWorker({ name: `magna-city-${mode} profile=${local ? 'local' : 'web'} threads=${threaded ? 'auto' : 'off'}` });
    worker = active;
    const finish = (data?: CityPreviewResponse, error?: Error) => {
      active.terminate(); if (worker === active) worker = undefined;
      error ? reject(error) : resolve(data!);
    };
    active.onerror = active.onmessageerror = () => finish(undefined, new Error('The city generator stopped.'));
    active.onmessage = ({ data }: MessageEvent<CityPreviewResponse>) => {
      if (data.type === 'error') finish(undefined, new Error(data.error));
      else if (data.type === 'progress') progress(data.progress.label);
      else if (data.type === 'layout-ready' || (data.type === 'city-preview' && data.mode === 'detailed')) finish(data);
      else if (data.type === 'city-preview') {
        root.dataset.runtime = data.runtime;
        if (data.wasm) { root.dataset.wasmMode = data.wasm.mode; root.dataset.wasmThreads = String(data.wasm.threads); }
      }
    };
    active.postMessage({ hints, local, mode, base, layoutKey: key, options } satisfies CityPreviewRequest);
  });
  let detail = key ? await readCityWorld(key).catch(() => undefined) : undefined;
  if (disposed) return;
  if (!detail) {
    // Keep the same blocks-then-buildings order as the console import and studio opening.
    const layout = await run('compact');
    if (disposed) return;
    const base = layout.type === 'layout-ready' && layout.world ? { world: layout.world, compact: true } : undefined;
    const result = await run('detailed', base);
    if (result.type !== 'city-preview' || result.mode !== 'detailed') throw new Error('Missing detailed city.');
    detail = result;
    if (key) await saveCityWorld(key, detail).catch(() => {});
  } else root.dataset.previewCache = 'world';
  if (disposed) return;
  const { detailedCityMap } = await import('./cityEmbedDetail');
  const map = detailedCityMap(detail.world, detail.settings, schedule);
  if (disposed) { map.renderer.dispose(); return; }
  progress('Drawing the map…');
  install(map.renderer, detail.bounds);
  await map.show('painted-map'); draw(); await map.renderer.settled();
  if (disposed) return;
  root.dataset.runtime = detail.runtime;
  if (detail.wasm) { root.dataset.wasmMode = detail.wasm.mode; root.dataset.wasmThreads = String(detail.wasm.threads); }
  root.dataset.buildings = String(detail.town.buildings);
  ready(map.renderer.displayReport().ground === 'webgl2' ? 'ready' : 'unavailable');
  const canvas = map.renderer.snapshot();
  if (key && canvas && map.renderer.displayReport().ground === 'webgl2') {
    const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (image && !disposed) {
      const { width, height } = host.getBoundingClientRect();
      const picture: SavedCityView = { image, tier: cityEmbedStartsWithBlocks(hints.population) ? 'detailed' : 'compact', style: 'painted-map', bounds: detail.bounds, size: map.world.mapSize, view: cityEmbedView(detail.bounds, width, height), width, height };
      root.dataset.saved = await saveCityView(key, picture).catch(() => false) ? 'yes' : 'no';
    }
  }
}
void start().catch(fail);
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  disposed = true; worker?.terminate(); renderer?.dispose(); resize.disconnect(); cancelAnimationFrame(drawFrame);
});
