/** Verify that a retained decor exports losslessly to the native surface format through V2. Run with node --import tsx. */
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { decodeDecor } from '../src/ui/decor.ts';
import { decodeSurfaceBinary } from '../src/surface/binary.ts';
import { validateSurfacePacket } from '../src/surface/packet.ts';
import { capturePage, launchV2Chrome, openV2, requireCaptureGpu, runV2Stage, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const source = resolve(option('decor', 'decors/city-04-mountain-bay-s.decor'));
const out = resolve(option('out', 'out/surface/ui'));
await mkdir(out, { recursive: true });
const bytes = await readFile(source);
const { meta, raster } = decodeDecor(bytes);
const browser = await launchV2Chrome({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
try {
  const page = await capturePage(browser);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await openV2(page, option('url', V2_BASE), { quality: 'full', profile: 'web' });
  const renderer = await requireCaptureGpu(page);
  await page.route('**/decors/surface-verification.decor', route => route.fulfill({ body: bytes, contentType: 'application/octet-stream' }));
  await page.evaluate(request => window.__v2Test.prepare(request), { decor: 'surface-verification', culture: meta.settlements[0]?.culture ?? 'european-organic', population: meta.settlements[0]?.population ?? 500, seed: meta.seed });
  await runV2Stage(page, 'region');
  await settleV2(page);
  await page.locator('#map').screenshot({ path: resolve(out, 'retained-source.png') });
  const binaryPath = resolve(out, 'retained-source.surfacebin');
  const [download, responsiveFrames] = await Promise.all([
    page.waitForEvent('download', { timeout: 240000 }),
    page.evaluate(async () => {
      let frames = 0,
        handle;
      const tick = () => {
        frames++;
        handle = requestAnimationFrame(tick);
      };
      handle = requestAnimationFrame(tick);
      try {
        await window.__v2Test.exportRetainedSurface('retained-source.surfacebin');
      } finally {
        cancelAnimationFrame(handle);
      }
      return frames;
    }),
  ]);
  await download.saveAs(binaryPath);
  const packet = decodeSurfaceBinary(await readFile(binaryPath));
  validateSurfacePacket(packet);
  assert.equal(packet.source.meta.id, meta.id);
  assert.equal(packet.source.meta.seed, meta.seed);
  assert.equal(packet.world.terrain.width, raster.n);
  assert.equal(packet.world.terrain.height, raster.n);
  assert(responsiveFrames > 1, 'Surface export blocked the animation loop');
  assert.deepEqual(errors, []);
  await writeFile(resolve(out, 'report.json'), JSON.stringify({ source, binaryPath, renderer, responsiveFrames, samples: packet.world.terrain.heights.length, errors }, null, 2));
} finally {
  await browser.close();
}
