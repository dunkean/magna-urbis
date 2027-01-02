/** CPU regression check for a local binary project. Run from web with
 * node scripts/v2_house_stream_check.mjs path/to/town.muproj
 * Each mode gets a fresh heap. Geometry timings include hashing, not GPU uploads. */
import { strict as assert } from 'node:assert';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const [, , file, mode] = process.argv;
if (!file) throw Error('Expected a binary .muproj file');
if (!mode) {
  const run = name => {
    const result = spawnSync(process.execPath, ['--expose-gc', fileURLToPath(import.meta.url), file, name], { encoding: 'utf8', windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
    if (result.error) throw result.error;
    if (result.status !== 0) throw Error(`${name} failed (${result.status ?? result.signal})`);
    const { scene, views } = JSON.parse(result.stdout);
    console.log(name, scene);
    console.table(views);
    return views.map(({ level, count, bytes, panels, digest }) => ({ level, count, bytes, panels, digest }));
  };
  const eager = run('eager');
  const streamed = run('streamed');
  assert.deepEqual(streamed, eager);
  assert.deepEqual(streamed[3], streamed[2]);
  console.log('Matching geometry and facade instances across modes and on revisit.');
} else {
  assert.ok(['eager', 'streamed'].includes(mode) && global.gc);
  const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
  try {
    const load = path => server.ssrLoadModule('/src/' + path);
    const { parseProjectBinary } = await load('v2/projectBinary.ts');
    const { combineV2NativeScenes, v2NativeCities } = await load('v2/urban3d.ts');
    const { city3dBuildingsSteps } = await load('render/city3d/display.ts');
    const { BLOCK_CELLS, BlockGrouping, blockPart, worldPaint, worldSeat } = await load('render/world/buildingsBlocks.ts');
    const { BuildingColorSlots } = await load('render/world/buildingsSlots.ts');
    const { TerrainHeights } = await load('render/world/heights.ts');
    const { FacadePanels, PANEL_STRIDE } = await load('render/world/buildingsPanels.ts');
    const heap = () => {
      global.gc();
      global.gc();
      return process.memoryUsage().heapUsed;
    };
    const buffer = readFileSync(file);
    const project = await parseProjectBinary(buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.length));
    const world = project.world;
    const source = combineV2NativeScenes(v2NativeCities(world));
    assert.ok(source?.buildings.length, 'Expected a town with placed buildings');
    const grid = world.terrain.height;
    const heights = new TerrainHeights(grid.data, grid.w, world.mapSize, 0, 1);
    const streamed = mode === 'streamed';
    const steps = city3dBuildingsSteps(source, { deferRoofs: streamed, heightAt: (x, y) => heights.heightAt(x, y), terraces: true });
    // Keep the input alive through the last GC, independent of V8 stack liveness.
    globalThis.inputs = [project, source, heights];
    const baseline = heap();
    const start = performance.now();
    let step = steps.next();
    while (!step.done) step = steps.next();
    const town = step.value;
    const scene = { map: world.mapSize, buildings: town.buildings.length, ms: Math.round(performance.now() - start), heapBytes: heap() - baseline };
    const group = new BlockGrouping(town, heights, 1);
    group.step(Infinity);
    const slots = new BuildingColorSlots();
    const seat = worldSeat(heights, 1);
    const paint = worldPaint(town, { style: 'cartographic', diagnostic: 'none', roof: 'v2' }, group.altitudes, undefined, slots);
    const blocks = group.blocks.filter(b => b.key.endsWith('/building')).sort((a, b) => b.buildings.length - a.buildings.length);
    assert.ok(blocks.length);
    const views = [4, 3, 2, 2].map(level => {
      // Every town block as boxes, then fewer as the mesh gets finer.
      const limit = [650, 2600, Infinity][level - 2];
      const hash = createHash('sha256');
      const begin = performance.now();
      let count = 0,
        bytes = 0,
        panels = 0;
      for (const block of blocks) {
        if (count >= limit) break;
        const batch = level === 2 ? new FacadePanels(BLOCK_CELLS ** 2) : undefined;
        slots.hold(block.buildings, level);
        for (let i = 0; i < block.buildings.length; i += 8) {
          const part = blockPart(block, level, paint, seat, i, Math.min(block.buildings.length, i + 8), streamed ? batch : undefined);
          const vertices = !streamed && batch ? batch.extract(part) : part;
          hash.update(vertices);
          bytes += vertices.byteLength;
        }
        if (batch) {
          hash.update(batch.data.subarray(0, batch.count * PANEL_STRIDE));
          bytes += batch.bytes;
          panels += batch.count;
        }
        count += block.buildings.length;
      }
      return { level, count, bytes, panels, ms: Math.round(performance.now() - begin), heapBytes: heap() - baseline, digest: hash.digest('hex') };
    });
    console.log(JSON.stringify({ scene, views }));
  } finally {
    await server.close();
  }
}
