// Run from web. Optional argument points to an earlier single-thread WASM package.
// Replay the same layouts on both engines. Parcel occupation runs during parcels;
// massing during sites. Exclude urban growth and polygon checks from the timers.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import clip from 'polygon-clipping';
import { createServer } from 'vite';
const server = await createServer({ configFile: false, server: { middlewareMode: true, watch: null, ws: false, hmr: false }, optimizeDeps: { noDiscovery: true }, appType: 'custom' });
const { defaultCityLayoutConfig } = await server.ssrLoadModule('/src/render/cityGeneration.ts');
const { defaultParcelConfig } = await server.ssrLoadModule('/@fs/' + resolve('../rust/bridge/urbanConfig.ts').replaceAll('\\', '/'));
const config = JSON.stringify(defaultCityLayoutConfig()),
  parcelConfig = JSON.stringify(defaultParcelConfig());
await server.close();
async function engine(folder) {
  const wasm = await import(pathToFileURL(resolve(folder, 'magna_urbis_wasm.js')).href);
  wasm.initSync({ module: readFileSync(resolve(folder, 'magna_urbis_wasm_bg.wasm')) });
  const n = 64,
    l = n * n,
    h = new Float32Array(l).fill(30);
  const terrain = new wasm.SettlementTerrain(2400, n, h, new Uint8Array(l), h, new Float32Array(l), new Int32Array(l).fill(-1));
  terrain.set_urban_geometry(
    JSON.stringify({
      land: [
        [
          { x: 0, y: 0 },
          { x: 2400, y: 0 },
          { x: 2400, y: 2400 },
          { x: 0, y: 2400 },
        ],
      ],
    }),
  );
  return terrain;
}
const poly = ({ outer, holes }) => [outer, ...holes].map(r => r.map(p => [p.x, p.y]));
const area = multi => multi.reduce((sum, polygon) => sum + polygon.reduce((a, ring, i) => a + (i ? -1 : 1) * Math.abs(ring.slice(1).reduce((s, [x, y], j) => s + ring[j][0] * y - ring[j][1] * x, 0) / 2), 0), 0);
function outside(shape, lot) {
  try {
    return area(clip.difference([poly(shape)], lot));
  } catch {
    // Nearly coincident edges can leave a microscopic open ring in polygon-clipping.
    const snap = polygon => polygon.map(r => r.map(p => p.map(x => Math.round(x * 1e6) / 1e6)));
    return area(clip.difference([snap(poly(shape))], lot.map(snap)));
  }
}
function inspect(requests) {
  const homes = requests.filter(r => r.programme?.role?.startsWith('dwelling') && r.preview?.length);
  let parts = 0,
    extra = 0,
    households = 0;
  const overflow = [],
    errors = [];
  for (const b of homes) {
    parts += b.preview.length;
    households += b.programme.households ?? 0;
    extra += b.preview_parts.filter(n => ['wing', 'crosswing', 'porch', 'bay', 'turret', 'outshot'].includes(n)).length;
    try {
      const cadastral = b.cadastral.map(poly);
      for (const shape of b.preview) {
        const a = outside(shape, cadastral);
        if (a > 0.0001) {
          overflow.push([b.parcel_id, a, b.preview_parts[b.preview.indexOf(shape)]]);
          break;
        }
      }
    } catch (e) {
      errors.push([b.parcel_id, String(e)]);
    }
  }
  return { homes: homes.length, households, parts, extra, overflow, errors };
}
const current = await engine('../rust/pkg/wasm');
const before = process.argv[2] ? await engine(process.argv[2]) : undefined;
const rows = [];
for (const [i, culture] of ['european-organic', 'medina', 'elven', 'myconid-colony', 'giant-hold', 'chinese'].entries()) {
  const seed = 'audit-' + (i + 1);
  const site = { key: 'main', name: 'test', culture, population: 1800, center: { x: 1200, y: 1200 }, radius: 240 };
  const layouts = current.urban_quarters(seed, JSON.stringify([site]), config, '[]');
  const results = {};
  for (const [name, terrain] of i % 2
    ? [
        ['current', current],
        ['before', before],
      ]
    : [
        ['before', before],
        ['current', current],
      ]) {
    if (!terrain) continue;
    const start = performance.now();
    const partitions = terrain.urban_parcels(seed, layouts, parcelConfig);
    const mid = performance.now();
    const buildings = terrain.urban_building_sites(seed, layouts, partitions);
    const end = performance.now();
    const sites = JSON.parse(buildings);
    const parcels = JSON.parse(partitions).reduce((n, p) => n + p.parcels.length, 0);
    results[name] = { parcels, sites: sites.length, parcelMs: Math.round(mid - start), siteMs: Math.round(end - mid), bytes: Buffer.byteLength(buildings, 'utf8'), ...inspect(sites) };
  }
  rows.push({ culture, seed, ...results });
  console.log(culture, ...Object.entries(results).map(([k, r]) => [k, r.homes, r.households, r.extra, r.overflow.length, r.errors.length, r.parcels, r.sites, r.bytes].join(' ')));
}
current.free();
before?.free();
if (before) {
  for (const name of ['before', 'current']) {
    const totals = {};
    for (const key of ['homes', 'households', 'parts', 'extra', 'parcels', 'sites', 'parcelMs', 'siteMs', 'bytes', 'overflow', 'errors']) {
      totals[key] = rows.reduce((acc, r) => acc + (Array.isArray(r[name][key]) ? r[name][key].length : r[name][key]), 0);
    }
    console.log(name, JSON.stringify(totals));
  }
  for (const { culture, before, current } of rows) {
    const existing = new Set(before.overflow.map(([id]) => id));
    const added = current.overflow.filter(([id]) => !existing.has(id));
    if (added.length || current.errors.length || Math.abs(current.households - before.households) > 0.05 * before.households) {
      console.error(culture, 'review required', added.slice(0, 3));
      process.exitCode = 1;
    }
  }
}
writeFileSync('out/atelier/pilot-v4/town-check.json', JSON.stringify(rows, null, 2));
