// The towns that tell which functions of the engine a preview runs (rust/scripts/previewEngine.mjs). They go through the preview's
// own worker, one per culture of FMG, each in another setting. A function no town runs is left to the engine's second file,
// which a town that needs it loads.
import { expect, it } from 'vitest';
import { FMG_NAME_BASES } from '../../src/v2/externalCity/azgaarTables';
import { cityEmbedSource } from '../../src/v2/cityEmbedInput';

const ocean = (sea: number) => ({ port: true, coast: { water: 'ocean', sea } }),
  course = (points: number[][]) => ({ river: { points, widthKm: 0.1 } });
const settings: object[] = [
  { group: 'town', population: 2000, walls: true, plaza: true },
  { group: 'city', population: 3500, walls: true, plaza: true, temple: true, citadel: true, ...ocean(0.5) },
  { group: 'village', population: 400, elevation: 700 },
  {
    group: 'town',
    population: 1500,
    river: true,
    walls: true,
    network: course([
      [-1, 0],
      [-0.3, 0],
      [0, 0.05],
      [0, 0.5],
      [0, 1],
    ]),
  },
  {
    group: 'capital',
    population: 6000,
    walls: true,
    plaza: true,
    temple: true,
    citadel: true,
    shanty: true,
    river: true,
    network: course([
      [0, -1],
      [0.1, 0],
      [0, 1],
    ]),
  },
  { group: 'hamlet', population: 90, temperature: 4 },
  { group: 'town', population: 1500, elevation: 1800, precipitation: 200, walls: true },
  { group: 'fort', population: 200, walls: true, citadel: true, elevation: 500 },
  { group: 'town', population: 900, port: true, coast: { water: 'lake', sea: 1.3 }, precipitation: 1800 },
  { group: 'monastery', population: 60, temple: true },
  { group: 'town', population: 2000, temperature: 27, precipitation: 90, walls: true, plaza: true },
  { group: 'caravanserai', population: 30, temperature: 28, precipitation: 60 },
  {
    group: 'city',
    population: 3000,
    temperature: 25,
    precipitation: 2200,
    ...ocean(1.5),
    river: true,
    network: course([
      [-1, 0.2],
      [0, 0.1],
      [1, 0],
    ]),
  },
  { group: 'trading_post', population: 50, temperature: -2 },
];

it('runs the preview of each culture', async () => {
  const scope = globalThis as unknown as { self?: unknown; postMessage: (message: { type: string; step?: string; error?: string }) => void; onmessage: (event: { data: object }) => Promise<void> };
  scope.self ??= globalThis;
  let last: { type: string; step?: string; error?: string } | undefined;
  scope.postMessage = message => (last = message);
  await import('../../src/v2/cityEmbed.worker');
  const roads = [
    [
      [0, 0],
      [0.5, 0],
      [1, 0],
    ],
    [
      [0, 0],
      [-0.4, 0.3],
      [-1, 0.5],
    ],
  ];
  // Two runs share the towns: they work at the same time.
  const [part, parts] = (process.env.MAGNA_TRACE_PART ?? '0/1').split('/').map(Number);
  for (const [i, base] of [...FMG_NAME_BASES, 'English'].entries()) {
    if (i % parts !== part) continue;
    const kind = i === FMG_NAME_BASES.length ? { group: 'capital', population: 21000, walls: true, citadel: true } : settings[i % settings.length];
    const { network, ...burg } = { elevation: 60, temperature: 12, precipitation: 800, port: false, river: false, coast: null, network: {}, ...kind } as { network: object };
    const data = { format: 'fmg-burg-v1', i, name: base, mfcgSeed: String(12340007 + i), culture: { base, type: 'Generic' }, ...burg, network: { river: null, roads, trails: [], ...network } };
    // An address without the ways of the burg: the engine plans its roads and countryside.
    if (i % 3 === 1) delete (data as { network?: object }).network;
    await scope.onmessage({ data: { source: cityEmbedSource(new URL('https://magna-urbis.org/embed.html?preview=1#' + new URLSearchParams({ burg: JSON.stringify(data) }))), local: false, mode: 'compact', quick: true } });
    expect(last, base + ' ' + last?.error).toMatchObject({ type: 'city-preview', step: 'complete' });
  }
}, 600000);
