// From web/: node scripts/urban_native_api_check.mjs [isolated local executable]
// Owns its ephemeral port/process; never connects to or stops the user's service.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tsImport } from 'tsx/esm/api';

const executable = process.argv[2] ?? 'E:/CodexArtifacts/city-generator-local-review-2026-10-21/release/magna-urbis-local.exe';
const socket = createServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const child = spawn(executable, ['--port', String(port)], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
child.stderr.on('data', bytes => {
  log += bytes;
});
child.stdout.on('data', bytes => {
  log += bytes;
});
const base = `http://127.0.0.1:${port}`;
const session = 'urban-native-review-v1';
let id = 0;
async function post(path, input) {
  const response = await fetch(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
  assert.ok(response.ok, `${path}: ${response.status} ${await response.clone().text()}`);
  const output = await response.json();
  assert.notEqual(output.ok, false, `${path}: ${JSON.stringify(output.error)}`);
  return output.data ?? output;
}
const urban = (kind, input) => post('/urban', { session, id: ++id, seed: 'urban-native-review-v1', kind, ...input });
try {
  await new Promise((resolve, reject) => {
    child.on('error', reject);
    const timer = setTimeout(() => reject(new Error(`Native startup timeout: ${log}`)), 30000);
    child.stdout.on('data', bytes => {
      if (bytes.toString().includes('"ready":true')) {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  assert.equal((await fetch(`${base}/status`).then(r => r.json())).backend, 'rust-native');
  const n = 32,
    width = 1000,
    count = n * n;
  let header = Buffer.from(JSON.stringify({ session, n, width }));
  header = Buffer.concat([header, Buffer.alloc((4 - (header.length % 4)) % 4, 32)]);
  const bytes = Buffer.alloc(4 + header.length + 17 * count);
  bytes.writeUInt32LE(header.length);
  header.copy(bytes, 4);
  const start = 4 + header.length;
  for (let i = 0; i < count; i++) {
    bytes.writeFloatLE(30, start + i * 4);
    bytes.writeInt32LE(-1, start + count * 12 + i * 4);
  }
  const uploaded = await fetch(`${base}/raster`, { method: 'POST', body: bytes });
  assert.ok(uploaded.ok);
  assert.equal((await uploaded.json()).ok, true);
  const context = { role: 'artisan', resources: ['timber', 'clay'], period: '', mode: 'inspired', navigableAccess: false, lore: ['temple'] };
  const { layouts } = await urban('quarters', {
    sites: [{ key: 'review', name: 'Review', population: 300, culture: 'european-organic', center: { x: 500, y: 500 }, radius: 140 }],
    roads: [],
    layoutConfig: { scope: 'district', count: 4, radius: 140, culture: 'site', programme: context, footprint: { mechanism: 'legacy', budget: 'radius' } },
  });
  let { partitions } = await urban('parcels', { layouts, parcelConfig: {} });
  const before = partitions.map(p => p.parcels);
  const reallocated = await urban('programme', { layouts, partitions });
  const metric = value => JSON.parse(JSON.stringify(value, (_key, v) => (typeof v === 'number' ? Math.round(v * 1e8) / 1e8 : v)));
  assert.deepEqual(metric(reallocated.partitions.map(p => p.parcels)), metric(before), 'Parcels changed beyond JSON numeric precision (10 nm)');
  partitions = reallocated.partitions;
  const { placementRequests } = await urban('buildingSites', { layouts, partitions });
  assert.ok(placementRequests.length > 0);
  const { silhouetteScene } = await tsImport('../src/ui/urbanSilhouettes.ts', import.meta.url);
  const scene = silhouetteScene(placementRequests);
  assert.ok(scene.buildings.length > 0);
  const report = {
    backend: 'rust-native',
    port,
    seed: 'urban-native-review-v1',
    layouts: layouts.length,
    parcels: partitions.reduce((n, p) => n + p.parcels.length, 0),
    requests: placementRequests.length,
    accepted: scene.buildings.length,
    refused: scene.refusals.length,
    functions: Object.fromEntries([...new Set(placementRequests.map(r => r.function))].map(f => [f, placementRequests.filter(r => r.function === f).length])),
    demands: partitions.flatMap(p => p.programme.demands).map(({ function: f, requested, parcelCapacity, builtCapacity, openCapacity, deficit }) => ({ function: f, requested, parcelCapacity, builtCapacity, openCapacity, deficit })),
    checks: ['retained-raster', 'quarters', 'parcels', 'programme-immutable-parcels', 'buildingSites', 'massing'],
  };
  mkdirSync('out/urban-native', { recursive: true });
  writeFileSync('out/urban-native/report.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  child.kill();
  if (child.exitCode === null) await new Promise(resolve => child.once('exit', resolve));
}
