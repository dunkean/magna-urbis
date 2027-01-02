import { chromium } from 'playwright';
import { execFile, execFileSync } from 'node:child_process';
import { mkdir, readFile, rename, rmdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { captureGpu, captureGpuEnvironment, isCaptureRenderer } from './capture_gpu.mjs';

export const V2_BASE = process.env.V2_BASE ?? 'http://127.0.0.1:5174';

const profileRoot = fileURLToPath(new URL('../out/chrome-profiles/', import.meta.url));
const switchValue = (args, name) => args.find(a => a.startsWith(`--${name}=`))?.split('=')[1];
const renderers = new WeakMap();
let pinned = false;

/** Runs in the page: after each frame the graphics card rests `rest` times as long as that frame took (MAGNA_PAGE_REST, raised by keepFanQuiet),
 * which keeps its load, and the noise of its fans, down. Never set for a measure of speed. */
function restBetweenFrames(rest) {
  window.__frameRest = rest;
  const native = window.requestAnimationFrame.bind(window);
  let waiting = new Map(),
    last = 0,
    armed = false,
    next = 0;
  const arm = () => {
    if (armed || !waiting.size || next === Infinity) return;
    armed = true;
    setTimeout(() => native(run), Math.max(0, next - performance.now()));
  };
  const run = time => {
    const calls = waiting,
      start = performance.now();
    waiting = new Map();
    armed = false;
    next = Infinity;
    // Two native frames later the card has taken the work in: a busy card delays them.
    native(() =>
      native(() => {
        const now = performance.now();
        next = now + (now - start) * window.__frameRest;
        arm();
      }),
    );
    for (const call of calls.values())
      try {
        call(time);
      } catch (error) {
        reportError(error);
      }
  };
  window.requestAnimationFrame = call => {
    waiting.set(++last, call);
    arm();
    return last;
  };
  window.cancelAnimationFrame = id => void waiting.delete(id);
}

/** Lengthens the rests of the pages as the fan of the card nears `most` percent, and shortens them again below. */
function keepFanQuiet(context, least, most) {
  let rest = least,
    reading = false;
  const timer = setInterval(() => {
    if (reading) return;
    reading = true;
    execFile('nvidia-smi', ['--query-gpu=fan.speed,temperature.gpu', '--format=csv,noheader,nounits'], { windowsHide: true, timeout: 5000 }, (error, text) => {
      reading = false;
      const fan = Number(String(text).split(',')[0]);
      if (error || !Number.isFinite(fan)) return;
      const wanted = fan >= most ? rest * 1.8 : fan >= most - 3 ? rest * 1.25 : fan < most - 6 ? rest * 0.9 : rest;
      rest = Math.min(20, Math.max(least, wanted));
      for (const page of context.pages()) page.evaluate(value => void (window.__frameRest = value), rest).catch(() => {});
    });
  }, 3000);
  timer.unref();
  return timer;
}

/** Reuses the Chrome user data directory for this backend, adapter and worker. Close the context in finally. */
export async function launchV2Chrome({
  gpu = true,
  webgpu = false,
  backend,
  profileWorker = switchValue(process.argv, 'profile-worker') ?? process.env.MAGNA_CAPTURE_PROFILE_WORKER,
  freshProfile = process.argv.includes('--fresh-profile'),
  args = [],
  env = process.env,
  signal,
  ...options
} = {}) {
  signal?.throwIfAborted();
  backend = gpu ? (switchValue(process.argv, 'angle') ?? backend ?? switchValue(args, 'use-angle') ?? 'vulkan') : 'swiftshader';
  if (backend === 'default') backend = process.platform === 'win32' ? 'd3d11' : 'vulkan';
  if (!['d3d11', 'vulkan', 'swiftshader'].includes(backend) || (backend === 'd3d11' && process.platform !== 'win32')) throw new Error(`Unsupported capture ANGLE backend: ${backend}`);
  const hardware = backend !== 'swiftshader';
  if (webgpu && !hardware) throw new Error('WebGPU captures require a hardware GPU');
  if (profileWorker !== undefined && !/^[a-z0-9][a-z0-9_-]{0,47}$/.test(profileWorker)) throw new Error('Invalid capture profile worker name');
  // MAGNA_CAPTURE_CORES=all: a speed measure has the whole machine, as a reader of the page does.
  if (process.platform === 'win32' && !pinned && process.env.MAGNA_CAPTURE_CORES !== 'all') {
    execFileSync('powershell.exe', ['-NoProfile', '-Command', `$p = Get-Process -Id ${process.pid}; $mask = $p.ProcessorAffinity.ToInt64() -band 0xFFFE00; if ($mask) { $p.ProcessorAffinity = [IntPtr]$mask }`], { windowsHide: true });
    pinned = true;
  }
  const card = hardware ? captureGpu() : undefined;
  const gpuArgs = hardware ? ['--enable-gpu', '--enable-unsafe-webgpu', '--enable-webgpu-developer-features', '--ignore-gpu-blocklist'] : ['--use-gl=angle', '--disable-gpu-compositing', '--enable-unsafe-swiftshader', '--use-webgpu-adapter=swiftshader'];
  if (card?.luid) gpuArgs.push(`--use-adapter-luid=${card.luid}`);
  if (card) env = captureGpuEnvironment(card, env);
  else {
    env = { ...env };
    for (const name of ['VK_LOADER_DEVICE_ID_FILTER', 'MAGNA_GPU_DEVICE_ID', 'MAGNA_TEST_ADAPTER_LUID']) delete env[name];
  }
  const extraArgs = args.filter(a => !/^--(?:use-angle|use-adapter-luid|use-webgpu-adapter|disable-gpu-shader-disk-cache)(?:=|$)/.test(a));
  if (hardware && extraArgs.includes('--disable-gpu')) throw new Error('A hardware capture cannot disable the GPU');
  const name = `${backend}-${card ? card.name.toLowerCase().replace(' ', '') : 'software'}${profileWorker ? `-worker-${profileWorker}` : ''}`;
  const profile = freshProfile ? '' : join(profileRoot, name);
  const release = freshProfile ? undefined : await lockCaptureProfile(profile);
  let context;
  let finishOrigins;
  const abortLaunch = () => {
    void context?.close().catch(() => {});
  };
  signal?.addEventListener('abort', abortLaunch, { once: true });
  try {
    signal?.throwIfAborted();
    context = await chromium.launchPersistentContext(profile, { headless: true, timeout: 30_000, ...options, channel: 'chrome', env, args: [`--use-angle=${backend}`, ...new Set([...gpuArgs, ...extraArgs])] });
    if (Number(env.MAGNA_PAGE_REST) > 0) {
      await context.addInitScript(restBetweenFrames, Number(env.MAGNA_PAGE_REST));
      const quiet = keepFanQuiet(context, Number(env.MAGNA_PAGE_REST), Number(env.MAGNA_FAN_MAX ?? 40));
      context.once('close', () => clearInterval(quiet));
    }
    const close = context.close.bind(context);
    let closing;
    context.close = (...args) =>
      (closing ??= (async () => {
        await close(...args);
        await finishOrigins?.();
        await release?.();
      })());
    signal?.throwIfAborted();
    const page = context.pages()[0];
    const renderer = await readRenderer(page);
    if (card) checkRenderer(renderer, backend, card);
    else if (renderer && !/swiftshader/i.test(renderer)) throw new Error(`Expected SwiftShader, got ${renderer}`);
    if (card) await context.addInitScript({ content: `(${guardWebGpuAdapter})(${verifyWebGpuAdapter}, ${JSON.stringify(card)});` });
    const dawnAdapter = webgpu ? await probeWebGpuAdapter(page, card) : undefined;
    renderers.set(context, { backend, card, renderer, ...(dawnAdapter && { dawnAdapter }), profile, freshProfile, chromeVersion: context.browser().version() });
    if (!freshProfile) finishOrigins = await resetCaptureStorage(context, page, profile);
    signal?.throwIfAborted();
  } catch (error) {
    try {
      if (context) await context.close();
      else await release?.();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Capture launch and cleanup both failed');
    }
    throw error;
  } finally {
    signal?.removeEventListener('abort', abortLaunch);
  }
  return context;
}

export const captureProfile = context => renderers.get(context);

async function lockCaptureProfile(profile) {
  await mkdir(profileRoot, { recursive: true });
  const lock = `${profile}.lock`;
  try {
    await mkdir(lock);
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error(`Capture profile is locked at ${lock}. Use a different --profile-worker for overlapping captures.`, { cause: error });
  }
  return () => rmdir(lock);
}

const usedPages = new WeakSet();
export async function capturePage(context) {
  const page = context.pages().find(page => page.url() === 'about:blank' && !usedPages.has(page)) ?? (await context.newPage());
  usedPages.add(page);
  return page;
}

// Keep each invocation's app state isolated, as it was with temporary Chrome profiles. GPU program and HTTP
// caches are outside these origin stores. Track frame navigations so failed runs get reset too.
async function resetCaptureStorage(context, page, profile) {
  const file = join(profile, 'capture-origins.json');
  const previous = await readFile(file, 'utf8').then(JSON.parse, error => {
    if (error.code !== 'ENOENT') throw error;
    return [];
  });
  await context.clearCookies();
  const session = await context.newCDPSession(page);
  try {
    for (const origin of previous) await session.send('Storage.clearDataForOrigin', { origin, storageTypes: 'local_storage,indexeddb,cache_storage,service_workers,file_systems' });
  } finally {
    await session.detach();
  }
  const origins = new Set();
  const save = async () => {
    const pending = `${file}.tmp`;
    await writeFile(pending, JSON.stringify([...origins]));
    await rename(pending, file);
  };
  await save();
  let saving = Promise.resolve();
  const observe = page =>
    page.on('framenavigated', frame => {
      if (!/^https?:/.test(frame.url())) return;
      const { origin } = new URL(frame.url());
      if (origins.has(origin)) return;
      origins.add(origin);
      saving = saving.then(save).catch(error => console.warn('Capture origin tracking:', error.message));
    });
  observe(page);
  context.on('page', observe);
  return async () => {
    await saving;
    await save();
  };
}

// Chromium exposes Dawn's PCI device ID with WebGPU developer features. Check every page request
// before handing out an adapter, including requests after a device loss or with a different preference.
function guardWebGpuAdapter(verify, card) {
  const gpu = navigator.gpu;
  if (!gpu) return;
  const request = gpu.requestAdapter.bind(gpu);
  Object.defineProperty(gpu, 'requestAdapter', {
    value: async options => {
      const adapter = await request(options);
      if (adapter) verify(card, adapter.info);
      return adapter;
    },
  });
}

function verifyWebGpuAdapter(card, { vendor, device, description, isFallbackAdapter } = {}) {
  if (isFallbackAdapter || !/^(?:nvidia|0x10de)$/i.test(vendor) || device?.toLowerCase().replace(/^0x/, '') !== card.device)
    throw new Error(`Expected WebGPU ${card.name} (10de:${card.device}), got ${vendor || 'unknown vendor'}/${device || 'unknown device'} ${description || ''}`.trim());
}

async function probeWebGpuAdapter(page, card) {
  // A routed secure origin exposes navigator.gpu without loading the application or contacting a server.
  const url = 'https://magna-capture.invalid/';
  await page.route(url, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
  try {
    await page.goto(url, { timeout: 15_000 });
    const info = await page.evaluate(async () => {
      let timer;
      try {
        const adapter = await Promise.race([
          navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }),
          new Promise((_, reject) => {
            // Dawn's D3D12 adapter request has taken about 60 s on the capture machine (2026-12-19).
            timer = setTimeout(() => reject(new Error('Timed out verifying the WebGPU adapter')), 120_000);
          }),
        ]);
        if (!adapter) throw new Error('WebGPU adapter unavailable');
        const { vendor, architecture, device, description, backend, isFallbackAdapter } = adapter.info;
        return { vendor, architecture, device, description, backend, isFallbackAdapter };
      } finally {
        clearTimeout(timer);
      }
    });
    verifyWebGpuAdapter(card, info);
    return info;
  } finally {
    await page.unroute(url);
    await page.goto('about:blank', { timeout: 15_000 });
  }
}

async function readRenderer(page) {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2', { powerPreference: 'high-performance' });
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  });
}

function checkRenderer(renderer, backend, card = captureGpu()) {
  if (!isCaptureRenderer(renderer, backend, card)) throw new Error(`Expected ${card.name}${backend ? ` / ANGLE ${backend}` : ''}, got ${renderer ?? 'no hardware WebGL2 renderer'}`);
}

export async function requireCaptureGpu(page) {
  const renderer = await readRenderer(page);
  const { backend, card } = captureProfile(page.context()) ?? {};
  checkRenderer(renderer, backend, card);
  return renderer;
}

export async function openV2(page, base = V2_BASE, params = {}) {
  const url = new URL(base);
  if (!url.pathname.endsWith('/v2.html')) url.pathname = url.pathname.replace(/\/$/, '') + '/v2.html';
  url.search = new URLSearchParams({ test: '1', empty: '1', lang: 'en', ...params });
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__v2Test?.ready, undefined, { timeout: 120000 });
}

export async function runV2Stage(page, stage, options) {
  const result = await page.evaluate(([stage, options]) => window.__v2Test.runStage(stage, options), [stage, options]);
  if (result.status !== 'done') throw new Error(`${stage}: ${result.error ?? result.status}`);
  return result;
}

export function assertV2Backend(report, expected) {
  for (const [part, wanted] of Object.entries(expected)) {
    const actual = report.backend?.[part];
    if (!(Array.isArray(wanted) ? wanted : [wanted]).includes(actual)) throw new Error(`${report.stage}: expected ${part} backend ${wanted}, got ${actual ?? 'unreported'}`);
  }
}

export function settleV2(page, timeout = 180000) {
  let timer;
  const frame = page.evaluate(timeout => window.__v2Test.settled({ timeout }), timeout);
  const watchdog = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`V2 did not respond to settled() after ${timeout + 10000} ms`)), timeout + 10000);
  });
  return Promise.race([frame, watchdog]).finally(() => clearTimeout(timer));
}

export async function setV2GroundVariant(page, variant) {
  const select = page.locator('select[data-setting-path="appearance.composition.ground.variant"]');
  await select.evaluate((control, wanted) => {
    if (![...control.options].some(option => option.value === wanted && !option.disabled)) throw new Error(`Ground variant unavailable: ${wanted}`);
    control.value = wanted;
    control.dispatchEvent(new Event('change', { bubbles: true }));
  }, variant);
}

export async function assertV2GroundVariant(page, variant) {
  if (!variant) return;
  const { requested, drawn } = await page.evaluate(() => ({ requested: window.__v2Test.groundVariant(), drawn: window.__v2Test.display().style }));
  if (requested !== variant || drawn !== variant) throw new Error(`Expected ground variant ${variant}, settings requested ${requested ?? 'none'}, frame drew ${drawn ?? 'none'}`);
}

/** Prepare the main settlement retained in a catalogue decor, with optional scenario overrides. */
export function prepareV2City(page, decor, overrides = {}) {
  return page.evaluate(request => window.__v2Test.prepare(request), { decor, ...overrides });
}

export function setV2Style(page, style) {
  return page.locator('#map-style').evaluate((select, wanted) => {
    if (![...select.options].some(option => option.value === wanted && !option.disabled)) throw new Error(`Map style unavailable: ${wanted}`);
    select.value = wanted;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }, style);
}

/** Starts the V2 dev server (the only one that serves /decors/*.decor) on a free port. Vite treats port 0 as unset and
 * falls back to its default port, so the port is picked here. Close `server` in finally. */
export async function startV2DevServer() {
  const [{ createServer }, { createServer: createSocket }] = await Promise.all([import('vite'), import('node:net')]);
  const socket = createSocket();
  await new Promise((resolve, reject) => socket.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = socket.address();
  await new Promise(resolve => socket.close(resolve));
  const server = await createServer({ configFile: fileURLToPath(new URL('../vite.v2.config.ts', import.meta.url)), logLevel: 'warn', server: { host: '127.0.0.1', port, strictPort: true, hmr: false, watch: null } });
  await server.listen();
  return { server, base: `http://127.0.0.1:${port}` };
}
