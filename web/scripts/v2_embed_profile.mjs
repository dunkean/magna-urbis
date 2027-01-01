/**
 * Times the Azgaar preview as its host sees it, in fresh Chrome profiles: a first visit, the next burg in the same frame, a return
 * to a burg already drawn, a burg chosen while another is made, a new frame, and a frame opened empty beforehand.
 *
 *   node scripts/v2_embed_profile.mjs --site=https://magna-urbis.org/ --mbps=40 --runs=3
 *   node scripts/v2_embed_profile.mjs --site=dist-v2 --mbps=40 --runs=3
 *
 * `--site` is a published address or a built folder. Both are served from this computer's memory through a connection of `--mbps`
 * (0: no limit) and `--latency` ms per request, so that two versions compare. `--query=engine=split` adds to the frame's address.
 * `land`, `town` and `complete` count from the moment the host sets the address. `blank` is the time without any picture after that
 * moment. `longTasks` are the page's own (over 50 ms). The median of the runs is printed; every run goes to out/city-embed/performance-<host>[-<query>].json.
 */
import { createServer } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:https';
import { extname, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { capturePage, captureProfile, launchV2Chrome } from './v2_browser_driver.mjs';

const option = (name, fallback) => process.argv.find(value => value.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback,
  site = option('site', 'dist-v2'),
  mbps = Number(option('mbps', 40)),
  latency = Number(option('latency', 20)),
  query = option('query', ''),
  runs = Number(option('runs', 3)),
  population = Number(option('population', 2500));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.json': 'application/json', '.webp': 'image/webp' };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

const answers = new Map();
async function readSite(path) {
  if (!/^https:/.test(site)) {
    const body = await readFile(join(site, path)).catch(() => undefined);
    return body ? { status: 200, headers: { 'Content-Type': TYPES[extname(path)] ?? 'application/octet-stream', 'Content-Encoding': 'gzip', 'Cache-Control': 'max-age=600' }, body: gzipSync(body) } : { status: 404, headers: {}, body: Buffer.alloc(0) };
  }
  return new Promise((resolve, reject) => {
    httpRequest(new URL(path, site), { headers: { 'Accept-Encoding': 'gzip' } }, answer => {
      const parts = [];
      answer.on('data', part => parts.push(part));
      answer.on('error', reject);
      answer.on('end', () => {
        const headers = {};
        for (const name of ['content-type', 'content-encoding', 'cache-control']) if (answer.headers[name]) headers[name] = answer.headers[name];
        resolve({ status: answer.statusCode, headers, body: Buffer.concat(parts) });
      });
    })
      .on('error', reject)
      .end();
  });
}
/** When the shared connection is free again. */
let free = 0,
  sent = 0;
const PART = 16384;
const relay = createServer(async (request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname.slice(1);
  if (!answers.has(path)) answers.set(path, readSite(path));
  try {
    const { status, headers, body } = await answers.get(path);
    await wait(latency);
    response.writeHead(status, { ...headers, 'Content-Length': body.length });
    sent += body.length;
    for (let at = 0; at < body.length; at += PART) {
      const part = body.subarray(at, at + PART);
      if (mbps > 0) {
        // A timer of Windows lasts 15 ms or more: what it took too long is caught up.
        free = Math.max(free, performance.now() - 50) + (part.length * 8) / (mbps * 1000);
        if (free - performance.now() > 2) await wait(free - performance.now());
      }
      response.write(part);
    }
    response.end();
  } catch {
    response.destroy();
  }
});
await new Promise(resolve => relay.listen(0, '127.0.0.1', resolve));
const endpoint = `http://127.0.0.1:${relay.address().port}/embed.html`;
const host = createServer((_request, response) => {
  response.writeHead(200, { 'Content-Type': 'text/html' });
  response.end('<!doctype html><style>body{margin:0}iframe{border:0;width:440px;height:320px}</style><iframe sandbox="allow-scripts allow-same-origin"></iframe>');
});
await new Promise(resolve => host.listen(0, '127.0.0.1', resolve));

/** In the frame: when a picture is on screen, when the town is, and the page's long tasks. */
function watchFrame() {
  if (window.parent === window) return;
  const seen = (window.__embedTimes = { pictures: [], longTasks: [] });
  new PerformanceObserver(list => seen.longTasks.push(...list.getEntries().map(entry => ({ at: performance.timeOrigin + entry.startTime, ms: entry.duration })))).observe({ type: 'longtask', buffered: true });
  let last;
  const look = () => {
    const { step, state, detail } = document.documentElement?.dataset ?? {},
      picture = [...document.querySelectorAll('#map > div')].some(element => !element.hidden && element.querySelector('canvas')),
      now = JSON.stringify([picture, step, state, detail]);
    if (now !== last) seen.pictures.push({ at: performance.timeOrigin + performance.now(), picture, step, state, detail });
    last = now;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

const burg = (seed, name) => '#' + new URLSearchParams({ burg: JSON.stringify({ format: 'fmg-burg-v1', i: seed % 1000, name, population, mfcgSeed: String(seed), walls: true, river: false, elevation: 100, culture: { base: 'English', type: 'Generic' } }) });
const address = hash => endpoint + '?preview=1&lang=en' + (query && '&' + query) + hash;
const report = { date: new Date().toISOString(), site, query, mbps, latency, population, runs: [] };
let browser;

/** `only`: the first visit alone, which fills the relay. */
async function run(only = false) {
  browser = await launchV2Chrome({ backend: 'default', freshProfile: true, viewport: { width: 700, height: 500 } });
  report.gpu ??= captureProfile(browser);
  const page = await capturePage(browser),
    errors = [],
    result = { errors };
  page.on('pageerror', error => errors.push(error.message));
  await browser.addInitScript(watchFrame);
  const openHost = () => page.goto(`http://127.0.0.1:${host.address().port}/`);
  /** Sets the frame's address: the time at which the host did. */
  const show = hash =>
    page.locator('iframe').evaluate((element, url) => {
      element.src = url;
      return performance.timeOrigin + performance.now();
    }, address(hash));
  const inFrame = () => page.frames().find(frame => frame.url().startsWith(new URL(endpoint).origin));
  const measure = async (name, hash) => {
    sent = 0;
    const from = await show(hash);
    await page.frameLocator('iframe').locator(`html[data-detail="ready"],html[data-state="error"]`).waitFor({ state: 'attached', timeout: 90000 });
    // The former burg's attributes may still be there when the address changes.
    await inFrame().waitForFunction(from => performance.timeOrigin + performance.now() > from + 30 && ['ready', 'error'].includes(document.documentElement.dataset.detail ?? document.documentElement.dataset.state), from, { timeout: 90000 });
    await wait(100);
    const { times, data, resources } = await inFrame().evaluate(() => ({
      times: window.__embedTimes,
      data: { ...document.documentElement.dataset },
      resources: performance.getEntriesByType('resource').map(entry => ({ name: entry.name.split('/').pop(), from: Math.round(entry.startTime), to: Math.round(entry.responseEnd), bytes: entry.transferSize })),
    }));
    const after = times.pictures.filter(({ at }) => at >= from),
      first = test => {
        const found = after.find(test);
        return found && Math.round(found.at - from);
      };
    const hidden = after.findIndex(({ picture }) => !picture),
      drawn = hidden < 0 ? -1 : after.findIndex(({ picture }, i) => i > hidden && picture);
    const longTasks = times.longTasks.filter(({ at }) => at >= from);
    result[name] = {
      cache: data.previewCache,
      threads: Number(data.wasmThreads),
      blank: hidden < 0 ? 0 : drawn < 0 ? undefined : Math.round(after[drawn].at - after[hidden].at),
      land: first(({ picture }) => picture),
      // A cached town is swapped within one frame: the page's own count then.
      town: first(({ picture, state }) => picture && state === 'ready') ?? Number(data.readyMs),
      complete: first(({ picture, detail }) => picture && detail === 'ready') ?? Number(data.completeMs),
      longTaskMs: Math.round(longTasks.reduce((sum, { ms }) => sum + ms, 0)),
      longestTaskMs: Math.round(Math.max(0, ...longTasks.map(({ ms }) => ms))),
      megabytes: Math.round(sent / 1e4) / 100,
      state: data.state,
      timing: JSON.parse(data.timing ?? '{}'),
      ...(name === 'firstVisit' && { resources }),
    };
  };
  await openHost();
  await measure('firstVisit', burg(12340007, 'Brackenford'));
  if (only) {
    await browser.close();
    browser = undefined;
    return;
  }
  await measure('nextBurg', burg(12340008, 'Aldermoor'));
  await measure('back', burg(12340007, 'Brackenford'));
  await show(burg(12340009, 'Passed by'));
  await wait(700);
  await measure('whileWorking', burg(12340010, 'Chosen'));
  await openHost();
  await measure('newFrame', burg(12340011, 'Harrowgate'));
  for (const [name, ms, seed] of [
    ['emptyFrame300', 300, 12340012],
    ['emptyFrame3000', 3000, 12340013],
  ]) {
    await openHost();
    await show('');
    await wait(ms);
    await measure(name, burg(seed, name));
  }
  await browser.close();
  browser = undefined;
  return result;
}

const median = values => values.filter(Number.isFinite).sort((a, b) => a - b)[Math.floor(values.filter(Number.isFinite).length / 2)];
try {
  await run(true);
  for (let i = 0; i < runs; i++) {
    const result = await run();
    report.runs.push(result);
    if (result.errors.length) console.warn(result.errors);
  }
  const cases = Object.keys(report.runs[0]).filter(name => name !== 'errors');
  console.table(Object.fromEntries(cases.map(name => [name, Object.fromEntries(['blank', 'land', 'town', 'complete', 'longTaskMs', 'longestTaskMs', 'megabytes'].map(key => [key, median(report.runs.map(result => result[name][key]))]))])));
} finally {
  await mkdir('out/city-embed', { recursive: true });
  await writeFile(`out/city-embed/performance-${[new URL(site, 'http://built/').host, query.replace(/\W+/g, '-')].filter(Boolean).join('-')}.json`, JSON.stringify(report, null, 2));
  await browser?.close();
  for (const server of [host, relay]) {
    server.closeAllConnections();
    server.close();
  }
}
