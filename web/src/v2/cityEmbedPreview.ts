/** Fast biome-ground / Painted plan preview; the host owns the surrounding controls. The town appears as it is made: its land,
 * its streets, blocks and walls, then its buildings. A new `#burg=` in the same frame shows the next town with the engine
 * already loaded; a frame opened without a burg loads that engine in advance. */
import CityWorker from './cityEmbed.worker?worker';
import { cityEmbedName, cityEmbedSource, cityEmbedView, clampCityEmbedView } from './cityEmbedFrame';
import { compactPreviewKey, readCompactPreview, saveCompactPreview } from './cityEmbedCache';
import { embedLocale, loadEmbedLocale, cityEmbedText, cityEmbedProgress, localizeCityEmbed } from './cityEmbedMessages';
import type { CityPreviewRequest, CityPreviewResponse, CityPreviewResult, CityPreviewWarmUp } from './cityPreviewMap';
import type { CompactEmbedMap } from './cityEmbedCompact';
import type { Rect4, View } from '../render/view';
import { panBy, zoomAt } from '../render/view';
import { threadsWasmLoad } from '../../../rust/bridge/wasmThreads';
import wasmUrl from '../../../rust/pkg/wasm/magna_urbis_wasm_bg.wasm?url&inline';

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
  /** Parsed and compiled while the engine works. */
  painter = import('./cityEmbedCompact'),
  language = embedLocale(url.searchParams.get('lang') ?? '', ...navigator.languages);
const local = url.searchParams.get('profile') === 'local' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
const threaded = !local && crossOriginIsolated && typeof SharedArrayBuffer === 'function' && url.searchParams.get('threads') !== 'off';
let worker: Worker | undefined;
const engine = () => {
  if (worker) return worker;
  worker = new CityWorker({ name: 'magna-city-compact profile=' + (local ? 'local' : 'web') + ' threads=' + (threaded ? 'auto' : 'off') });
  if (!local) worker.postMessage({ warm: true } satisfies CityPreviewWarmUp);
  return worker;
};
/** The engine's module comes together with the worker's script, which asks for it only once parsed and then reads this download. */
async function fetchEngine() {
  const { body } = await fetch(threaded && threadsWasmLoad ? await threadsWasmLoad() : wasmUrl);
  await body?.pipeTo(new WritableStream());
}
if (!local) void fetchEngine().catch(() => undefined);
engine();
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
/** The worker computes a town: a new one cannot wait for it. */
let working = false,
  disposed = false,
  drawFrame = 0,
  /** The burg on screen; a later one makes the pending answers of the others void. */
  request = 0;
let renderer: CompactEmbedMap | undefined,
  /** The town itself is drawn, not only its land. */
  town = false,
  /** What the canvas holds is another burg: hidden until this one is drawn. */
  stale = true,
  complete = false,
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
    if (!renderer.presented()) return;
    if (stale) renderer.element.hidden = stale = false;
    if (town) ready();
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
const ready = () => {
  if (root.dataset.state !== 'ready') {
    root.dataset.state = 'ready';
    root.dataset.detailStyle = 'painted-map';
    root.dataset.previewMode = 'compact';
    root.dataset.quality = 'light';
    root.dataset.trees = 'omitted';
    root.dataset.readyMs = String(Math.round(performance.now() - startedAt));
    status.hidden = true;
  }
  if (complete && root.dataset.detail !== 'ready') {
    root.dataset.detail = 'ready';
    root.dataset.completeMs = String(Math.round(performance.now() - startedAt));
  }
};
const fail = (error: unknown) => {
  if (disposed) return;
  stopWorker();
  root.dataset.state = 'error';
  bar.hidden = true;
  status.hidden = false;
  progress(error instanceof Error ? error.message : String(error));
  console.error(error);
};

/** The next frame of this host gets the WASM threads (public/embed-isolation.js). Other browsers keep the single thread. */
async function isolateNextFrame() {
  const agent = (navigator as { userAgentData?: { mobile: boolean; brands: { brand: string; version: string }[] } }).userAgentData;
  if (crossOriginIsolated || local || url.searchParams.get('threads') === 'off' || !agent || agent.mobile) return;
  if (!agent.brands.some(({ brand, version }) => brand === 'Chromium' && Number(version) >= 137)) return;
  // A sandbox or blocked third-party storage refuses it.
  await navigator.serviceWorker.register(new URL('./embed-isolation.js', location.href), { scope: new URL('./embed.html', location.href).pathname }).catch(() => undefined);
}
void isolateNextFrame().catch(() => undefined);
/** Another burg often follows; after that the engine gives its memory back. */
const KEEP_ENGINE_MS = 120_000;
let idle: ReturnType<typeof setTimeout> | undefined;
function stopWorker() {
  clearTimeout(idle);
  worker?.terminate();
  worker = undefined;
  working = false;
}

let made: Promise<CompactEmbedMap> | undefined;
/** Asked as soon as the engine starts: its shaders are ready before the first drawing. */
const canvas = () =>
  (made ??= painter.then(async ({ compactEmbedMap }) => {
    const map = await compactEmbedMap(schedule);
    map.element.hidden = true;
    host.append(map.element);
    return map;
  }));

async function show(preview: CityPreviewResult, current: number) {
  renderer = await canvas();
  if (disposed) return renderer.dispose();
  if (current !== request) return;
  root.dataset.runtime = preview.runtime;
  if (preview.wasm) {
    root.dataset.wasmMode = preview.wasm.mode;
    root.dataset.wasmThreads = String(preview.wasm.threads);
  }
  root.dataset.buildings = String(preview.town.buildings);
  root.dataset.timing = JSON.stringify(preview.timing ?? {});
  root.dataset.landMs ??= String(Math.round(performance.now() - startedAt));
  town = preview.step !== 'land';
  complete = preview.step === 'complete';
  bounds = preview.map.bounds;
  mapSize = preview.map.size;
  renderer.show(preview.map);
  // Under the land alone the progress stays, at the foot of the map.
  status.classList.toggle('working', !town);
  draw();
}

let startedAt = 0;
async function start() {
  const current = ++request;
  if (working) stopWorker();
  // The first town counts from the navigation, the next ones from their own link.
  startedAt = current === 1 ? 0 : performance.now();
  const link = new URL(location.href);
  if (!link.hash && !['name', 'seed', 'population', 'size'].some(key => link.searchParams.has(key))) {
    // Nothing to show yet: the host opens the frame in advance, then sets its `#burg=`.
    status.hidden = true;
    engine();
    return;
  }
  const source = cityEmbedSource(link);
  document.title = cityEmbedName(source) || text('City preview');
  for (const name of ['landMs', 'readyMs', 'completeMs', 'detail', 'previewCacheSaved']) delete root.dataset[name];
  root.dataset.state = 'loading';
  town = complete = navigated = false;
  stale = true;
  bounds = undefined;
  if (renderer) renderer.element.hidden = true;
  status.classList.remove('working');
  bar.hidden = false;
  status.hidden = false;
  progress('Generating city…');
  const key = await compactPreviewKey(source, local).catch(() => undefined);
  const cached = key ? await readCompactPreview(key).catch(() => undefined) : undefined;
  if (disposed || current !== request) return;
  root.dataset.previewCache = cached ? 'geometry' : 'miss';
  if (cached) {
    clearTimeout(idle);
    idle = setTimeout(stopWorker, KEEP_ENGINE_MS);
    return show(cached, current);
  }
  void canvas().catch(() => undefined);
  const active = engine();
  working = true;
  clearTimeout(idle);
  active.onerror = active.onmessageerror = () => current === request && fail(new Error('The city generator stopped.'));
  // Each step waits for the previous one: `show` may still be loading the painter.
  let shown = Promise.resolve();
  active.onmessage = ({ data }: MessageEvent<CityPreviewResponse>) => {
    if (disposed || current !== request) return;
    if (data.type === 'error') fail(new Error(data.error));
    else if (data.type === 'progress') label.textContent = cityEmbedProgress(data.progress.stage, language);
    else if (data.type === 'city-preview' && data.mode === 'compact') {
      shown = shown.then(() => show(data, current));
      shown.catch(error => current === request && fail(error));
      if (data.step !== 'complete') return;
      working = false;
      idle = setTimeout(stopWorker, KEEP_ENGINE_MS);
      if (key)
        void saveCompactPreview(key, data).then(saved => {
          if (current === request) root.dataset.previewCacheSaved = String(saved);
        });
    }
  };
  active.postMessage({ source, local, mode: 'compact', quick: true } satisfies CityPreviewRequest);
}
void start().catch(fail);
window.addEventListener('hashchange', () => void start().catch(fail));
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  disposed = true;
  stopWorker();
  renderer?.dispose();
  resize.disconnect();
  cancelAnimationFrame(drawFrame);
});
