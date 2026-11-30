// From web/: node scripts/sheets/run.mjs <village-sel|village2k|village|ville|riviere> [ids,comma|all]
// Each culture sits in its climate zone (biome decors city-<zone>-<coast|river>-s, web/scripts/export_decors.mjs --set biome).
// Views rotate through composition presets. OUTDIR is absolute or relative to the repo root; OPTS is a comma list of Reddit checkbox keys.
import { launchV2Chrome } from '../v2_browser_driver.mjs';
import { writeFileSync, readFileSync, mkdirSync, existsSync, statSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolve, join, sep } from 'node:path';
import { shootV2 } from './v2drive.mjs';
const HERE = fileURLToPath(new URL('.', import.meta.url));
const ROOT = resolve(HERE, '../../out/planches-styles-v7');
// Enforce the machine budget before creating browser children. One live runner owns this lock.
if (process.platform === 'win32') execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${process.pid}).ProcessorAffinity = ${process.env.AFFINITY || '0xFFFE00'}`]);
// V7REGEN=1 (full regeneration, regen.mjs): one row per process, V7ROW = {decorId, season, styles[]} from regen-plan.json.
// The launcher holds .regen.lock and owns the machine budget, so the per-runner lock is skipped.
const REGEN = process.env.V7REGEN === '1' ? JSON.parse(process.env.V7ROW) : null;
const LOCK = join(ROOT, '.runner.lock');
mkdirSync(ROOT, { recursive: true });
if (REGEN) {
  /* budget owned by regen.mjs */
} else if (existsSync(LOCK)) {
  const owner = Number(readFileSync(LOCK, 'utf8'));
  let alive = true;
  try {
    process.kill(owner, 0);
  } catch (e) {
    if (e.code === 'ESRCH') alive = false;
  }
  if (alive) throw new Error(`Runner already active: PID ${owner}`);
  unlinkSync(LOCK);
}
if (!REGEN) {
  writeFileSync(LOCK, String(process.pid), { flag: 'wx' });
  process.on('exit', () => {
    if (existsSync(LOCK) && readFileSync(LOCK, 'utf8') === String(process.pid)) unlinkSync(LOCK);
  });
}
const engine = resolve(ROOT, '../engine/magna-urbis-local.exe');
const engineStat = process.env.CACHE !== '0' ? statSync(engine, { throwIfNoEntry: false }) : undefined;
const CACHE = !!engineStat;
const ENGINE_ID = engineStat ? `${engineStat.size}:${engineStat.mtimeMs}` : undefined;
const CACHE_DIR = resolve(ROOT, '../v7-world-cache');
if (CACHE) mkdirSync(CACHE_DIR, { recursive: true });
const sha256 = value => createHash('sha256').update(value).digest('hex');
/** Raster uploads and retained urban/parent sessions must reach the engine.
 * /settlements is read-only: key its session by exact terrain content; id is only an echoed correlation id.
 * Stateless house calls have no normalization. Unknown protocols fail open, uncached. */
async function installWorldCache(page) {
  const rasters = new Map();
  await page.route(
    url => ['127.0.0.1', 'localhost'].includes(url.hostname) && url.port === '8791',
    async route => {
      const request = route.request();
      if (request.method() !== 'POST') return route.continue();
      const stats = page.cacheStats;
      const bypass = reason => {
        if (stats) stats.bypasses[reason] = (stats.bypasses[reason] ?? 0) + 1;
        return route.continue();
      };
      if (!CACHE) return bypass('disabled');
      const path = new URL(request.url()).pathname,
        bytes = request.postDataBuffer();
      if (path === '/raster' && bytes?.length > 4) {
        try {
          const n = bytes.readUInt32LE(0),
            header = JSON.parse(bytes.subarray(4, 4 + n).toString());
          const { session, ...terrain } = header;
          const hash = createHash('sha256')
            .update(JSON.stringify(terrain))
            .update(bytes.subarray(4 + n))
            .digest('hex');
          // Install only after a successful upload; a replayed upload must never hide missing engine state.
          const response = await route.fetch({ timeout: 600000 });
          if (response.ok()) rasters.set(session, hash);
          if (stats) stats.bypasses['raster-upload'] = (stats.bypasses['raster-upload'] ?? 0) + 1;
          return route.fulfill({ response });
        } catch {
          return bypass('unrecognized-raster');
        }
      }
      let body;
      try {
        body = JSON.parse(bytes.toString());
      } catch {
        return bypass('non-json');
      }
      let keyed = bytes,
        correlate = false;
      if (path === '/settlements') {
        const raster = rasters.get(body.session);
        if (!raster) return bypass('unknown-raster-session');
        const { id, session, ...input } = body;
        keyed = JSON.stringify({ ...input, terrainSha256: raster });
        correlate = true;
      } else if (!/^\/houses\/(catalogue|preflight|generate|placement|plans|realize-plan|enrich|style-index|assemble-pair|unpack-assembly|realize-assembly|plan-parent-batch|unpack-parent|unpack-parent-batch|realize-parent)$/.test(path)) {
        return bypass(path === '/urban' ? `retained-urban:${body.kind}` : `stateful-or-unknown:${path}`);
      }
      const key = sha256(Buffer.concat([Buffer.from(`${ENGINE_ID}\n${path}\n`), Buffer.from(keyed)]));
      const file = join(CACHE_DIR, `${key}.json`),
        started = Date.now();
      const fulfill = entry => {
        let responseBody = Buffer.from(entry.body, 'base64');
        if (correlate) {
          const value = JSON.parse(responseBody.toString());
          value.id = body.id;
          responseBody = Buffer.from(JSON.stringify(value));
        }
        // Playwright returns decoded bodies. Drop wire encoding/length so a stored body is never decoded twice.
        const headers = { ...entry.headers };
        delete headers['content-encoding'];
        delete headers['content-length'];
        delete headers['transfer-encoding'];
        return route.fulfill({ status: entry.status, headers, body: responseBody });
      };
      let saved;
      try {
        if (existsSync(file)) saved = JSON.parse(readFileSync(file, 'utf8'));
      } catch {
        /* Corrupt cache is a miss. */
      }
      if (saved) {
        if (stats) {
          stats.hits++;
          stats.hitMs += Date.now() - started;
        }
        return fulfill(saved);
      }
      if (stats) stats.misses++;
      const response = await route.fetch({ timeout: 600000 });
      const payload = await response.body(),
        headers = response.headers();
      if (stats) stats.fetchMs += Date.now() - started;
      const entry = { status: response.status(), headers, body: payload.toString('base64') };
      // Do not retain transient HTTP/application errors, or an unexpectedly streamed protocol.
      const streamed = /event-stream|ndjson/.test(headers['content-type'] ?? '');
      let error = false;
      try {
        error = !!JSON.parse(payload.toString()).error;
      } catch {}
      if (response.ok() && !streamed && !error) writeFileSync(file, JSON.stringify(entry));
      return fulfill(entry);
    },
  );
}
const PARAMS = Object.fromEntries(
  (process.env.PARAMS ?? '')
    .split(',')
    .filter(Boolean)
    .map(s => {
      const i = s.indexOf('=');
      if (i < 1) throw new Error(`Invalid PARAMS: ${s}`);
      return [s.slice(0, i).trim(), s.slice(i + 1).trim()];
    }),
);
// Hybrid place: the style sheet as JSON (its commas cannot go through PARAMS).
if (process.env.STYLE_SHEET) PARAMS.styleSheet = process.env.STYLE_SHEET;
const OPTS = [
  ...new Set(
    (process.env.OPTS ?? '')
      .split(',')
      .map(s => s.trim())
      .filter(Boolean),
  ),
];
const scale = process.argv[2] ?? 'village';
// camps: the ring and nomad camp grammars at 1500 (no 10k version), village views.
const CAMPS = scale === 'camps';
const CAMP_LIST = ['nomad-camp', 'inuit-camp', 'siberian-camp', 'mongol-ordu', 'native-plains', 'kraal'];
// utility: one activity site (programme intent `activity`, template = the id before `--`) as the whole place, village views; rows and their biome map are in utility.json.
const UTILITY = scale === 'utility';
const UTIL = UTILITY ? JSON.parse(readFileSync(join(HERE, 'utility.json'), 'utf8')) : [];
const VILLAGE2K = scale === 'village2k';
const SELECTED = scale === 'village-sel' || VILLAGE2K;
const ENVIRONMENTS = JSON.parse(readFileSync(join(HERE, 'environments.json'), 'utf8'));
const TOWN = !['village', 'village-sel', 'village2k'].includes(scale) && !CAMPS && !UTILITY;
const RIVER = scale === 'riviere';
const FORMS = scale === 'formes'; // 20k on a wide plain, footprint family forced: ids are `family--culture`
const OUT =
  join(process.env.OUTDIR ? resolve(HERE, '../../..', process.env.OUTDIR) : ROOT, VILLAGE2K ? 'village-2k' : FORMS ? 'formes-20k' : UTILITY ? 'utility' : CAMPS ? process.env.SUBDIR || 'camps-1500' : RIVER ? 'ville-10k-riviere' : TOWN ? 'ville-10k' : 'village-500') + sep;
mkdirSync(OUT, { recursive: true });
// Ruins row: `culture@state` ids set the settlement condition (programme state) before the quarters; necropolis and giant-hold keep their own ids.
const RUIN_ROW = ['european-organic@ruined', 'european-organic@abandoned'];
const ALL = SELECTED
  ? ENVIRONMENTS.filter(e => e.scale === scale).map(e => e.culture)
  : FORMS
    ? JSON.parse(readFileSync(join(HERE, 'forms.json'), 'utf8'))
    : UTILITY
      ? UTIL.map(u => u.id)
      : CAMPS
        ? CAMP_LIST
        : [...JSON.parse(readFileSync(join(HERE, 'cultures.json'), 'utf8')), ...(scale === 'village' ? RUIN_ROW : [])];
const SKIP10K = {
  'nomad-camp': 'nomadic camp',
  'inuit-camp': 'seasonal camp',
  'siberian-camp': 'nomadic camp',
  'mongol-ordu': 'nomadic ordu',
  kraal: 'ring camp / hamlet-only grammar',
  'native-plains': 'tipi camp',
  'pnw-plank-village': 'single-phase plank village',
  'guarani-village': 'single-phase village',
  'budj-bim': 'single-phase dispersed settlement',
  'maori-pa': 'single-phase hillfort village',
  'myconid-colony': 'single-phase colony',
  halfling: 'hamlet / yards only',
};
const ZONES = {
  temperate:
    'european-organic bastide flemish-cloth-town celtic-oppidum barbarian-celtic elven halfling gnomish wizard-city japanese-jokamachi native-iroquoian maori-pa industrial-victorian haussmannian garden-city european-contemporary eco-city japanese-contemporary cyberpunk solarpunk',
  mediterranean: 'roman-core byzantine-greek italian-comune al-andalus levantine-tell ottoman mediterranean-modern american-suburbia latin-american-grid north-african-contemporary middle-eastern-contemporary australian-suburban',
  continental: 'hanseatic rynek-town russian-kremlin chinese korean necropolis american-grid belle-epoque art-deco-metropolis soviet-socialist chinese-megacity korean-high-rise post-socialist-european dieselpunk dystopian-brutalism',
  nordic: 'barbarian barbarian-norse norse-ringfort pnw-plank-village giant-hold slavic-gord',
  alpine: 'dwarven duergar-hold caucasian-highland himalayan-terraces newar inca ethiopian-highland drow-enclave',
  arctic: 'inuit-camp siberian-camp',
  steppe: 'mongol-ordu native-plains nomad-camp orcish goblin-warren persian post-apocalyptic-ruins',
  desert: 'medina egyptian-planned nubian-fortified mesopotamian oasis-caravan ksar-oasis hadhrami-tower native-pueblo indus-planned gulf-contemporary atompunk-retrofuturist corporate-arcology futuristic-space-colony',
  savanna: 'sahel hausa-kano kraal great-zimbabwe yoruba swahili-stone-town rajput-fort indian-temple dravidian-temple bagan modernist-functionalist informal-urban-expansion south-asian-metropolis sub-saharan-african-metropolis',
  tropical: 'maya khmer javanese-courts vietnamese-citadel guarani-village myconid-colony global-high-rise southeast-asian-tropical latin-american-hillside biopunk-organic-city',
  wetland: 'venetian-lagoon stilt-town merfolk-tidal mississippian budj-bim',
  snow: 'tibetan-monastery aztec', // high mountains with snow
  swamp: 'lizardfolk-swamp',
};
const CULTURES = JSON.parse(readFileSync(join(HERE, 'cultures.json'), 'utf8'));
const ZONE = c => {
  const u = UTIL.find(x => x.id.split('--')[1] === c);
  if (u) return u.zone;
  const z = Object.keys(ZONES).find(k => ZONES[k].split(' ').includes(c));
  if (!z) throw new Error(`No climate zone for culture ${c}`);
  return z;
};
for (const c of CULTURES) ZONE(c);
const UROW = id => UTIL.find(x => x.id === id);
const MAP = c => `city-${ZONE(c)}-coast-s`,
  RIVERMAP = c => `city-${ZONE(c)}-river-s`;
const SITES = { 'tibetan-monastery': 'spur', aztec: 'hilltop', 'lizardfolk-swamp': RIVER ? 'bridge' : 'lakeshore' };
// Villages alternate between the coast and the river map of their zone.
const VILLAGEMAP = c => (CULTURES.indexOf(c) % 2 ? MAP(c) : RIVERMAP(c));
// Composition presets (web/src/ui/compositionControls.ts STYLE_ENTRIES). The former 'natural' and 'plan' presets no longer exist on
// either page: 'natural' is the repainted satellite (satellite-2), 'plan' the cadastre.
const RENDERS = process.env.RENDERS ? process.env.RENDERS.split(',') : ['parchment', 'satellite-2', 'cadastre', 'atlas', 'topographic', 'atlas-night'];
const RENDERS_3D = process.env.RENDERS_3D ? process.env.RENDERS_3D.split(',') : ['satellite-2', 'parchment'];
// FLAT3D=1: only the sheet's "3D plat" view (whole town, 0.72 rad pitch, draped map flat), into report-flat3d.json.
const FLAT3D = process.env.FLAT3D === '1';
// ONLY_VIEWS=2d-core,3d-near keeps only those views (working review shots).
const onlyViews = views => (process.env.ONLY_VIEWS ? views.filter(v => process.env.ONLY_VIEWS.split(',').includes(v)) : views);
const VIEWS_2D = onlyViews(FLAT3D ? [] : TOWN ? ['2d', '2d-core', '2d-b'] : ['2d', '2d-b']),
  VIEWS_3D = onlyViews(FLAT3D ? ['3d-flat'] : TOWN ? (process.env.NO_NEAR ? ['3d'] : ['3d', '3d-near']) : ['3d', '3d-b']); // NO_NEAR: skip the close-up (elven 10k freezes the page there)
const only = process.argv[3] && process.argv[3] !== 'all' ? process.argv[3].split(',') : undefined;
const CONC = Math.max(1, Math.min(6, Math.floor(Number(process.env.CONC ?? 1) || 1))); // Pages in parallel, hard cap 6 (user, 2026-11-04): 14 WebGL pages wedged the NVIDIA driver (2026-11-03). Run one runner at a time; runner pinned to cores 9–23 below.
const REPORT = REGEN ? `${OUT}rows${sep}${REGEN.id.replace(/[^A-Za-z0-9_.-]/g, '_')}.json` : `${OUT}${FLAT3D ? 'report-flat3d' : process.env.OUTDIR ? 'report' : only ? 'report-partial' : 'report'}.json`;
if (REGEN) mkdirSync(join(OUT, 'rows'), { recursive: true });
const RESUME = process.env.RESUME === '1' && existsSync(REPORT);
const kept = RESUME ? JSON.parse(readFileSync(REPORT, 'utf8')).filter(x => x.ok && x.runnerVersion === 8 && JSON.stringify([...(x.options ?? [])].sort()) === JSON.stringify([...OPTS].sort()) && JSON.stringify(x.parameters ?? {}) === JSON.stringify(PARAMS)) : [];
const list = (only ?? ALL).filter(c => !(TOWN && !FORMS && SKIP10K[c]) && !kept.some(k => k.style === c));
// One browser per page: each has its own GPU process (one shared browser serialised all pages' GPU work).
const browsers = [];
const T = Number(process.env.T_MS) || (TOWN ? 600000 : CAMPS ? 300000 : 180000);
const report = [...kept];
async function one(p, id) {
  const [family, styled] = FORMS ? id.split('--') : UTILITY ? [id.split('--')[0], id.split('--')[1]] : [null, id],
    [culture, state] = styled.split('@');
  const environment = ENVIRONMENTS.find(e => e.scale === scale && e.culture === culture);
  const t0 = Date.now(),
    r = {
      runnerVersion: 8,
      style: id,
      scale: process.env.POP || (VILLAGE2K ? '2000' : FORMS ? '20000' : UTILITY ? '500' : TOWN ? '10000' : CAMPS ? '1500' : '500'),
      zone: ZONE(culture),
      map: REGEN?.decorId || process.env.MAPOVR || environment?.map || (UTILITY ? `city-${UROW(id).zone}-${UROW(id).site}-s` : FORMS || RIVER ? RIVERMAP(culture) : TOWN ? MAP(culture) : VILLAGEMAP(culture)),
      options: [],
    };
  p.cacheStats = r.cache = { enabled: CACHE, engine: ENGINE_ID, hits: 0, misses: 0, bypasses: {}, hitMs: 0, fetchMs: 0 };
  r.timings = {};
  // Selected rows cover all six 2D presets in each scale.
  const base = SELECTED ? ALL.indexOf(id) * 2 : (FORMS || UTILITY ? ALL.indexOf(id) : CULTURES.indexOf(culture)) + (FORMS || UTILITY ? 0 : RIVER ? 2 : TOWN ? 1 : CAMPS ? 3 : 0);
  r.renders = Object.fromEntries([...VIEWS_2D.map((v, k) => [v, RENDERS[(base + k) % RENDERS.length]]), ...VIEWS_3D.map((v, k) => [v, RENDERS_3D[(base + k) % RENDERS_3D.length]])]);
  // Regeneration: the plan gives one composition preset per view (2D then 3D, in view order) and one season per row.
  if (REGEN) {
    const views = [...VIEWS_2D, ...VIEWS_3D];
    if (REGEN.styles.length < views.length) throw new Error(`V7ROW has ${REGEN.styles.length} styles for ${views.length} views`);
    if (REGEN.zone && REGEN.zone !== r.zone && !UTILITY) throw new Error(`Plan zone ${REGEN.zone} differs from ZONES ${r.zone} for ${culture}`);
    r.renders = Object.fromEntries(views.map((v, k) => [v, REGEN.styles[k]]));
    Object.assign(r, { season: REGEN.season, relief: REGEN.source, decor: REGEN.decorId, regenKey: REGEN.key });
  }
  const sleep = ms => p.waitForTimeout(ms);
  const mark = name => {
    r.timings[name] = Date.now() - t0;
  };
  // A Rust site search (site archetype + framing edge margin) when the row has an environment, is a town or a site culture; else the decor's own position.
  const placement = { auto: !!(environment || TOWN || SITES[culture]), site: environment?.site ?? SITES[culture] ?? (RIVER || FORMS ? 'bridge' : 'harbor') };
  try {
    await shootV2({ p, id, r, culture, OUT, T, VIEWS_2D, VIEWS_3D, FLAT3D, TOWN, CAMPS, UTILITY, FORMS, family, state, OPTS, PARAMS, REGEN, placement, environment, watchView, mark, sleep, t0 });
    r.ok = r.count > 0 && !r.stuck;
  } catch (e) {
    r.ok = false;
    r.error = String(e.message).slice(0, 200);
  }
  r.ms = Date.now() - t0;
  console.log(JSON.stringify({ style: id, ok: r.ok, count: r.count, ms: r.ms, page: 'v2.html', cache: r.cache, error: r.error }));
  return r;
}
const VIEW_MS = Number(process.env.VIEW_MS) || 240000;
const later = ms => new Promise(res => setTimeout(res, ms));
/** Runs one view under a watchdog. Returns true when it finished. On a stuck view: logs whether the main thread spins
 * (Debugger.pause stack) or idles (busy elements, ground variant), writes <id>-<view>.stuck.cpuprofile and a last frame. */
async function watchView(p, id, v, r, work, frame = '.map-area') {
  // Every CDP call is bounded: an unresponsive page must reach the STUCK report, not hang here before the timer starts.
  const within = (promise, ms) => {
    let timer;
    return Promise.race([
      promise.catch(() => undefined),
      new Promise(res => {
        timer = setTimeout(res, ms);
      }),
    ]).finally(() => clearTimeout(timer));
  };
  const cdp = (p.cdp ??= await within(p.context().newCDPSession(p), 5000));
  const bounded = (m, a, ms = 5000) => cdp && within(cdp.send(m, a), ms);
  const profiling = !!cdp && !process.env.NO_PROFILER;
  if (profiling) {
    await bounded('Profiler.enable');
    await bounded('Profiler.setSamplingInterval', { interval: 4000 });
    await bounded('Profiler.start');
  }
  let timer;
  const job = work();
  const outcome = await Promise.race([
    job.then(() => 'ok'),
    new Promise(res => {
      timer = setTimeout(() => res('stuck'), VIEW_MS);
    }),
  ])
    .catch(async error => {
      if (profiling) await bounded('Profiler.stop');
      throw error;
    })
    .finally(() => clearTimeout(timer));
  if (outcome === 'ok') {
    if (profiling) await bounded('Profiler.stop');
    return true;
  }
  job.catch(() => {}); // the abandoned view settles (or not) on its own
  const mainThread = !cdp ? 'unknown' : (await bounded('Runtime.evaluate', { expression: '1' }, 3000)) ? 'idle' : 'busy';
  let stack = [];
  if (mainThread === 'busy') {
    await bounded('Debugger.enable');
    const paused = new Promise(res => cdp.once('Debugger.paused', ev => res(ev.callFrames.slice(0, 20).map(f => `${f.functionName || '(anon)'} ${f.url.replace(/^https?:\/\/[^/]+\//, '').replace(/\?.*$/, '')}:${f.location.lineNumber + 1}`))));
    await bounded('Debugger.pause');
    stack = (await within(paused, 10000)) ?? ['(no pause within 10 s: busy outside JS)'];
    await bounded('Debugger.resume');
    await bounded('Debugger.disable');
  }
  const state =
    mainThread !== 'idle'
      ? undefined
      : await within(
          p.evaluate(() => ({
            busy: [...document.querySelectorAll('[aria-busy="true"]')].map(e => e.id || e.className || e.tagName),
            ground: document.querySelector('[data-ground-variant]')?.dataset.groundVariant,
            renderer: document.querySelector('canvas[data-renderer]')?.dataset.renderer,
            display: window.__v2Test?.display(),
          })),
          10000,
        );
  const profile = profiling ? (await bounded('Profiler.stop', undefined, 30000))?.profile : undefined;
  r.stuck = { view: v, afterMs: VIEW_MS, mainThread, stack, state };
  if (profile) writeFileSync(`${OUT}${id}-${v}.stuck.cpuprofile`, JSON.stringify(profile));
  console.log(`STUCK ${id} ${v} after ${VIEW_MS / 1000}s, main thread ${mainThread}${stack.length ? `\n  ${stack.join('\n  ')}` : state ? ` ${JSON.stringify(state).slice(0, 400)}` : ''}`);
  return false;
}
// Root cause of the "shot on another, empty site" flake: vite HMR full-reloads every open page when another agent saves a file under web/src, and a reload loses the prepared town.
// Each page gets its own context, the vite HMR socket is inerted, and any later navigation is recorded (guard below fails the shot and the retry runs on a fresh page).
async function newPage() {
  const b = await launchV2Chrome();
  browsers.push(b);
  const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 }, locale: 'en-US' });
  await ctx.addInitScript(() => {
    window.__v7WasmTimings = [];
    const Worker0 = window.Worker;
    window.Worker = new Proxy(Worker0, {
      construct(t, a) {
        const worker = new t(...a);
        worker.addEventListener('message', ({ data }) => {
          if (data?.wasm) window.__v7WasmTimings.push({ worker: String(a[0]).split('/').pop(), ms: data.ms, wasm: data.wasm });
        });
        return worker;
      },
    });
    const W = window.WebSocket;
    window.WebSocket = new Proxy(W, {
      construct(t, a) {
        if (String(a[1]).includes('vite-hmr')) {
          const e = new EventTarget();
          e.send = e.close = () => {};
          e.readyState = 3;
          return e;
        }
        return new t(...a);
      },
    });
  });
  const p = await ctx.newPage();
  p.navs = 0;
  await installWorldCache(p);
  if (process.env.CAPTURE) {
    let k = 0;
    const t0 = Date.now(),
      started = new Map();
    p.on('request', q => {
      if (q.method() !== 'POST' || !q.url().includes(':8791/')) return;
      try {
        const n = ++k,
          body = JSON.parse(q.postDataBuffer().toString());
        started.set(q, [n, Date.now()]);
        writeFileSync(`${process.env.CAPTURE}.r${n}.${body.kind ?? 'x'}.json`, JSON.stringify(body));
        console.log('REQ', n, q.url().slice(-40), body.kind, `${Math.round((Date.now() - t0) / 1000)}s`);
      } catch {}
    });
    p.on('requestfinished', q => {
      const s0 = started.get(q);
      if (s0) console.log('DONE', s0[0], `${((Date.now() - s0[1]) / 1000).toFixed(1)}s`);
    });
    p.on('requestfailed', q => {
      const s0 = started.get(q);
      if (s0) console.log('FAIL', s0[0], q.failure()?.errorText);
    });
  }
  p.on('crash', () => console.log('PAGE CRASHED'));
  if (process.env.PAGE_LOG) {
    p.on('pageerror', e => console.log('PAGEERROR', String(e.message).slice(0, 300)));
    p.on('console', m => {
      if (process.env.PAGE_LOG === 'all' || m.type() === 'error' || m.type() === 'warning') console.log('CONSOLE', m.type(), m.text().slice(0, 600));
    });
    p.on('response', res => {
      if (res.status() >= 400)
        res.text().then(
          t => console.log('HTTP', res.status(), res.url().slice(0, 120), t.slice(0, 600)),
          () => console.log('HTTP', res.status(), res.url().slice(0, 120)),
        );
    });
  }
  p.on('load', () => {
    p.navs++;
  }); // full document loads only (hash/pushState changes do not fire it)
  const close = p.close.bind(p);
  p.close = async o => {
    await close(o).catch(() => {});
    await ctx.close().catch(() => {});
    await b.close().catch(() => {});
  };
  return p;
}
const queue = [...list];
let failures = 0,
  aborted = false;
// One engine per worker when ENGINES lists several ports (the engine serialises requests).
const ENGINE_PORTS = (process.env.ENGINES ?? '8791').split(',').map(Number);
try {
  const port = ENGINE_PORTS[0];
  let p = await newPage();
  p.engine = port;
  p.on('pageerror', e => console.log('PAGEERR', e.message));
  for (let id; (id = queue.shift());) {
    if (aborted) break;
    let r = await one(p, id);
    // A stuck view (r.stuck) is not retried: its views are captured or logged, and the possibly wedged page is replaced.
    if (!r.ok || r.stuck) {
      await Promise.race([p.close().catch(() => {}), later(30000)]);
      p = await newPage();
      p.engine = port;
      p.on('pageerror', e => console.log('PAGEERR', e.message));
      if (!r.stuck && process.env.RETRY !== '0') {
        r = await one(p, id);
        r.retried = true;
      }
    }
    if (r.ok || r.stuck) failures = 0;
    else if (++failures >= 8) {
      aborted = true;
      console.log('ABORT: 8 consecutive failures');
    }
    report.push(r);
    writeFileSync(REPORT, JSON.stringify(report, null, 1));
  }
  if (TOWN && !only) writeFileSync(`${OUT}skipped.json`, JSON.stringify(SKIP10K, null, 1));
} finally {
  await Promise.all(browsers.map(b => b.close().catch(() => {})));
}

if (aborted) process.exit(2);
process.exit(0); // a lingering browser handle once kept node alive for hours
