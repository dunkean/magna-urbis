// Run from web with node --import ./scripts/shaderModuleStubs.mjs --import tsx scripts/v2_kullervola_openings.mjs
// Capture every break, even if the generator has no gate record for it.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { capturePage, launchV2Chrome, requireCaptureGpu, settleV2, V2_BASE } from './v2_browser_driver.mjs';
import { cityRegionalNetwork } from '../src/render/cityBridges.ts';
import { enclosurePlan } from '../src/render/curtainPlan.ts';

const payload = await readFile(new URL('./fixtures/kullervola.json', import.meta.url), 'utf8');
const url = new URL('/v2.html?lang=en&test=1', V2_BASE);
url.hash = 'city=' + encodeURIComponent(payload.trim()) + '&previewMode=compact&previewStyle=satellite&previewQuality=full';
const out = process.env.KULLERVOLA_OUT || 'out/kullervola-openings';
await mkdir(out, { recursive: true });
const browser = await launchV2Chrome({ freshProfile: true, viewport: { width: 1850, height: 1370 } });
try {
  const page = await capturePage(browser);
  const gpu = await requireCaptureGpu(page);
  console.log(gpu);
  const start = performance.now();
  await page.goto(url.href, { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.__v2Test?.world()?.settlements?.length, undefined, { timeout: 180000 });
  await settleV2(page);
  const loadToSettledMs = Math.round(performance.now() - start);
  console.log('Cold navigation to settled preview (ms)', loadToSettledMs);
  const data = await page.evaluate(async () => {
    const t = window.__v2Test;
    const { key, layouts, raster } = await t.cityProbe({ raster: true });
    const { settlements, urban, roads, bridges } = t.world();
    const town = settlements.find(s => s.key === key)?.urban ?? urban;
    const buildings = town.buildings.map(({ poly, parcel, kind, arch }) => ({ poly, parcel, kind, arch }));
    const ink = ['road', 'trail'].map(k => document.querySelector('.fmg-' + k + '-line')?.getAttribute('d'));
    return { key, layouts, buildings, water: raster.geometry.water, roads: roads.filter(r => !r.urban), bridges, edit: await t.walls(), ink, legacy: town.walls };
  });
  const network = cityRegionalNetwork(data.roads, data.bridges, data.layouts);
  const walls = data.layouts.flatMap(l => (l.enclosures ?? []).map(enclosurePlan));
  const gaps = [];
  for (const [wall, plan] of walls.entries()) {
    if (!plan) throw new Error('Unreadable enclosure ' + wall);
    const { pieces } = plan;
    for (const [i, piece] of pieces.entries()) {
      if (piece.closed) continue;
      const a = piece.points.at(-1),
        b = pieces[(i + 1) % pieces.length].points[0];
      if (Math.hypot(b.x - a.x, b.y - a.y) > 0.01) {
        gaps.push({ wall, i, a, b, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, file: wall + '-' + i + '.png' });
      }
    }
  }
  console.log(
    'Breaks by circuit',
    walls.map((_, w) => gaps.filter(g => g.wall === w).length),
  );
  const decks = [...data.layouts.flatMap(l => l.streets.filter(s => s.role === 'bridge').map(s => s.path)), ...network.bridges.map(b => [b.a, b.b])]
    .map(path => {
      const a = path[0],
        b = path.at(-1);
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, path };
    })
    .sort((a, b) => a.y - b.y);
  decks.forEach((d, i) => {
    d.file = 'P' + (i + 1) + '.png';
  });
  // Keep the original riverbank, suburb and regional access sites in view after closure.
  const former = data.layouts[0].enclosures[0].gate_records.filter(r => r.state === 'closed' && [4215, 3619, 2983, 3182, 3894, 3606, 3952, 648, 762, 5408, 1684, 1957, 2014].includes(r.id)).map(r => ({ ...r.at, file: 'closed-' + r.id + '.png', scale: 5 }));
  // Check geographic sites even if every former gate ID changed.
  const reported = [
    [3882, 4734],
    [3774, 4716],
    [3422, 4326],
    [3283, 4057],
    [3246, 3820],
    [3216, 3775],
  ].map(([x, y]) => ({ x, y, file: 'site-' + x + '-' + y + '.png', scale: 5 }));
  const snapshot = { ...data, gpu, network, walls, gaps, decks, former, reported, loadToSettledMs };
  await writeFile(out + '/snapshot.json', JSON.stringify(snapshot));
  for (const { x, y, file, scale = 4 } of [
    { x: 4000, y: 4000, file: 'all.png', scale: 0.43 },
    ...gaps,
    ...decks,
    ...former,
    ...reported,
    { x: 3825, y: 4725, file: 'south-fringe.png', scale: 2.45 },
    { x: 3660, y: 3225, file: 'north.png', scale: 2.25 },
    { x: 4440, y: 4700, file: 'south.png', scale: 2.6 },
    { x: 3180, y: 3920, file: 'west.png', scale: 1.65 },
  ]) {
    await page.evaluate(cam => window.__v2Test.setCamera3d({ ...window.__v2Test.camera3d(), ...cam }), { x, y, scale });
    await settleV2(page);
    await page.screenshot({ path: out + '/' + file, clip: { x: 560, y: 312, width: 1120, height: 840 } });
    console.log(file, Math.round(x), Math.round(y));
  }
} finally {
  await browser.close();
}
