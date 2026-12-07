/** FMG displays a real V2 town as a colored plan, and on request as the studio's satellite ground under the Painted map town. */
import { embedStyle } from '../render/style';
import CityWorker from './cityEmbed.worker?worker';
import { cityEmbedClampCamera, cityEmbedEditorUrl, cityEmbedHints, cityEmbedMinZoom, cityEmbedSource, cityEmbedView } from './cityEmbedInput';
import { compactPreviewKey, readCompactPreview, saveCompactPreview, readCityLayout, readCityView, saveCityView, readCityWorld, saveCityWorld, type SavedCityView } from './cityEmbedCache';
import { mountCityEmbedPopulation, randomCityEmbedUrl } from './cityEmbedDemo';
import { mountCityEmbedNavigation } from './cityEmbedNavigation';
import { mountCityEmbedOverlay } from './cityEmbedOverlay';
import { CITY_FROM, fmgAutomaticForm } from './externalCity/fmgSettlementForm';
import { embedCultureChoices, embedOptions, payloadBurg, payloadOptions, resolveEmbedOptions, storedView, storeOptions, storeView, withPayloadOptions, type EmbedOptions, type EmbedView } from './cityEmbedOptions';
import { cityEmbedText, localizeCityEmbed, cityEmbedSummary, embedLocale, loadEmbedLocale } from './cityEmbedMessages';
import { cityEmbedStartsWithBlocks, unpackMinimalFeatures, type CityDetailStyle, type CityPreviewResult, type DetailedCityResult, type CityPreviewMode, type CityPreviewResponse, type CityPreviewRequest } from './cityPreviewMap';
import type { Rect4, View } from '../render/view';
import type { ExternalCityHints } from './externalCity/types';
import type { World } from '../gen/types';

const current = new URL(location.href);
if (window.parent === window && !current.hash && [...current.searchParams.keys()].every(key => key === 'lang')) {
  for (const [key, value] of Object.entries({ preview: '1', name: 'Brackenford', seed: '12340007', population: '2500', coast: '0', river: '0', walls: '1' })) current.searchParams.set(key, value);
  history.replaceState(null, '', current);
}
let hostLanguage = '';
if (window.parent !== window) {
  try {
    hostLanguage = window.parent.document.documentElement.lang;
  } catch {
    /* Cross-origin hosts pass lang in the preview URL. */
  }
}
const language = embedLocale(current.searchParams.get('lang') ?? '', hostLanguage, ...(navigator.languages.length ? navigator.languages : [navigator.language]));
await loadEmbedLocale(language);
const translate = (text: string) => cityEmbedText(text, language);
document.documentElement.lang = language;
document.title = translate('Magna Urbis · City preview');
localizeCityEmbed(document.body, language);

const root = document.documentElement;
const status = document.getElementById('status')!;
const progressLabel = document.getElementById('progress-label')!;
const bar = document.querySelector<HTMLProgressElement>('#city-progress')!;

function showProgress(label: string, step?: number): void {
  status.hidden = bar.hidden = false;
  const text = translate(label);
  if (progressLabel.textContent !== text) progressLabel.textContent = text;
  if (step === undefined) bar.removeAttribute('value');
  else bar.value = step;
}

// Milestones of this town, not a time estimate. Repeated worker substeps stay in the same phase.
const generationSteps: Record<string, [number, string]> = { 'terrain-cache': [1, 'Preparing terrain…'], sites: [2, 'Laying out roads…'], town: [3, 'Laying out city blocks…'], 'urban-parcels': [4, 'Dividing plots…'], 'urban-building-sites': [5, 'Placing buildings…'] };
const host = document.getElementById('map')!;
let worker: Worker | undefined;
const planButton = document.querySelector<HTMLButtonElement>('#plan')!;
const paintedButton = document.querySelector<HTMLButtonElement>('#painted')!;
const views = [planButton, paintedButton];
type DetailStyle = Exclude<CityDetailStyle, 'minimal'>;
const detailButtons: Record<DetailStyle, HTMLButtonElement> = { 'painted-map': paintedButton };
document.querySelectorAll<HTMLElement>('.icon[aria-label], #open').forEach(icon => {
  icon.title = icon.getAttribute('aria-label')!;
});

function iconLabel(icon: HTMLElement, label: string, sprite: string) {
  icon.title = translate(label);
  icon.setAttribute('aria-label', icon.title);
  icon.dataset.icon = sprite;
}

function viewControls(selected: HTMLButtonElement) {
  for (const button of views) {
    button.disabled = false;
    button.setAttribute('aria-pressed', String(button === selected));
    button.removeAttribute('aria-busy');
  }
}

function loadingView(target: HTMLButtonElement) {
  for (const button of views) button.disabled = true;
  target.setAttribute('aria-busy', 'true');
}
type MapRenderer = { element: HTMLElement; drawLive(view: View, w: number, h: number, dpr: number): void; dispose(): void };
let renderer: MapRenderer | undefined;
let pendingRenderer: MapRenderer | undefined;
/** The plan and detail renderers stay alive while the other view is shown. */
const owned = new Set<MapRenderer>();
let navigation: ReturnType<typeof mountCityEmbedNavigation> | undefined;
let resize: ResizeObserver | undefined;
let drawFrame = 0;
let disposed = false;

function stopWorker(): void {
  worker?.terminate();
  worker = undefined;
}

function fail(error: unknown): void {
  stopWorker();
  pendingRenderer?.dispose();
  pendingRenderer = undefined;
  if (disposed) return;
  if (root.dataset.state === 'ready') {
    status.hidden = true;
    root.dataset.detail = 'unavailable';
    for (const button of views) {
      button.disabled = false;
      button.removeAttribute('aria-busy');
    }
    progressLabel.textContent = translate('Detailed map unavailable. Try again.');
    bar.hidden = true;
    status.hidden = false;
    console.error(error);
    return;
  }
  root.dataset.state = 'error';
  status.hidden = false;
  bar.hidden = true;
  progressLabel.textContent = translate(error instanceof Error ? error.message : String(error));
}

/** The rail's options panel: culture, map size and land use. A change is kept in this frame (hash and storage) and sent
 * to an identified host, then the frame reloads: culture and size change the cache keys, so the town is generated again
 * from its first view; the land use is computed with the detailed view. */
function mountOptionsPanel(original: string, automatic: ExternalCityHints, options: EmbedOptions, hostOrigin: () => string | undefined, changed: (next: EmbedOptions) => void): void {
  const button = document.querySelector<HTMLButtonElement>('#options')!,
    panel = document.getElementById('options-panel')!,
    culture = document.querySelector<HTMLSelectElement>('#culture')!,
    size = document.querySelector<HTMLSelectElement>('#map-size')!,
    form = document.querySelector<HTMLSelectElement>('#settlement-form')!,
    landuse = document.querySelector<HTMLInputElement>('#landuse')!;
  const burg = payloadBurg(original);
  const open = (shown: boolean) => {
    panel.hidden = !shown;
    button.setAttribute('aria-expanded', String(shown));
  };
  // The culture labels and eras (gen/options pulls the culture registry) load on the first opening, never before the first view.
  let labels: Promise<void> | undefined;
  button.onclick = () => {
    labels ??= loadCultures();
    open(panel.hidden);
  };
  document.addEventListener('pointerdown', event => {
    if (!panel.hidden && !panel.contains(event.target as Node) && !button.contains(event.target as Node)) open(false);
  });
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    open(false);
    button.focus();
  });
  size.value = options.size ?? 'normal';
  // A city keeps its automatic form: the forced forms are offered below 20,000 inhabitants only.
  const city = (automatic.population ?? 2500) >= CITY_FROM;
  for (const choice of Array.from(form.options)) if (choice.value) choice.disabled = city;
  form.value = city ? '' : (options.form ?? '');
  const automaticForm = fmgAutomaticForm(automatic.population);
  const formLabel = { village: 'Village', 'spread-town': 'Spread town', town: 'Town', city: 'City' } as const;
  document.getElementById('form-automatic')!.textContent = automaticForm ? ` ()` : translate('Automatic');
  landuse.checked = !!options.landuse;
  const apply = () => {
    const next = embedOptions({ culture: culture.value || undefined, form: form.value || undefined, size: size.value, landuse: landuse.checked })!;
    storeOptions(automatic.seed, next);
    const origin = hostOrigin();
    // FMG stores what it receives: defaults are omitted, `null` when every option is back to its default.
    if (origin && burg !== undefined) window.parent.postMessage({ type: 'magna-urbis:burg-options', burg, options: Object.keys(next).length ? next : null }, origin);
    const hash = new URLSearchParams(current.hash.slice(1));
    hash.set('muOptions', JSON.stringify(next));
    current.hash = hash.toString();
    history.replaceState(history.state, '', current);
    changed(next);
  };
  culture.onchange = form.onchange = size.onchange = landuse.onchange = apply;
  const loadCultures = () =>
    Promise.all([import('./urbanLabelNames'), import('../gen/options')])
    .then(([{ urbanCultureNames }, { cultureEra }]) => {
      const label = (id: string) => urbanCultureNames[id]?.[language === 'fr' ? 1 : 0] ?? id.replace(/[-_]+/g, ' ').replace(/^./, c => c.toUpperCase());
      const option = (value: string, text: string) => Object.assign(document.createElement('option'), { value, text });
      culture.append(option('', automatic.culture ? `${translate('Automatic')} (${label(automatic.culture)})` : translate('Automatic')));
      const { fantasy, historical, modern } = embedCultureChoices(cultureEra);
      for (const [title, ids] of [
        ['Fantasy', fantasy],
        ['Medieval and ancient', historical],
        ['Modern and futuristic', modern],
      ] as const) {
        if (!ids.length) continue;
        const group = document.createElement('optgroup');
        group.label = translate(title);
        group.append(...ids.map(id => option(id, label(id))).sort((a, b) => a.text.localeCompare(b.text, language)));
        culture.append(group);
      }
      culture.value = options.culture ?? '';
      culture.disabled = false;
    })
    .catch(() => {});
}
/** Stage durations in the frame's dataset (`data-ms-terrain`, `data-ms-towns`, `data-ms-stage-urban-layout`…) and one
 * console line per view, readable without tools. */
function recordTiming(view: string, timing: Record<string, number> = {}, extra: Record<string, number> = {}): void {
  const all = { ...timing, ...extra };
  if (!Object.keys(all).length) return;
  for (const [key, value] of Object.entries(all)) root.dataset['ms' + key.replace(/(^|[-:.])(\w)/g, (_, _sep, c: string) => c.toUpperCase())] = String(value);
  console.info(`[magna-urbis] ${view}: ` + Object.entries(all).map(([key, value]) => `${key} ${value} ms`).join(', '));
}
const afterPaint = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));

function start(): void {
  const original = cityEmbedSource(current);
  const automatic = cityEmbedHints(withPayloadOptions(original, {}));
  let options = resolveEmbedOptions(original, automatic.seed, new URLSearchParams(current.hash.slice(1)).get('muOptions'));
  // The view the preview was last left in: an option change or a reload comes back to it.
  const shownView = new URLSearchParams(current.hash.slice(1)).get('muView');
  const lastView: EmbedView | undefined = shownView === 'plan' || shownView === 'detail' ? shownView : storedView(automatic.seed);
  const rememberView = (view: EmbedView) => {
    storeView(automatic.seed, view);
    const hash = new URLSearchParams(current.hash.slice(1));
    hash.set('muView', view);
    current.hash = hash.toString();
    history.replaceState(history.state, '', current);
  };
  // The effective payload carries the options, so the caches and the studio link follow them.
  const source = JSON.stringify(options) === JSON.stringify(payloadOptions(original) ?? {}) ? original : withPayloadOptions(original, options);
  const hints = cityEmbedHints(source);
  const editor = new URL(cityEmbedEditorUrl(current, source));
  editor.searchParams.set('lang', language);
  if (current.searchParams.get('preview') !== '1') {
    const hash = new URLSearchParams(editor.hash.slice(1));
    hash.set('previewMode', 'compact');
    editor.hash = hash.toString();
    location.replace(editor);
    return;
  }

  const editorLink = document.getElementById('open') as HTMLAnchorElement;
  const name = document.getElementById('burg-name')!;
  name.textContent = hints.name?.slice(0, 200) ?? '';
  name.hidden = !name.textContent;
  const controls = document.getElementById('demo-controls')!;
  const blocksOnly = cityEmbedStartsWithBlocks(hints.population);
  const summary = cityEmbedSummary(hints, current.searchParams.get('cultureBase'), language);
  if (window.parent === window) {
    document.documentElement.classList.add('demo-host');
    document.querySelectorAll('#map, #status, #map-navigation, #detail-actions, #options-panel, #open, #caption').forEach(el => el.remove());
    controls.hidden = false;
    mountCityEmbedPopulation(current, hints.population ?? 2500);
    document.getElementById('randomize')!.onclick = () => location.assign(randomCityEmbedUrl(current).href);
    document.getElementById('demo-params')!.textContent = blocksOnly ? summary + ' · ' + translate('City blocks') : summary;
    const frame = document.createElement('iframe');
    frame.id = 'test-frame';
    frame.title = translate('City preview');
    frame.sandbox.add('allow-scripts', 'allow-same-origin', 'allow-popups', 'allow-popups-to-escape-sandbox');
    frame.allow = "cross-origin-isolated 'none'";
    const inner = new URL(current);
    inner.searchParams.set('lang', language);
    // A different loopback site exercises the third-party storage and sandbox used by FMG.
    if (inner.hostname === '127.0.0.1') inner.hostname = 'localhost';
    else if (inner.hostname === 'localhost') inner.hostname = '127.0.0.1';
    frame.src = inner.href;
    document.body.append(frame);
    mountCityEmbedOverlay(frame);
    return;
  }
  const expand = document.getElementById('expand-preview')!;
  let hostOrigin: string | undefined;
  const askHost = (action: 'expand' | 'close') => {
    if (hostOrigin) window.parent.postMessage({ type: 'magna-urbis:frame-' + action }, hostOrigin);
  };
  window.addEventListener('message', event => {
    if (event.source !== window.parent) return;
    // The host stored the options in its map: this frame keeps its own copy for hosts that do not.
    if (event.data?.type === 'magna-urbis:burg-options-saved' && event.origin === hostOrigin) root.dataset.optionsSaved = JSON.stringify(event.data.options ?? {});
    if (event.data?.type !== 'magna-urbis:frame-state') return;
    hostOrigin = event.origin;
    const expanded = event.data.expanded === true;
    expand.hidden = false;
    expand.setAttribute('aria-expanded', String(expanded));
    iconLabel(expand, expanded ? 'Actual size' : 'Enlarge', expanded ? 'shrink' : 'expand');
    if (typeof event.data.lang === 'string' && event.data.lang && embedLocale(event.data.lang) !== language) {
      current.searchParams.set('lang', embedLocale(event.data.lang));
      location.replace(current);
    }
  });
  expand.onclick = () => askHost(expand.getAttribute('aria-expanded') === 'true' ? 'close' : 'expand');
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && expand.getAttribute('aria-expanded') === 'true') askHost('close');
  });
  window.parent.postMessage({ type: 'magna-urbis:frame-ready' }, '*');
  if (blocksOnly) iconLabel(planButton, 'City blocks', 'plan');
  mountOptionsPanel(original, automatic, options, () => hostOrigin, next => applyOptions(next));

  // Local profiling uses the same native engine as V2.
  const local = current.searchParams.get('profile') === 'local' && ['127.0.0.1', 'localhost', '[::1]'].includes(current.hostname);
  const threaded = !local && crossOriginIsolated && typeof SharedArrayBuffer === 'function' && current.searchParams.get('threads') !== 'off';
  // The studio always opens the full Satellite look at high quality, whatever this frame shows.
  const linkToPlan = (mode: CityPreviewMode) => {
    const hash = new URLSearchParams(editor.hash.slice(1));
    hash.set('previewMode', mode);
    hash.set('previewStyle', 'satellite');
    hash.set('previewQuality', 'full');
    // Experiment: the studio erodes the terrain under the kept town (remove from the link to compare).
    hash.set('previewErosion', '1');
    if (local) hash.set('previewLocal', '1');
    if (threaded) hash.set('previewThreads', '1');
    editor.hash = hash.toString();
    editorLink.href = editor.href;
  };
  linkToPlan('compact');
  /** Back to the detailed view once the town's plan is shown (the view last used, after a reload or an option change). */
  let autoDetail = lastView === 'detail';
  let previewKey: string | undefined;
  /** The latest plan the worker sent (with its roof colours once they came). */
  let latestPlan: CityPreviewResult | undefined;
  let detailStart: number | undefined;
  /** The detailed world and overview, apart with the land use. */
  let detailKey: string | undefined;
  let bounds: Rect4 | undefined;
  let mapSize = 0;
  let style: CityDetailStyle = 'minimal';
  /** The detail look requested last. */
  let wanted: DetailStyle = 'painted-map';
  let cachedFrame: SavedCityView | undefined;
  let saveSerial = 0;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let restoreTimer: ReturnType<typeof setTimeout> | undefined;
  let warming: MapRenderer | undefined;
  let liveLayout: World | undefined;
  let layoutReady: Promise<void> | undefined;
  let compact: { data: CityPreviewResult; renderer: MapRenderer } | undefined;
  let detailModule: Promise<typeof import('./cityEmbedDetail')> | undefined;
  let detail: (ReturnType<typeof import('./cityEmbedDetail').detailedCityMap> & { bounds: Rect4; tier: CityPreviewMode }) | undefined;
  const loadDetail = () =>
    (detailModule ??= import('./cityEmbedDetail').catch(error => {
      detailModule = undefined;
      throw error;
    }));
  const draw = () => {
    if (!renderer || !bounds || disposed) return;
    const { width, height } = host.getBoundingClientRect();
    if (width < 1 || height < 1) return;
    const view = navigation!.view(cityEmbedView(bounds, width, height)),
      dpr = window.devicePixelRatio || 1;
    renderer.drawLive(view, width, height, dpr);
    warming?.drawLive(view, width, height, dpr);
    if (cachedFrame && root.dataset.detail === 'ready') {
      clearTimeout(restoreTimer);
      if (width !== cachedFrame.width || height !== cachedFrame.height || Math.abs(view.scale - cachedFrame.view.scale) > 1e-7 || Math.hypot(view.cx - cachedFrame.view.cx, view.cy - cachedFrame.view.cy) > 1e-5) {
        restoreTimer = setTimeout(() => {
          if (!disposed && cachedFrame && root.dataset.detail === 'ready') void requestDetail(true).catch(failDetail);
        }, 200);
      }
    }
  };
  const scheduleDraw = () => {
    if (drawFrame || disposed) return;
    drawFrame = requestAnimationFrame(() => {
      drawFrame = 0;
      draw();
    });
  };

  navigation = mountCityEmbedNavigation(
    host,
    () => {
      clearTimeout(saveTimer);
      if (root.dataset.detail === 'ready' && style !== 'minimal' && root.dataset.saved !== 'yes' && navigation!.atOverview()) {
        const serial = saveSerial;
        saveTimer = setTimeout(() => {
          if (!disposed && root.dataset.detail === 'ready' && detail && renderer === detail.renderer && !cachedFrame) {
            draw();
            void detail.renderer
              .settled()
              .then(() => {
                if (!disposed && serial === saveSerial && root.dataset.detail === 'ready') void saveFrame().catch(() => {});
              })
              .catch(() => {});
          }
        }, 350);
      }
      scheduleDraw();
    },
    () => root.dataset.state === 'ready',
    () => {
      const { width, height } = host.getBoundingClientRect();
      return bounds && mapSize && width && height ? cityEmbedMinZoom(bounds, width, height, mapSize) : 0.5;
    },
    camera => {
      const { width, height } = host.getBoundingClientRect();
      return bounds && mapSize && width && height ? cityEmbedClampCamera(camera, bounds, width, height, mapSize) : camera;
    },
  );
  document.getElementById('zoom-in')!.onclick = () => navigation!.zoom(1.5);
  document.getElementById('zoom-out')!.onclick = () => navigation!.zoom(1 / 1.5);
  document.getElementById('fit-view')!.onclick = () => navigation!.reset();
  resize = new ResizeObserver(scheduleDraw);
  resize.observe(host);
  const enableNavigation = () =>
    document.querySelectorAll<HTMLButtonElement>('#map-navigation .navigation-icon').forEach(button => {
      button.disabled = false;
    });
  const install = (next: MapRenderer, area: Rect4, size: number) => {
    const { width, height } = host.getBoundingClientRect();
    if (width && height) next.drawLive(navigation!.view(cityEmbedView(area, width, height)), width, height, window.devicePixelRatio || 1);
    host.append(next.element);
    if (renderer !== next) {
      renderer?.element.remove();
      if (renderer && !owned.has(renderer)) renderer.dispose();
    }
    renderer = next;
    pendingRenderer = undefined;
    bounds = area;
    mapSize = size;
  };
  /** `quiet`: the same plan again (its roof colours): no progress, the camera stays. */
  const showCompactMap = async (data: CityPreviewResult, quiet = false) => {
    const { map } = data;
    if (compact?.data !== data) {
      if (!quiet) showProgress('Drawing the map…', 6);
      const { compactEmbedMap } = await import('./cityEmbedCompact');
      if (disposed) return;
      const next = compactEmbedMap(map.size, unpackMinimalFeatures(map.geometry), map.recipe, map.plan, map.ground, scheduleDraw);
      if (compact) {
        owned.delete(compact.renderer);
        if (renderer !== compact.renderer) compact.renderer.dispose();
      }
      compact = { data, renderer: next };
      owned.add(next);
    }
    clearTimeout(restoreTimer);
    ++saveSerial;
    install(compact.renderer, map.bounds, map.size);
    cachedFrame = undefined;
    style = 'minimal';
    delete root.dataset.trees;
    root.dataset.runtime = data.runtime;
    // The relief the town really got, to check the burg's elevation reached the terrain.
    if (map.ground.heightRange) root.dataset.heightRange = map.ground.heightRange.map(Math.round).join('..');
    if (data.wasm) {
      root.dataset.wasmMode = data.wasm.mode;
      root.dataset.wasmThreads = String(data.wasm.threads);
    }
    await afterPaint();
    if (disposed) return;
    if (root.dataset.state !== 'ready') {
      root.dataset.state = 'ready';
      root.dataset.readyMs = String(Math.round(performance.now()));
    }
    root.dataset.detail = blocksOnly ? 'blocks' : 'idle';
    status.hidden = true;
    root.dataset.tier = 'compact';
    linkToPlan('compact');
    delete root.dataset.detailStyle;
    viewControls(planButton);
    enableNavigation();
    if (autoDetail) {
      autoDetail = false;
      void requestDetail().catch(failDetail);
    }
  };
  const detailControls = () => {
    const tier = detail?.tier ?? cachedFrame?.tier ?? 'compact';
    viewControls(detailButtons[wanted]);
    root.dataset.tier = tier;
    linkToPlan(tier);
  };
  const saveFrame = async () => {
    if (disposed || !previewKey || !detail || renderer !== detail.renderer || detail.renderer.displayReport().ground !== 'webgl2' || !bounds || !navigation!.atOverview()) return;
    const serial = ++saveSerial;
    const canvas = detail.renderer.snapshot();
    if (!canvas) return;
    const { width, height } = host.getBoundingClientRect();
    const metadata = { tier: detail.tier, style, bounds, size: mapSize, width, height, view: cityEmbedView(bounds, width, height) };
    const image = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (disposed || serial !== saveSerial) return;
    const stored = !!image && !!detailKey && (await saveCityView(detailKey, { ...metadata, image }));
    if (disposed || serial !== saveSerial) return;
    root.dataset.saved = stored ? 'yes' : 'no';
  };
  const failDetail = (error: unknown) => {
    if (detail && renderer !== detail.renderer) {
      owned.delete(detail.renderer);
      detail.renderer.element.remove();
      detail.renderer.dispose();
      detail = undefined;
    }
    warming = undefined;
    fail(error);
  };
  const paint = async (restoring: boolean) => {
    const shown = detail!;
    root.dataset.detail = 'loading';
    delete root.dataset.trees;
    const look = wanted;
    await shown.show(look);
    if (disposed || detail !== shown || wanted !== look) return;
    if (restoring) {
      warming = shown.renderer;
      host.prepend(warming.element);
    } else install(shown.renderer, shown.bounds, shown.world.mapSize);
    draw();
    await shown.renderer.settled();
    if (disposed || detail !== shown) return;
    if (warming) {
      install(warming, shown.bounds, shown.world.mapSize);
      warming = undefined;
    }
    await afterPaint();
    if (disposed || detail !== shown) return;
    status.hidden = true;
    style = look;
    cachedFrame = undefined;
    root.dataset.detail = 'ready';
    root.dataset.detailStyle = style;
    root.dataset.trees = shown.renderer.displayReport().ground === 'webgl2' ? 'ready' : 'unavailable';
    root.dataset.detailMs = String(Math.round(performance.now()));
    if (detailStart !== undefined) {
      recordTiming('detailed view', { detail: Math.round(performance.now() - detailStart) });
      detailStart = undefined;
    }
    detailControls();
    draw();
    void saveFrame().catch(() => {});
  };
  const showDetailed = async (data: Pick<DetailedCityResult, 'world' | 'settings'> & { bounds?: Rect4 }, tier: CityPreviewMode, restoring = false) => {
    const { detailedCityMap } = await loadDetail();
    if (disposed) return;
    const map = detailedCityMap(data.world, data.settings, scheduleDraw);
    owned.add(map.renderer);
    detail = { ...map, bounds: bounds ?? data.bounds!, tier };
    await paint(restoring);
  };
  /** Below 20,000 inhabitants the plan's own world already holds the buildings: no new generation. */
  const requestDetail = async (restoring = false) => {
    if (disposed) return;
    clearTimeout(restoreTimer);
    ++saveSerial;
    root.dataset.detail = 'loading';
    delete root.dataset.saved;
    delete root.dataset.trees;
    loadingView(detailButtons[wanted]);
    if (!restoring) showProgress(embedStyle(wanted)!.progress);
    detailStart = performance.now();
    if (detail) return paint(restoring);
    const module = loadDetail();
    void module.catch(() => {});
    // The land use option, and the buildings from 20,000 inhabitants, come from the worker (and its cache).
    const fromWorker = blocksOnly || !!options.landuse;
    const saved = fromWorker && detailKey ? await readCityWorld(detailKey) : undefined;
    if (disposed) return;
    if (saved) return showDetailed(saved, blocksOnly ? 'detailed' : 'compact', restoring);
    await layoutReady;
    if (!fromWorker) {
      const world = liveLayout ?? (previewKey ? await readCityLayout(previewKey) : undefined);
      if (disposed) return;
      if (world) {
        liveLayout = undefined;
        const { cityEmbedSettings } = await module;
        if (disposed) return;
        return showDetailed({ world, settings: cityEmbedSettings(hints, local, 'compact', options) }, 'compact', restoring);
      }
    }
    showProgress('Generating the detailed map');
    const world = liveLayout;
    liveLayout = undefined;
    generate('detailed', world ? { world, compact: true } : undefined);
  };
  const showPlan = async () => {
    if (latestPlan && latestPlan !== compact?.data) return showCompactMap(latestPlan);
    if (compact) return showCompactMap(compact.data);
    loadingView(planButton);
    const stable = !local && previewKey ? await readCompactPreview(previewKey) : undefined;
    if (disposed) return;
    if (stable) return showCompactMap(stable);
    showProgress('Drawing the map…', 0);
    generate('compact');
  };
  for (const [look, button] of Object.entries(detailButtons) as [DetailStyle, HTMLButtonElement][]) {
    button.addEventListener('pointerenter', () => void loadDetail().catch(() => {}), { once: true });
    button.onclick = () => {
      if (style === look && root.dataset.detail === 'ready') return;
      wanted = look;
      rememberView('detail');
      void requestDetail().catch(failDetail);
    };
  }
  planButton.onclick = () => {
    rememberView('plan');
    if (style !== 'minimal' || renderer !== compact?.renderer) void showPlan().catch(fail);
  };
  /** Culture, settlement form and size make another town: the frame reloads into the view it was in. The land use only changes the
   * detailed world: the plan stays, and a shown detailed view is computed again in place. */
  const applyOptions = (next: EmbedOptions) => {
    const regenerate = next.culture !== options.culture || next.form !== options.form || next.size !== options.size;
    options = next;
    const hash = new URLSearchParams(editor.hash.slice(1));
    hash.set('city', withPayloadOptions(original, options));
    editor.hash = hash.toString();
    linkToPlan((root.dataset.tier as CityPreviewMode | undefined) ?? 'compact');
    if (regenerate) {
      rememberView(style === 'minimal' && root.dataset.detail !== 'loading' ? 'plan' : 'detail');
      location.reload();
      return;
    }
    detailKey = previewKey && previewKey + (options.landuse ? '+landuse' : '');
    const old = detail;
    detail = undefined;
    if (old) {
      owned.delete(old.renderer);
      // A shown detailed view stays until its successor is installed (install disposes it).
      if (renderer !== old.renderer) old.renderer.dispose();
    }
    if (style !== 'minimal' || root.dataset.detail === 'loading') void requestDetail().catch(failDetail);
  };
  const generate = (mode: CityPreviewMode, base?: CityPreviewRequest['base'], transfer: Transferable[] = []) => {
    try {
      stopWorker();
      const active = new CityWorker({ name: 'magna-city-' + mode + ' profile=' + (local ? 'local' : 'web') + ' threads=' + (threaded ? 'auto' : 'off') });
      let finishLayout: (() => void) | undefined;
      if (mode === 'compact')
        layoutReady = new Promise(resolve => {
          finishLayout = resolve;
        });
      worker = active;
      const stopped = () => {
        finishLayout?.();
        if (worker === active) fail(new Error('The city generator stopped.'));
      };
      active.onerror = stopped;
      active.onmessageerror = stopped;
      active.onmessage = ({ data }: MessageEvent<CityPreviewResponse>) => {
        if (disposed || worker !== active) return;
        if (data.type === 'progress') {
          const milestone = generationSteps[data.progress.stage];
          if (milestone && milestone[0] > bar.value) showProgress(milestone[1], milestone[0]);
        } else if (data.type === 'layout-ready') {
          liveLayout = data.world;
          finishLayout?.();
          stopWorker();
        } else if (data.type === 'error') {
          finishLayout?.();
          fail(new Error(data.error));
        } else if (data.type === 'city-preview') {
          if (data.mode === 'compact') {
            recordTiming(data.roofed ? 'plan roofs' : 'colored plan', data.timing, data.roofed ? {} : { plan: Math.round(performance.now()) });
            const save = () => {
              if (!disposed && previewKey && data.runtime === 'wasm' && (data.roofed || !data.town.buildings)) saveCompactPreview(previewKey, data);
            };
            latestPlan = data;
            // The roofed plan replaces a shown plan in place; a hidden one is drawn again when the plan is next shown.
            const planShown = !compact || (renderer === compact.renderer && style === 'minimal' && root.dataset.detail !== 'loading');
            if (data.roofed && !planShown) {
              if (compact && renderer !== compact.renderer) {
                owned.delete(compact.renderer);
                compact.renderer.dispose();
                compact = undefined;
              }
              save();
            } else void showCompactMap(data, !!data.roofed).then(save).catch(fail);
          } else {
            recordTiming('detailed world', data.timing);
            stopWorker();
            // Unpacking mutates the transport objects. Commit the packed world before handing it to the renderer.
            void (async () => {
              if (detailKey) await saveCityWorld(detailKey, data);
              await showDetailed(data, blocksOnly ? 'detailed' : 'compact');
            })().catch(failDetail);
          }
        }
      };
      active.postMessage({ hints, local, mode, base, layoutKey: previewKey, options } satisfies CityPreviewRequest, transfer);
    } catch (error) {
      fail(error);
    }
  };
  const showCompact = async () => {
    // A loopback engine can be rebuilt independently of the web app.
    try {
      previewKey = await compactPreviewKey(hints, threaded, local, options);
      detailKey = previewKey && previewKey + (options.landuse ? '+landuse' : '');
      const saved = detailKey && lastView !== 'plan' && (await readCityView(detailKey));
      if (disposed) return;
      if (saved && saved.style !== 'minimal') {
        const { savedCityRenderer } = await import('./cityEmbedSaved');
        const next = await savedCityRenderer(saved).catch(() => undefined);
        if (disposed) {
          next?.dispose();
          return;
        }
        if (next) {
          install(next, saved.bounds, saved.size);
          cachedFrame = saved;
          autoDetail = false;
          style = wanted = saved.style;
          root.dataset.state = root.dataset.detail = 'ready';
          root.dataset.detailStyle = saved.style;
          root.dataset.previewCache = 'render';
          root.dataset.trees = 'ready';
          root.dataset.saved = 'yes';
          root.dataset.readyMs = String(Math.round(performance.now()));
          root.dataset.runtime = local ? 'native' : 'wasm';
          status.hidden = true;
          detailControls();
          enableNavigation();
          scheduleDraw();
          return;
        }
      }
      const stable = !local && previewKey && (await readCompactPreview(previewKey));
      if (disposed) return;
      if (stable) {
        root.dataset.previewCache = 'hit';
        await showCompactMap(stable);
        return;
      }
    } catch {
      pendingRenderer?.dispose();
      pendingRenderer = undefined;
    }
    if (disposed) return;
    root.dataset.previewCache = 'miss';
    generate('compact');
  };
  void showCompact().catch(fail);
}

try {
  start();
} catch (error) {
  fail(error);
}

window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  disposed = true;
  stopWorker();
  navigation?.dispose();
  resize?.disconnect();
  if (renderer && !owned.has(renderer)) renderer.dispose();
  for (const kept of owned) kept.dispose();
  pendingRenderer?.dispose();
  cancelAnimationFrame(drawFrame);
});
