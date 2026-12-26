import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { World } from '../../src/gen/types';

const calls: string[] = [];
let nativeBuildings: unknown[] = [];
let earlyPlan: ((layouts: string) => void) | undefined;
const surroundingSettings: { terrain?: { forest?: { enabled?: boolean }; resolution?: number }; region?: { farmlandShare?: number } }[] = [];
const world = () => ({ mapSize: 2100, options: { biome: 'forest' }, stats: {}, settlements: [], terrain: { height: { w: 1, h: 1, cell: 2100, data: new Float32Array(1) }, coastline: [], lakes: [], rivers: [] } }) as unknown as World;
vi.mock('../../src/v2/engine', () => ({
  namesRenamedAfterActions: () => {},
  generateTerrain: async (settings: { terrain?: { erosion?: number } }) => (calls.push(settings.terrain?.erosion === 0 ? 'terrain' : 'terrain:eroded'), { ...world(), terrain: { ...world().terrain, eroded: settings.terrain?.erosion !== 0 }, stats: { 'v2.terrainKey': 'eroded' } }),
  planRegion: async (terrain: World) => (calls.push('region'), terrain),
  generateTowns: async (region: World, _settings: unknown, _progress: unknown, _keys: unknown, through: string, _lanes: boolean, surroundings: boolean) => (
    calls.push(`towns:${through}:${surroundings}`),
    earlyPlan?.(JSON.stringify([{ key: 'main', blocks: [], quarters: [], streets: [] }])),
    region
  ),
  finishSurroundings: async (target: World, settings: (typeof surroundingSettings)[number]) => (calls.push('surroundings'), surroundingSettings.push(settings), { ...target, landuse: { areas: [], farmsteads: [], reserve: [] } }),
}));
vi.mock('../../../rust/bridge/urban', () => ({ receiveEarlyPlan: (receiver?: typeof earlyPlan) => (earlyPlan = receiver) }));
vi.mock('../../src/v2/nativeProducts', () => ({ nativeCitiesOf: () => [{ layouts: [{ blocks: [], quarters: [], streets: [] }], scene: { buildings: nativeBuildings } }], nativeCityRecords: () => ({}) }));
vi.mock('../../src/v2/cityEmbedCache', () => ({ readCityLayout: async (key: string) => (key === 'cached' ? (calls.push('layout-cache'), world()) : undefined), readCityWorld: async () => undefined, saveCityLayout: async () => true }));

describe('city iframe worker', () => {
  beforeEach(() => {
    calls.length = 0;
    nativeBuildings = [];
  });
  it('adds land use to the detailed view and studio while keeping the plan lightweight', async () => {
    const posted: { type: string; world?: World }[] = [];
    (globalThis as { self?: unknown }).self ??= globalThis;
    (globalThis as { postMessage?: unknown }).postMessage = (message: { type: string; world?: World }) => posted.push(message);
    await import('../../src/v2/cityEmbed.worker');
    const run = (data: object) => (globalThis as unknown as { onmessage: (event: { data: object }) => Promise<void> }).onmessage({ data });
    const hints = { name: 'Harbour', seed: 'mfcg-42', population: 2500 };
    await run({ hints, local: false, mode: 'compact', layoutKey: 'cached', studio: {} });
    expect(calls).toEqual(['layout-cache', 'surroundings']);
    expect(posted.at(-1)).toMatchObject({ type: 'studio-city', world: { landuse: { areas: [] } } });
    // The studio's countryside keeps its forest; the town's own terrain controls stay those of the iframe.
    expect(surroundingSettings.at(-1)?.terrain?.forest?.enabled).not.toBe(false);
    // Resolution inherits the studio's physical default, rather than a reduced iframe grid.
    expect(surroundingSettings.at(-1)?.terrain?.resolution).toBeUndefined();
    expect((posted.at(-1) as { settings?: (typeof surroundingSettings)[number] }).settings?.terrain?.forest?.enabled).not.toBe(false);
    // The default preview uses the full import extent and its ordinary countryside budget.
    expect(surroundingSettings.at(-1)?.region?.farmlandShare).toBeUndefined();
    expect((posted.at(-1) as { settings?: (typeof surroundingSettings)[number] }).settings?.region?.farmlandShare).toBeUndefined();
    calls.length = 0;
    await run({ hints: { ...hints, population: 30_000 }, local: false, mode: 'compact', layoutKey: 'cached', studio: {} });
    expect(calls).toEqual(['layout-cache', 'towns:buildings:false', 'surroundings']);
    expect(posted.at(-1)).toMatchObject({ type: 'studio-city', settings: { urban: { through: 'buildings' } } });
    calls.length = 0;
    await run({ hints: { ...hints, population: 30_000 }, local: false, mode: 'compact' });
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:layout:false']);
    expect(posted.at(-2)).toMatchObject({ type: 'city-preview', mode: 'compact' });
    calls.length = 0;
    await run({ hints: { ...hints, population: 30_000 }, local: false, mode: 'detailed', layoutKey: 'missing', studio: {} });
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:layout:false', 'towns:buildings:false', 'surroundings']);
    calls.length = 0;
    await run({ hints, local: false, mode: 'detailed', layoutKey: 'cached' });
    // The detailed view adds the surroundings to the retained town.
    expect(calls).toEqual(['layout-cache', 'surroundings']);
    expect(posted.at(-1)).toMatchObject({ type: 'city-preview', mode: 'detailed', world: { landuse: { areas: [] } } });
    // The iframe sizes the fields as the studio does.
    expect(surroundingSettings.at(-1)?.region?.farmlandShare).toBeUndefined();
    calls.length = 0;
    await run({ hints, local: false, mode: 'compact' });
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:buildings:false']);
    expect(posted.at(-2)).toMatchObject({ type: 'city-preview', mode: 'compact' });
    // The erosion experiment: an eroded terrain under the kept town, before the land use.
    calls.length = 0;
    await run({ hints, local: false, mode: 'compact', layoutKey: 'cached', studio: { erosion: true } });
    expect(calls).toEqual(['layout-cache', 'terrain:eroded', 'surroundings']);
    expect(posted.at(-1)).toMatchObject({ type: 'studio-city', world: { terrain: { eroded: true }, settlements: [], stats: { 'v2.terrainKey': 'eroded' } } });
    expect((posted.at(-1) as { settings?: { terrain?: { erosion?: number; resolution?: number } } }).settings?.terrain?.resolution).toBeUndefined();
    expect((posted.at(-1) as { settings?: { terrain?: { erosion?: number } } }).settings?.terrain?.erosion).toBeUndefined();
    calls.length = 0;
    posted.length = 0;
    // The iframe draws the land, then the streets and blocks (first the engine's early plan), then the buildings resumed on them.
    await run({ hints, local: false, mode: 'compact', quick: true });
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:layout:false', 'towns:buildings:false']);
    expect(posted.filter(message => message.type === 'city-preview').map(message => (message as { step?: string }).step)).toEqual(['land', 'land', 'draft', 'plan', 'complete']);
    expect(earlyPlan).toBeUndefined();
    expect(posted.at(-1)).toMatchObject({ type: 'city-preview', mode: 'compact', map: { ground: { zone: expect.any(String) } } });
    expect(posted.some(message => message.type === 'layout-ready' || message.type === 'studio-city')).toBe(false);
  });
  it('includes the existing MU material colours in the first lightweight plan without detailed generation', async () => {
    const shape = {
      outer: [
        { x: 0, y: 0 },
        { x: 12, y: 0 },
        { x: 12, y: 10 },
        { x: 0, y: 10 },
      ],
      holes: [],
    };
    nativeBuildings = [
      { id: 'slate-house', parcel_id: 'p', function: 'domestic', culture: { culture: 'european-organic' }, footprint: [shape], roof_footprint: [], programme: { massing: [{ floors: 1, eave_m: 3, rise_m: 2, roof: 'gable', wall: 'stone', cover: 'slate', tone: 0.5 }] } },
    ];
    const posted: import('../../src/v2/cityPreviewMap').CityPreviewResponse[] = [];
    (globalThis as { self?: unknown }).self ??= globalThis;
    (globalThis as { postMessage?: unknown }).postMessage = (message: (typeof posted)[number]) => posted.push(message);
    await import('../../src/v2/cityEmbed.worker');
    await (globalThis as unknown as { onmessage: (event: { data: object }) => Promise<void> }).onmessage({ data: { hints: { seed: 'roof-test', population: 700 }, local: false, mode: 'compact', quick: true } });
    const plans = posted.filter((message): message is import('../../src/v2/cityPreviewMap').CityPreviewResult => message.type === 'city-preview' && message.mode === 'compact');
    expect(plans.map(plan => plan.step)).toEqual(['land', 'land', 'draft', 'plan', 'complete']);
    const roofs = (await import('../../src/v2/cityEmbedRoofs')).planRoofColors([{ layouts: [], scene: { buildings: nativeBuildings } }] as never, '', plans[4].map.ground.snow);
    expect(plans[4].map.geometry.layers).toEqual(['building#' + roofs.get('slate-house')!.slice(1)]);
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:layout:false', 'towns:buildings:false']);
    expect(posted.some(message => message.type === 'layout-ready' || message.type === 'studio-city')).toBe(false);
  });
});
