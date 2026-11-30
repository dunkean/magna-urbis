// Capture the V2 regional road request and the exact raster it used.
// From web/: node scripts/capture_roads.mjs web|local [--url <V2 base>] [--server <engine URL>]
// Outputs use the /raster wire format and the JSON accepted by the roads_replay Rust example.
import { mkdirSync, writeFileSync } from 'node:fs';
import { capturePage, launchV2Chrome, openV2, runV2Stage, V2_BASE } from './v2_browser_driver.mjs';

const profile = process.argv[2] ?? 'web';
if (!['local', 'web'].includes(profile)) throw new Error('Expected web or local profile');
const option = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? fallback : process.argv[i + 1];
};
const browser = await launchV2Chrome({ gpu: false });
try {
  const page = await capturePage(browser);
  await openV2(page, option('url', V2_BASE), { profile, localServer: option('server', 'http://127.0.0.1:8791'), threads: 'off' });
  await page.evaluate(profile => window.__v2Test.prepareRegion({ extent: 3000, settlementCount: 4, generation: 'procedural', options: { seed: 'bench-matrix' }, runtime: { backend: profile === 'local' ? 'native' : 'rust', source: 'procedural', compute: 'cpu' } }), profile);
  await runV2Stage(page, 'region');
  await page.evaluate(() => window.__v2Test.captureRequests());
  const report = await runV2Stage(page, 'settlements');
  const captured = JSON.parse(await page.evaluate(() => window.__v2Test.capture('roads')));
  const { width, n, height, water, waterLevel, riverWidth, riverIds, physical, geometry, region, ...request } = captured;
  if (!request.roads || !request.sites?.length || height?.length !== n * n) throw new Error('V2 did not capture a complete regional roads request');
  const header = Buffer.from(JSON.stringify({ session: 'replay', width, n, geometry, region, physicalN: physical?.n, physicalInterpolation: physical?.interpolation, physicalFloor: physical?.floor }));
  const padded = Buffer.alloc(Math.ceil(header.length / 4) * 4, 32);
  header.copy(padded);
  const length = Buffer.alloc(4);
  length.writeUInt32LE(padded.length);
  const f32 = field => Buffer.from(Float32Array.from(field, value => value ?? NaN).buffer);
  const planes = [f32(height), f32(waterLevel), f32(riverWidth), Buffer.from(Int32Array.from(riverIds).buffer), Buffer.from(water)];
  if (physical) planes.push(f32(physical.height));
  mkdirSync('out', { recursive: true });
  writeFileSync(`out/roads-${profile}-raster.bin`, Buffer.concat([length, padded, ...planes]));
  writeFileSync(`out/roads-${profile}-request.json`, JSON.stringify(request));
  console.log(JSON.stringify(report));
} finally {
  await browser.close();
}
