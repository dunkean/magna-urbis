import type { CoreWasm } from '../../../../rust/bridge/wasmRuntime';
import type { CityPlacementRequest } from '../../ui/urbanSilhouettes';

const road = JSON.stringify([
  {
    path: [
      { x: 300, y: 4500 },
      { x: 8700, y: 4300 },
    ],
    widths: [6, 6],
    rank: 0,
    role: 'regional',
  },
]);
export interface SiteInput {
  id: string;
  culture: string;
  seed: number;
  cfg: string;
  bank: boolean;
  activity: boolean;
}
export function generateSite(engine: CoreWasm, { id, culture, seed, cfg, bank, activity }: SiteInput) {
  // A road can run too close to the test river for a working yard.
  // Retry the same site on the opposite bank, then a second site
  // in the same seeded world. Only the bench has this synthetic terrain.
  const key = 'atelier-' + seed;
  const attempts = bank
    ? ([
        [65, key],
        [61, key],
        [65, key + '-bank'],
      ] as const)
    : ([[-1, key]] as const);
  for (const [column, siteKey] of attempts) {
    const drawn = trySite(column, siteKey);
    if (drawn) return drawn;
  }
  throw Error('MU · Empty site');

  function trySite(column: number, siteKey: string) {
    const n = 128,
      h = new Float32Array(n * n).fill(10),
      water = new Uint8Array(n * n);
    if (column >= 0) for (let j = 0; j < n; j++) water[j * n + column] = water[j * n + column + 1] = 3;
    const terrain = new engine.SettlementTerrain(9000, n, h, water, h, new Float32Array(n * n), new Int32Array(n * n).fill(-1));
    try {
      const site = { key: siteKey, name: '', population: activity ? 40 : 12, culture, center: { x: 4500, y: 4560 }, radius: 150 };
      const layouts = terrain.urban_quarters(key, JSON.stringify([site]), cfg, road);
      const parts = terrain.urban_parcels(key, layouts, '{}');
      const requests = JSON.parse(terrain.urban_building_sites(key, layouts, parts)) as CityPlacementRequest[];
      if (!requests.some(r => r.preview?.length)) return;
      if (activity && !requests.some(r => (r.programme as { activity?: { template?: string } } | undefined)?.activity?.template === id)) return;
      return { requests, siteKey };
    } finally {
      terrain.free();
    }
  }
}
