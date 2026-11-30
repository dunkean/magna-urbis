// From web/: node scripts/sheets/megapoles.mjs [ids,comma|all]
// 150k megacities (and, with `pop: '1000000'`, the three towns of 1,000,000 inhabitants, 2026-11-14) on 16 km maps: 5 views (far, 2 mid, 2 near) × 3 2D renders (real = painted ground + blended roads, v1 = Carte V1 parchment, v2 = standard parchment).
import { capturePage, launchV2Chrome, openV2, require4090, runV2Stage, settleV2 } from '../v2_browser_driver.mjs';
import { V2_BASE, V2_MAP_ONLY_CSS } from './v2drive.mjs';
import { writeFileSync, readFileSync, mkdirSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { hideOverlays } from './shot-frame.mjs';
import { fileURLToPath } from 'node:url';
const HERE = fileURLToPath(new URL('.', import.meta.url));
// V7REGEN=1 (regen.mjs): one city per process, V7ROW = {id, decorId, season, styles[5]}; OUTDIR as in run.mjs (repo-root relative).
const REGEN = process.env.V7REGEN === '1' ? JSON.parse(process.env.V7ROW) : null;
if (REGEN && process.platform === 'win32') execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${process.pid}).ProcessorAffinity = ${process.env.AFFINITY || '0xFFFE00'}`]);
// Biome follows the culture; every city is multi-core (footprint nuclei); hybrids use the second influence (mixCulture).
export const CITIES = [
  { id: 'european-organic', culture: 'european-organic', map: 'city-temperate-river-l', site: 'bridge', fp: { nuclei: 3, separation: 1.6 } },
  { id: 'chinese', culture: 'chinese', map: 'city-continental-river-l', site: 'bridge', fp: { nuclei: 2, separation: 1.5 } },
  { id: 'aztec', culture: 'aztec', map: 'city-wetland-river-l', site: 'lakeshore', fp: { nuclei: 2, separation: 1.4 } },
  { id: 'wizard-city+elven', culture: 'wizard-city', mix: { mixCulture: 'elven', mixMode: 'phases', mixShare: 0.55 }, map: 'city-temperate-river-l', site: 'bridge', fp: { nuclei: 4, separation: 2.2, irregularity: 0.5 } },
  { id: 'persian+medina', culture: 'persian', mix: { mixCulture: 'medina', mixMode: 'sectors', mixShare: 0.45 }, map: 'city-desert-river-l', site: 'bridge', fp: { family: 'lobed', nuclei: 4, separation: 2.6, grossDensity: 45, cohesion: 0.35, satellites: 0.6 } },
  // 1,000,000 inhabitants: extent radius 4.5 km (settlements::extent_radius), so a 16 km map holds it with the framed edge margin below (0.13 of the width).
  // Fewer cores and a tighter separation than the 150k rows: the whole built area has to stay inside the map. Needs the generation performance round (est. 12-20 min a stage before it).
  { id: 'european-organic-1m', pop: '1000000', culture: 'european-organic', map: 'city-temperate-river-l', site: 'bridge', fp: { nuclei: 3, separation: 1.4 } },
  { id: 'chinese-1m', pop: '1000000', culture: 'chinese', map: 'city-continental-river-l', site: 'bridge', fp: { nuclei: 2, separation: 1.3 } },
  { id: 'american-grid-1m', pop: '1000000', culture: 'american-grid', map: 'city-continental-river-l', site: 'bridge', fp: { nuclei: 2, separation: 1.3 } },
];
const POP_OF = c => c.pop ?? '150000';
if (REGEN) {
  const c = CITIES.find(x => x.id === REGEN.id);
  if (!c) throw new Error(`Unknown megacity ${REGEN.id}`);
  c.map = REGEN.decorId;
}
const selection = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const only = selection && selection !== 'all' ? selection.split(',') : undefined;
// Without an explicit list, only the 150k cities run (the 1M ones are selected by id or by regen.mjs --sections mega1m).
const list = CITIES.filter(c => (only ? only.includes(c.id) : !c.pop));
if (new Set(list.map(POP_OF)).size > 1) throw new Error('Run the 150k and the 1M cities in separate processes (separate output folders)');
const root = process.env.OUTDIR ? resolve(HERE, '../../..', process.env.OUTDIR) : resolve(HERE, '../../out/planches-styles-v7');
const OUT = `${root}/${POP_OF(list[0] ?? CITIES[0]) === '1000000' ? 'megapoles-1m' : 'megapoles-150k'}/`.replaceAll(String.fromCharCode(92), '/');
mkdirSync(OUT, { recursive: true });
const browser = await launchV2Chrome({ viewport: { width: 1400, height: 1000 } });
const T = Number(process.env.MEGA_T ?? 2400000);
const RENDERS = ['parchment', 'satellite-2', 'cadastre', 'atlas', 'topographic'];
const ROWFILE = REGEN && `${OUT}rows/${REGEN.id.replace(/[^A-Za-z0-9_.-]/g, '_')}.json`;
if (REGEN) mkdirSync(`${OUT}rows`, { recursive: true });
const report = REGEN ? [] : existsSync(`${OUT}report${process.env.TAG ? '-' + process.env.TAG : ''}.json`) ? JSON.parse(readFileSync(`${OUT}report${process.env.TAG ? '-' + process.env.TAG : ''}.json`, 'utf8')).filter(r => !list.some(c => c.id === r.style)) : [];
async function one(p, c) {
  const POP = POP_OF(c),
    t0 = Date.now(),
    r = { style: c.id, culture: c.culture, mix: c.mix, scale: POP, map: c.map, fp: c.fp, views: {} };
  const log = message => console.log(`[${c.id}] ${Math.round((Date.now() - t0) / 1000)}s ${message}`);
  try {
    await openV2(p, V2_BASE(), { quality: 'full', profile: 'local', localServer: `http://127.0.0.1:${p.engine}` });
    r.renderer = await require4090(p);
    const request = {
      decor: c.map,
      culture: c.culture,
      population: Number(POP),
      autoPosition: true,
      site: c.site,
      footprint: c.fp,
      mix: c.mix && { culture: c.mix.mixCulture, mode: c.mix.mixMode, share: c.mix.mixShare },
      edgeMargin: process.env.MEGA_EDGE_MARGIN ? Number(process.env.MEGA_EDGE_MARGIN) : undefined,
      architecture: process.env.V7_MEGA_ARCHITECTURE || 'silhouette',
      options: (process.env.EXTRA_OPTS ?? '').split(',').filter(Boolean),
    };
    r.applied = await p.evaluate(request => window.__v2Test.prepare(request), request);
    r.edgeMargin = r.applied.edgeMargin;
    r.stages = {};
    for (const stage of ['region', 'settlements', 'city-quarters', 'city-parcels', 'city-programme', 'city-buildings']) {
      const result = await bounded(runV2Stage(p, stage), T, stage);
      r.stages[stage] = result;
      log(`${stage} ${result.wallMs} ms ${JSON.stringify(result.counts)}`);
    }
    const result = r.stages['city-buildings'];
    r.bstat = result.buildings;
    r.count = result.counts.buildings;
    if (!(r.count > 0)) throw new Error('No buildings at shot');
    r.site = (await p.evaluate(() => window.__v2Test.summary())).town;
    await p.addStyleTag({ content: V2_MAP_ONLY_CSS });
    r.probe = await p.evaluate(async () => {
      const { layouts } = await window.__v2Test.cityProbe();
      const L = layouts?.[0];
      if (!L?.blocks?.length) throw new Error('No city blocks for framing');
      const c = L.center,
        d = q => Math.hypot(q.x - c.x, q.y - c.y);
      const centers = (L.structure?.centers ?? []).map(x => ({ x: x.point.x, y: x.point.y, w: x.weight })).sort((a, b) => b.w - a.w);
      const blocks = (L.blocks ?? []).map(b => {
        const o = b.shape.outer;
        let x = 0,
          y = 0;
        for (const q of o) {
          x += q.x;
          y += q.y;
        }
        return { x: x / o.length, y: y / o.length };
      });
      const reach = blocks.reduce((m, q) => Math.max(m, d(q)), 0);
      const far = centers.filter(q => d(q) > 0.25 * reach);
      const qp = L.structure?.quays?.find(quay => quay.kind === 'quay')?.shape.outer[0];
      // Densest block cluster away from the core when no secondary nucleus stands out.
      const dense = away => {
        let at = null,
          best = -1;
        for (const q of blocks) {
          if (d(q) < 0.3 * reach || away.some(a => Math.hypot(a.x - q.x, a.y - q.y) < 1200)) continue;
          const n = blocks.reduce((s, o) => s + (Math.hypot(o.x - q.x, o.y - q.y) < 500 ? 1 : 0), 0);
          if (n > best) {
            best = n;
            at = q;
          }
        }
        return at;
      };
      const second = far[0] ?? dense([]),
        third = far[1] ?? (second && dense([second])) ?? qp ?? second;
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity;
      for (const b of L.blocks ?? [])
        for (const q of b.shape.outer) {
          x0 = Math.min(x0, q.x);
          y0 = Math.min(y0, q.y);
          x1 = Math.max(x1, q.x);
          y1 = Math.max(y1, q.y);
        }
      return {
        bbox: [x0, y0, x1, y1],
        center: c,
        reach: Math.round(reach),
        centers: centers.slice(0, 6),
        second,
        third,
        phaseCultures: (L.phases ?? []).map(f => `${f.culture}:${f.kind}:${f.zone}:${Math.round(f.population)}`),
        quays: L.structure?.quays?.length ?? 0,
        blocks: blocks.length,
        phases: (L.phases ?? []).length,
        family: L.structure?.family,
        mechanism: L.structure?.mechanism,
        districts: L.structure?.districts.length ?? 0,
        layoutKeys: Object.keys(L),
      };
    });
    log(`probe ${JSON.stringify(r.probe).slice(0, 400)}`);
    const P = r.probe,
      C = P.center,
      S = P.second ?? C,
      U = P.third ?? S;
    const views = {
      // The whole built area (block bounds) with a margin of open land, centred on it and kept inside the 16 km map.
      far: (() => {
        const [x0, y0, x1, y1] = P.bbox;
        return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, scale: Math.min(1400 / (1.2 * Math.max(400, x1 - x0)), 1000 / (1.2 * Math.max(400, y1 - y0))) };
      })(),
      mid1: { cx: C.x, cy: C.y, scale: 0.5 },
      mid2: { cx: S.x, cy: S.y, scale: 0.5 },
      near1: { cx: C.x, cy: C.y, scale: 2.0 },
      near2: { cx: U.x, cy: U.y, scale: 2.0 },
    };
    r.viewpoints = {};
    const cityIndex = CITIES.findIndex(x => x.id === c.id);
    for (const [k, [name, v]] of Object.entries(views).entries()) {
      const render = REGEN ? REGEN.styles[k] : RENDERS[(cityIndex + 2 * k) % RENDERS.length];
      await p.evaluate(
        ({ render, season, view, mapSize }) => {
          const fire = element => element.dispatchEvent(new Event('change', { bubbles: true }));
          const select = document.querySelector('#map-style');
          if (![...select.options].some(option => option.value === render && !option.disabled)) throw new Error(`Map style unavailable: ${render}`);
          select.value = render;
          fire(select);
          const labels = document.querySelector('[data-setting-path="appearance.composition.text.visible"]');
          if (labels?.checked) {
            labels.checked = false;
            fire(labels);
          }
          if (season !== undefined) {
            const input = document.querySelector('[data-setting-path="appearance.composition.effects.season"]');
            if (!input) throw new Error('Season control unavailable');
            input.value = String(season);
            fire(input);
          }
          const { clientWidth, clientHeight } = document.querySelector('#map');
          const scale = Math.max(view.scale, clientWidth / mapSize, clientHeight / mapSize);
          const clamp = (centre, half) => Math.min(mapSize - half, Math.max(half, centre));
          window.__v2Test.setView({ cx: clamp(view.cx, clientWidth / (2 * scale)), cy: clamp(view.cy, clientHeight / (2 * scale)), scale });
        },
        { render, season: REGEN?.season, view: v, mapSize: r.applied.mapSize },
      );
      const hidden = await p.evaluate(hideOverlays, '.map-area');
      if (hidden.length) r.hiddenUi = [...new Set([...(r.hiddenUi ?? []), ...hidden])];
      const frame = await settleV2(p);
      r.views[`${name}-${render}`] = frame;
      const { cx, cy, scale } = frame?.frame?.view ?? (await p.evaluate(() => window.__v2Test.getView()));
      r.viewpoints[name] = { cx, cy, scale };
      await p.locator('#map').screenshot({ path: `${OUT}${c.id}-${name}-${render}.png`, timeout: 300000 });
      log(`view ${name} ${render}`);
    }
    r.display = await p.evaluate(() => window.__v2Test.display());
    r.ok = r.count > 0;
    if (REGEN) Object.assign(r, { season: REGEN.season, relief: REGEN.source, decor: REGEN.decorId, regenKey: REGEN.key, renders: Object.fromEntries(Object.keys(views).map((v, k) => [v, REGEN.styles[k]])) });
  } catch (e) {
    r.ok = false;
    r.error = String(e.message).slice(0, 300);
  }
  r.ms = Date.now() - t0;
  console.log(JSON.stringify({ style: c.id, ok: r.ok, count: r.count, ms: r.ms, error: r.error }));
  return r;
}
function bounded(promise, timeout, label) {
  let timer;
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(`${label} timed out after ${timeout} ms`)), timeout);
    }),
  ]).finally(() => clearTimeout(timer));
}
const file = `${OUT}report${process.env.TAG ? '-' + process.env.TAG : ''}.json`;
try {
  for (const c of list) {
    let result;
    for (let attempt = 0; attempt < 2; attempt++) {
      const page = await capturePage(browser);
      page.engine = Number((process.env.ENGINES ?? '8791').split(',')[0]);
      try {
        result = await one(page, c);
        if (attempt) result.retried = true;
      } finally {
        await page.close();
      }
      if (result.ok) break;
    }
    report.push(result);
    writeFileSync(REGEN ? ROWFILE : file, JSON.stringify(report, null, 1));
    if (!result.ok) process.exitCode = 1;
  }
} finally {
  await browser.close();
}
