/** Fast biome-ground / Painted plan preview; the host owns the surrounding controls. */
import CityWorker from './cityEmbed.worker?worker';
import { cityEmbedHints, cityEmbedSource, cityEmbedView, clampCityEmbedView } from './cityEmbedInput';
import { compactPreviewKey, readCompactPreview, saveCompactPreview } from './cityEmbedCache';
import { payloadOptions } from './cityEmbedOptions';
import { embedLocale, loadEmbedLocale, cityEmbedText, cityEmbedProgress, localizeCityEmbed } from './cityEmbedMessages';
import { unpackMinimalFeatures, type CityPreviewRequest, type CityPreviewResponse, type CityPreviewResult } from './cityPreviewMap';
import type { Rect4, View } from '../render/view';
import { panBy, zoomAt } from '../render/view';

const root = document.documentElement,
  host = document.getElementById('map')!,
  status = document.getElementById('status')!;
const label = document.getElementById('progress-label')!,
  bar = document.querySelector<HTMLProgressElement>('#city-progress')!;
for (const node of Array.from(document.body.children)) if (node !== host && node !== status && node.tagName !== 'SCRIPT') node.remove();
host.style.cursor = 'grab';
host.style.touchAction = 'none';
host.removeAttribute('tabindex');
host.setAttribute('aria-label', 'City preview');
const url = new URL(location.href),
  language = embedLocale(url.searchParams.get('lang') ?? '', ...navigator.languages);
await loadEmbedLocale(language);
root.lang = language;
localizeCityEmbed(document.body, language);
status.hidden = false;
const text = (value: string) => cityEmbedText(value, language);
host.setAttribute('aria-label', text('City preview'));
const progress = (value: string) => {
  label.textContent = text(value);
};
bar.removeAttribute('value');
let worker: Worker | undefined,
  disposed = false,
  drawFrame = 0;
type Renderer = { element: HTMLElement; drawLive(view: View, w: number, h: number, dpr: number): void; presented(): boolean; dispose(): void };
let renderer: Renderer | undefined,
  bounds: Rect4 | undefined,
  mapSize = 0;
let camera: View | undefined,
  navigated = false;
let drag: { id: number; x: number; y: number } | undefined;
const constrain = (view: View, width: number, height: number): View => {
  const fit = cityEmbedView(bounds!, width, height, mapSize);
  return clampCityEmbedView({ ...view, scale: Math.min(fit.scale * 12, view.scale) }, width, height, mapSize);
};
const draw = () => {
  if (!renderer || !bounds || disposed) return;
  const { width, height } = host.getBoundingClientRect();
  if (width && height) {
    camera = navigated && camera ? constrain(camera, width, height) : cityEmbedView(bounds, width, height, mapSize);
    renderer.drawLive(camera, width, height, devicePixelRatio || 1);
    root.dataset.view = JSON.stringify(camera);
    if (renderer.presented() && root.dataset.state !== 'ready') ready();
  }
};
const schedule = () => {
  if (!drawFrame && !disposed)
    drawFrame = requestAnimationFrame(() => {
      drawFrame = 0;
      draw();
    });
};
host.addEventListener(
  'wheel',
  event => {
    if (!camera || !bounds || disposed) return;
    event.preventDefault();
    const rect = host.getBoundingClientRect(),
      delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1);
    const scale = constrain({ ...camera, scale: camera.scale * Math.exp(-Math.max(-600, Math.min(600, delta)) * 0.0015) }, rect.width, rect.height).scale;
    camera = constrain(zoomAt(camera, scale / camera.scale, event.clientX - rect.left, event.clientY - rect.top, rect.width, rect.height), rect.width, rect.height);
    navigated = true;
    schedule();
  },
  { passive: false },
);
host.addEventListener('pointerdown', event => {
  if (!camera || event.button !== 0 || drag) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  host.setPointerCapture(event.pointerId);
  host.style.cursor = 'grabbing';
  event.preventDefault();
});
host.addEventListener('pointermove', event => {
  if (!drag || drag.id !== event.pointerId || !camera) return;
  const rect = host.getBoundingClientRect();
  camera = constrain(panBy(camera, event.clientX - drag.x, event.clientY - drag.y), rect.width, rect.height);
  drag.x = event.clientX;
  drag.y = event.clientY;
  navigated = true;
  schedule();
});
const endDrag = (event: PointerEvent) => {
  if (drag?.id === event.pointerId) {
    drag = undefined;
    host.style.cursor = 'grab';
  }
};
host.addEventListener('pointerup', endDrag);
host.addEventListener('pointercancel', endDrag);
host.addEventListener('lostpointercapture', endDrag);
const resize = new ResizeObserver(schedule);
resize.observe(host);
const install = (next: Renderer, area: Rect4, size: number) => {
  renderer?.dispose();
  renderer = next;
  bounds = area;
  mapSize = size;
  host.append(next.element);
  draw();
};
const ready = () => {
  root.dataset.state = root.dataset.detail = 'ready';
  root.dataset.detailStyle = 'painted-map';
  root.dataset.previewMode = 'compact';
  root.dataset.quality = 'light';
  root.dataset.trees = 'omitted';
  root.dataset.readyMs = String(Math.round(performance.now()));
  status.hidden = true;
};
const fail = (error: unknown) => {
  if (disposed) return;
  worker?.terminate();
  worker = undefined;
  root.dataset.state = 'error';
  bar.hidden = true;
  status.hidden = false;
  progress(error instanceof Error ? error.message : String(error));
  console.error(error);
};

async function start() {
  const source = cityEmbedSource(url),
    hints = cityEmbedHints(source),
    options = payloadOptions(source) ?? {};
  document.title = hints.name || text('City preview');
  const local = url.searchParams.get('profile') === 'local' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const threaded = !local && crossOriginIsolated && typeof SharedArrayBuffer === 'function' && url.searchParams.get('threads') !== 'off';
  const key = await compactPreviewKey(hints, threaded, local, options).catch(() => undefined);
  let preview = key ? await readCompactPreview(key).catch(() => undefined) : undefined;
  if (disposed) return;
  root.dataset.previewCache = preview ? 'geometry' : 'miss';
  if (!preview) {
    preview = await new Promise<CityPreviewResult>((resolve, reject) => {
      const active = new CityWorker({ name: 'magna-city-compact profile=' + (local ? 'local' : 'web') + ' threads=' + (threaded ? 'auto' : 'off') });
      worker = active;
      const finish = (data?: CityPreviewResult, error?: Error) => {
        active.terminate();
        if (worker === active) worker = undefined;
        error ? reject(error) : resolve(data!);
      };
      active.onerror = active.onmessageerror = () => finish(undefined, new Error('The city generator stopped.'));
      active.onmessage = ({ data }: MessageEvent<CityPreviewResponse>) => {
        if (data.type === 'error') finish(undefined, new Error(data.error));
        else if (data.type === 'progress') label.textContent = cityEmbedProgress(data.progress.stage, language);
        else if (data.type === 'city-preview' && data.mode === 'compact') finish(data);
      };
      // The physical plan is unchanged. Stop at its coloured vectors, before countryside,
      // world packing, trees or textured terrain rendering.
      active.postMessage({ hints, local, mode: 'compact', quick: true, options } satisfies CityPreviewRequest);
    });
    if (key)
      void saveCompactPreview(key, preview).then(saved => {
        root.dataset.previewCacheSaved = String(saved);
      });
  }
  if (disposed) return;
  const { compactEmbedMap } = await import('./cityEmbedCompact');
  if (disposed) return;
  const map = preview.map;
  root.dataset.runtime = preview.runtime;
  if (preview.wasm) {
    root.dataset.wasmMode = preview.wasm.mode;
    root.dataset.wasmThreads = String(preview.wasm.threads);
  }
  root.dataset.buildings = String(preview.town.buildings);
  root.dataset.timing = JSON.stringify(preview.timing ?? {});
  progress('Drawing the map…');
  install(compactEmbedMap(map.size, unpackMinimalFeatures(map.geometry), map.recipe, map.plan, map.ground, map.bounds, schedule, hints.seed), map.bounds, map.size);
}
void start().catch(fail);
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  disposed = true;
  worker?.terminate();
  renderer?.dispose();
  resize.disconnect();
  cancelAnimationFrame(drawFrame);
});
