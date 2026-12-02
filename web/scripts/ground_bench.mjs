// V2 ground bake timings and exact RGBA8 planes. See docs/GROUND_STYLE_AUTHORING.md.
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { benchVerdict, summarise } from './ground-compare/bench-results.mjs';
import { chromePids, gpuWindow, pinChromeHost } from './ground-compare/gpu-window.mjs';
import { inputHash, loadInputs, LOADED_GENERATION_MS, qualificationRenderer, registerPath, selectedBackends, web } from './ground-compare/inputs.mjs';
import { comparePlanes, encodePng, planeManifest, planeName, printComparison, styleDirectory } from './ground-compare/planes.mjs';

const { values } = parseArgs({
  options: {
    out: { type: 'string' },
    backend: { type: 'string', default: 'both' },
    styles: { type: 'string' },
    repeats: { type: 'string', default: '50' },
    warmup: { type: 'string', default: '5' },
    'compile-runs': { type: 'string', default: '5' },
    'world-runs': { type: 'string', default: '10' },
    dump: { type: 'string', default: '3' },
    port: { type: 'string', default: '5381' },
    fixture: { type: 'string', default: 'surface' },
    recipe: { type: 'string' },
    cameras: { type: 'string' },
    register: { type: 'string' },
    compare: { type: 'string' },
    against: { type: 'string' },
  },
});

if (values.against) {
  if (!values.compare || values.out) throw Error('Usage: node web/scripts/ground_bench.mjs --compare <reference planes dir> --against <candidate planes dir>');
  const comparison = await comparePlanes(resolve(values.compare), resolve(values.against));
  printComparison(comparison);
  process.exit(comparison.qualified ? 0 : 1);
}
if (!values.out) throw Error('Usage: node web/scripts/ground_bench.mjs --out <new dir> [--fixture surface|underdark] [--backend both] [--styles ...] [--compare <reference run dir>]');

const number = (name, min, max = Number.MAX_SAFE_INTEGER) => {
  const value = Number(values[name]);
  if (!/^\d+$/.test(values[name]) || !Number.isSafeInteger(value) || value < min || value > max) throw Error(`--${name}: expected an integer from ${min} to ${max}`);
  return value;
};
const fixture = JSON.parse(await readFile(new URL('./ground-compare/fixtures/bench.json', import.meta.url), 'utf8'));
const scene = Object.hasOwn(fixture.scenarios, values.fixture) && fixture.scenarios[values.fixture];
if (!scene) throw Error(`Unknown fixture '${values.fixture}': choose ${Object.keys(fixture.scenarios).join(', ')}`);
const styles = values.styles?.split(',') ?? Object.keys(scene.styles);
if (new Set(styles).size !== styles.length || styles.some(style => !Object.hasOwn(scene.styles, style))) throw Error(`--styles for ${values.fixture}: choose unique styles from ${Object.keys(scene.styles).join(', ')}`);
const backends = selectedBackends(values.backend);
const port = number('port', 1024, 65535);
if ([8791, 8792, 8793].includes(port)) throw Error('Choose a port outside the engine range 8791–8793');
const tiles = scene.tiles ?? fixture.tiles;
const options = { tiles, repeats: number('repeats', 2), warmup: number('warmup', 0), compileRuns: number('compile-runs', 1), worldRuns: number('world-runs', 1), dump: number('dump', 1, tiles.length) };
const { recipe, cameras } = await loadInputs(values.recipe, values.cameras);
if (scene.board) {
  const { extent, options, terrain, town } = scene.board;
  delete recipe.scene;
  recipe.extent = extent;
  Object.assign(recipe.options, options);
  Object.assign(recipe.terrain, terrain);
  for (const entry of recipe.region?.placement?.list ?? []) Object.assign(entry, town);
}
const cameraName = scene.camera ?? 'top-overview';
const camera = cameras[cameraName];
if (!camera || !['cx', 'cy', 'scale'].every(key => Number.isFinite(camera[key])) || camera.scale <= 0) throw Error(`Invalid or missing camera ${cameraName}`);
const fixtureHash = inputHash(recipe, cameras);
const out = resolve(values.out);
await mkdir(out);
const reference = values.compare && resolve(values.compare);
const commit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: web, encoding: 'utf8' }).trim();
const dirtyFiles = execFileSync('git', ['status', '--porcelain'], { cwd: web, encoding: 'utf8' }).trimEnd().split(/\r?\n/).filter(Boolean);
const summary = { started: new Date().toISOString(), commit, dirtyFiles, fixture: values.fixture, fixtureHash, options, styles, requestedBackends: backends, backends: {} };
let interrupted = false;
let activeContext;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    interrupted = true;
    activeContext?.close().catch(error => console.error(error.message));
  });
}
function checkInterrupted() {
  if (interrupted) throw Error('Interrupted');
}

const describeError = error => String(error.message ?? error);
const url = new URL(`http://127.0.0.1:${port}/v2.html`);
url.search = new URLSearchParams({ test: '1', empty: '1', lang: 'en', quality: 'full', source: 'procedural', renderer: 'webgl' });

async function runBackend(chromium, luid, backend, record) {
  const dir = join(out, backend);
  const profile = await mkdtemp(join(tmpdir(), 'ground-bench-'));
  const env = { ...process.env, VK_LOADER_DEVICE_ID_FILTER: '0x2684', MAGNA_GPU_DEVICE_ID: '0x2684' };
  const args = [`--use-angle=${backend}`, '--enable-gpu', '--ignore-gpu-blocklist', `--use-adapter-luid=${luid}`, '--disable-gpu-shader-disk-cache', '--disable-background-networking'];
  try {
    activeContext = await chromium.launchPersistentContext(profile, { headless: true, channel: 'chrome', env, args, viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
    checkInterrupted();
    if (activeContext.pages().length !== 1) throw Error('Expected exactly one headless Chrome page');
    const page = activeContext.pages()[0];
    record.chromePids = chromePids(profile);
    page.on('pageerror', error => record.errors.length < 40 && record.errors.push(error.message.slice(0, 400)));
    await activeContext.route(
      url => ['8791', '8792', '8793'].includes(url.port),
      route => route.abort(),
    );
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(() => window.__v2Test?.ready, undefined, { timeout: 180000 });
    record.renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return renderer;
    });
    if (!qualificationRenderer(record.renderer, backend)) throw Error(`Wrong renderer: ${record.renderer}`);
    record.chrome = await page.evaluate(() => navigator.userAgent);
    const choose = (selector, value) =>
      page.evaluate(
        ([selector, value]) => {
          const element = document.querySelector(selector);
          if (!element) throw Error(`Missing selector ${selector}`);
          const option = [...element.options].find(option => option.value === value);
          if (!option || option.disabled) throw Error(`Unavailable option ${value} in ${selector}`);
          if (element.value !== value) {
            element.value = value;
            element.dispatchEvent(new Event('change', { bubbles: true }));
          }
        },
        [selector, value],
      );
    const select = async style => {
      const [preset, variant] = style.split('/');
      if (preset === 'illustration') {
        // The shipping Illustration preset is hidden. The expert editor accepts the watercolour ground in a custom look.
        await choose('#map-style', 'parchment');
        await page.evaluate(async variant => {
          await window.__v2Test.settled({ timeout: 180000 });
          document.querySelector('#expert-open').click();
          const field = document.querySelector('#expert-json');
          const settings = JSON.parse(field.value);
          const composition = settings.appearance.composition;
          composition.preset = 'custom';
          composition.ground.variant = variant;
          composition.vegetation.look = 'painted';
          composition.effects.relief = true;
          field.value = JSON.stringify(settings);
          document.querySelector('#expert-apply').click();
          if (document.querySelector('#expert-dialog').open) throw Error(`Illustration recipe rejected: ${document.querySelector('#expert-error').textContent}`);
        }, scene.styles[style].variant);
        return;
      }
      await choose('#map-style', preset);
      if (variant) await choose('[data-setting-path="appearance.composition.ground.variant"]', variant);
    };

    // The first Minimal generation primes the dev server. The second is the CPU-load gauge.
    for (const phase of ['prime', 'gauge']) {
      const time = Date.now();
      await page.evaluate(settings => window.__v2Test.loadSettings(settings), recipe);
      await select('minimal');
      record.generation ??= {};
      const stageTimes = (record.generation[phase] = {});
      for (const stage of ['region', 'settlements', 'cities']) {
        const info = await page.evaluate(name => window.__v2Test.runStage(name), stage);
        if (info.status !== 'done') throw Error(`${stage}: ${info.error ?? info.status}`);
        stageTimes[stage] = info.wallMs;
      }
      if (phase === 'gauge') {
        const generationMs = Date.now() - time;
        record.load = { generationMs, loaded: generationMs > LOADED_GENERATION_MS };
        console.log(`${backend} ${record.renderer} generation ${(generationMs / 1000).toFixed(1)} s${record.load.loaded ? ' LOADED: timings unqualified' : ''}`);
      }
    }
    await page.evaluate(view => window.__v2Test.setView(view), camera);
    await page.evaluate(() => window.__v2Test.settled({ timeout: 120000 }));
    for (const style of styles) {
      checkInterrupted();
      const expected = { backend, style, side: fixture.side, ...scene.styles[style] };
      const name = styleDirectory(style);
      const styleRun = { status: 'failed' };
      record.styles[style] = styleRun;
      let raw;
      try {
        await select(style);
        const variant = await page.evaluate(async () => {
          await window.__v2Test.settled({ timeout: 180000 });
          return window.__v2Test.groundVariant();
        });
        if (variant !== expected.variant) throw Error(`expected variant ${expected.variant}, got ${variant}`);
        const result = await page.evaluate(options => window.__v2Test.groundBench(options), options);
        result.variant = variant;
        const measured = summarise(result, expected, options);
        Object.assign(styleRun, measured);
        raw = { ...result, dumps: result.dumps?.map(({ planes, ...dump }) => dump) };
        if (measured.errors.length) throw Error(measured.errors[0]);
        const planes = join(dir, 'planes', name);
        await mkdir(planes);
        for (const dump of result.dumps) for (const [plane, data] of dump.planes.entries()) await writeFile(join(planes, planeName(dump, plane)), encodePng(Buffer.from(data, 'base64'), fixture.side));
        styleRun.status = 'ok';
        const { tilePerTileMs, compileSum } = measured;
        console.log(`${backend} ${style} (${result.family}): tile median ${tilePerTileMs.median.toFixed(4)} ms p90 ${tilePerTileMs.p90.toFixed(4)} ms; link sum ${compileSum.linkMedianMs.toFixed(1)} ms, first draw sum ${compileSum.firstDrawMedianMs.toFixed(1)} ms`);
      } catch (error) {
        styleRun.status = 'failed';
        styleRun.error = describeError(error);
        console.error(`${backend}/${style}: ${styleRun.error}`);
      }
      await writeFile(join(dir, `${name}.json`), JSON.stringify({ style, backend, load: record.load, expected, summary: styleRun, raw }, null, 1));
    }
    record.status = 'ok';
    return record;
  } finally {
    try {
      await activeContext?.close();
    } finally {
      activeContext = undefined;
      await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
  }
}

let server;
try {
  const register = await registerPath(values.register);
  const luid = pinChromeHost();
  const withWindow = gpuWindow({ register, port, purpose: 'ground bench', interrupted: () => interrupted, checkInterrupted, onLeaseLost: () => activeContext?.close() });
  const { createServer } = await import('vite');
  const { chromium } = await import('playwright');
  process.chdir(web);
  server = await createServer({ configFile: join(web, 'vite.v2.config.ts'), logLevel: 'warn', cacheDir: join(web, 'out/.vite-ground-bench'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } });
  await server.listen();
  for (const backend of backends) {
    const record = { backend, status: 'failed', styles: {}, errors: [] };
    summary.backends[backend] = record;
    const planes = join(out, backend, 'planes');
    await mkdir(planes, { recursive: true });
    try {
      await withWindow(`${backend} ${styles.join('+')}`, () => runBackend(chromium, luid, backend, record));
    } catch (error) {
      record.status = 'failed';
      record.error = describeError(error);
    }
    await writeFile(join(planes, 'manifest.json'), JSON.stringify(planeManifest(backend, values.fixture, fixtureHash, styles, { side: fixture.side, styles: scene.styles }, options, record), null, 2));
    if (reference) {
      console.log(`\n## ${backend} planes against ${reference}`);
      record.comparison = await comparePlanes(join(reference, backend, 'planes'), planes);
      printComparison(record.comparison);
    }
  }
} catch (error) {
  summary.setupError = describeError(error);
} finally {
  try {
    await server?.close();
  } catch (error) {
    summary.setupError ??= describeError(error);
  }
}

const errors = benchVerdict(backends, styles, summary.backends);
if (summary.setupError) errors.unshift(`setup: ${summary.setupError}`);
for (const run of Object.values(summary.backends)) if (run.comparison && !run.comparison.qualified) errors.push(`${run.backend}: plane comparison unqualified`);
summary.ended = new Date().toISOString();
summary.qualified = errors.length === 0;
summary.errors = errors;
await writeFile(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
for (const error of errors) console.error(error);
console.log(`Ground bench ${summary.qualified ? 'qualified' : 'unqualified'}; details: ${join(out, 'summary.json')}`);
process.exitCode = summary.qualified ? 0 : 1;
