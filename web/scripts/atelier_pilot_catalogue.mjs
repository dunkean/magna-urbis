// Run from web after atelier_pilot.ps1. Same worker wire format, one CPU thread.
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'vite';
import * as solver from '../out/atelier/pilot-v4/package/magna_urbis_interiors_wasm.js';
import * as urban from '../../rust/pkg/wasm/magna_urbis_wasm.js';
const dir = 'out/atelier/pilot-v4/';
solver.initSync({ module: readFileSync(dir + 'package/magna_urbis_interiors_wasm_bg.wasm') });
urban.initSync({ module: readFileSync('../rust/pkg/wasm/magna_urbis_wasm_bg.wasm') });
globalThis.urban = urban;
let jobs = 0;
globalThis.Worker = class {
  postMessage({ job, card, seed }) {
    jobs++;
    queueMicrotask(() => {
      try {
        this.onmessage({ data: { job, plan: solver.interior_plan_json(card, seed) } });
      } catch (e) {
        this.onmessage({ data: { job, error: String(e) } });
      }
    });
  }
  terminate() {}
};
process.env.VITE_ATELIER_PILOT = '1';
const server = await createServer({
  configFile: false,
  plugins: [
    {
      name: 'native-plot',
      enforce: 'pre',
      load(id) {
        if (id.endsWith('/bridge/urbanFreePlot.ts')) return 'export const urbanFreePlot=async input=>JSON.parse(globalThis.urban.urban_free_plot(JSON.stringify(input)))';
      },
    },
  ],
  server: { middlewareMode: true, watch: null, ws: false, hmr: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true },
  cacheDir: dir + 'catalogue-cache',
});
const load = name => server.ssrLoadModule('/src/v2/atelier/' + name + '.ts');
async function run() {
  if (process.argv[2] === '--performance') {
    const { auditPerformance } = await import('./atelier_performance.mjs');
    return auditPerformance(server, load, solver, process.argv[3]);
  }
  if (process.argv[2] === '--textures') {
    const { auditTextures } = await import('./atelier_textures.mjs');
    return auditTextures(load, dir);
  }
  if (process.argv[2] === '--lodging') {
    const { auditLodging } = await import('./atelier_lodging.mjs');
    return auditLodging(load, urban, solver, dir);
  }
  if (process.argv[2] === '--isolated') {
    const { auditIsolated } = await import('./atelier_isolated.mjs');
    return auditIsolated(server, load, urban, dir);
  }
  if (process.argv[2] === '--roles') {
    const { auditRoles } = await import('./atelier_roles.mjs');
    return auditRoles(load, urban, dir);
  }
  if (process.argv[2] === '--parity') {
    const { auditCity } = await import('./atelier_city_parity.mjs');
    return auditCity(server, load, urban, dir);
  }
  const { townDesign } = await load('massing');
  const { recommendedLot } = await load('variants');
  const { example } = await load('document');
  const { pilotDesign, streetPlan } = await load('pilot');
  const { accessGraph, accessIssues } = await load('accessGraph');
  const { part, level } = await load('document');
  const { rectangle, circle, combine } = await load('geometry');
  if (process.argv[2] === '--programme') {
    const { sheetSeeds } = await load('sheetReview');
    const { catalogueExterior } = await load('catalogueDraw');
    const { catalogueCellar, connectCellar } = await load('catalogueCellar');
    const { walkEdited } = await load('pilot');
    const { upperSanitation } = await load('habitat');
    const { sleeping } = await load('pilotRoles');
    const rows = [];
    for (const culture of ['european-organic', 'medina', 'elven', 'european-contemporary', 'cyberpunk', 'dwarven']) {
      for (const role of ['worship.temple', 'worship.temple.major', 'craft.smithy', 'craft.workshop', 'commerce.inn', 'dwelling']) {
        const [width, depth] = recommendedLot(role, culture, 'auto');
        for (const seed of process.env.ATELIER_MORE ? [...sheetSeeds, 1764, 4790] : sheetSeeds) {
          const shell = await catalogueExterior({ ...example(true, true), culture, role, seed: seed - 1, lot: { width, depth, wealth: 0.55 } }, 'auto', true, id => id);
          const d = await pilotDesign('catalogue', seed, 'pilot', shell, seed, async () => solver);
          const level = catalogueCellar(d);
          const cellar = level && (await connectCellar(d, level, async (plan, levels) => walkEdited(plan, solver, levels)));
          const rooms = d.levels.flatMap(l => (l.layout ?? l.fixed)?.rooms ?? []);
          const size = (...uses) => rooms.reduce((a, r) => a + (uses.includes(r.kind) ? r.area : 0), 0);
          const beds = rooms.filter(sleeping).reduce((a, r) => a + r.area, 0),
            wc = size('privy'),
            work = size('workshop', 'brewhouse');
          const missing = beds > 0 && !wc;
          const undersized = role.startsWith('craft.') && (!work || work < Math.max(size('store'), size('shop')));
          const upstairs = !upperSanitation(culture) && d.levels.slice(1).some(l => l.layout?.rooms.some(r => r.kind === 'privy'));
          rows.push({ culture, role, seed, cellar: !!cellar, missing, undersized, upstairs, beds, wc, work });
          if (culture === 'european-organic' && process.env.ATELIER_EXAMPLES) writeFileSync(dir + process.env.ATELIER_EXAMPLES + '-' + role + '-' + seed + '.json', JSON.stringify(cellar ?? d));
        }
      }
    }
    writeFileSync(dir + 'programme.json', JSON.stringify(rows));
    const failed = rows.filter(r => r.missing || r.undersized || r.upstairs);
    console.log(rows.length, 'draws,', rows.filter(r => r.cellar).length, 'cellars,', rows.filter(r => r.beds).length, 'with sleeping quarters,', failed.length, 'failures');
    if (failed.length || !rows.some(r => r.cellar)) throw Error('Check programme.json ' + JSON.stringify(failed.slice(0, 3)));
    return;
  }
  if (['--city', '--sheets', '--castles', '--indoor'].includes(process.argv[2])) {
    const mode = process.argv[2].slice(2);
    const { uses, workshopLabels } = await load('catalogue');
    const { familyOf, isSite } = await load('../interiors/families');
    const { sheetSeeds } = await load('sheetReview');
    const { validateDesign } = await load('geometry');
    const { footprint } = await load('planFootprint');
    const { roofSurfaces } = await load('roofLayer');
    const cultures = mode === 'indoor' ? ['european-contemporary', 'cyberpunk', 'global-high-rise', 'solarpunk'] : mode === 'city' ? ['giant-hold', 'myconid-colony', 'elven'] : ['european-organic', 'medina', 'elven'];
    const roles =
      mode === 'indoor'
        ? ['dwelling', 'commerce.inn', 'commerce.caravanserai', 'commerce.skyscraper']
        : mode === 'city'
          ? ['dwelling', 'cottage', 'commerce.inn', 'civic.giant-hall']
          : mode === 'castles'
            ? ['defence.castle', 'defence.castle.european']
            : Object.keys({ ...uses, ...workshopLabels });
    const rows = [];
    for (const culture of cultures)
      for (const role of roles)
        for (const variant of mode === 'city' ? ['auto', 'mu.city'] : ['auto']) {
          const [width, depth] = recommendedLot(role, culture, variant);
          const entries = [];
          for (const seed of sheetSeeds) {
            const entry = { seed };
            entries.push(entry);
            try {
              const d = validateDesign(await townDesign({ ...example(true, true), culture, role, seed: seed - 1 }, width, depth, variant, 0.55, { catalogue: true, varyOpenSite: true }));
              d.levels.forEach((level, i) => {
                footprint(level);
                roofSurfaces(d, i);
              });
              entry.structure = d.levels
                .map(l =>
                  l.parts
                    .map(p => [p.outer.length, p.holes.length, p.annexUse ?? ''].join('/'))
                    .sort()
                    .join(','),
                )
                .join('|');
              if (mode === 'sheets') {
                // Compare structure without dimensions, colour or translation.
                // A roofless site is composed by the floor solver, so measuring
                // just the shell misses the very thing the reviewer will see.
                entry.profile = d.levels
                  .map(l =>
                    l.parts
                      .map(p => [p.outer.length, p.holes.length, p.roof].join('/'))
                      .sort()
                      .join(','),
                  )
                  .join('|');
                if (isSite(familyOf(role))) {
                  const site = await pilotDesign('catalogue', seed, 'pilot', d, seed, async () => solver);
                  const floor = site.levels[0].layout ?? site.levels[0].fixed;
                  entry.equipment = (floor.furniture ?? [])
                    .map(item => item.kind)
                    .sort()
                    .join(',');
                }
                continue;
              }
              const result = await pilotDesign('catalogue', seed, 'pilot', d, seed, async () => solver);
              entry.rooms = result.levels.map(l => (l.fixed ?? l.layout).rooms.map(r => [r.kind, r.purpose]));
              if (mode === 'castles') {
                const plans = result.levels.map(l => l.fixed ?? l.layout);
                const graph = accessGraph(plans);
                const functions = plans.flatMap(s => s.rooms.map(r => r.purpose ?? r.kind));
                entry.windows = plans.map(s => s.windows.length);
                entry.shafts = plans.map(s => s.stairs.length);
                if (!entry.windows.some(Boolean)) throw Error('Blind castle');
                if (graph.some(g => g.some(n => !n.reachable))) throw Error('Inaccessible wing');
                if (!['chamber', 'privy', 'kitchen', 'dormitory'].every(use => functions.includes(use))) throw Error('Incomplete residence');
              }
              if (mode === 'indoor') {
                const plans = result.levels.map(l => l.fixed ?? l.layout);
                const graph = accessGraph(plans);
                entry.toilets = plans.map((s, floor) =>
                  s.rooms.flatMap((r, i) => {
                    if (r.kind !== 'privy') return [];
                    const doors = s.doors.filter(d => d.rooms.includes(i));
                    if (!graph[floor][i].reachable || !doors.length || doors.some(d => d.rooms.includes(null))) throw Error('WC without interior access at ' + floor);
                    return [r.area];
                  }),
                );
                if (!entry.toilets.flat().length || (role === 'commerce.skyscraper' && entry.toilets.some(t => !t.length))) throw Error('Missing WC');
              }
              entry.warning = result.generationNote;
            } catch (e) {
              entry.error = String(e);
            }
          }
          const distinct = new Set(entries.map(e => e.structure).filter(Boolean)).size;
          const stats = mode === 'sheets' ? { profiles: new Set(entries.map(e => e.profile).filter(Boolean)).size, equipment: isSite(familyOf(role)) ? new Set(entries.map(e => e.equipment)).size : undefined } : {};
          rows.push({ culture, role, variant, width, depth, distinct, ...stats, entries });
        }
    writeFileSync(dir + mode + '-review.json', JSON.stringify(rows));
    for (const variant of new Set(rows.map(r => r.variant))) {
      const group = rows.filter(r => r.variant === variant);
      const entries = group.flatMap(r => r.entries);
      console.log(
        mode,
        variant,
        entries.length,
        'draws,',
        entries.filter(e => e.error).length,
        'errors, distinct shapes per row (1 to 5)',
        [1, 2, 3, 4, 5].map(n => group.filter(r => r.distinct === n).length),
      );
    }
    if (mode === 'sheets') {
      for (const culture of cultures) {
        const local = rows.filter(r => r.culture === culture);
        console.log(
          culture,
          'profile counts from 1 to 5',
          [1, 2, 3, 4, 5].map(n => local.filter(r => r.profiles === n).length),
        );
        const weak = local.filter(r => r.profiles < 2 || r.equipment === 1);
        console.log(culture, 'fixed profiles or equipment', weak.map(r => r.role).join(' ') || 'none');
      }
      if (rows.some(r => r.entries.some(e => e.error))) throw Error('Missing draw in exterior review');
      if (rows.some(r => r.profiles < 2 || r.equipment === 1)) throw Error('Fixed exterior profile or equipment in review');
    }
    if (mode === 'castles' && rows.some(r => r.entries.some(e => e.error))) throw Error('Castle regression');
    if (mode === 'indoor' && rows.some(r => r.entries.some(e => e.error))) throw Error('Indoor sanitation regression');
    if (rows.some(r => r.entries.some(e => !e.structure))) throw Error('Missing geometry in review');
    return;
  }
  const all = [];
  const base = example(true);
  const rounds = Number(process.argv[2] ?? 2);
  const roles = process.argv.slice(3);
  for (const role of roles.length ? roles : ['dwelling', 'commerce.inn', 'dwelling.shop', 'dwelling.farm', 'civic.academy', 'commerce.caravanserai', 'worship.parish', 'defence.castle.european']) {
    const t = performance.now(),
      start = all.length;
    for (const culture of ['medina', 'hanseatic', 'european-organic', 'barbarian-norse']) {
      const [w, h] = recommendedLot(role, culture);
      for (const wealth of [0.2, 0.85])
        for (let seed = 1; seed <= rounds; seed++) {
          const d = await townDesign({ ...base, role, culture, seed: seed - 1 }, w, h, 'auto', wealth, { catalogue: true });
          const entry = { role, culture, wealth, seed, lot: [w, h], parts: d.levels.map(l => l.parts.length), note: d.generationNote };
          all.push(entry);
          try {
            const result = await pilotDesign('catalogue', seed, 'pilot', d, seed, async () => solver);
            const layouts = result.levels.map(l => l.layout);
            entry.rooms = layouts.map(l => l.rooms.map(r => r.purpose ?? r.kind));
            entry.indirect = accessGraph(layouts).reduce((n, nodes) => {
              const a = accessIssues(nodes);
              return n + a.disconnected.length + a.indirect.length;
            }, 0);
            entry.warning = result.generationNote;
            if (entry.indirect)
              entry.paths = accessGraph(layouts)
                .flat()
                .filter(n => !Number.isFinite(n.depth))
                .map(n => n.room.kind + ' via ' + [...n.edges].map(e => e.room.kind).join('/'));
          } catch (e) {
            entry.error = String(e);
          }
        }
    }
    const group = all.slice(start),
      errors = group.filter(r => r.error);
    console.log(role, group.length - errors.length, '/', group.length, 'indirect', group.filter(r => r.indirect).length, 'ms', Math.round(performance.now() - t), 'errors', [...new Set(errors.map(r => r.error.slice(0, 68)))].slice(0, 4));
  }
  const box = (x, y, w, h) => rectangle({ x, y }, { x: x + w, y: y + h });
  const shapes = [combine([box(0, 0, 14, 8)], [box(0, 8, 7, 6)], 'union'), combine([box(0, 0, 18, 18)], [box(6, 5, 6, 8)], 'difference'), [circle({ x: 7, y: 7 }, 7, 12)], [box(0, 0, 14, 8), box(0, 8, 7, 6), box(16, 0, 6, 6)]];
  for (const [i, shapesForCase] of shapes.entries()) {
    const d = { ...base, role: 'dwelling', levels: [level(shapesForCase.map(p => part(p)))] };
    let ok = 0;
    for (let n = 1; n <= 4; n++) {
      try {
        await pilotDesign('catalogue', n, 'pilot', d, n, async () => solver);
        ok++;
      } catch (error) {
        if (n === 1) console.log('manual', i, String(error));
      }
    }
    console.log('manual', i, ok, '/ 4');
  }
  writeFileSync(dir + 'catalogue-report.json', JSON.stringify(all, null, 2));
  if (!jobs) throw Error('No native solver runs');
  const sample = { ...base, role: 'dwelling', entrance: { x: 4, y: 0 }, levels: [level([part(rectangle({ x: 0, y: 0 }, { x: 8, y: 10 }))])] };
  let skipped = 0;
  for (const [label, build] of [
    [
      'simple 8x10 bare plan incl. graph',
      async i => {
        if (!streetPlan({ ...sample, seed: i }, solver)) skipped++;
      },
    ],
    ['same incl. fallback and editor validation', async i => pilotDesign('catalogue', i, 'pilot', sample, i, async () => solver)],
    ['street and yard massing', async i => townDesign({ ...base, seed: i, role: 'dwelling' }, 12, 18, 'auto', 0.55, { catalogue: true })],
  ]) {
    for (let i = 0; i < 20; i++) await build(i + 10000);
    const t = performance.now();
    for (let i = 0; i < 500; i++) await build(i + 20000);
    console.log(label, Math.round(500000 / (performance.now() - t)), '/s');
  }
  console.log(jobs, 'native interior jobs', skipped, 'fast draws sent to fallback including 20 warmups');
}
try {
  await run();
} finally {
  await server.close();
}
process.exit(0);
