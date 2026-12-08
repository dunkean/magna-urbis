/** Textured iframe with local wheel/pan gestures; the host owns the surrounding controls. */
import CityWorker from './cityEmbed.worker?worker';
import { cityEmbedHints, cityEmbedSource, cityEmbedView } from './cityEmbedInput';
import { compactPreviewKey, readCityView, readCityWorld, saveCityView, saveCityWorld, type SavedCityView } from './cityEmbedCache';
import { payloadOptions } from './cityEmbedOptions';
import { embedLocale, loadEmbedLocale, cityEmbedText } from './cityEmbedMessages';
import { cityEmbedStartsWithBlocks, type CityPreviewRequest, type CityPreviewResponse } from './cityPreviewMap';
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
const text = (value: string) => cityEmbedText(value, language);
const progress = (value: string) => {
  label.textContent = text(value);
};
bar.removeAttribute('value');
let worker: Worker | undefined,
  disposed = false,
  drawFrame = 0;
type Renderer = { element: HTMLElement; drawLive(view: View, w: number, h: number, dpr: number): void; dispose(): void };
let renderer: Renderer | undefined, bounds: Rect4 | undefined;
let camera: View | undefined,
  navigated = false;
let upgradePicture: (() => void) | undefined;
let drag: { id: number; x: number; y: number } | undefined;
const constrain = (view: View, width: number, height: number): View => {
  const fit = cityEmbedView(bounds!, width, height),
    dx = Math.max(80, bounds!.maxX - bounds!.minX),
    dy = Math.max(80, bounds!.maxY - bounds!.minY);
  return { scale: Math.max(fit.scale * 0.75, Math.min(fit.scale * 12, view.scale)), cx: Math.max(bounds!.minX - dx * 0.25, Math.min(bounds!.maxX + dx * 0.25, view.cx)), cy: Math.max(bounds!.minY - dy * 0.25, Math.min(bounds!.maxY + dy * 0.25, view.cy)) };
};
const draw = () => {
  if (!renderer || !bounds || disposed) return;
  const { width, height } = host.getBoundingClientRect();
  if (width && height) {
    camera = navigated && camera ? constrain(camera, width, height) : cityEmbedView(bounds, width, height);
    renderer.drawLive(camera, width, height, devicePixelRatio || 1);
    root.dataset.view = JSON.stringify(camera);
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
    upgradePicture?.();
  },
  { passive: false },
);
host.addEventListener('pointerdown', event => {
  if (!camera || event.button !== 0 || drag) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
  host.setPointerCapture(event.pointerId);
  host.style.cursor = 'grabbing';
  event.preventDefault();
  upgradePicture?.();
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
const install = (next: Renderer, area: Rect4) => {
  renderer?.dispose();
  renderer = next;
  bounds = area;
  host.append(next.element);
  draw();
};
const ready = (trees: string) => {
  root.dataset.state = root.dataset.detail = 'ready';
  root.dataset.detailStyle = 'painted-map';
  root.dataset.trees = trees;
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

async function start(live = false) {
  const source = cityEmbedSource(url),
    hints = cityEmbedHints(source),
    options = payloadOptions(source) ?? {};
  document.title = hints.name || text('City preview');
  const local = url.searchParams.get('profile') === 'local' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  const threaded = !local && crossOriginIsolated && typeof SharedArrayBuffer === 'function' && url.searchParams.get('threads') !== 'off';
  const key = await compactPreviewKey(hints, threaded, local, options).catch(() => undefined);
  const saved = key && !live ? await readCityView(key).catch(() => undefined) : undefined;
  if (disposed) return;
  if (saved?.style === 'painted-map') {
    const { savedCityRenderer } = await import('./cityEmbedSaved');
    try {
      const picture = await savedCityRenderer(saved);
      if (disposed) {
        picture.dispose();
        return;
      }
      install(picture, saved.bounds);
      root.dataset.previewCache = 'render';
      root.dataset.runtime = local ? 'native' : 'wasm';
      root.dataset.wasmMode = threaded ? 'threads' : 'single';
      // Reopening paints instantly; the first gesture restores the retained live map
      // for crisp zooming and panning beyond the cached picture, without regenerating the town.
      upgradePicture = () => {
        upgradePicture = undefined;
        void start(true).catch(fail);
      };
      ready('ready');
      return;
    } catch {
      /* A missing/corrupt picture is regenerated from the retained city. */
    }
  }
  root.dataset.previewCache = 'miss';
  const run = (mode: CityPreviewRequest['mode'], base?: CityPreviewRequest['base']): Promise<CityPreviewResponse> =>
    new Promise((resolve, reject) => {
      const active = new CityWorker({ name: `magna-city-${mode} profile=${local ? 'local' : 'web'} threads=${threaded ? 'auto' : 'off'}` });
      worker = active;
      const finish = (data?: CityPreviewResponse, error?: Error) => {
        active.terminate();
        if (worker === active) worker = undefined;
        error ? reject(error) : resolve(data!);
      };
      active.onerror = active.onmessageerror = () => finish(undefined, new Error('The city generator stopped.'));
      active.onmessage = ({ data }: MessageEvent<CityPreviewResponse>) => {
        if (data.type === 'error') finish(undefined, new Error(data.error));
        else if (data.type === 'progress') progress(data.progress.label);
        else if (data.type === 'layout-ready' || (data.type === 'city-preview' && data.mode === 'detailed')) finish(data);
        else if (data.type === 'city-preview') {
          root.dataset.runtime = data.runtime;
          if (data.wasm) {
            root.dataset.wasmMode = data.wasm.mode;
            root.dataset.wasmThreads = String(data.wasm.threads);
          }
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
  if (disposed) {
    map.renderer.dispose();
    return;
  }
  progress('Drawing the map…');
  install(map.renderer, detail.bounds);
  await map.show('painted-map');
  draw();
  await map.renderer.settled();
  if (disposed) return;
  root.dataset.runtime = detail.runtime;
  if (detail.wasm) {
    root.dataset.wasmMode = detail.wasm.mode;
    root.dataset.wasmThreads = String(detail.wasm.threads);
  }
  root.dataset.buildings = String(detail.town.buildings);
  ready(map.renderer.displayReport().ground === 'webgl2' ? 'ready' : 'unavailable');
  const canvas = map.renderer.snapshot();
  if (key && canvas && !navigated && map.renderer.displayReport().ground === 'webgl2') {
    const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (image && !disposed) {
      const { width, height } = host.getBoundingClientRect();
      const picture: SavedCityView = { image, tier: cityEmbedStartsWithBlocks(hints.population) ? 'detailed' : 'compact', style: 'painted-map', bounds: detail.bounds, size: map.world.mapSize, view: cityEmbedView(detail.bounds, width, height), width, height };
      root.dataset.saved = (await saveCityView(key, picture).catch(() => false)) ? 'yes' : 'no';
    }
  }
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
