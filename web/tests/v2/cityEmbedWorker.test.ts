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
vi.mock('../../../rust/bridge/wasmRuntime', async importOriginal => ({ ...(await importOriginal<object>()), loadCoreWasm: async () => ({}) }));

describe('city iframe worker', () => {
  beforeEach(() => {
    calls.length = 0;
    nativeBuildings = [];
  });
  /** Sends a request as the page does; its answers come to `posted`. */
  const open = async () => {
    const posted: { type: string; step?: string; world?: World; settings?: (typeof surroundingSettings)[number] }[] = [];
    (globalThis as { self?: unknown }).self ??= globalThis;
    (globalThis as { postMessage?: unknown }).postMessage = (message: (typeof posted)[number]) => posted.push(message);
    await import('../../src/v2/cityEmbed.worker');
    const run = (data: object, ports: object[] = []) => (globalThis as unknown as { onmessage: (event: object) => Promise<void> }).onmessage({ data, ports });
    return { posted, run };
  };
  const hints = { name: 'Harbour', seed: 'mfcg-42', population: 2500 };
  const steps = (messages: { type: string; step?: string }[]) => messages.filter(message => message.type === 'city-preview').map(message => message.step);

  it('adds land use to the studio while keeping the plan lightweight', async () => {
    const { posted, run } = await open();
    await run({ hints, local: false, studio: {} });
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:buildings:false', 'surroundings']);
    expect(posted.at(-1)).toMatchObject({ type: 'studio-city', world: { landuse: { areas: [] } } });
    // The studio's countryside keeps its forest; the town's own terrain controls stay those of the iframe.
    expect(surroundingSettings.at(-1)?.terrain?.forest?.enabled).not.toBe(false);
    expect(posted.at(-1)?.settings?.terrain?.forest?.enabled).not.toBe(false);
    // Resolution and countryside budget inherit the studio's defaults, rather than a reduced iframe grid.
    expect(surroundingSettings.at(-1)?.terrain?.resolution).toBeUndefined();
    expect(surroundingSettings.at(-1)?.region?.farmlandShare).toBeUndefined();
    // A large town: blocks, then buildings, as in the iframe.
    calls.length = 0;
    await run({ hints: { ...hints, population: 30_000 }, local: false, studio: {} });
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:layout:false', 'towns:buildings:false', 'surroundings']);
    expect(posted.at(-1)).toMatchObject({ type: 'studio-city', settings: { urban: { through: 'buildings' } } });
    // The erosion experiment: an eroded terrain under the kept town, before the land use.
    calls.length = 0;
    await run({ hints, local: false, studio: { erosion: true } });
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:buildings:false', 'terrain:eroded', 'surroundings']);
    expect(posted.at(-1)).toMatchObject({ type: 'studio-city', world: { terrain: { eroded: true }, settlements: [], stats: { 'v2.terrainKey': 'eroded' } } });
    // The iframe draws the land, then the streets and blocks (first the engine's early plan), then the buildings resumed on them.
    calls.length = posted.length = 0;
    await run({ hints, local: false, quick: true });
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:layout:false', 'towns:buildings:false']);
    expect(steps(posted)).toEqual(['land', 'land', 'draft', 'plan', 'complete']);
    expect(earlyPlan).toBeUndefined();
    expect(posted.at(-1)).toMatchObject({ type: 'city-preview', map: { ground: { zone: expect.any(String) } } });
    expect(posted.some(message => message.type === 'studio-city')).toBe(false);
  });
  it('abandons a town at the end of its stage when another is asked for, and answers each through its port', async () => {
    const { posted, run } = await open();
    const first: typeof posted = [],
      second: typeof posted = [];
    const port = (messages: typeof posted) => [{ postMessage: (message: (typeof posted)[number]) => messages.push(message) }];
    await Promise.all([run({ hints, local: false, quick: true }, port(first)), run({ hints: { ...hints, seed: 'mfcg-43' }, local: false, quick: true }, port(second))]);
    expect(steps(first)).toEqual([]);
    expect(steps(second)).toEqual(['land', 'land', 'draft', 'plan', 'complete']);
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:layout:false', 'towns:buildings:false']);
    // Asked for while the land of the first is drawn: its roads and its town are never made.
    calls.length = second.length = 0;
    let next: Promise<void> | undefined;
    const interrupted = [{ postMessage: (message: (typeof posted)[number]) => void (message.type === 'city-preview' && (next ??= run({ hints, local: false, quick: true }, port(second)))) }];
    await run({ hints, local: false, quick: true }, interrupted);
    await next;
    expect(calls).toEqual(['terrain:eroded', 'region', 'terrain:eroded', 'region', 'towns:layout:false', 'towns:buildings:false']);
    expect(steps(second).at(-1)).toBe('complete');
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
    await (globalThis as unknown as { onmessage: (event: object) => Promise<void> }).onmessage({ data: { hints: { seed: 'roof-test', population: 700 }, local: false, quick: true } });
    const plans = posted.filter((message): message is import('../../src/v2/cityPreviewMap').CityPreviewResult => message.type === 'city-preview');
    expect(plans.map(plan => plan.step)).toEqual(['land', 'land', 'draft', 'plan', 'complete']);
    const roofs = (await import('../../src/v2/cityEmbedRoofs')).planRoofColors([{ layouts: [], scene: { buildings: nativeBuildings } }] as never, '', plans[4].map.ground.snow);
    expect(plans[4].map.geometry.layers).toEqual(['building#' + roofs.get('slate-house')!.slice(1)]);
    expect(calls).toEqual(['terrain:eroded', 'region', 'towns:layout:false', 'towns:buildings:false']);
    expect(posted.some(message => message.type === 'studio-city')).toBe(false);
  });
});
