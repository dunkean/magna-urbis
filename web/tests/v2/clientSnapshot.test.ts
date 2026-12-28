import { afterEach, describe, expect, it, vi } from 'vitest';
import type { World } from '../../src/gen/types';
import type { V2WorkerRequest, V2WorkerResponse } from '../../src/v2/contracts';
import { unpackWorldLanduse } from '../../src/v2/landusePack';
import { StudioClient } from '../../src/v2/client';
import { defaultSettings } from '../../src/v2/settings';
import { packResultTerrain, sendTownBatches } from '../../src/v2/worldResult';

vi.mock('../../src/v2/engine.worker?worker', () => ({
  default: class {
    postMessage = vi.fn();
    terminate = vi.fn();
  },
}));
vi.mock('../../src/v2/mapRenderer', () => ({}));
vi.mock('../../src/render/cityBuildingsParallel', () => ({ prewarmCityBuildingWorkers() {} }));
vi.mock('../../src/v2/runtimeChoices', async importOriginal => ({ ...(await importOriginal<typeof import('../../src/v2/runtimeChoices')>()), runtimeForRun: async (settings: unknown) => ({ settings, notes: [] }) }));

afterEach(() => vi.unstubAllGlobals());

function setup() {
  vi.stubGlobal('document', { baseURI: 'http://localhost/' });
  const settings = defaultSettings();
  const world = { stats: {}, seed: 'temperate', mapSize: 100000, terrain: {}, urban: { buildings: [] }, landuse: { areas: Array.from({ length: 64 }, (_, x) => ({ poly: [{ x, y: 1 }] })) }, settlements: [{ key: 'main' }, { key: 'village' }] } as unknown as World;
  const messages: V2WorkerRequest[] = [];
  const engine = { terminate: vi.fn(), postMessage: (request: V2WorkerRequest, transfer: ArrayBuffer[] = []) => messages.push(structuredClone(request, { transfer })), onmessage: undefined as unknown as (e: { data: V2WorkerResponse }) => void };
  const client = Object.assign(Object.create(StudioClient.prototype), { engine, retained: { id: 1, world }, id: 1, resourceRequests: new Map(), appearanceSettings: settings, recordRuntime() {} });
  client.attachEngine();
  const reply = (data: V2WorkerResponse) => engine.onmessage({ data });
  return { client, world, settings, messages, reply };
}

describe('worker snapshot recovery', () => {
  it('replays a missing edit script in a fresh worker with the full map and stops after one retry', async () => {
    const { client, world, settings, messages, reply } = setup();
    const run = client.run('town', settings, world, 'main');
    await vi.waitFor(() => expect(messages).toHaveLength(1));
    expect(messages[0].retainedWorldId).toBe(1);
    vi.stubGlobal('window', { location: new URL('http://localhost/') });
    vi.stubGlobal('navigator', { onLine: false });
    vi.stubGlobal('requestIdleCallback', vi.fn());
    const first = client.engine;
    const failure = { id: 2, type: 'error' as const, error: 'Failed to fetch dynamically imported module: https://example.org/edit.js' };
    reply({ ...failure });
    expect(first.terminate).toHaveBeenCalledOnce();
    const replacement = client.engine;
    const [request] = replacement.postMessage.mock.calls[0];
    expect(request).toMatchObject({ action: 'town', key: 'main', id: 2 });
    expect(request.retainedWorldId).toBeUndefined();
    expect(unpackWorldLanduse(request.world)).toEqual(world);
    replacement.onmessage({ data: { ...failure } });
    await expect(run).rejects.toThrow(/connection|connexion/i);
    expect(client.engine).toBe(replacement);
    expect(client.pending).toBeNull();
  });

  it('joins town batches with their snapshots and reuses only unchanged terrain from the requested map', async () => {
    const { client, world, settings, messages, reply } = setup();
    world.terrain.water = new Uint8Array([0, 1]);
    client.world = { ...world, terrain: { water: new Uint8Array([1, 0]) } };
    const run = client.run('towns', settings, world);
    await vi.waitFor(() => expect(messages).toHaveLength(1));
    const input = structuredClone(world);
    const settlements = Array.from({ length: 19 }, (_, i) => ({ ...input.settlements![0], key: String(i), main: i === 9, urban: { ...input.urban! } }));
    const cities = Object.fromEntries(settlements.map(s => [s.key, { scene: s.urban }]));
    const result = { ...input, terrain: { ...input.terrain, rivers: [] }, settlements, urban: settlements[9].urban, debug: { v2RustCities: cities } };
    const rest = sendTownBatches(result, (batch, transfer) => reply({ type: 'town-batch', id: 2, batch: structuredClone(batch, { transfer }) }));
    expect(rest.settlements).toEqual([]);
    expect(client.retained.id).toBe(1);
    const packed = packResultTerrain(rest, input);
    expect(packed.world.terrain.water).toBeUndefined();
    reply({ id: 2, type: 'result', ...structuredClone(packed) });
    const received = await run;
    expect(received).toEqual(result);
    expect(received.urban).toBe(received.settlements[9].urban);
    expect(received.debug.v2RustCities['16'].scene).toBe(received.settlements[16].urban);
    expect(received.terrain.water).toBe(world.terrain.water);
    expect(result.settlements).toHaveLength(19);
  });
  it('resends the exact region once with packed land use and preserves the town stage and selection', async () => {
    const { client, world, settings, messages, reply } = setup();
    const run = client.run('towns', settings, world, undefined, 'buildings', undefined, ['main', 'village']);
    await vi.waitFor(() => expect(messages).toHaveLength(1));
    expect(messages[0].retainedWorldId).toBe(1);
    reply({ id: 2, type: 'error', expiredWorldId: 1, error: 'expired' });
    expect(messages[1]).toMatchObject({ id: 2, action: 'towns', keys: ['main', 'village'], townStage: 'buildings' });
    expect(messages[1].retainedWorldId).toBeUndefined();
    expect(messages[1].world?.landuse?.areas).toMatchObject({ packedLanduse: 1 });
    expect(unpackWorldLanduse(messages[1].world)).toEqual(world);
    const result = { ...world, stats: { ready: 2 } };
    reply({ id: 2, type: 'result', world: result });
    await expect(run).resolves.toBe(result);
    expect(client.retained).toEqual({ id: 2, world: result });
  });
  it('keeps the engine as it is when an undo puts back a map it holds', () => {
    const { client, world, messages } = setup();
    const edited = { ...world };
    client.retained = { id: 2, world: edited, base: { id: 1, world } };
    client.invalidateRetained(world);
    client.invalidateRetained(edited);
    expect(messages).toHaveLength(0);
    client.invalidateRetained({ ...world });
    expect(messages).toEqual([{ type: 'release' }]);
    expect(client.retained).toBeUndefined();
  });
  it('never retries ordinary errors or loops on a second failure', async () => {
    for (const expired of [false, true]) {
      const { client, world, settings, messages, reply } = setup();
      const run = client.run('towns', settings, world);
      await vi.waitFor(() => expect(messages).toHaveLength(1));
      const failure = { id: 2, type: 'error' as const, error: 'expired', ...(expired ? { expiredWorldId: 1 } : {}) };
      reply(failure);
      if (expired) reply(failure);
      await expect(run).rejects.toThrow('expired');
      expect(messages).toHaveLength(expired ? 2 : 1);
      expect(client.pending).toBeNull();
    }
  });
  it('replays a delayed resource read without towns and leaves a newer generation token intact', async () => {
    const { client, world, messages, reply } = setup();
    const read = client.resources(world);
    client.retained = { id: 3, world: { ...world } };
    reply({ id: 2, type: 'error', expiredWorldId: 1, error: 'expired' });
    expect(messages[1].world?.urban).toBeUndefined();
    expect(messages[1].world?.mapSize).toBe(100000);
    expect(client.retained.id).toBe(3);
    reply({ id: 2, type: 'resources' });
    await expect(read).resolves.toBeUndefined();
  });
});
