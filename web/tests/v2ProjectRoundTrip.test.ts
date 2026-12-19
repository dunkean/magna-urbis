import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseProject, projectWorld, serializeProject } from '../src/v2/project';
import { parseProjectBinary, serializeProjectBinary } from '../src/v2/projectBinary';
import { armAutosave, clearAutosave, saveAutosaveNow, takeAutosave } from '../src/v2/autosave';
import { defaultSettings } from '../src/v2/settings';
import { addSettlement, keepMovedSettlement } from '../src/v2/settlementAdd';
import type { BuildingEdit } from '../src/v2/edits';
import type { V2Settings } from '../src/v2/contracts';
import type { Settlement, World } from '../src/gen/types';

/** One project carrying one edit of each kind the app records, in the recipe, in the map or as a modification. */
function editedProject(): { settings: V2Settings; world: World; mods: unknown[] } {
  const settings = defaultSettings();
  settings.options.seed = 'round-trip';
  settings.extent = 12000;
  const n = 16,
    grid = (data: Float32Array) => ({ w: n, h: n, cell: 750, data });
  const town = { key: 'main', name: 'Old Town', population: 4000, culture: settings.options.culture, archetype: 'bridge', center: { x: 6000, y: 6000 }, options: { sitePrefs: {} } } as unknown as Settlement;
  const world = {
    seed: settings.options.seed,
    options: { ...settings.options },
    mapSize: 12000,
    terrain: {
      height: grid(Float32Array.from({ length: n * n }, (_, i) => 20 + i / 3)),
      slope: grid(new Float32Array(n * n).fill(0.1)),
      flow: grid(new Float32Array(n * n).fill(2)),
      filled: new Float32Array(n * n).fill(20),
      receiver: new Int32Array(n * n).fill(-1),
      water: new Uint8Array(n * n),
      seaLevel: 0,
      seaFraction: 0,
      coastline: [],
      lakes: [],
      // River edit: a drawn river lives only in the map.
      rivers: [
        {
          path: [
            { x: 100, y: 200 },
            { x: 900, y: 1300 },
          ],
          width: 6,
          drawn: true,
        },
      ],
      downSide: 'S',
      seaSide: null,
    },
    // Road edit: a moved road with its control points; the new settlement's local road (`connectLocally`) is map-only.
    roads: [
      {
        path: [
          { x: 0, y: 0 },
          { x: 6000, y: 6000 },
        ],
        kind: 'major',
        width: 8,
        editorId: 'r1',
        editorSource: 'src-1',
        controls: [{ x: 3000, y: 2500 }],
        controlIndices: [1],
      },
      {
        path: [
          { x: 6000, y: 6000 },
          { x: 8000, y: 7000 },
        ],
        kind: 'track',
        width: 3,
        editorId: 'local:place-2',
      },
    ],
    settlements: [town, { ...town, key: 'place-2', name: '', population: 300, center: { x: 8000, y: 7000 } }],
    names: { town: 'Old Town', entries: [{ id: 'settlement:main', kind: 'town', text: 'Old Town', anchor: { x: 6000, y: 6000 } }] },
    stats: { 'v2.waterEditRevision': 3, 'v2.valid:region': 'key-1' },
  } as unknown as World;

  // Relief: sculpt layer and symbolic zones.
  settings.terrain = { ...settings.terrain, modification: { version: 1, resolution: 16, width: 12000, delta: Array.from({ length: 256 }, (_, i) => (i % 7) - 3) } };
  // Settlements: one added, one moved.
  addSettlement(settings, world, { population: 300, culture: settings.options.culture, position: { x: 8000, y: 7000 } });
  keepMovedSettlement(settings, town, { x: 6100, y: 5900 });
  settings.local.main = { ...settings.local.main, center: { x: 6100, y: 5900 } };
  // Roads: the rural route recipe the editor records.
  settings.roadOverrides = {
    routes: {
      'src-1': [
        {
          path: [
            { x: 0, y: 0 },
            { x: 3000, y: 2500 },
            { x: 6000, y: 6000 },
          ],
          width: 8,
          cls: 'major' as never,
          controls: [{ x: 3000, y: 2500 }],
        },
      ],
    },
  };
  // Quarters, blocks and parcels: outline overrides of one town.
  const outline = [
    { x: 5900, y: 5900 },
    { x: 6100, y: 5900 },
    { x: 6100, y: 6100 },
  ];
  settings.urban = { ...settings.urban, local: { main: { layout: { overrides: { quarters: { q1: { shape: outline } } } }, parcels: { overrides: { parcels: { 'b2:p3': { shape: outline } } } } } as never } };
  // Names, labels, visibility and toponyms.
  settings.naming = {
    ...settings.naming,
    places: { main: 'New Town' },
    labels: { 'settlement:main': { text: 'New Town', mode: 'proper', anchor: { x: 6050, y: 6020 }, style: { color: '#aa3300', size: 1.5, bold: true } }, 'river:0': { hidden: true }, 'free:1': { text: 'Here be dragons', kind: 'free', anchor: { x: 2000, y: 3000 } } },
  } as V2Settings['naming'];
  settings.pins = [{ x: 1000, y: 2000, text: 'Camp' }];
  // Appearance.
  settings.appearance = { ...settings.appearance!, contours: false, labels: false };
  // Buildings: an edited house.
  const building: BuildingEdit = { type: 'building', settlement: 'main', index: 4, signature: '1.000,2.000', patch: { floors: 3 } as never };
  return { settings, world, mods: [building] };
}

function expectEdits(read: { settings: V2Settings; world?: World; mods: unknown[] }, project: ReturnType<typeof editedProject>): void {
  const { settings, world, mods } = project;
  expect(read.world).toEqual(world);
  expect(read.mods).toEqual(mods);
  for (const key of ['terrain', 'region', 'local', 'roadOverrides', 'urban', 'naming', 'pins', 'appearance'] as const) expect(read.settings[key], key).toEqual(settings[key]);
}

describe('V2 project round trip', () => {
  it('keeps every edit kind through a JSON and a binary project file', async () => {
    const project = editedProject();
    expectEdits(parseProject(serializeProject(project.settings, project.world, project.mods)), project);
    expectEdits(await parseProjectBinary(await (await serializeProjectBinary(project.settings, project.world, project.mods)).arrayBuffer()), project);
  });

  it('saves the map under an open stage preview, before building edits', () => {
    const pristine = { seed: 'a' } as World,
      edited = { seed: 'b' } as World,
      generated = { seed: 'c' } as World;
    expect(projectWorld({ pristine, world: edited })).toBe(pristine);
    expect(projectWorld({ previewBase: { pristine: generated }, pristine, world: edited })).toBe(generated);
  });
});

describe('V2 autosave resume', () => {
  let storage: Map<string, string>, database: Map<string, unknown>;
  /** An in-memory IndexedDB with structured-clone values, one request per transaction. */
  function memoryIndexedDb() {
    const request = (tx: { oncomplete?: () => void }, run: () => unknown) => {
      const req: { result?: unknown; onsuccess?: () => void } = {};
      queueMicrotask(() => {
        req.result = run();
        req.onsuccess?.();
        tx.oncomplete?.();
      });
      return req;
    };
    return {
      open: () => {
        const open: { result?: unknown; onsuccess?: () => void } = {};
        queueMicrotask(() => {
          open.result = {
            close() {},
            transaction: () => {
              const tx: { oncomplete?: () => void; objectStore?: unknown } = {};
              tx.objectStore = () => ({
                put: (value: unknown, key: string) => request(tx, () => database.set(key, structuredClone(value))),
                get: (key: string) => request(tx, () => structuredClone(database.get(key))),
                delete: (key: string) => request(tx, () => database.delete(key)),
              });
              return tx;
            },
          };
          open.onsuccess?.();
        });
        return open;
      },
    };
  }
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  beforeEach(() => {
    storage = new Map();
    database = new Map();
    vi.stubGlobal('localStorage', { getItem: (key: string) => storage.get(key) ?? null, setItem: (key: string, value: string) => storage.set(key, value), removeItem: (key: string) => storage.delete(key) });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal('indexedDB', memoryIndexedDb());
  });
  afterEach(() => {
    clearAutosave();
    vi.unstubAllGlobals();
  });

  it('resumes the saved map with every edit, not only the recipe', async () => {
    const project = editedProject();
    armAutosave(() => ({ settings: project.settings, mods: project.mods, world: project.world, view: { cx: 1, cy: 2, scale: 3 } }));
    await settle();
    const saved = await takeAutosave();
    expectEdits({ settings: saved!.settings, world: saved!.world, mods: saved!.mods }, project);
    expect(saved!.view).toEqual({ cx: 1, cy: 2, scale: 3 });
  });

  it('resumes from the recipe alone when the map write never landed', async () => {
    const project = editedProject();
    let world: World | undefined = project.world;
    armAutosave(() => ({ settings: project.settings, mods: project.mods, world }));
    await settle();
    // A new map is named by the recipe entry, but its write is lost (the page was discarded meanwhile).
    world = { ...project.world, stats: { ...project.world.stats, 'v2.waterEditRevision': 4 } };
    vi.stubGlobal('indexedDB', undefined);
    saveAutosaveNow();
    vi.stubGlobal('indexedDB', memoryIndexedDb());
    const saved = await takeAutosave();
    expect(saved?.settings.naming?.places).toEqual({ main: 'New Town' });
    expect(saved?.world).toBeUndefined();
  });
});
