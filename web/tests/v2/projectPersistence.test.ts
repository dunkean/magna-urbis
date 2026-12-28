import { afterEach, describe, expect, it, vi } from 'vitest';
import type { World } from '../../src/gen/types';
import { armAutosave, clearAutosave, holdAutosave, saveAutosaveNow, scheduleAutosave, takeAutosave } from '../../src/v2/autosave';
import { exportRetentionNotice } from '../../src/v2/exportOptions';
import { parseProject, projectWorld, serializeProject } from '../../src/v2/project';
import { parseProjectBinary, serializeProjectBinary } from '../../src/v2/projectBinary';
import { manualEditsOf, type ManualRiverEdits } from '../../src/v2/riverManualEdits';
import { defaultSettings } from '../../src/v2/settings';
import type { V2TerrainLayer } from '../../src/v2/terrainProjection';

function editedProject() {
  const settings = defaultSettings();
  const path = [
    { x: 1, y: 2 },
    { x: 3, y: 4 },
  ];
  const id = 1_000_000;
  const manualRiverEdits: ManualRiverEdits = { deletedSources: [2], drawn: [{ id, controls: path, width: 4, line: { id, points: [1, 2, 3, 4], area: [1, 1], level: [4, 3], kind: [0, 0] } }] };
  settings.naming = { places: { main: 'East Wharf' }, labels: { 'settlement:main': { anchor: { x: 40, y: 50 } } }, rpgPins: [{ id: 'inn', kind: 'inn', text: 'Riverside Inn', x: 10, y: 20, place: { id: 'settlement:main', dx: 4, dy: 5 } }] };
  const data = Float32Array.of(10, 11, 12, 13);
  const grid = { data, w: 2, h: 2, cell: 3000 };
  const street = { path, widths: [4, 4], rank: 2, role: 'street' };
  const town = { layouts: [{ key: 'main', streets: [street] }], streetEdits: [{ id: 'street-1', layout: 'main', original: null, parts: [{ part: 'a', street, editorId: 'street-1:a', controls: path }] }], siteQuery: { handle: 'source-process' } };
  const terrain: World['terrain'] = { height: grid, slope: grid, flow: grid, water: new Uint8Array(4), receiver: new Int32Array(4).fill(-1), filled: data, seaLevel: 0, seaFraction: 0, coastline: [], lakes: [], rivers: [{ id, path, width: [4, 4] }], downSide: 'S', seaSide: null };
  const world: World = {
    options: settings.options,
    seed: settings.options.seed,
    mapSize: 6000,
    terrain: Object.assign(terrain, { v2NativeTerrain: { water: { manualRiverEdits } } }),
    roads: [{ path, kind: 'minor', width: 4, editorId: 'road-1', controls: path }],
    stats: { 'v2.waterEditRevision': 1 },
    debug: { v2RustCities: { main: town } },
  };
  return { settings, world, mods: [], town, manualRiverEdits };
}

describe('complete project exports', () => {
  it.each(['compact', 'detailed'])('opens %s projects with the town plan', architecture => {
    const { world, settings } = editedProject();
    const legacy = JSON.parse(serializeProject(settings, world));
    legacy.settings.urban = { architecture, local: { main: { architecture } } };
    Object.assign(legacy.world.debug.v2RustCities.main, {
      sites: [
        {
          id: 'a',
          parcel_id: 'p',
          function: 'domestic',
          surface: [
            {
              outer: [
                { x: 1, y: 1 },
                { x: 3, y: 1 },
                { x: 2, y: 4 },
              ],
              holes: [],
            },
          ],
          preview: true,
        },
      ],
      scene: { generator_version: 'architectural-plans-1', buildings: [] },
    });
    const project = parseProject(JSON.stringify(legacy));
    expect(project.settings.urban).toEqual({ local: { main: {} } });
    expect(project.world?.debug?.v2RustCities).toMatchObject({ main: { scene: { generator_version: 'silhouette', buildings: [{ id: 'a', recipe_id: 'silhouette' }] } } });
  });

  it('round-trips editable rivers, roads, streets, label anchors and pins', async () => {
    const { settings, world, town, manualRiverEdits } = editedProject();
    settings.pins = [
      { x: 450, y: 270, text: 'Point de vue', showText: true, typography: { family: 'times', size: 1.2, italic: true, color: '#422720' } },
      { x: 1120, y: 710, text: 'Borne cachée' },
    ];
    const json = parseProject(serializeProject(settings, world));
    const binary = await parseProjectBinary(await (await serializeProjectBinary(settings, world)).arrayBuffer());
    for (const project of [json, binary]) {
      expect(project.settings.naming).toEqual(settings.naming);
      expect(project.settings.pins).toEqual(settings.pins);
      expect(project.world?.roads).toEqual(world.roads);
      expect(project.world?.terrain.rivers).toEqual(world.terrain.rivers);
      expect(manualEditsOf((project.world?.terrain as V2TerrainLayer).v2NativeTerrain?.water)).toEqual(manualRiverEdits);
      expect(project.world?.debug?.v2RustCities).toEqual({ main: { streetEdits: town.streetEdits, layouts: town.layouts } });
    }
    expect(town.siteQuery).toBeDefined();
  });

  it('never promotes a stage preview to a saved project, even without an underlying map', () => {
    const { world } = editedProject();
    expect(projectWorld({ world, pristine: world, previewBase: {} })).toBeUndefined();
    expect(projectWorld({ previewBase: { world }, world: { ...world }, pristine: { ...world } })).toBe(world);
  });

  it('describes the omissions of each partial format before export', () => {
    expect(exportRetentionNotice('binary', true)).toContain('Keeps the saved map geometry');
    expect(exportRetentionNotice('project', true, true)).toContain('before the preview');
    expect(exportRetentionNotice('recipe')).toContain('omits map-only changes');
    expect(exportRetentionNotice('share')).toContain('omits the exact map');
    expect(exportRetentionNotice('heightmap')).toContain('elevations only');
    expect(exportRetentionNotice('names')).toContain('including their anchors');
    expect(exportRetentionNotice('seed')).toContain('all geometry edits are omitted');
    expect(exportRetentionNotice('svg')).toContain('according to the export area and layers');
  });
});

/** In-memory storage with the IndexedDB request and transaction completion callbacks used by the autosave. */
function memoryAutosave() {
  const storage = new Map<string, string>();
  const database = new Map<string, unknown>();
  vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
  vi.stubGlobal('window', new EventTarget());
  const indexedDB = {
    open() {
      const db = {
        close() {},
        transaction() {
          const transaction = { oncomplete: () => {} };
          const request = (work: () => unknown) => {
            const result = { result: undefined as unknown, onsuccess: () => {} };
            queueMicrotask(() => {
              result.result = work();
              result.onsuccess();
              transaction.oncomplete();
            });
            return result;
          };
          const store = {
            put: (value: unknown, key: string) =>
              request(() => {
                database.set(key, structuredClone(value));
                return key;
              }),
            delete: (key: string) => request(() => database.delete(key)),
            get: (key: string) => request(() => structuredClone(database.get(key))),
          };
          return Object.assign(transaction, { objectStore: () => store });
        },
      };
      const request = { result: db, onsuccess: () => {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
  };
  vi.stubGlobal('indexedDB', indexedDB);
  return indexedDB;
}

describe('autosave project revisions', () => {
  afterEach(async () => {
    clearAutosave();
    await Promise.resolve();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('keeps recipe and geometry from the same commit when map writes are throttled', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    memoryAutosave();
    let active = editedProject();
    armAutosave(() => active);
    const previous = await takeAutosave();
    expect(previous?.world?.debug?.v2RustCities).toEqual({ main: { layouts: active.town.layouts, streetEdits: active.town.streetEdits } });
    const settings = { ...active.settings, naming: { ...active.settings.naming, title: 'After editing' } };
    const world = { ...active.world, stats: { 'v2.waterEditRevision': 2 } };
    active = { ...active, settings, world };
    scheduleAutosave();
    await vi.advanceTimersByTimeAsync(800);
    const deferred = await takeAutosave();
    expect(deferred?.settings.naming?.title).toBeUndefined();
    expect(deferred?.world?.stats['v2.waterEditRevision']).toBe(1);
    await vi.advanceTimersByTimeAsync(9_200);
    const stored = await takeAutosave();
    expect(stored?.settings.naming?.title).toBe('After editing');
    expect(stored?.world?.stats['v2.waterEditRevision']).toBe(2);
  });

  it('saves the committed snapshot on page hide while a draft is held', async () => {
    memoryAutosave();
    const committed = editedProject();
    let active = committed;
    armAutosave(() => active);
    const release = holdAutosave(() => committed);
    try {
      active = { ...committed, settings: { ...committed.settings, naming: { title: 'Unconfirmed' } }, world: { ...committed.world, roads: [] } };
      window.dispatchEvent(new Event('pagehide'));
      const restored = await takeAutosave();
      expect(restored?.settings.naming).toEqual(committed.settings.naming);
      expect(restored?.world?.roads).toEqual(committed.world.roads);
    } finally {
      release();
    }
  });

  it('retries the same map once IndexedDB is available again', async () => {
    const indexedDB = memoryAutosave();
    const project = editedProject();
    vi.stubGlobal('indexedDB', undefined);
    armAutosave(() => project);
    await Promise.resolve();
    const recipe = await takeAutosave();
    expect(recipe?.world).toBeUndefined();
    vi.stubGlobal('indexedDB', indexedDB);
    saveAutosaveNow();
    expect((await takeAutosave())?.world?.roads).toEqual(project.world.roads);
  });
});
