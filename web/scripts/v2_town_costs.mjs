/** CPU timings for the retained city products. Run from web with a binary project as the first argument. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const bytes = readFileSync(process.argv[2]);
const server = await createServer({ root: fileURLToPath(new URL('../', import.meta.url)), configFile: false, appType: 'custom', logLevel: 'error', server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true, include: [] } });
const ms = {};
function timed(stage, work) {
  const start = performance.now();
  const value = work();
  ms[stage] = Math.round((performance.now() - start) * 10) / 10;
  return value;
}
try {
  const load = path => server.ssrLoadModule('/src/' + path);
  const { parseProjectBinary } = await load('v2/projectBinary.ts');
  const { combineV2NativeScenes, v2NativeCities } = await load('v2/urban3d.ts');
  const { city3dBuildingsSteps } = await load('render/city3d/display.ts');
  const { TerrainHeights } = await load('render/world/heights.ts');
  const { Terrain3dCollisions } = await load('render/world/terrain3dCollisions.ts');
  const { buildCityScene } = await load('render/city/model/scene.ts');
  const { retainedBoundaryGraph } = await load('render/parcelBoundaryGraph.ts');
  const { runSteps } = await load('render/runSteps.ts');
  const { world } = await parseProjectBinary(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const cities = v2NativeCities(world);
  const source = combineV2NativeScenes(cities);
  assert.ok(source?.buildings.length, 'Expected a town with placed buildings');
  const grid = world.terrain.height;
  const heights = new TerrainHeights(grid.data, grid.w, world.mapSize, 0, 1);
  const reuse = new WeakMap();
  const compose = batch => runSteps(city3dBuildingsSteps(batch, { heightAt: (x, y) => heights.heightAt(x, y), terraces: true }, reuse));
  const first = timed('firstBuildings', () => compose(source));
  const index = timed('firstCollisions', () => new Terrain3dCollisions(first, heights, 1));
  const edited = { ...source, buildings: source.buildings.slice() };
  const at = Math.floor(edited.buildings.length / 2);
  // Change one input object, leaving every neighbour and its geometry available for reuse.
  edited.buildings[at] = structuredClone(edited.buildings[at]);
  const next = timed('oneBuilding', () => compose(edited));
  assert.notEqual(first.buildings[at], next.buildings[at]);
  const reused = next.buildings.filter((b, i) => b === first.buildings[i]).length;
  timed('replaceCollision', () => index.replace(next.buildings[at]));
  // Use every non-reserve parcel, including open blocks. This measures the graph separately from fence eligibility.
  const scene = buildCityScene(
    cities.flatMap(city => city.layouts),
    cities.flatMap(city => city.partitions ?? []),
  );
  const rings = scene.parcels.flatMap((p, owner) => (p.use === 'reserve' ? [] : [p.shape.outer, ...p.shape.holes].filter(ring => ring.length >= 3).map(ring => ({ owner, ring }))));
  assert.ok(rings.length);
  const graph = () => retainedBoundaryGraph(scene.layouts, rings, true);
  const { nodes, edges } = timed('firstGraph', graph);
  const again = timed('retainedGraph', graph);
  assert.equal(again.edges.length, edges.length);
  assert.equal(again.nodes.length, nodes.length);
  console.log(JSON.stringify({ metres: world.mapSize, buildings: first.buildings.length, reused, rings: rings.length, nodes: nodes.length, edges: edges.length, ms }, null, 2));
} finally {
  await server.close();
}
