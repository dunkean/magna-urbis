// Lot 0 ground bench (docs/GROUND_STYLE_COMPOSITION_DESIGN.md §4.1): GPU ms per ground pass and tile, cold link and first
// draw per program, and the three planes of reference tiles, per style, on the RTX 4090 under ANGLE D3D11 and/or Vulkan.
//
//   node web/scripts/ground_bench.mjs --out <dir> [--backend d3d11|vulkan|both] [--styles satellite,render3d,...]
//        [--repeats 50] [--warmup 5] [--compile-runs 5] [--world-runs 10] [--dump 3] [--port 5381] [--compare <reference dir>]
//   node web/scripts/ground_bench.mjs --compare <reference dir> --against <dir>     (planes only, no browser)
//
// The board is web/out/gpu-bake/compare/recipe.json (or --recipe): the page generates it in Minimal (the stage wall times are
// the load gauge: a generation above 25 s means a loaded machine and invalid timings), then for each style switches the map
// to it, waits for settled(), and calls __v2Test.groundBench (web/src/render/ground/bench.ts), which bakes the style's ground
// on a WebGL2 context of its own. Output per backend: <out>/<backend>/<style>.json (raw samples and summaries),
// <out>/<backend>/planes/<style>/<level>-<x>-<y>-p<plane>.png (exact RGBA8, rows bottom-up as read), <out>/summary.json.
// --compare reports per-plane max and mean differences (in 1/255; plane 1's 16-bit height as one value) and the share of
// pixels whose largest channel differs by more than 1 % (the owner's tolerance), against the same file names under the
// reference folder.
//
// One headless Chrome page at a time, pinned with this process to cores 9-23, RTX 4090 only (adapter LUID, Vulkan device
// filter); the GPU window is taken through the shared lock and entered in BUILD_COORDINATION.md; Chrome closes in finally.
// Never wrap this script in a shell timeout. A Vite dev server of this tree serves the page (no build needed).
import { execFileSync } from 'node:child_process';
import { appendFile, mkdir, mkdtemp, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { deflateSync, inflateSync } from 'node:zlib';

const web = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 ? args[at + 1] : fallback;
};
// A style is a map preset (#map-style; a hidden preset such as illustration is added to the select) or preset/variant
// (the ground variant select of the render panel, e.g. satellite/render3d for the physical-looks family).
const DEFAULT_STYLES = 'satellite,satellite/render3d,painted-map,parchment,topographic,illustration';
const LOADED_GENERATION_MS = 25000;
const TOLERANCE = 0.01;

// --- PNG (RGBA8, filter 0) and plane comparison --------------------------------------------------------------------

const CRC = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = bytes => {
  let c = -1;
  for (const b of bytes) c = CRC[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'latin1');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function encodePng(rgba, side) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc(side * (side * 4 + 1));
  for (let y = 0; y < side; y++) rgba.copy(raw, y * (side * 4 + 1) + 1, y * side * 4, (y + 1) * side * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]);
}
/** Decodes the PNGs encodePng writes (RGBA8, filter 0 on every row). */
function decodePng(file) {
  let at = 8,
    side = 0;
  const data = [];
  while (at < file.length) {
    const length = file.readUInt32BE(at),
      type = file.toString('latin1', at + 4, at + 8);
    if (type === 'IHDR') side = file.readUInt32BE(at + 8);
    if (type === 'IDAT') data.push(file.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data)),
    rgba = Buffer.alloc(side * side * 4);
  for (let y = 0; y < side; y++) {
    if (raw[y * (side * 4 + 1)] !== 0) throw Error('Unexpected PNG filter: not a ground bench dump');
    raw.copy(rgba, y * side * 4, y * (side * 4 + 1) + 1, (y + 1) * (side * 4 + 1));
  }
  return { rgba, side };
}

async function pngFiles(dir, prefix = '') {
  const found = [];
  for (const entry of await readdir(join(dir, prefix), { withFileTypes: true }).catch(() => [])) {
    const path = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) found.push(...(await pngFiles(dir, path)));
    else if (entry.name.endsWith('.png')) found.push(path);
  }
  return found.sort();
}

/** Per plane: max and mean of the largest channel difference (in 1/255) and the share of pixels beyond 1 %. */
async function comparePlanes(reference, candidate) {
  const rows = [];
  for (const path of await pngFiles(candidate)) {
    const ref = join(reference, path);
    if (!existsSync(ref)) {
      rows.push({ path, missing: true });
      continue;
    }
    const a = decodePng(await readFile(ref)),
      b = decodePng(await readFile(join(candidate, path)));
    if (a.side !== b.side) {
      rows.push({ path, sizeMismatch: [a.side, b.side] });
      continue;
    }
    let max = 0,
      sum = 0,
      beyond = 0,
      differing = 0;
    const pixels = a.side * a.side;
    // Plane 1 holds the 16-bit height big-endian in blue/alpha (glsl/planes.glsl): compared as one value, in 1/255 units.
    const height = /-p1\.png$/.test(path);
    for (let i = 0; i < pixels; i++) {
      let d = 0;
      for (let c = 0; c < (height ? 2 : 4); c++) d = Math.max(d, Math.abs(a.rgba[i * 4 + c] - b.rgba[i * 4 + c]));
      if (height) d = Math.max(d, Math.abs(a.rgba[i * 4 + 2] * 256 + a.rgba[i * 4 + 3] - b.rgba[i * 4 + 2] * 256 - b.rgba[i * 4 + 3]) / 257);
      max = Math.max(max, d);
      sum += d;
      if (d) differing++;
      if (d / 255 > TOLERANCE) beyond++;
    }
    rows.push({ path, max: +max.toFixed(3), mean: +(sum / pixels).toFixed(4), differing: +(differing / pixels).toFixed(6), beyond1pct: +(beyond / pixels).toFixed(6) });
  }
  return rows;
}

function printComparison(rows) {
  console.log('| Plane | max /255 | mean /255 | differing | beyond 1 % |\n|---|---|---|---|---|');
  for (const r of rows) console.log(r.missing ? `| ${r.path} | missing in reference | | | |` : r.sizeMismatch ? `| ${r.path} | size ${r.sizeMismatch} | | | |` : `| ${r.path} | ${r.max} | ${r.mean} | ${(r.differing * 100).toFixed(3)} % | ${(r.beyond1pct * 100).toFixed(3)} % |`);
  const worst = Math.max(0, ...rows.filter(r => !r.missing).map(r => r.beyond1pct ?? 1));
  const missing = rows.filter(r => r.missing).length;
  if (missing) console.log(`${missing} planes have no reference (not compared).`);
  console.log(`\nWorst share beyond 1 %: ${(worst * 100).toFixed(3)} % (${worst <= TOLERANCE ? 'within' : 'OUTSIDE'} the owner's 1 % tolerance).`);
  return worst;
}

// --- Statistics ------------------------------------------------------------------------------------------------------

const quantile = (values, q) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (sorted.length - 1) * q,
    lo = Math.floor(at);
  return +(sorted[lo] + (sorted[Math.min(lo + 1, sorted.length - 1)] - sorted[lo]) * (at - lo)).toFixed(4);
};
const stats = values => ({ n: values.length, median: quantile(values, 0.5), p90: quantile(values, 0.9), min: quantile(values, 0), max: quantile(values, 1) });

function summarise(result) {
  const byPass = {};
  for (const p of result.passes) (byPass[p.pass] ??= []).push(p.ms);
  const byTile = {};
  for (const t of result.tiles) (byTile[`${t.level}/${t.x}/${t.y}`] ??= []).push(t.ms);
  // Per repeat: the sum of the tile set, then ms per tile.
  const tilesPerRepeat = Object.keys(byTile).length;
  const perRepeat = [];
  for (let i = 0; i + tilesPerRepeat <= result.tiles.length; i += tilesPerRepeat) perRepeat.push(result.tiles.slice(i, i + tilesPerRepeat).reduce((s, t) => s + t.ms, 0) / tilesPerRepeat);
  return {
    family: result.family,
    recipe: result.recipe,
    renderer: result.renderer,
    timer: result.timer,
    worldWidth: result.worldWidth,
    tilePerTileMs: stats(perRepeat),
    tiles: Object.fromEntries(Object.entries(byTile).map(([k, v]) => [k, stats(v)])),
    passes: Object.fromEntries(Object.entries(byPass).map(([k, v]) => [k, stats(v)])),
    world: Object.fromEntries(Object.entries(result.world).map(([k, v]) => [k, stats(v)])),
    compile: result.compile.map(c => ({ pass: c.pass, kind: c.kind, bytes: c.bytes, samplers: c.samplers, linkMs: stats(c.linkMs), firstDrawMs: stats(c.drawMs) })),
    compileSum: { linkMedianMs: +result.compile.reduce((s, c) => s + quantile(c.linkMs, 0.5), 0).toFixed(1), firstDrawMedianMs: +result.compile.reduce((s, c) => s + quantile(c.drawMs, 0.5), 0).toFixed(1) },
    stable: result.dumps.every(d => d.stable),
  };
}

// --- Compare only ----------------------------------------------------------------------------------------------------

if (option('--against')) {
  const worst = printComparison(await comparePlanes(resolve(option('--compare')), resolve(option('--against'))));
  process.exit(worst <= TOLERANCE ? 0 : 1);
}

// --- Browser run -----------------------------------------------------------------------------------------------------

const outDir = option('--out');
if (!outDir) throw Error('Usage: node web/scripts/ground_bench.mjs --out <dir> [--backend both] [--styles ...] [--compare <reference dir>]');
const out = resolve(outDir);
const backends = (option('--backend', 'both') === 'both' ? 'd3d11,vulkan' : option('--backend')).split(',');
if (backends.some(b => !['d3d11', 'vulkan'].includes(b))) throw Error('--backend: d3d11, vulkan or both');
const styles = option('--styles', DEFAULT_STYLES).split(',');
const port = Number(option('--port', '5381'));
const benchOptions = { repeats: Number(option('--repeats', '50')), warmup: Number(option('--warmup', '5')), compileRuns: Number(option('--compile-runs', '5')), worldRuns: Number(option('--world-runs', '10')), dump: Number(option('--dump', '3')) };
const recipe = JSON.parse(await readFile(resolve(option('--recipe', join(web, 'out/gpu-bake/compare/recipe.json'))), 'utf8'));
const cameras = JSON.parse(await readFile(join(web, 'out/gpu-bake/compare/cameras.json'), 'utf8').catch(() => '{}'));
const register = resolve(web, '../../../magna-urbis/BUILD_COORDINATION.md');
const lock = join(tmpdir(), 'magna-glsl-check.lock');
const ps = script => execFileSync('powershell.exe', ['-NoProfile', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim();

// Cores 9-23 for this process and the Chrome it launches (children inherit the affinity).
ps(`$p = Get-Process -Id ${process.pid}; $p.ProcessorAffinity = [IntPtr]0xFFFE00`);
const luid = execFileSync('powershell.exe', ['-NoProfile', '-File', join(web, 'scripts', 'find-4090.ps1')], { encoding: 'utf8', windowsHide: true }).trim();
if (!/^-?\d+,\d+$/.test(luid)) throw Error('No RTX 4090 LUID');

const stamp = () => {
  const date = new Date();
  return new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19).replace('T', ' ');
};
const logWindow = (state, note) => existsSync(register) && appendFile(register, `${stamp()} — ${state} GPU ground bench ${note}, :${port}, RTX 4090 0x2684, cores 9–23${state === 'IN PROGRESS' ? ', one headless Chrome page; hold new builds until RELEASED' : ''}.\r\n`);
const peers = () => ps(`$p = Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | Where-Object { $_.CommandLine -match '--user-data-dir=.*[\\\\/](?:magna-compare-|glsl-check-|ground-bench-)' } | Select-Object -First 1; if ($p) { $p.ProcessId } else { 'IDLE' }`);

/** An IN PROGRESS GPU window of another session (the last 3 h) without a later RELEASED of the same first three words. */
async function openGpuWindow() {
  const open = new Map();
  for (const line of (await readFile(register, 'utf8').catch(() => '')).split(/\r?\n/)) {
    const event = /^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\s+— (IN PROGRESS|RELEASED) (.+)/.exec(line);
    if (!event || event[3].startsWith('GPU ground bench')) continue;
    const key = event[3].replace(/[^\w\s-]/g, '').split(/\s+/).slice(0, 3).join(' ');
    // "RTX 4090 free", "machine free", "no process left": every earlier window is over.
    if (event[2] === 'RELEASED' && /\bfree\b|no process left/i.test(event[3])) open.clear();
    else if (event[2] === 'RELEASED') open.delete(key);
    else if (/GPU|RTX 4090|WebView2|Chrome/i.test(event[3]) && Date.now() - new Date(event[1].replace(' ', 'T')).getTime() < 3 * 3600000) open.set(key, line);
  }
  return [...open.values()].at(-1);
}

async function withGpu(note, task) {
  for (let last; ; ) {
    const busy = await openGpuWindow();
    if (!busy) break;
    if (busy !== last) console.log('Waiting on the register:', busy.slice(0, 160));
    last = busy;
    await sleep(5000);
  }
  for (let announced = false; ; ) {
    try {
      await mkdir(lock);
      break;
    } catch (error) {
      if (error.code !== 'EEXIST') throw error;
      if (!announced) console.log('Waiting for the shared GPU lock', lock);
      announced = true;
      await sleep(1000);
    }
  }
  try {
    while (peers() !== 'IDLE') await sleep(2000);
    await logWindow('IN PROGRESS', note);
    try {
      return await task();
    } finally {
      await logWindow('RELEASED', note + ', ok');
    }
  } finally {
    await rmdir(lock).catch(() => {});
  }
}

process.chdir(web);
const { createServer } = await import(pathToFileURL(join(web, 'node_modules', 'vite', 'dist', 'node', 'index.js')));
const server = await createServer({ configFile: join(web, 'vite.v2.config.ts'), logLevel: 'warn', cacheDir: join(web, 'out/.vite-ground-bench'), server: { host: '127.0.0.1', port, strictPort: true, hmr: false } });
await server.listen();
const { chromium } = await import('playwright');
const commit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: web, encoding: 'utf8' }).trim();
const dirty = execFileSync('git', ['status', '--porcelain', '--', 'src/render/ground'], { cwd: web, encoding: 'utf8' }).trim().split('\n').filter(Boolean).length;
const summary = { started: new Date().toISOString(), commit, dirtyGroundFiles: dirty, options: benchOptions, styles, backends: {} };

async function runBackend(backend) {
  const dir = join(out, backend);
  await mkdir(dir, { recursive: true });
  const profile = await mkdtemp(join(tmpdir(), 'ground-bench-'));
  const env = { ...process.env, VK_LOADER_DEVICE_ID_FILTER: '0x2684', MAGNA_GPU_DEVICE_ID: '0x2684' };
  const record = { backend, styles: {}, errors: [] };
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      headless: true,
      channel: 'chrome',
      env,
      viewport: { width: 1600, height: 1000 },
      deviceScaleFactor: 1,
      args: [`--use-angle=${backend}`, '--enable-gpu', '--ignore-gpu-blocklist', `--use-adapter-luid=${luid}`, '--disable-gpu-shader-disk-cache', '--disable-background-networking'],
    });
    const page = context.pages()[0] ?? (await context.newPage());
    page.on('pageerror', error => record.errors.length < 40 && record.errors.push(error.message.slice(0, 400)));
    await context.route(url => ['8791', '8792', '8793'].includes(url.port), route => route.abort());
    const url = new URL(`http://127.0.0.1:${port}/v2.html`);
    url.search = new URLSearchParams({ test: '1', empty: '1', lang: 'en', quality: 'full', source: 'procedural', renderer: 'webgl' });
    await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(() => window.__v2Test?.ready, undefined, { timeout: 180000 });
    record.renderer = await page.evaluate(() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      const info = gl?.getExtension('WEBGL_debug_renderer_info');
      const renderer = info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return renderer;
    });
    if (!/RTX 4090.*\(0x0*2684\)/i.test(record.renderer ?? '') || !(backend === 'vulkan' ? /Vulkan/i : /Direct3D11|D3D11/i).test(record.renderer)) throw Error('Wrong renderer ' + record.renderer);
    record.chrome = await page.evaluate(() => navigator.userAgent);
    const choose = (selector, value) =>
      page.evaluate(
        ([selector, value]) => {
          const element = document.querySelector(selector);
          if (!element) throw Error(`No ${selector}`);
          if (![...element.options].some(o => o.value === value)) element.add(new Option(value, value));
          const option = [...element.options].find(o => o.value === value);
          option.disabled = option.hidden = false;
          if (element.value !== value) {
            element.value = value;
            element.dispatchEvent(new Event('change', { bubbles: true }));
          }
        },
        [selector, value],
      );
    const select = async style => {
      const [preset, variant] = style.split('/');
      await choose('#map-style', preset);
      if (variant) await choose('[data-setting-path="appearance.composition.ground.variant"]', variant);
    };
    // The board, generated in Minimal twice: the first run loads the dev server's modules, the second one's stage wall
    // times are the load gauge.
    let generationStart;
    for (const pass of ['prime', 'gauge']) {
      await select('minimal');
      generationStart = Date.now();
      await page.evaluate(settings => window.__v2Test.loadSettings(settings), recipe);
      await select('minimal');
      record.generation = { pass };
      for (const stage of ['region', 'settlements', 'cities']) {
        const info = await page.evaluate(name => window.__v2Test.runStage(name), stage);
        if (info.status !== 'done') throw Error(`${stage}: ${info.error ?? info.status}`);
        record.generation[stage] = info.wallMs;
      }
    }
    record.load = { generationMs: Date.now() - generationStart };
    record.load.loaded = record.load.generationMs > LOADED_GENERATION_MS;
    console.log(backend, record.renderer, `generation ${(record.load.generationMs / 1000).toFixed(1)} s${record.load.loaded ? ' LOADED: timings invalid' : ''}`);
    const top = cameras['top-overview'];
    if (top) await page.evaluate(view => window.__v2Test.setView?.(view), { ...top, scale: 0.4 });
    await page.evaluate(() => window.__v2Test.settled({ timeout: 120000 }));
    for (const style of styles) {
      try {
        await select(style);
        await page.evaluate(() => window.__v2Test.settled({ timeout: 180000 }));
        const result = await page.evaluate(options => window.__v2Test.groundBench(options), benchOptions);
        const name = style.replace('/', '-');
        const planes = join(dir, 'planes', name);
        await mkdir(planes, { recursive: true });
        for (const dump of result.dumps)
          for (const [p, data] of dump.planes.entries()) await writeFile(join(planes, `${dump.level}-${dump.x}-${dump.y}-p${p}.png`), encodePng(Buffer.from(data, 'base64'), result.side));
        const stored = { ...result, dumps: result.dumps.map(({ planes: _, ...rest }) => rest) };
        const summaryOf = summarise(result);
        await writeFile(join(dir, `${name}.json`), JSON.stringify({ style, backend, load: record.load, summary: summaryOf, raw: stored }, null, 1));
        record.styles[style] = { status: 'ok', ...summaryOf };
        const passes = Object.entries(summaryOf.passes)
          .map(([k, v]) => `${k} ${v.median}`)
          .join(', ');
        console.log(`${backend} ${style} (${result.family}): tile median ${summaryOf.tilePerTileMs.median} ms p90 ${summaryOf.tilePerTileMs.p90}; link sum ${summaryOf.compileSum.linkMedianMs} ms, first draw sum ${summaryOf.compileSum.firstDrawMedianMs} ms; stable ${summaryOf.stable}\n  ${passes}`);
      } catch (error) {
        record.styles[style] = { status: 'failed', error: String(error.message ?? error).slice(0, 1000) };
        console.error(backend, style, 'FAILED', error.message);
      }
    }
  } finally {
    await context?.close().catch(error => console.error('Chrome close', error));
    await rm(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(() => {});
  }
  return record;
}

try {
  for (const backend of backends) summary.backends[backend] = await withGpu(`${backend} ${styles.join('+')}`, () => runBackend(backend));
} finally {
  await server.close();
}
summary.ended = new Date().toISOString();
await mkdir(out, { recursive: true });
await writeFile(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
if (option('--compare')) {
  const reference = resolve(option('--compare'));
  let worst = 0;
  for (const backend of backends) {
    console.log(`\n## Planes against ${reference} (${backend})`);
    const rows = await comparePlanes(join(reference, backend, 'planes'), join(out, backend, 'planes'));
    summary.backends[backend].comparison = rows;
    worst = Math.max(worst, printComparison(rows));
  }
  await writeFile(join(out, 'summary.json'), JSON.stringify(summary, null, 1));
  process.exitCode = worst <= TOLERANCE ? 0 : 1;
}
