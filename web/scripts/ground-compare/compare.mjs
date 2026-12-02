// Run cold and warm V2 sessions on a prepared dist. See docs/GROUND_STYLE_AUTHORING.md.
import { chromium } from 'playwright';
import { createHash, randomUUID } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { display, installProbe, loading, navigate } from './probe.mjs';
import { classifyPrograms } from './sites.mjs';
import { defaultCadence } from './cadence.mjs';
import { compareVerdict, usableRun } from './compare-results.mjs';
import { chromePids, gpuWindow, pinChromeHost } from './gpu-window.mjs';
import { inputHash, loadInputs, LOADED_GENERATION_MS, qualificationRenderer, registerPath, runsDir } from './inputs.mjs';

const [label, tree, dist, portArg, backend, styleArg, runsArg = '3'] = process.argv.slice(2);
const port = Number(portArg),
  runs = Number(runsArg);
const cadence = process.env.COMPARE_CADENCE ?? defaultCadence;
const trial = process.env.COMPARE_TRIAL === '1';
const resume = process.env.COMPARE_RESUME === '1' && !trial;
const seedRoot = resume && process.env.COMPARE_SEED_ROOT ? resolve(process.env.COMPARE_SEED_ROOT) : null;
const styles = styleArg?.split(',') ?? [];
if (
  !/^[\w-]+$/.test(label ?? '') ||
  !tree ||
  !dist ||
  !Number.isInteger(port) ||
  port < 1024 ||
  port > 65535 ||
  [8791, 8792, 8793].includes(port) ||
  !['d3d11', 'vulkan'].includes(backend) ||
  !styles.length ||
  styles.some(s => !['satellite', 'parchment', 'painted-map'].includes(s)) ||
  new Set(styles).size !== styles.length ||
  !Number.isInteger(runs) ||
  runs < 1 ||
  !['default', 'uncapped'].includes(cadence)
) {
  throw Error('Usage: node compare.mjs <label> <treeRoot> <distDir> <port> <d3d11|vulkan> <satellite,parchment,painted-map> [runs]');
}
const web = resolve(tree, 'web'),
  distDir = resolve(dist);
const launchId = new Date().toISOString().replaceAll(/[:.]/g, '-') + '-' + randomUUID().slice(0, 6);
const out = resolve(runsDir, label);
const register = await registerPath();
const viewport = { width: 1600, height: 1000 };
const limit = 120000;
let interrupted = false;
let activeContext;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    interrupted = true;
    activeContext?.close().catch(console.error);
  });
}
const checkInterrupted = () => {
  if (interrupted) throw Error('Interrupted');
};
const withWindow = gpuWindow({ register, port, purpose: 'ground compare', interrupted: () => interrupted, checkInterrupted, onLeaseLost: () => activeContext?.close() });
const luid = pinChromeHost();
await mkdir(out, { recursive: true });

// Hash the production assets so reports never merge repeats from different builds.
async function hashDist(dir, hash) {
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await hashDist(path, hash);
    if (entry.isFile())
      hash
        .update(relative(distDir, path))
        .update('\0')
        .update(
          createHash('sha256')
            .update(await readFile(path))
            .digest(),
        );
  }
  return hash;
}
const distHash = (await hashDist(distDir, createHash('sha256'))).digest('hex');
const { recipe, cameras } = await loadInputs();
const fixtureHash = inputHash(recipe, cameras);
const prior = new Map();
if (resume) {
  for (const file of (await readdir(out)).filter(name => name.startsWith(backend + '-') && /-(?:cold|warm)\.json$/.test(name)).sort()) {
    const r = JSON.parse(await readFile(join(out, file), 'utf8'));
    if (r.trial || r.cadence !== cadence || r.distHash !== distHash || r.fixtureHash !== fixtureHash || !usableRun(r)) continue;
    if (r.pass !== 'cold' || (r.navigation?.results?.length && r.navigation.results.every(step => Number.isFinite(step.settleMs)))) {
      prior.set(`${r.style}/${r.sample}/${r.pass}`, r);
    }
  }
}
const top = cameras['top-overview'];
const steps = [];
for (let i = 1; i <= 5; i++) steps.push({ name: 'in' + i, ms: 250, to: { ...top, scale: top.scale * 2 ** i } });
const panScale = top.scale * 8;
const panned = { cx: top.cx - 3000 / panScale, cy: top.cy - 1000 / panScale, scale: panScale };
steps.push({ name: 'zoomback', ms: 250, to: { ...top, scale: panScale } });
steps.push({ name: 'pan', ms: 3000, to: panned });
for (let i = 1; i <= 3; i++) steps.push({ name: 'out' + i, ms: 250, to: { ...panned, scale: panScale / 2 ** i } });
const url = new URL(`http://127.0.0.1:${port}/v2.html`);
url.search = new URLSearchParams({ test: '1', empty: '1', lang: 'en', quality: 'full', source: 'procedural', renderer: 'webgl' });

async function cap(task, ms, phase) {
  const controller = new AbortController();
  try {
    return await Promise.race([
      task,
      sleep(ms, undefined, { signal: controller.signal }).then(() => {
        throw Object.assign(Error(`${phase} exceeded ${ms} ms`), { code: 'TIME_CAP' });
      }),
    ]);
  } finally {
    controller.abort();
  }
}

async function session({ style, pass, sample, dir, filename, primeRun, doDisplay }) {
  const result = { label, backend, style, pass, sample, trial, cadence, launchId, viewport, affinity: '0xFFFE00', shaderDiskCache: pass !== 'cold', primeRun, distDir, distHash, fixtureHash, filename, started: new Date().toISOString(), status: 'failed', errors: [] };
  let context,
    page,
    phase = 'launch';
  const save = async () => {
    if (result.programs) await classifyPrograms(result, distDir);
    await writeFile(filename + '.tmp', JSON.stringify(result));
    await rename(filename + '.tmp', filename);
  };
  const snapshot = () =>
    cap(
      page.evaluate(() => {
        const p = window.__compare,
          app = window.__v2Test?.display?.();
        const groundMarks = performance
          .getEntriesByType('mark')
          .filter(e => e.name.startsWith('ground-bake:') || e.name === 'material:pool-ready' || e.name === 'material:root-upload')
          .map(e => ({ name: e.name, time: e.startTime, detail: e.detail }));
        return {
          requested: p.requested,
          captured: performance.now(),
          programs: p.programs,
          marks: p.marks(),
          groundMarks,
          loadingProgress: p.loadingProgress,
          appPrograms: app?.programs,
          appLosses: app?.losses,
          appFallbacks: app?.fallbacks,
          appRenderers: app?.renderers,
          ground: p.ground(),
          timerExtension: p.timerExtension,
        };
      }),
      3000,
      'GL snapshot',
    );
  const expected = renderer => qualificationRenderer(renderer, backend);
  const verifyApp = () => {
    const renderers = result.appRenderers ?? {};
    if (!expected(renderers.compositor)) throw Error(`The live compositor did not report the expected renderer: ${renderers.compositor}`);
    for (const [layer, renderer] of Object.entries(renderers)) {
      if ((layer === 'compositor' || renderer.startsWith('ANGLE')) && !expected(renderer)) {
        throw Error(`Wrong renderer in ${layer}: ${renderer}`);
      }
    }
  };
  try {
    const env = { ...process.env, VK_LOADER_DEVICE_ID_FILTER: '0x2684', MAGNA_GPU_DEVICE_ID: '0x2684' };
    delete env.MAGNA_TEST_ADAPTER_LUID;
    const args = [`--use-angle=${backend}`, '--enable-gpu', '--ignore-gpu-blocklist', `--use-adapter-luid=${luid}`, '--disable-background-networking'];
    if (pass === 'cold') args.push('--disable-gpu-shader-disk-cache');
    // Browser and GPU process log of this launch, kept next to the record (crash diagnosis).
    result.chromeLog = filename.replace(/\.json$/, '-chrome.log');
    args.push('--enable-logging', '--v=0', `--log-file=${result.chromeLog}`);
    if (cadence === 'uncapped') args.push('--disable-frame-rate-limit', '--disable-gpu-vsync');
    context = await chromium.launchPersistentContext(dir, { headless: true, channel: 'chrome', env, args, viewport, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false, deviceScaleFactor: 1, timeout: 30000 });
    activeContext = context;
    checkInterrupted();
    if (context.pages().length !== 1) throw Error('Expected exactly one headless Chrome page');
    page = context.pages()[0];
    result.chromePids = chromePids(dir);
    const cdp = await context.newCDPSession(page);
    result.chrome = (await cdp.send('Browser.getVersion')).product;
    await cdp.detach();
    result.renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return renderer;
    });
    if (!expected(result.renderer)) throw Error('Wrong renderer ' + result.renderer);
    console.log(backend, style, sample, pass, result.renderer);
    await context.addInitScript(installProbe);
    // Context losses reach the record through the console even when the page dies before the final snapshot.
    await context.addInitScript(() => {
      for (const type of ['webglcontextlost', 'webglcontextrestored']) document.addEventListener(type, event => console.warn(`[compare] ${type} at ${performance.now().toFixed(0)} ms ${event.target?.id ?? ''}`), true);
    });
    await context.route(
      request => ['8791', '8792', '8793'].includes(request.port),
      route => route.abort(),
    );
    page.on('pageerror', error => result.errors.push(error.message.slice(0, 500)));
    page.on('console', message => {
      if (['error', 'warning'].includes(message.type()) && result.errors.length < 60) result.errors.push(message.text().slice(0, 500));
    });
    page.on('crash', () => {
      result.errors.push('Chrome page crashed');
      (result.closed ??= []).push({ what: 'renderer crash', phase, at: Date.now() });
    });
    page.on('close', () => (result.closed ??= []).push({ what: 'page close', phase, at: Date.now() }));
    context.on('close', () => (result.closed ??= []).push({ what: 'context close', phase, at: Date.now() }));
    phase = 'initial page load';
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: limit });
    await page.waitForFunction(() => window.__v2Test?.ready, undefined, { timeout: limit });
    const startup = await page.evaluate(() => {
      const nav = performance.getEntriesByType('navigation')[0];
      return {
        hookReady: performance.now(),
        domContentLoaded: nav.domContentLoadedEventEnd,
        isolated: crossOriginIsolated,
        build: document.querySelector('#build-info')?.textContent,
        cores: navigator.hardwareConcurrency,
        styles: [...document.querySelector('#map-style').options].filter(o => !o.disabled).map(o => o.value),
      };
    });
    result.startup = startup;
    if (!startup.isolated) throw Error('Vite preview did not provide cross-origin isolation');
    if (!startup.styles.includes(style)) {
      result.status = 'unavailable';
      return result;
    }
    phase = 'generate world in Minimal';
    const setMinimal = () => {
      const select = document.querySelector('#map-style');
      if (select.value !== 'minimal') {
        select.value = 'minimal';
        select.dispatchEvent(new Event('change', { bubbles: true }));
      }
    };
    await page.evaluate(setMinimal);
    await page.evaluate(settings => window.__v2Test.loadSettings(settings), recipe);
    await page.evaluate(setMinimal);
    result.generation = {};
    for (const stage of ['region', 'settlements', 'cities']) {
      const info = await cap(
        page.evaluate(name => window.__v2Test.runStage(name), stage),
        limit,
        stage,
      );
      if (info.status !== 'done') throw Error(stage + ': ' + (info.error ?? info.status));
      result.generation[stage] = info.wallMs;
    }
    result.worldReady = await page.evaluate(view => {
      const now = performance.now();
      window.__v2Test.setView(view);
      return now;
    }, top);
    phase = 'Minimal settle';
    await cap(
      page.evaluate(async () => {
        await window.__v2Test.settled({ timeout: 60000 });
      }),
      61000,
      phase,
    );
    phase = 'style switch';
    result.loading = await cap(page.evaluate(loading, { style, limit }), limit + 1000, phase);
    Object.assign(result, await snapshot());
    verifyApp();
    result.loadingPrograms = result.programs.length;
    if (pass === 'cold') result.compilePrograms = result.programs;
    result.status = result.loading.ready ? 'ok' : result.loading.captured - result.loading.requested >= limit ? 'style-timeout' : 'style-failed';
    if (result.status !== 'ok' || pass !== 'cold') return result;
    await save();
    phase = 'navigation';
    try {
      result.navigation = await cap(page.evaluate(navigate, { start: top, steps }), 360000, phase);
    } catch (error) {
      result.navigation = { error: error.message };
    }
    if (doDisplay) {
      phase = 'display';
      try {
        result.display = await cap(page.evaluate(display, { top, tilt: cameras['tilt-low'], duration: 3000 }), 200000, phase);
      } catch (error) {
        result.display = { error: error.message };
      }
      const tail = await cap(
        page.evaluate(() => ({ gpu: window.__compare.gpu })),
        3000,
        'display data',
      );
      result.gpu = tail.gpu;
    }
    Object.assign(result, await snapshot());
    verifyApp();
    return result;
  } catch (error) {
    result.status = error.code === 'TIME_CAP' && phase === 'style switch' ? 'style-timeout' : 'failed';
    result.failure = { phase, message: error.message };
    if (page && phase === 'style switch') {
      try {
        Object.assign(result, await snapshot());
      } catch (error) {
        result.errors.push(error.message);
      }
    }
    return result;
  } finally {
    try {
      await context?.close();
    } finally {
      activeContext = undefined;
      result.ended = new Date().toISOString();
      // Load gauge: world generation (CPU-bound WASM on the Chrome cores) takes 14–20 s on a quiet machine; a longer one
      // means something else used cores 9–23 and the run's timings are contaminated.
      if (Number.isFinite(result.requested)) result.load = { generationMs: Math.round(result.requested), loaded: result.requested > LOADED_GENERATION_MS };
      await save();
      console.log(
        backend,
        style,
        sample,
        pass,
        result.status,
        result.failure?.message ?? '',
        result.load ? `gen ${(result.load.generationMs / 1000).toFixed(1)} s${result.load.loaded ? ' LOADED' : ''}` : '',
        result.loading ? Math.round((result.loading.milestones.exact ?? result.loading.captured) - result.loading.requested) + ' ms style' : '',
        result.navigation?.error ?? '',
        result.display?.error ?? '',
      );
    }
  }
}

if (!(await stat(join(distDir, 'v2.html'))).isFile()) throw Error('The production dist must contain v2.html');
process.chdir(web);
const { preview } = await import(pathToFileURL(join(web, 'node_modules', 'vite', 'dist', 'node', 'index.js')));
const server = await preview({ configFile: join(web, 'vite.v2.config.ts'), logLevel: 'warn', build: { outDir: distDir }, preview: { host: '127.0.0.1', port, strictPort: true, open: false } });
console.log(label, backend, cadence, trial ? 'trial' : 'suite', 'Vite preview PID', process.pid, 'port', port, 'dist', distHash);
const records = [];
let suiteError;
try {
  for (const style of styles) {
    const dir = seedRoot ? join(seedRoot, `magna-compare-${label}-${backend}-${style}-${cadence}-${distHash.slice(0, 12)}-${fixtureHash.slice(0, 12)}`) : await mkdtemp(join(tmpdir(), 'magna-compare-'));
    if (seedRoot) await mkdir(dir, { recursive: true });
    const profile = join(dir, 'cache-enabled'),
      seeded = join(dir, 'first-launch-state');
    const metadata = join(dir, 'prime-run.txt');
    const completeDisplay = run => usableRun(run) && ['top', 'tilt', 'orbit'].every(mode => run.display?.[mode]?.frames?.length && run.gpu?.[mode]?.some(Number.isFinite));
    let doDisplay = ![...prior.values()].some(r => r.style === style && r.sample <= runs && completeDisplay(r));
    let primeRun = await readFile(metadata, 'utf8').catch(error => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    try {
      for (let sample = 1; sample <= runs; sample++) {
        checkInterrupted();
        const prefix = `${backend}-${style}-${launchId}-${sample}`;
        const run = (pass, browserDir) => withWindow(`${label}/${prefix}/${pass}`, () => session({ style, pass, sample, dir: browserDir, doDisplay, primeRun: pass === 'warm' ? primeRun : undefined, filename: join(out, prefix + '-' + pass + '.json') }));
        const coldDir = join(dir, 'cold-' + sample);
        const previous = pass => prior.get(`${style}/${sample}/${pass}`);
        const cold = previous('cold') ?? (await run('cold', coldDir));
        records.push(cold);
        if (completeDisplay(cold)) doDisplay = false;
        if (previous('cold')) console.log('Resume verified cold', backend, style, sample, cold.status);
        await rm(coldDir, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
        if (cold.status === 'unavailable') break;
        if (cold.status === 'failed' && !cold.loading) continue;
        if (!trial) {
          if (previous('warm')) {
            records.push(previous('warm'));
            console.log('Resume verified warm', backend, style, sample, previous('warm').status);
            continue;
          }
          if (!primeRun) {
            const prime = await run('prime', profile);
            if (prime.status !== 'ok') {
              await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
              continue;
            }
            await cp(profile, seeded, { recursive: true, preserveTimestamps: true });
            primeRun = prefix + '-prime.json';
            await writeFile(metadata, primeRun);
          } else {
            await cp(seeded, profile, { recursive: true, preserveTimestamps: true });
          }
          records.push(await run('warm', profile));
          // Each warm repetition reopens the original profile directory with exactly the state
          // written by its first launch, so later repetitions do not benefit from extra launches.
          await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
        }
      }
    } finally {
      const clean = seedRoot ? profile : dir;
      await rm(clean, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
    }
  }
} catch (error) {
  suiteError = error.message;
} finally {
  // Preview belongs to this Node PID and is closed in process. There is no shared engine process to stop.
  try {
    await server.close();
  } catch (error) {
    suiteError ??= error.message;
  }
}
const verdict = compareVerdict({ backend, styles, runs, trial, steps: steps.map(step => step.name) }, records);
if (suiteError) {
  verdict.qualified = false;
  verdict.errors.unshift(`setup or session: ${suiteError}`);
}
const manifest = join(out, `${backend}-${launchId}-manifest.json`);
await writeFile(manifest, JSON.stringify({ label, backend, cadence, trial, distHash, fixtureHash, ...verdict, records: records.map(({ filename, status, load }) => ({ filename, status, load })) }, null, 2));
for (const error of verdict.errors) console.error(error);
console.log(`Ground compare ${verdict.qualified ? 'qualified' : 'unqualified'}; details: ${manifest}`);
process.exitCode = verdict.qualified ? 0 : 1;
