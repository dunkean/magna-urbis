// Default V2 rows, in order: Atlas, Cadastre, Topographic, Satellite, Satellite Painted, Parchment.
// Illustration is hidden in V2. Compare boards by the style ID and zoom in meta.json, since row order can change.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { capturePage, captureProfile, launchV2Chrome, openV2, runV2Stage, settleV2, setV2GroundVariant, assertV2GroundVariant } from './v2_browser_driver.mjs';

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2),
  arg = (name, fallback) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? fallback : args[i + 1];
  };
const port = Number(arg('port', '')),
  label = arg('label', ''),
  referenceLabel = arg('compare-to', '');
if (!Number.isInteger(port) || port < 5191 || port > 5199 || !/^[\w.-]+$/.test(label))
  throw Error(
    'Usage: --port 5191..5199 --label name [--styles a,b] [--zooms far,mid,near] [--three-d] [--season s] [--climate zone] [--relief-climate zone] [--camera-from label] [--compare-to label] [--recipe-patch json] [--variant id]\n' +
      'Capture options: [--angle=d3d11|vulkan] [--fresh-profile] [--renderer webgl | --webgpu] [--wasm] [--settle-ms ms]',
  );
const styles = arg('styles', 'atlas,cadastre,topographic,satellite,satellite-2,parchment').split(',');
const settleTimeout = Number(arg('settle-ms', '180000'));
if (!Number.isFinite(settleTimeout) || settleTimeout <= 0) throw Error('--settle-ms must be a positive number');
const zooms = arg('zooms', 'far,mid,near').split(','),
  steps = { far: 0, mid: 5, near: 9 };
for (const z of zooms) if (!(z in steps)) throw Error(`Unknown zoom ${z}`);
const out = path.join(web, 'out/render-board', label);
if (referenceLabel && (!/^[\w.-]+$/.test(referenceLabel) || ['.', '..', label].includes(referenceLabel))) throw Error(`Invalid reference board ${referenceLabel}`);
const reference = referenceLabel ? JSON.parse(fs.readFileSync(path.join(web, 'out/render-board', referenceLabel, 'meta.json'), 'utf8')) : undefined;
fs.mkdirSync(out, { recursive: true });
const start = Date.now(),
  elapsed = () => Date.now() - start;
const meta = {
  label,
  commit: process.env.RENDER_BOARD_COMMIT || null,
  started: new Date().toISOString(),
  page: 'v2.html',
  viewport: { width: 1400, height: 1000 },
  seed: 'magna-urbis-v2',
  reference: referenceLabel || undefined,
  styles,
  zooms,
  wheel: { point: { x: 680, y: 200 }, deltaY: -240, steps },
  options: [],
  shots: [],
  pageErrors: [],
  consoleErrors: [],
  timings: {},
  notes: [],
};
const esc = s => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
function save() {
  meta.timings.totalMs = elapsed();
  fs.writeFileSync(path.join(out, 'meta.json'), JSON.stringify(meta, null, 2));
  const cols = [...zooms, ...(args.includes('--three-d') ? ['3d'] : [])];
  const source = meta.source === 'neural' ? 'Neural' : meta.source === 'procedural' ? 'Procedural' : 'Source unavailable';
  fs.writeFileSync(
    path.join(out, 'index.html'),
    `<!doctype html><meta charset="utf-8"><title>${esc(label)} render board</title><style>body{font:14px system-ui;background:#181b20;color:#eee;margin:24px}table{border-collapse:collapse;width:100%}td,th{padding:8px;border:1px solid #424750}img{width:100%;min-width:180px}th{position:sticky;top:0;background:#252a32}a{color:#abd7ff}td:first-child{font-weight:bold}small{color:#bdc5d0}</style><h1>${esc(label)}</h1><p>${source} · ${esc(meta.seed)} · 1400×1000 · one chain · <a href="meta.json">metadata</a></p><p><small>Wheel: (${meta.wheel.point.x}, ${meta.wheel.point.y}), −240 px × 0 / 5 / 9. 3D: default fitted camera retained across styles.</small></p><table><thead><tr><th>Style</th>${cols.map(z => `<th>${z}</th>`).join('')}</tr></thead><tbody>${styles
      .map(
        s =>
          `<tr><td>${esc(s)}</td>${cols
            .map(z => {
              const shot = meta.shots.find(i => i.style === s && i.zoom === z);
              const baseline = reference?.shots.find(i => i.style === s && i.zoom === z);
              const comparison = baseline ? ` · <a href="../${encodeURIComponent(referenceLabel)}/${encodeURIComponent(path.basename(baseline.file))}">reference</a>` : '';
              return `<td>${shot ? `<a href="${shot.file}"><img loading="lazy" src="${shot.file}" alt="${esc(s)} ${z}"></a><small>${esc(shot.option)} · ${esc(shot.scaleLabel ?? '3D')}${comparison}</small>` : '—'}</td>`;
            })
            .join('')}</tr>`,
      )
      .join('')}</tbody></table>`,
  );
}
let context, page;
const timer = setTimeout(() => {
  meta.failure = 'Run exceeded 10 minutes; stopped without retry';
  save();
  context?.close().finally(() => process.exit(2));
}, 600000);
try {
  const webgpu = args.includes('--webgpu') || arg('renderer') === 'webgpu';
  context = await launchV2Chrome({ viewport: meta.viewport, deviceScaleFactor: 1, webgpu, ...(webgpu && process.platform === 'win32' && { backend: 'd3d11' }) });
  meta.chrome = captureProfile(context);
  meta.renderer = meta.chrome.renderer;
  page = await capturePage(context);
  meta.navigations = [];
  page.on('framenavigated', frame => {
    if (frame === page.mainFrame()) meta.navigations.push({ ms: elapsed(), url: frame.url() });
  });
  page.on('crash', () => {
    meta.notes.push(`Page crashed at ${elapsed()} ms`);
  });
  page.on('console', m => {
    if (m.type() === 'warning' && /WebGPU|pipeline/i.test(m.text())) {
      meta.notes.push(m.text().slice(0, 300));
      console.log('WARN', m.text().slice(0, 300));
    }
  });
  page.on('pageerror', e => {
    meta.pageErrors.push({ ms: elapsed(), message: e.message });
    console.log('PAGEERROR', e.message);
  });
  page.on('console', m => {
    if (m.type() === 'error') meta.consoleErrors.push({ ms: elapsed(), message: m.text().slice(0, 2000), location: m.location() });
  });
  // Worker consoles (naming, composition) go to the same error list.
  page.on('worker', w =>
    w.on('console', m => {
      if (m.type() === 'error') meta.consoleErrors.push({ ms: elapsed(), message: 'worker: ' + m.text().slice(0, 2000) });
    }),
  );
  page.setDefaultTimeout(30000);
  // Other sessions edit this tree: a hot reload in the middle of the chain would lose the page.
  await page.route('**/@vite/client', route =>
    route.fulfill({
      contentType: 'text/javascript',
      body: 'export const createHotContext=()=>({accept(){},dispose(){},prune(){},invalidate(){},on(){},off(){},send(){},data:{}});export const updateStyle=(id,css)=>{let e=document.querySelector(`style[data-vite-dev-id="${id}"]`);if(!e){e=document.createElement("style");e.dataset.viteDevId=id;document.head.append(e);}e.textContent=css;};export const removeStyle=()=>{};export const injectQuery=u=>u;export const ErrorOverlay=class{};',
    }),
  );
  // --camera-from label: the tilted camera another board recorded (`camera3d` of its meta.json, from the page's test hook).
  const cameraFrom = arg('camera-from', '') ? JSON.parse(fs.readFileSync(path.join(web, 'out/render-board', arg('camera-from', ''), 'meta.json'), 'utf8')).camera3d : undefined;
  if (arg('camera-from', '') && !cameraFrom) throw Error(`No camera3d in board ${arg('camera-from', '')}`);
  if (args.includes('--webgpu'))
    await page.addInitScript(() => {
      const proto = globalThis.GPUDevice?.prototype;
      if (!proto) return;
      const create = proto.createRenderPipelineAsync;
      proto.createRenderPipelineAsync = function (d) {
        const t = performance.now();
        return create.call(this, d).then(
          r => {
            console.warn('WebGPU pipeline ok', d.label, Math.round(performance.now() - t) + ' ms');
            return r;
          },
          e => {
            console.warn('WebGPU pipeline FAILED', d.label, String(e.message).slice(0, 240));
            throw e;
          },
        );
      };
    });
  if (args.includes('--wasm')) await page.route(/https?:\/\/(?:localhost|127\.0\.0\.1):879[123](?:\/|$)/, route => route.abort());
  const renderer = webgpu ? 'webgpu' : arg('renderer');
  await openV2(page, `http://127.0.0.1:${port}`, { quality: 'full', lang: 'fr', source: 'procedural', ...(renderer && { renderer }), ...(args.includes('--wasm') && { profile: 'web' }) });
  await page.locator('#map-style').waitFor();
  meta.recipe = await page.evaluate(() => window.__v2Test.settings());
  meta.recipe.options.seed = meta.seed;
  if (args.includes('--wasm')) meta.recipe.runtime = { ...meta.recipe.runtime, autoBackend: false, backend: 'rust', compute: 'cpu' };
  const recipePatch = arg('recipe-patch', '') ? JSON.parse(arg('recipe-patch', '')) : null;
  if (recipePatch) {
    const merge = (base, patch) => {
      for (const [key, value] of Object.entries(patch)) {
        base[key] = value && typeof value === 'object' && !Array.isArray(value) ? merge(base[key] ?? {}, value) : value;
      }
      return base;
    };
    merge(meta.recipe, recipePatch);
  }
  const zone = arg('climate', '');
  const reliefClimate = arg('relief-climate', '');
  if (zone || reliefClimate) {
    const zoneBiome = { temperate: 'temperate', mediterranean: 'temperate', continental: 'forest', nordic: 'forest', alpine: 'forest', arctic: 'tundra', steppe: 'steppe', desert: 'desert', savanna: 'steppe', tropical: 'tropical', wetland: 'temperate' };
    meta.recipe.terrain = { ...meta.recipe.terrain, ...(zone ? { climate: zone } : {}), ...(reliefClimate ? { reliefClimate } : {}) };
    if (zoneBiome[zone]) meta.recipe.options.biome = zoneBiome[zone];
  }
  await page.evaluate(recipe => window.__v2Test.loadSettings(recipe), meta.recipe);
  meta.recipe = await page.evaluate(() => window.__v2Test.settings());
  meta.seed = meta.recipe.options.seed;
  meta.source = meta.recipe.generation;
  meta.stages = {};
  for (const stage of ['region', 'settlements', 'cities']) meta.stages[stage] = await runV2Stage(page, stage);
  await settleV2(page, settleTimeout);
  meta.timings.generated = elapsed();
  meta.status = await page.locator('#footer-status').textContent();
  meta.jobLog = await page.locator('#job-log').textContent();
  meta.generationToast = await page.locator('#toast').textContent();
  // Relief identity: the app's own heightmap export (8-bit PNG + exact min/max) is kept next to the shots.
  await page.evaluate(() => document.querySelector('#export-open').click());
  await page.locator('#export-format').selectOption('heightmap');
  const files = [];
  const onDownload = d => files.push(d);
  page.on('download', onDownload);
  await page.locator('#export-go').click();
  await page.waitForFunction(() => !document.querySelector('#export-dialog')?.open, null, { timeout: 60000 });
  await page.waitForTimeout(1000);
  page.off('download', onDownload);
  meta.heightmap = {};
  for (const d of files) {
    const name = d.suggestedFilename().endsWith('.png') ? 'heightmap.png' : 'heightmap.json';
    await d.saveAs(path.join(out, name));
    const bytes = fs.readFileSync(path.join(out, name));
    meta.heightmap[name] = name.endsWith('.json') ? JSON.parse(bytes) : { sha256: (await import('node:crypto')).createHash('sha256').update(bytes).digest('hex'), bytes: bytes.length };
  }
  console.log('HEIGHTMAP', JSON.stringify(meta.heightmap));
  meta.options = await page.locator('#map-style option').evaluateAll(os => os.map(o => ({ value: o.value, label: o.textContent, disabled: o.disabled })));
  console.log('OPTIONS', JSON.stringify(meta.options));
  function resolveStyle(style) {
    if (!meta.options.some(option => option.value === style && !option.disabled)) throw new Error(`Map style unavailable: ${style}`);
    return style;
  }
  await page.addStyleTag({
    content: `html,body,#app{width:100%!important;height:100%!important;overflow:hidden!important}.app-header,#sidebar,.mobile-toggle,.map-topbar,.map-bottom,.map-compass,.map-tools,.map-hint,.inspector-mode,.places-panel,.inspector,.toast,.hint,.legend-strip,.progress-card,.city3d-bar,.city3d-info,.city3d-help,#editor-dock,#header-menu,*:has(#scene-controls):not(:has(#map-canvas)),*:has(#editor-dock):not(:has(#map-canvas)){visibility:hidden!important;pointer-events:none!important}.workspace{display:block!important;position:fixed!important;inset:0!important;height:100vh!important}.map-area{position:absolute!important;inset:0!important;width:100%!important;height:100%!important}.city3d{position:absolute!important;inset:0!important}`,
  });
  await page.waitForTimeout(1000);
  const settle = () => settleV2(page, settleTimeout);
  const variant = arg('variant');
  async function shot(style, option, zoom) {
    if (!(await page.locator('#map-canvas').count())) throw Error(`Map DOM disappeared before ${style}-${zoom}`);
    const frame = await settle();
    await assertV2GroundVariant(page, variant);
    const scaleLabel = zoom === '3d' ? null : await page.locator('#scale-label').textContent();
    const record = {
      style,
      option,
      variant,
      zoom,
      file: `${style}-${zoom}.png`,
      scaleLabel,
      approxPixelsPerMetre: scaleLabel ? 80 / Number(scaleLabel.replace(/[^\d]/g, '')) : null,
      ...(zoom === '3d' ? { camera: 'Default fitted orbit camera, retained across styles; no navigation input' } : {}),
      frame,
      display: await page.evaluate(() => window.__v2Test.display()),
      ms: elapsed(),
    };
    await page.screenshot({ timeout: 200000, path: path.join(out, record.file) });
    meta.shots.push(record);
    console.log('SHOT', JSON.stringify(record));
    save();
  }
  meta.captureOrder = styles;
  meta.timings.styleReadyMs = {};
  for (const style of meta.captureOrder) {
    const option = resolveStyle(style);
    const styleStart = elapsed();
    await page.evaluate(value => {
      const select = document.querySelector('#map-style');
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }, option);
    if (variant) await setV2GroundVariant(page, variant);
    await settle();
    meta.timings.styleReadyMs[style] = elapsed() - styleStart;
    if (args.includes('--no-text')) {
      await page.evaluate(() => {
        const box = document.querySelector('[data-setting-path="appearance.composition.text.visible"]');
        if (!box) throw Error('no text toggle');
        box.checked = false;
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.dispatchEvent(new Event('change', { bubbles: true }));
      });
      await settle();
    }
    if (arg('season', '')) {
      const named = { winter: 0, spring: 0.25, summer: 0.5, autumn: 0.75 },
        raw = arg('season', ''),
        v = raw in named ? named[raw] : Number(raw);
      meta.season = { raw, value: v };
      await page.evaluate(v => {
        const box = document.querySelector('[data-setting-path="composition.effects.season"],[data-setting-path="appearance.composition.effects.season"]');
        if (!box) throw Error('no season control');
        box.value = String(v);
        box.dispatchEvent(new Event('input', { bubbles: true }));
        box.dispatchEvent(new Event('change', { bubbles: true }));
      }, v);
      await settle();
    }
    await page.evaluate(() => document.querySelector('#fit-map').click());
    await settle();
    let at = 0;
    for (const zoom of [...zooms].sort((a, b) => steps[a] - steps[b])) {
      if (arg('point')) {
        const [px, py] = arg('point').split(',').map(Number);
        meta.wheel.point = { x: px, y: py };
      }
      await page.mouse.move(meta.wheel.point.x, meta.wheel.point.y);
      while (at < steps[zoom]) {
        await page.mouse.wheel(0, meta.wheel.deltaY);
        await page.waitForTimeout(200);
        at++;
      }
      await settle();
      if (arg('hold')) await page.waitForTimeout(Number(arg('hold')));
      await shot(style, option, zoom);
    }
    if (args.includes('--three-d')) {
      await page.evaluate(() => document.querySelector('#view3d').click());
      await page.waitForFunction(() => document.querySelector('#view3d')?.getAttribute('aria-pressed') === 'true', null, { timeout: 60000 });
      await settle();
      if (cameraFrom && !meta.cameraRestored) {
        if (!Number.isFinite(cameraFrom.scale)) throw Error('The --camera-from board holds the camera of the removed separate 3D view');
        await page.evaluate(c => window.__v2Test.setCamera3d(c), cameraFrom);
        meta.cameraRestored = arg('camera-from', '');
        await settle();
      }
      meta.camera3d ??= await page.evaluate(() => window.__v2Test?.camera3d());
      if (arg('hold')) await page.waitForTimeout(Number(arg('hold')));
      await shot(style, option, '3d');
      await page.evaluate(() => document.querySelector('#view3d').click());
      await settle();
    }
  }
  meta.completed = true;
} catch (e) {
  meta.failure = e.stack;
  console.error(e);
  process.exitCode = 1;
  if (page && !page.isClosed()) {
    meta.failureUrl = page.url();
    await page
      .content()
      .then(html => fs.writeFileSync(path.join(out, 'failure.html'), html))
      .catch(() => {});
  }
} finally {
  clearTimeout(timer);
  save();
  await context?.close();
}
