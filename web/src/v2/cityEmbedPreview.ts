/** Fast biome-ground / Painted plan preview; the host owns the surrounding controls. The town appears as it is made: its land,
 * its streets, blocks and walls, then its buildings. A new `#burg=` in the same frame shows the next town with the engine
 * already loaded (cityEmbedEngine.ts); a frame opened without a burg loads that engine in advance. */
import { disposeEngine, leaveTown, local, makeTown, rehearse } from './cityEmbedEngine';
import { cityEmbedName, cityEmbedSource, cityEmbedView, clampCityEmbedView } from './cityEmbedFrame';
import { compactPreviewKey, readCompactPreview, saveCompactPreview } from './cityEmbedCache';
import { embedLocale, loadEmbedLocale, cityEmbedText, cityEmbedProgress, localizeCityEmbed } from './cityEmbedMessages';
import type { CityPreviewResponse, CityPreviewResult } from './cityPreviewMap';
import type { CompactEmbedMap } from './cityEmbedCompact';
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
  /** Parsed and compiled while the engine works. */
  painter = import('./cityEmbedCompact'),
  language = embedLocale(url.searchParams.get('lang') ?? '', ...navigator.languages);
root.lang = language;
status.hidden = false;
const text = (value: string) => cityEmbedText(value, language);
host.setAttribute('aria-label', text('City preview'));
void loadEmbedLocale(language)
  .then(() => localizeCityEmbed(document.body, language))
  .catch(() => undefined);
const progress = (value: string) => {
  label.textContent = text(value);
};
bar.removeAttribute('value');
let disposed = false,
  drawFrame = 0,
  /** The burg of the frame's address; a later one makes the pending answers of the others void. */
  request = 0;
let renderer: CompactEmbedMap | undefined,
  /** The town itself is drawn, not only its land. */
  town = false,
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
  if (!width || !height) return;
  // The canvas prepares a drawing after it has painted a frame. Until then it holds the former one, perhaps another burg's: that one keeps its camera.
  const prepared = renderer.presented();
  if (prepared || !camera) camera = navigated && camera ? constrain(camera, width, height) : cityEmbedView(bounds, width, height, mapSize);
  renderer.drawLive(camera, width, height, devicePixelRatio || 1);
  if (!prepared) return;
  root.dataset.view = JSON.stringify(camera);
  renderer.element.hidden = false;
  if (town) ready();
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
    root.dataset.firstStep = root.dataset.step;
    root.dataset.readyMs = String(Math.round(performance.now() - startedAt));
    status.hidden = true;
  }
  if (complete && root.dataset.detail !== 'ready') {
    root.dataset.detail = 'ready';
    root.dataset.completeMs = String(Math.round(performance.now() - startedAt));
  }
};
/** Nothing of a former burg stays on screen. */
const clear = () => {
  bounds = camera = undefined;
  navigated = false;
  if (renderer) renderer.element.hidden = true;
};
const waiting = () => {
  status.hidden = bar.hidden = false;
  progress('Generating city…');
};
const fail = (error: unknown) => {
  if (disposed) return;
  leaveTown();
  // Streets already drawn stay, with the message at their foot.
  if (!town) clear();
  root.dataset.state = 'error';
  bar.hidden = true;
  status.hidden = false;
  status.classList.toggle('working', town);
  progress(error instanceof Error ? error.message : String(error));
  console.error(error);
};

let made: Promise<CompactEmbedMap> | undefined;
/** Asked as soon as the frame opens: its shaders are ready before the first drawing. */
const canvas = () =>
  (made ??= painter
    .then(async ({ compactEmbedMap }) => {
      const map = await compactEmbedMap(schedule);
      map.element.hidden = true;
      host.append(map.element);
      return map;
    })
    .catch(error => {
      made = undefined;
      throw error;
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
  root.dataset.step = preview.step;
  root.dataset.streets = String(preview.town.streets);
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
async function start(current: number) {
  // The first town counts from the navigation, the next ones from their own link.
  startedAt = current === 1 ? 0 : performance.now();
  for (const name of ['landMs', 'readyMs', 'completeMs', 'detail', 'previewCache', 'previewCacheSaved', 'step', 'firstStep', 'streets']) delete root.dataset[name];
  root.dataset.state = 'loading';
  town = complete = false;
  status.classList.remove('working');
  const link = new URL(location.href);
  if (!link.hash && !['name', 'seed', 'population', 'size'].some(key => link.searchParams.has(key))) {
    // Nothing to show yet: the host opens the frame in advance, then sets its `#burg=`.
    leaveTown();
    clear();
    status.hidden = true;
    if (current === 1) rehearse();
    return;
  }
  const source = cityEmbedSource(link);
  document.title = cityEmbedName(source) || text('City preview');
  // A town on screen stays until the cache has answered: one already drawn replaces it without a blank.
  if (!status.hidden) clear();
  if (!bounds) waiting();
  const key = await compactPreviewKey(source, local).catch(() => undefined);
  const cached = key ? await readCompactPreview(key).catch(() => undefined) : undefined;
  if (disposed || current !== request) return;
  root.dataset.previewCache = cached ? 'geometry' : 'miss';
  if (cached) {
    leaveTown();
    navigated = false;
    return show(cached, current);
  }
  clear();
  waiting();
  // Each step waits for the previous one: `show` may still be loading the painter.
  let shown = Promise.resolve();
  const listen = (data: CityPreviewResponse) => {
    if (disposed || current !== request) return;
    if (data.type === 'error') fail(new Error(data.error));
    else if (data.type === 'progress') label.textContent = cityEmbedProgress(data.progress.stage, language);
    else if (data.type === 'city-preview') {
      shown = shown.then(() => show(data, current));
      shown.catch(error => current === request && fail(error));
      if (data.step === 'complete' && key)
        void saveCompactPreview(key, data).then(saved => {
          if (current === request) root.dataset.previewCacheSaved = String(saved);
        });
    }
  };
  makeTown(source, listen, error => current === request && fail(error));
}
const open = () => {
  const current = ++request;
  start(current).catch(error => current === request && fail(error));
};
void canvas().catch(() => undefined);
open();
window.addEventListener('hashchange', open);
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  disposed = true;
  disposeEngine();
  renderer?.dispose();
  resize.disconnect();
  cancelAnimationFrame(drawFrame);
});
