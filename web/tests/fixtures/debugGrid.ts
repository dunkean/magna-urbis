import type { PathLike } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { vi } from 'vitest';

const stubs = vi.hoisted(() => ({ out: '', files: new Map<string, string | Buffer>(), decors: new Map<string, Buffer>(), launch: vi.fn(), exportDecor: vi.fn() }));

vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>();
  const isFixture = (path: PathLike): path is string => typeof path === 'string' && !!stubs.out && (path === stubs.out || path.startsWith(stubs.out + sep));
  const isLock = (path: PathLike) => typeof path === 'string' && stubs.out && basename(path) === '.capture.lock';
  const lockFd = -42;
  return {
    ...fs,
    existsSync: (path: PathLike) => (isFixture(path) ? stubs.files.has(path) : fs.existsSync(path)),
    readFileSync: (path: PathLike, encoding?: BufferEncoding) => {
      if (typeof path === 'string' && stubs.decors.has(basename(path))) return stubs.decors.get(basename(path));
      if (isFixture(path)) return stubs.files.get(path);
      return fs.readFileSync(path, encoding);
    },
    mkdirSync: (path: PathLike, options?: { recursive?: boolean }) => {
      if (stubs.out && typeof path === 'string' && path.endsWith(join('out', 'debug-grid'))) return;
      if (!isFixture(path)) return fs.mkdirSync(path, options);
    },
    openSync: (path: PathLike, flags: string) => (isLock(path) ? lockFd : fs.openSync(path, flags)),
    closeSync: (fd: number) => {
      if (fd !== lockFd) fs.closeSync(fd);
    },
    unlinkSync: (path: PathLike) => {
      if (isFixture(path)) stubs.files.delete(path);
      else if (!isLock(path)) fs.unlinkSync(path);
    },
    writeFileSync: (path: PathLike | number, data: string | Buffer) => {
      if (path === lockFd) return;
      if (typeof path === 'string' && isFixture(path)) stubs.files.set(path, data);
      else fs.writeFileSync(path, data);
    },
    renameSync: (from: PathLike, to: PathLike) => {
      if (!isFixture(from) || !isFixture(to)) return fs.renameSync(from, to);
      const data = stubs.files.get(from);
      if (data === undefined) throw new Error(`Missing fixture file ${from}`);
      stubs.files.set(to, data);
      stubs.files.delete(from);
    },
  };
});

vi.mock('node:child_process', async importOriginal => ({ ...(await importOriginal<typeof import('node:child_process')>()), execFileSync: () => '' }));

// The driver exports a missing or rejected decor in the lane's browser.
vi.mock('../../scripts/export_decors.mjs', () => ({ exportGridDecor: stubs.exportDecor }));

vi.mock('../../scripts/v2_browser_driver.mjs', () => ({
  launchV2Chrome: stubs.launch,
  capturePage: async (context: { page: unknown }) => context.page,
  openV2: async () => {},
  requireCaptureGpu: async () => 'RTX 4090',
  settleV2: async () => ({ compositor: { active: true } }),
  assertV2GroundVariant: async () => {},
}));

export function debugGridRow(id: string) {
  return {
    key: id,
    decorId: `debug-grid-fixture-${id}`,
    seed: `seed-${id}`,
    culture: 'elven',
    population: 15000,
    mapSizeM: 6000,
    biome: 'temperate',
    terrain: 'flat',
    source: 'procedural',
    river: 'auto',
    coastForms: [] as string[],
    settlementCount: 1,
    shots: ['inland-far-2d', 'inland-close-2d', 'inland-close-3d'].map(view => ({ view, style: 'satellite', seasonValue: 0.5, image: `shots/${id}/${view}.png` })),
  };
}

type Row = ReturnType<typeof debugGridRow>;
const views = { 'inland-far-2d': { camera: '2d' }, 'inland-close-2d': { camera: '2d-core' }, 'inland-close-3d': { pairedWith: 'inland-close-2d' } };
const drivers = import.meta.glob<{ captureGrid(plan: { contexts: Row[]; rules: { views: typeof views } }, out: string, values: object): Promise<void> }>('../../scripts/sheets/v2drive.mjs');

export async function debugGridFixture() {
  const { captureGrid } = await drivers['../../scripts/sheets/v2drive.mjs']();
  const out = join(tmpdir(), 'magna-debug-grid-fixture');
  stubs.out = out;
  // A failed export writes no decor, as the exporter does after its last attempt.
  stubs.exportDecor.mockReset().mockResolvedValue({ done: 0, failed: 1 });

  function decor(row: Row, seed = row.seed, requestedSeed?: string) {
    const meta = {
      id: row.decorId,
      width: row.mapSizeM,
      seed,
      tags: { debugGrid: row.key, climate: row.biome, terrain: row.terrain, source: row.source, hydrology: 'rust', river: row.river, coast: 'inland', requestedSeed },
      settlements: [{ population: row.population, culture: row.culture }],
    };
    const header = Buffer.from(JSON.stringify({ meta, n: 1 }));
    const prefix = Buffer.alloc(12);
    prefix.writeUInt32LE(0x4344554d, 0);
    prefix.writeUInt32LE(1, 4);
    prefix.writeUInt32LE(header.length, 8);
    const raster = Buffer.alloc(17);
    raster.writeFloatLE(stubs.decors.size, 0);
    stubs.decors.set(`${row.decorId}.decor`, gzipSync(Buffer.concat([prefix, header, raster])));
  }

  function browser(row: Row) {
    let camera = { x: 1, y: 2, scale: 0.5, pitch: 0 };
    const hook = {
      settings: () => ({ appearance: { city: { treeDistance: 600, trees3d: false } } }),
      loadSettings: vi.fn(async (_settings: unknown) => {}),
      prepare: vi.fn((_request: unknown) => {}),
      run: async () => {},
      summary: () => ({ town: { x: 1, y: 2, buildings: 10 }, decor: row.decorId, mapSize: row.mapSizeM }),
      world: () => ({ mapSize: row.mapSizeM, settlements: [{ center: { x: 1, y: 2 } }] }),
      setShotAppearance: () => 'render-v2',
      buildingDetail: () => ({ chosen: 'crafted', quality: 'full', effective: 'crafted', presented: 'crafted' }),
      view: vi.fn((framing: string): { cx: number; cy: number; scale: number } | Promise<never> => {
        camera = { x: 1, y: 2, scale: framing === '2d-core' ? 1.4 : 0.5, pitch: 0 };
        return { cx: camera.x, cy: camera.y, scale: camera.scale };
      }),
      getView: () => ({ cx: camera.x, cy: camera.y, scale: camera.scale }),
      setView: (view: { cx: number; cy: number; scale: number }) => (camera = { ...camera, x: view.cx, y: view.cy, scale: view.scale }),
      setCamera3d: vi.fn((view: typeof camera) => (camera = view)),
      camera3d: () => camera,
    };
    const viewport = { clientWidth: 1, clientHeight: 1, children: [], getBoundingClientRect: () => ({ width: 1, height: 1 }) };
    const querySelector = vi.fn((_selector: string) => viewport);
    const screenshot = vi.fn(async () => Buffer.from('mock PNG'));
    const page = { on: () => {}, close: vi.fn(async () => {}), addStyleTag: vi.fn(async () => {}), evaluate: async (callback: (arg?: unknown) => unknown, arg?: unknown) => callback(arg), locator: vi.fn((_selector: string) => ({ screenshot })) };
    const close = vi.fn(async () => {});
    stubs.launch.mockImplementationOnce(async () => {
      vi.stubGlobal('window', { __v2Test: hook });
      vi.stubGlobal('document', { querySelector, body: { querySelectorAll: () => [] } });
      // A lane keeps its first tab idle and clears V2 storage through CDP between contexts.
      return { page, close, pages: () => [page], newCDPSession: async () => ({ send: async () => {}, detach: async () => {} }) };
    });
    return { hook, page, querySelector, screenshot, close };
  }

  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  return {
    decor,
    browser,
    launch: stubs.launch,
    exportDecor: stubs.exportDecor,
    capture: (contexts: Row[]) => captureGrid({ contexts, rules: { views } }, out, {}),
    report: (row: Row) => JSON.parse(stubs.files.get(join(out, 'state', `${row.key}.json`))!.toString()),
    hasImage: (path: string) => stubs.files.has(join(out, path)),
    dispose: () => {
      errors.mockRestore();
      stubs.out = '';
      stubs.files.clear();
      stubs.decors.clear();
      stubs.launch.mockReset();
      vi.unstubAllGlobals();
    },
  };
}
