/** Qualify the built lightweight plan preview in a standard cross-origin sandbox. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { capturePage, captureProfile, launchV2Chrome } from './v2_browser_driver.mjs';

const web = fileURLToPath(new URL('..', import.meta.url)),
  output = resolve(web, process.env.MAGNA_EMBED_DIST ?? 'dist-v2'),
  artifacts = resolve(web, 'out/city-embed');
const prefix = '/magna-urbis/v2/';
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const compressed = new Map(),
  served = [];
// The public site serves precompressed assets. Compress the large downloads
// before starting the timer, not synchronously inside a measured request.
for (const name of await readdir(resolve(output, 'assets'))) {
  if (!name.endsWith('.wasm') && !/^(?:cityEmbed|embed-).*\.js$/.test(name)) continue;
  const path = resolve(output, 'assets', name);
  compressed.set(path, gzipSync(await readFile(path)));
}
const assets = createServer(async (request, response) => {
  try {
    const url = new URL(request.url, 'http://localhost');
    if (!url.pathname.startsWith(prefix)) return response.writeHead(404).end();
    const path = resolve(output, decodeURIComponent(url.pathname.slice(prefix.length)));
    if (!path.startsWith(output + sep)) return response.writeHead(404).end();
    const ext = extname(path),
      zip = request.headers['accept-encoding']?.includes('gzip') && ['.html', '.js', '.css', '.json', '.wasm'].includes(ext);
    const body = (zip ? compressed.get(path) : undefined) ?? (zip ? gzipSync(await readFile(path)) : await readFile(path));
    if (zip) compressed.set(path, body);
    const delay = Number(process.env.MAGNA_EMBED_TEST_LATENCY_MS ?? 0);
    if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
    response.writeHead(200, { 'Content-Type': mime[ext] ?? 'application/octet-stream', 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'credentialless', 'Cross-Origin-Resource-Policy': 'cross-origin', ...(zip ? { 'Content-Encoding': 'gzip' } : {}) });
    served.push({ url: url.pathname, bytes: body.length });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(resolve => assets.listen(0, '127.0.0.1', resolve));
const base = `http://127.0.0.1:${assets.address().port}${prefix}`;
const parent = createServer((request, response) => {
  const src = new URL(request.url, 'http://localhost').searchParams.get('src');
  if (!src) return response.writeHead(204).end();
  const studio = new URL(src);
  studio.searchParams.delete('preview');
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end(
    '<!doctype html><style>body{margin:0}iframe{width:440px;height:320px;border:0}</style><iframe title="City preview" sandbox="allow-scripts allow-same-origin"></iframe><a id="studio" target="_blank">Open city</a><script>window.hostStart=performance.timeOrigin+performance.now();document.querySelector("iframe").src=' +
      JSON.stringify(src).replaceAll('<', '\\u003c') +
      ';document.querySelector("a").href=' +
      JSON.stringify(studio.href).replaceAll('<', '\\u003c') +
      ';</script>',
  );
});
await new Promise(resolve => parent.listen(0, '127.0.0.1', resolve));
const host = `http://127.0.0.1:${parent.address().port}/`;
const village = { format: 'fmg-burg-v1', i: 7, name: 'Built Plain', population: 300, mfcgSeed: '12340007', river: false, elevation: 100, culture: { base: 'English', type: 'Generic' } };
// Choose the benchmark before opening Chrome so the first town has a cold
// profile, including the isolation reload, WASM fetch and worker startup.
const burg = process.argv.includes('--town') ? { ...village, name: 'Brackenford', population: 2500, walls: true } : village;
function previewStages(shown, expectCapacity) {
  const stages = JSON.parse(shown.timing);
  const capacityMs = stages['capacity-submitted'];
  if (shown.wasmMode === 'threads' && Number(shown.wasmThreads) >= 6) {
    if (expectCapacity) assert.ok(capacityMs < stages['step-land'], 'Submit capacity probes before starting the street layout');
    else assert.equal(capacityMs, undefined, 'Skip speculative capacity work on villages');
  }
  return {
    capacitySubmittedMs: capacityMs, terrainMs: stages.terrain, regionMs: stages.region,
    streetsMs: stages['step-draft'] - stages['step-land'], layoutMs: stages.layout,
  };
}
const preview = new URL(base + 'embed.html');
preview.search = '?preview=1&lang=fr';
if (process.env.MAGNA_EMBED_TEST_PROFILE === 'local') preview.searchParams.set('profile', 'local');
preview.hash = new URLSearchParams({ burg: JSON.stringify(burg) }).toString();
const framed = url => host + '?' + new URLSearchParams({ src: url });
const result = { cases: [], errors: [], missing: [], served };
let browser;
try {
  await mkdir(artifacts, { recursive: true });
  browser = await launchV2Chrome({ gpu: !process.argv.includes('--software') && process.env.MAGNA_TEST_GPU !== '0', backend: 'default', freshProfile: true, viewport: { width: 1000, height: 800 } });
  result.gpu = captureProfile(browser);
  const page = await capturePage(browser),
    workers = new Set();
  page.on('worker', worker => {
    workers.add(worker);
    worker.on('close', () => workers.delete(worker));
  });
  page.on('pageerror', error => result.errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400) result.missing.push(response.url());
  });
  const open = async url => {
    await page.goto(framed(url), { waitUntil: 'domcontentloaded' });
    const frame = await (await page.waitForSelector('iframe')).contentFrame();
    await frame.waitForFunction(() => document.documentElement.dataset.detail === 'ready' || document.documentElement.dataset.state === 'error', null, { timeout: 180000 });
    return frame;
  };
  const read = frame => frame.evaluate(() => ({ ...document.documentElement.dataset, buttons: document.querySelectorAll('button').length, links: document.querySelectorAll('a').length, label: document.getElementById('progress-label')?.textContent }));
  let frame = await open(preview.href);
  const first = await read(frame);
  // Frame performance.now() alone omits the first navigation and isolation reload.
  const hostStart = await page.evaluate(() => window.hostStart);
  const firstPaint = await frame.evaluate(() => performance.timeOrigin + Number(document.documentElement.dataset.readyMs));
  result.hostToTownMs = Math.round(firstPaint - hostStart);
  assert.equal(first.state, 'ready', JSON.stringify(first));
  assert.equal(first.detailStyle, 'painted-map');
  assert.equal(first.previewMode, 'compact');
  assert.equal(first.quality, 'light');
  assert.equal(first.trees, 'omitted');
  const timing = JSON.parse(first.timing);
  assert(!('landuse' in timing), 'First preview skips detailed surroundings');
  assert(Number.isFinite(timing.roofs), 'First preview includes MU roof material colours');
  assert.equal(first.buttons, 0);
  assert.equal(first.links, 0);
  // A visitor's first frame reloads once to get the threads (src/v2/embedIsolation.ts).
  const web = process.env.MAGNA_EMBED_TEST_PROFILE !== 'local';
  if (web) {
    assert.ok(timing['step-draft'] < timing['step-plan'], 'The burg sends a street draft before finishing its plan');
    assert.ok(Number(first.streets) > 0);
    result.cold = { population: burg.population, ...previewStages(first, burg !== village) };
  }
  assert.equal(await frame.evaluate(() => crossOriginIsolated), web);
  assert.equal(first.wasmMode, web ? 'threads' : undefined);
  await page.locator('iframe').screenshot({ path: resolve(artifacts, 'preview.png') });
  result.cases.push({ case: 'first lightweight Painted frame', ...first });
  frame = await open(preview.href);
  const repeat = await read(frame);
  assert.equal(repeat.state, 'ready', JSON.stringify(repeat));
  assert.equal(repeat.previewCache, 'geometry', 'Reopening reuses the live plan geometry');
  const before = JSON.parse((await read(frame)).view),
    box = await page.locator('iframe').boundingBox();
  const pictureBefore = await page.locator('iframe').screenshot();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -350);
  await frame.waitForFunction(scale => JSON.parse(document.documentElement.dataset.view).scale > scale, before.scale);
  const zoomed = JSON.parse((await read(frame)).view);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 35, { steps: 4 });
  await page.mouse.up();
  await frame.waitForFunction(cx => JSON.parse(document.documentElement.dataset.view).cx !== cx, zoomed.cx);
  assert.equal((await read(frame)).previewCache, 'geometry', 'Gestures keep the cached live plan');
  assert.notDeepEqual(await page.locator('iframe').screenshot({ path: resolve(artifacts, 'gestures.png') }), pictureBefore);
  result.cases.push({ case: 'wheel zoom and pointer pan without controls', before, after: JSON.parse((await read(frame)).view) });
  await page.locator('iframe').evaluate(element => {
    element.style.width = '880px';
    element.style.height = '640px';
  });
  await frame.waitForFunction(() => innerWidth === 880 && innerHeight === 640);
  assert.equal((await read(frame)).state, 'ready');
  result.cases.push({ case: 'cache and resize', ...repeat });
  const popupPromise = browser.waitForEvent('page');
  await page.locator('#studio').click();
  const studio = await popupPromise;
  await studio.waitForURL(url => url.pathname.endsWith('/v2.html'), { timeout: 30000 });
  const opened = new URL(studio.url());
  assert.deepEqual(JSON.parse(new URLSearchParams(opened.hash.slice(1)).get('city')), burg);
  assert.equal(opened.searchParams.get('lang'), 'fr');
  // Exercise the production entry through generation, not just its HTML: a lazy
  // studio chunk can otherwise deadlock against the entry's top-level await.
  opened.searchParams.set('test', '1');
  await studio.goto(opened.href, { waitUntil: 'domcontentloaded' });
  await studio.waitForFunction(() => window.__v2Test?.world()?.urban?.buildings?.length > 0 && !window.__v2Test.summary().busy, null, { timeout: 90000 });
  result.cases.push({ case: 'shared city link finishes production startup', buildings: await studio.evaluate(() => __v2Test.world().urban.buildings.length) });
  await studio.locator('#changelog-open').click();
  const releaseNotes = await readFile(new URL('../../docs/DESKTOP_RELEASE_NOTES.md', import.meta.url), 'utf8');
  const expectedSections = releaseNotes.split(/^## /m).slice(1, 5);
  assert.equal(expectedSections.length, 4);
  const changelog = studio.locator('.changelog-versions');
  const versions = await changelog.locator('section h3').allTextContents();
  assert.deepEqual(
    versions,
    expectedSections.map(section => section.split(/\r?\n/, 1)[0].trim()),
  );
  const firstChange = expectedSections[0].split(/\r?\n/).find(line => line.startsWith('- '));
  assert.ok(firstChange, 'The newest release has a change to display');
  const newestChangelog = await changelog.locator('section').first().innerText();
  assert.ok(newestChangelog.includes(firstChange.slice(2).replaceAll('`', '')), 'The built changelog shows the newest change');
  result.changelog = versions;
  await studio.close();
  if (web) {
    // The host may select its first burg as soon as the empty frame starts,
    // or leave time for the optional computation. Neither may leak a drawing.
    for (const delay of [100, 3000]) {
      const idle = new URL(preview);
      idle.hash = '';
      await page.goto(framed(idle.href), { waitUntil: 'domcontentloaded' });
      frame = await (await page.waitForSelector('iframe')).contentFrame();
      await frame.waitForFunction(() => document.getElementById('map')?.style.touchAction === 'none');
      await page.waitForTimeout(delay);
      assert.equal((await read(frame)).step, undefined, 'Empty frames show no town');
      const selected = { ...village, name: 'Selected town', population: 2500, i: delay };
      idle.hash = new URLSearchParams({ burg: JSON.stringify(selected) }).toString();
      await page.locator('iframe').evaluate((element, url) => (element.src = url), idle.href);
      await frame.waitForFunction(() => ['ready', 'error'].includes(document.documentElement.dataset.state));
      const shown = await read(frame);
      assert.equal(shown.state, 'ready', JSON.stringify(shown));
      assert.equal(shown.previewCache, 'miss');
      assert.equal(shown.firstStep, 'draft');
      assert.ok(Number(shown.streets) > 0);
      assert.equal(await frame.title(), selected.name);
      result.cases.push({
        case: 'first selection after opening an empty iframe', delay, readyMs: Number(shown.readyMs), streets: Number(shown.streets),
        ...previewStages(shown, true),
      });
    }
  }
  const bad = new URL(preview);
  bad.hash = 'burg=%7Bbad';
  frame = await open(bad.href);
  assert.equal((await read(frame)).state, 'error');
  await page.goto('about:blank');
  const deadline = Date.now() + 10000;
  while (workers.size && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(workers.size, 0, 'Disposed frames stop their workers');
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.missing, []);
  result.ok = true;
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  result.failure = error.stack;
  throw error;
} finally {
  await mkdir(artifacts, { recursive: true });
  await writeFile(resolve(artifacts, 'report.json'), JSON.stringify(result, null, 2));
  await browser?.close();
  await Promise.all([new Promise(resolve => parent.close(resolve)), new Promise(resolve => assets.close(resolve))]);
}
