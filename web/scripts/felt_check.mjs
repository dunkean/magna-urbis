// Usage: node web/scripts/felt_check.mjs --url <url> [--dist <dir>] [--reference <production-json>] [--resolution 1080p|1440p|4k] [--gpu-throttle] [--gl-audit|--flicker]
//        node web/scripts/felt_check.mjs --capture-reference [--resolution ...] [--gpu-throttle]
// Protocol: docs/NAVIGATION_PERF_PROTOCOL.md. Candidates compare against the stored production reference in web/out/perf-reference.
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire, SourceMap } from 'node:module';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { inGroundWindow } from './ground-compare/chrome.mjs';
import { inputHash, loadInputs, registerPath, web } from './ground-compare/inputs.mjs';
import { installFeltProbe } from './felt_probe.mjs';
import { feltGate } from './felt_gate.mjs';
import { CACHE_GESTURES, feltGestures, playFeltGesture } from './felt_gestures.mjs';
import { traceFlicker } from './felt_flicker.mjs';

const requireFromPlaywright = createRequire(import.meta.resolve('playwright'));
const { PNG } = requireFromPlaywright('playwright-core/lib/utilsBundle');
const production = 'https://magna-urbis.org/';
const resolutions = new Map([
  ['1080p', { width: 1920, height: 1080 }],
  ['1440p', { width: 2560, height: 1440 }],
  ['4k', { width: 3840, height: 2160 }],
]);
const quietMs = 1800;
const recoveryMs = 2000;
const changedFraction = 0.0015;
const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    dist: { type: 'string' },
    reference: { type: 'string' },
    'capture-reference': { type: 'boolean' },
    resolution: { type: 'string', default: '1080p' },
    'gpu-throttle': { type: 'boolean' },
    'gl-audit': { type: 'boolean' },
    flicker: { type: 'boolean' },
  },
});
const epoch = () => performance.timeOrigin + performance.now();
const round = value => Math.round(value * 10) / 10;
const quantile = (list, p) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted.length ? round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))]) : null;
};

async function serve(dist, url) {
  if (!['localhost', '127.0.0.1'].includes(url.hostname) || url.protocol !== 'http:') throw Error('--dist requires an http://localhost or http://127.0.0.1 URL');
  const child = spawn(process.execPath, [fileURLToPath(new URL('./_serve.mjs', import.meta.url)), dist, url.port || '80'], { windowsHide: true, stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = new Promise(done => {
    child.once('close', done);
    child.once('error', done);
  });
  const close = async () => {
    if (child.exitCode === null && child.pid) child.kill();
    await exited;
  };
  try {
    await Promise.race([
      new Promise(done => child.stdout.once('data', done)),
      exited.then(code => {
        throw Error(`Static server exited before listening (${code})`);
      }),
    ]);
    return close;
  } catch (error) {
    await close();
    throw error;
  }
}

function mapDiff(old, next, crop, viewport) {
  if (!old || old.width !== next.width || old.height !== next.height) return 1;
  const x = Math.max(0, Math.round((crop.x * next.width) / viewport.width));
  const y = Math.max(0, Math.round((crop.y * next.height) / viewport.height));
  const right = Math.min(next.width, Math.round(((crop.x + crop.width) * next.width) / viewport.width));
  const bottom = Math.min(next.height, Math.round(((crop.y + crop.height) * next.height) / viewport.height));
  let different = 0;
  for (let row = y; row < bottom; row++) {
    for (let col = x, offset = (row * next.width + x) * 4; col < right; col++, offset += 4) {
      if (Math.abs(old.data[offset] - next.data[offset]) > 12 || Math.abs(old.data[offset + 1] - next.data[offset + 1]) > 12 || Math.abs(old.data[offset + 2] - next.data[offset + 2]) > 12) different++;
    }
  }
  return different / ((right - x) * (bottom - y));
}

async function screencast(session, crop, viewport) {
  let previous, failure, pixels;
  const samples = [];
  const receive = ({ sessionId, data, metadata }) => {
    void session.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
    try {
      const next = PNG.sync.read(Buffer.from(data, 'base64'));
      const at = metadata.timestamp ? metadata.timestamp * 1000 : epoch();
      samples.push([at, mapDiff(previous, next, crop, viewport)]);
      if (pixels) pixels.push({ at, png: next });
      previous = next;
    } catch (error) {
      failure ??= error;
    }
  };
  session.on('Page.screencastFrame', receive);
  await session.send('Page.startScreencast', { format: 'png', maxWidth: 480, maxHeight: 270, everyNthFrame: 1 });
  return {
    samples,
    beginPixels(at) {
      pixels = previous ? [{ at, png: previous }] : [];
    },
    takePixels() {
      const result = pixels ?? [];
      pixels = undefined;
      return result;
    },
    check() {
      if (failure) throw failure;
    },
    async close() {
      session.off('Page.screencastFrame', receive);
      await session.send('Page.stopScreencast').catch(() => {});
    },
  };
}

async function sources(dist, url, sites) {
  const files = new Map(),
    missing = new Set();
  async function mapFor(bundle) {
    if (!dist || bundle.origin !== url.origin) return;
    const path = resolve(dist, bundle.pathname.replace(/^\/+/, ''));
    if (relative(dist, path).startsWith('..')) return;
    if (!files.has(path))
      files.set(
        path,
        readFile(path + '.map', 'utf8')
          .then(json => new SourceMap(JSON.parse(json)))
          .catch(error => {
            if (error.code !== 'ENOENT') throw error;
            missing.add(bundle.pathname);
          }),
      );
    return files.get(path);
  }
  const stacks = await Promise.all(
    sites.map(stack =>
      Promise.all(
        stack.map(async ([href, row, col]) => {
          const bundle = new URL(href);
          const map = await mapFor(bundle);
          const entry = map?.findEntry(row - 1, col - 1);
          if (entry?.originalSource && entry.generatedLine === row - 1) {
            const source = entry.originalSource.replaceAll('\\', '/');
            const path = /(?:^|\/)src\//.test(source)
              ? 'web/src/' +
                source
                  .split('/src/')
                  .at(-1)
                  .replace(/^src\//, '')
              : source.replace(/^(\.\.\/)+/, '');
            return `${path}:${entry.originalLine + 1}:${entry.originalColumn + 1}`;
          }
          return `${bundle.pathname}:${row}:${col}`;
        }),
      ),
    ),
  );
  return { stacks, missingMaps: [...missing] };
}

function rebuildOwner(stack) {
  // Uploads of frame instances, uniform tables and reusable atlases are traffic, not geometry rebuilds.
  for (const site of stack) {
    if (/\/render\/world\/buildingsCache\.ts:/.test(site)) return 'buildings';
    if (/\/render\/city\/gl\//.test(site)) return 'city';
    if (/\/render\/live\/(?:waterInk|waterLayer)\.ts:/.test(site)) return 'water';
    if (/\/render\/live\/stampLayer\.ts:/.test(site)) return 'stamps';
    if (/\/render\/live\/textLayer\.ts:/.test(site)) return 'text';
    if (/\/render\/world\/bankPlantsLayer\.ts:/.test(site)) return 'banks';
    if (/\/render\/world\/caveLayer\.ts:/.test(site)) return 'cave';
    if (/\/render\/live\/(?:overlay\w*|contourInk)\.ts:/.test(site)) return 'overlay';
  }
}

function summarize(timing, visual, sources) {
  const until = (visual.status === 'quiet' ? visual.lastChange : visual.observedUntil) - timing.timeOrigin;
  const start = visual.inputStarted - timing.timeOrigin;
  const released = visual.inputEnded - timing.timeOrigin;
  const range = (from, to) => timing.frames.filter(frame => frame.at >= from && frame.at < to);
  const frames = timing.frames.filter(frame => frame.at - frame.gap < Math.max(timing.start + 1, until) && frame.at >= timing.start);
  const gapsFor = records => records.map(({ at, gap }) => Math.min(gap, at - timing.start)).filter(gap => gap > 0);
  const gaps = gapsFor(frames);
  const observed = timing.frames.filter(frame => frame.at >= timing.start);
  const coverage = records => {
    const presented = records.filter(frame => frame.coverage);
    if (!presented.length) return undefined;
    return {
      samples: presented.length,
      blank: presented.filter(frame => frame.coverage[0] === 'blank').length,
      standIn: presented.filter(frame => frame.coverage[0] === 'stand-in').length,
      blurry: presented.filter(frame => frame.coverage[4]).length,
      missingVectors: presented.filter(frame => frame.coverage[1]).length,
      vectorsPending: presented.filter(frame => frame.coverage[2]).length,
      held: presented.filter(frame => frame.coverage[3]).length,
      incomplete: presented.filter(frame => frame.coverage[0] !== 'ground' || frame.coverage[1]).length,
    };
  };
  const window = (from, to) => {
    const records = range(from, to);
    return { frames: records.length, over33: records.filter(frame => Math.min(frame.at - start, frame.gap) > 33).length, coverage: coverage(records) };
  };
  const cameras = range(start, released + recoveryMs)
    .map(frame => frame.camera)
    .filter(Boolean);
  const axis = n => [Math.min(...cameras.map(view => view[n])), Math.max(...cameras.map(view => view[n]))].map(value => +value.toFixed(3));
  const input = summarizeInput(timing.inputs, start);
  const summary = {
    rAF: { frames: gaps.length, over33: gaps.filter(gap => gap > 33).length, longestMs: round(Math.max(0, ...gaps)), p50Ms: quantile(gaps, 0.5), p95Ms: quantile(gaps, 0.95) },
    quietWindowLongestMs: round(Math.max(0, ...gapsFor(observed), timing.end - (observed.at(-1)?.at ?? timing.start))),
    coverage: coverage(frames),
    motion: window(start, released),
    recovery: window(released, released + recoveryMs),
    input,
    ...(cameras.length && { camera: { x: axis(0), y: axis(1), scale: axis(2), yaw: axis(4) } }),
    ...(timing.firstBakedTiles !== undefined && { firstBakedTiles: timing.firstBakedTiles }),
    postSettle: visual.status === 'quiet' ? coverage(observed.filter(frame => frame.at >= Math.max(until, timing.end - 500))) : undefined,
  };
  if (!timing.after) return summary;
  const totals = new Map(),
    rebuilds = {};
  for (const name of Object.keys(timing.after)) if (timing.after[name] > timing.before[name]) rebuilds[name] = timing.after[name] - timing.before[name];
  if (!sources.length && !timing.frames.some(frame => frame.calls)) return { ...summary, rebuilds };
  for (const frame of timing.frames) {
    for (const [id, row] of frame.calls ?? []) {
      const total = totals.get(id) ?? { count: 0, ms: 0, maxMs: 0, bytes: 0, storageBytes: 0, repeatedBytes: 0, readBytes: 0, frames: 0 };
      for (const key of ['count', 'ms', 'bytes', 'storageBytes', 'repeatedBytes', 'readBytes']) total[key] += row[key];
      total.maxMs = Math.max(total.maxMs, row.maxMs);
      total.frames++;
      totals.set(id, total);
    }
  }
  const gl = Array.from(totals, ([id, total]) => {
    const [context, method, variant, site] = id.split('|');
    const stack = sources[Number(site)] ?? [];
    if (total.bytes && /^buffer(Sub)?Data$|^tex(Sub)?Image/.test(method)) {
      const owner = rebuildOwner(stack);
      if (owner && rebuilds[owner] === undefined) rebuilds[owner] = 'upload';
    }
    return { context: Number(context), method, variant, site: Number(site), ...total, ms: round(total.ms), maxMs: round(total.maxMs) };
  }).sort((a, b) => b.ms - a.ms);
  return { ...summary, rebuilds, gl, profilerMs: round(timing.trackingMs) };
}

function summarizeInput(inputs, since) {
  const records = inputs.filter(({ at }) => at >= since);
  const wheel = records.filter(({ type }) => type === 'wheel');
  let pressed,
    dragXPx = 0,
    dragYPx = 0,
    strokes = 0;
  for (const event of records) {
    if (event.type === 'pointerdown') {
      pressed = event;
      strokes++;
    } else if (pressed && (event.type === 'pointermove' || event.type === 'pointerup')) {
      dragXPx += Math.abs(event.x - pressed.x);
      dragYPx += Math.abs(event.y - pressed.y);
      pressed = event.type === 'pointerup' ? undefined : event;
    }
  }
  return { wheelEvents: wheel.length, wheelPixels: wheel.reduce((sum, event) => sum + Math.abs(event.deltaY), 0), strokes, dragXPx, dragYPx, ...(records.length && { deliveredMs: round(records.at(-1).at - records[0].at) }) };
}

async function applyFixture(page, recipe) {
  await page.locator('#expert-open').click();
  await page.locator('#expert-json').fill(JSON.stringify(recipe));
  await page.locator('#expert-apply').click();
  if (await page.locator('#expert-dialog').isVisible()) throw Error(`Fixture rejected: ${await page.locator('#expert-error').textContent()}`);
}

async function chooseStyle(page, id, label) {
  const select = page.locator('#map-style');
  const options = await select.locator('option:not(:disabled)').evaluateAll(options => options.map(o => ({ value: o.value, label: o.textContent.trim().replace(/\s*\*$/, '') })));
  const option = options.find(o => o.value === id) ?? options.find(o => o.label === label);
  if (!option) return `Style unavailable (${options.map(o => o.label).join(', ')})`;
  await select.selectOption(option.value);
}

async function ensureMapInput(page, events) {
  // The Places list floats over the canvas. Its collapse button clears the stroke origins on both releases.
  const collapse = page.locator('#places-collapse[aria-expanded="true"]');
  if (await collapse.isVisible()) await collapse.click();
  const targets = events.filter(({ input }) => input.type === 'mousePressed' || input.type === 'mouseWheel').map(({ input: { x, y } }) => [x, y]);
  const blocked = await page.evaluate(
    points =>
      points.flatMap(([x, y]) => {
        const target = document.elementFromPoint(x, y);
        return target?.id === 'map-canvas' ? [] : [`${x},${y} hits ${target?.closest('[id]')?.id || target?.localName || 'nothing'}`];
      }),
    targets,
  );
  if (blocked.length) throw Error(`Gesture origin is outside the interactive map (${blocked[0]})`);
}

async function session(page, cdp, url, dist, fixture, renderer, pids, profile, role) {
  const profileGl = role === 'gl-audit',
    flicker = role === 'flicker';
  const captureStarted = epoch();
  const local = ['127.0.0.1', 'localhost'].includes(url.hostname);
  const { viewport, dpr, cpuRate } = profile;
  if (cpuRate > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
  url.searchParams.set('lang', 'en');
  if (local) url.searchParams.set('test', '1');
  else url.searchParams.delete('test');
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.context().addInitScript(installFeltProbe, { profileGl, recordState: local, traceFlicker: flicker });
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 25_000 });
  await page.bringToFront();
  await page.locator('#expert-open').waitFor({ state: 'visible', timeout: 25_000 });
  const screen = await page.evaluate(() => ({ width: innerWidth, height: innerHeight, dpr: devicePixelRatio, visible: document.visibilityState, screenWidth: screen.width, screenHeight: screen.height, iso: crossOriginIsolated }));
  if (screen.width !== viewport.width || screen.height !== viewport.height || Math.abs(screen.dpr - dpr) > 0.001 || screen.visible !== 'visible') throw Error(`Unexpected headed viewport ${JSON.stringify(screen)}`);
  if (local) await page.waitForFunction(() => !!window.__v2Test?.frameState, null, { timeout: 10_000 });
  const recipe = structuredClone(fixture.recipe);
  recipe.appearance.city = { ...recipe.appearance.city, trees3d: true, treeDistance: 1400 };
  await applyFixture(page, recipe);
  const satellite = await chooseStyle(page, 'satellite', 'Satellite');
  if (satellite) throw Error(satellite);
  const crop = await page.locator('#map-canvas').boundingBox();
  if (!crop) throw Error('Map canvas is not visible');
  const centre = { x: crop.x + crop.width * 0.5, y: crop.y + crop.height * 0.5 };
  const cast = await screencast(cdp, crop, viewport);
  const results = [];
  const sessionDeadline = captureStarted + 320_000;
  const start = () => page.evaluate(() => window.__felt.start());
  const stop = () => page.evaluate(() => window.__felt.stop());
  const run = async (label, action, { cap = 15_000, allowNoChange = false } = {}) => {
    const started = await start();
    if (flicker && label !== 'Generate') cast.beginPixels(started);
    let lastChange,
      firstChange,
      status,
      error,
      done,
      gesture,
      loading = false;
    let cursor = cast.samples.length;
    const changed = () => {
      cast.check();
      for (; cursor < cast.samples.length; cursor++) {
        const [at, diff] = cast.samples[cursor];
        if (at >= started && diff >= changedFraction) {
          firstChange ??= at;
          lastChange = at;
        }
      }
    };
    try {
      if (started >= sessionDeadline) throw Error('Capture session exceeded 320 seconds');
      const result = await action();
      done = epoch();
      if (typeof result === 'string') {
        status = 'unavailable';
        error = result;
      } else {
        gesture = result;
        const released = gesture?.inputEnd ?? done;
        const deadline = Math.min(Math.max(started + cap, released + recoveryMs), sessionDeadline);
        do {
          changed();
          if (epoch() >= Math.max(released + recoveryMs, (lastChange ?? started) + quietMs) && (lastChange || allowNoChange)) {
            // Confirm the renderer has serviced an event after the quiet window. A blocked tab can look static.
            loading = await page.evaluate(() => document.getElementById('view-loading')?.getAttribute('aria-busy') === 'true');
            await sleep(100);
            changed();
            if (!loading && epoch() >= Math.max(released + recoveryMs, (lastChange ?? started) + quietMs)) {
              status = lastChange ? 'quiet' : 'no-visible-change';
              break;
            }
          }
          await sleep(80);
        } while (epoch() < deadline);
        status ??= loading ? 'still-loading' : lastChange ? 'still-changing' : 'no-visible-change';
      }
    } catch (cause) {
      status = 'error';
      error = String(cause.message ?? cause);
    }
    const observedUntil = epoch();
    const pictures = cast.takePixels();
    const timing = await stop();
    const samples = cast.samples.filter(([at]) => at >= started && at <= observedUntil);
    const inputEnded = gesture?.inputEnd ?? done ?? observedUntil;
    const visual = {
      label,
      status,
      ...(error && { error }),
      started,
      observedUntil,
      firstChange,
      lastChange,
      inputStarted: gesture?.inputStart ?? started,
      inputEnded,
      gesture,
      actionMs: round((done ?? observedUntil) - started),
      settledMs: status === 'quiet' ? round(lastChange - started) : null,
      sharpMs: status === 'quiet' ? round(Math.max(0, lastChange - inputEnded)) : null,
      screencastFrames: samples.length,
      materialChanges: samples.filter(([, delta]) => delta >= changedFraction).length,
    };
    const flickers = flicker ? traceFlicker(pictures, timing, crop, viewport) : undefined;
    results.push({ visual, timing, samples, flickers });
    console.log(`${label}: ${status}${visual.settledMs === null ? '' : `, ${visual.settledMs} ms`}${error ? ` (${error.split('\n')[0]})` : ''}`);
    return status;
  };
  try {
    const firstFrameDeadline = epoch() + 3000;
    while (!cast.samples.length && epoch() < firstFrameDeadline) {
      cast.check();
      await sleep(30);
    }
    if (!cast.samples.length) throw Error('Headed Chrome produced no screencast frame');
    const generation = await run(
      'Generate',
      async () => {
        await page.locator('#run-chain').click();
        await page.waitForFunction(() => document.querySelector('#empty-map')?.hidden && document.querySelector('#app')?.getAttribute('aria-busy') !== 'true' && document.querySelector('#run-chain')?.disabled === false, null, { timeout: 115_000 });
      },
      { cap: 125_000 },
    );
    if (generation !== 'error') {
      const camera = fixture.cameras['top-overview'];
      const fit = (Math.min(crop.width, crop.height) - 24) / recipe.extent;
      const town = { x: centre.x + (camera.cx - recipe.extent / 2) * fit, y: centre.y + (camera.cy - recipe.extent / 2) * fit };
      const gestures = feltGestures(crop, town);
      const play = async label => {
        await ensureMapInput(page, gestures[label]);
        return playFeltGesture(cdp, gestures[label]);
      };
      await run('Frame town', () => play('town'));
      for (const label of CACHE_GESTURES.slice(0, -1)) await run(label, () => play(label));
      await run('Return to town', async () => {
        await page.locator('#fit-map').click();
        return play('town');
      });
      await run('Painted map', () => chooseStyle(page, 'painted-map', 'Painted map'));
      await run('Topographic', () => chooseStyle(page, 'topographic', 'Topographic'));
      await run('Parchment', () => chooseStyle(page, 'parchment', 'Parchment'));
      await run('Cadastre', () => chooseStyle(page, 'cadastre', 'Cadastre'));
      await run('Satellite', () => chooseStyle(page, 'satellite', 'Satellite'));
      await run('Winter', async () => {
        const winter = page.getByRole('button', { name: 'Winter', exact: true });
        if (!(await winter.isVisible())) return 'Winter control unavailable';
        await winter.click();
      });
      await run('Tilt', async () => {
        const tilt = page.locator('#view3d');
        if (!(await tilt.isVisible()) || !(await tilt.isEnabled())) return 'Tilt control unavailable';
        await tilt.click();
        await page.waitForFunction(() => document.getElementById('view3d')?.getAttribute('aria-pressed') === 'true', null, { timeout: 5000 });
      });
      for (const enabled of [false, true]) {
        await run(
          enabled ? '3D trees on' : '3D trees off',
          async () => {
            const trees = page.locator('input[data-trees]');
            if (!(await trees.isVisible())) return '3D trees control unavailable';
            if ((await trees.isChecked()) === enabled) return '3D trees already in requested state';
            await trees.setChecked(enabled);
          },
          { allowNoChange: true },
        );
      }
      const orbit = CACHE_GESTURES.at(-1);
      await run(orbit, () => play(orbit));
      await run('Back to 2D', async () => {
        const tilt = page.locator('#view3d');
        if ((await tilt.getAttribute('aria-pressed')) !== 'true') return 'View is not tilted';
        await tilt.click();
        await page.waitForFunction(() => document.getElementById('view3d')?.getAttribute('aria-pressed') === 'false', null, { timeout: 5000 });
      });
    }
  } finally {
    await cast.close();
  }
  const canvases = await page.locator('#map canvas').evaluateAll(nodes => nodes.filter(node => node.getClientRects().length).map(node => ({ id: node.id, className: node.className, width: node.width, height: node.height })));
  const mapped = await sources(dist, url, profileGl ? await page.evaluate(() => window.__felt.sites()) : []);
  return {
    url: url.href,
    ...(dist && { dist }),
    renderer,
    pids,
    chrome: page.context().browser().version(),
    profile,
    screen,
    crop,
    canvases,
    captureMs: round(epoch() - captureStarted),
    fixtureHash: inputHash(recipe),
    errors,
    unmappedBundles: mapped.missingMaps,
    stacks: mapped.stacks,
    interactions: results.map(({ visual, timing, samples, flickers }) => ({ ...visual, ...summarize(timing, visual, mapped.stacks), state: timing.state, slow: timing.slow, flicker: flickers, frames: timing.frames, trustedInputs: timing.inputs, screencast: samples })),
  };
}

// The production build id is the SHA-256 of the served index; its hashed asset names say which bundle it loads.
async function productionBuild() {
  const response = await fetch(production, { cache: 'no-store', signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw Error(`Production index returned ${response.status}`);
  const html = await response.text();
  const indexSha256 = createHash('sha256').update(html).digest('hex');
  const assets = [...new Set([...html.matchAll(/(?:src|href)="\.?\/?(assets\/[^"]+)"/g)].map(match => match[1]))].sort();
  return { id: indexSha256.slice(0, 16), indexSha256, assets, lastModified: response.headers.get('last-modified'), etag: response.headers.get('etag') };
}

const referenceDir = resolve(web, 'out/perf-reference');
const profileSuffix = () => `${values.resolution === '1080p' ? '' : `-${values.resolution}`}${values['gpu-throttle'] ? '-throttled' : ''}`;

async function latestReference() {
  const pattern = new RegExp(`^production-\\d{4}-\\d{2}-\\d{2}${profileSuffix()}\\.json$`);
  const names = (await readdir(referenceDir).catch(() => [])).filter(name => pattern.test(name)).sort();
  if (!names.length) throw Error(`No stored production reference in ${referenceDir} for this profile. Run --capture-reference once (docs/NAVIGATION_PERF_PROTOCOL.md).`);
  return join(referenceDir, names.at(-1));
}

function referenceSummary(result, path) {
  const cell = value => (value === null || value === undefined ? '—' : value);
  return [
    `# Production navigation reference, ${result.capturedAt.slice(0, 10)}`,
    '',
    `Captured by \`web/scripts/felt_check.mjs --capture-reference\` following docs/NAVIGATION_PERF_PROTOCOL.md. Raw data: \`${basename(path)}\`.`,
    '',
    `- Production: ${production}, build id \`${result.build.id}\` (index SHA-256 \`${result.build.indexSha256}\`, Last-Modified ${result.build.lastModified ?? '—'})`,
    `- Assets: ${result.build.assets.map(asset => `\`${asset}\``).join(', ')}`,
    `- Renderer: ${result.renderer}`,
    `- Chrome ${result.chrome}; viewport ${result.profile.viewport.width}×${result.profile.viewport.height}, DPR ${result.profile.dpr}, CPU ×${result.profile.cpuRate}`,
    `- Fixture hash \`${result.fixtureHash}\`; page errors: ${result.errors.length}; capture ${Math.round(result.captureMs / 1000)} s`,
    '',
    'Settle runs from the action to the last visible change; sharp runs from input release to the last visible change. Frame times are requestAnimationFrame intervals up to visual quiet. Production has no frame-state hook, so coverage, blur and flicker are candidate-only.',
    '',
    '| Interaction | Status | Settle ms | Sharp ms | Frame p50 / p95 / max ms | Frames > 33 ms | Longest gap to quiet ms |',
    '|---|---|---:|---:|---|---:|---:|',
    ...result.interactions.map(row => {
      const slow = CACHE_GESTURES.includes(row.label) ? row.motion.over33 + row.recovery.over33 : row.rAF.over33;
      return `| ${row.label} | ${row.status}${row.error ? ` (${row.error.split('\n')[0]})` : ''} | ${cell(row.settledMs)} | ${cell(row.sharpMs)} | ${cell(row.rAF.p50Ms)} / ${cell(row.rAF.p95Ms)} / ${cell(row.rAF.longestMs)} | ${slow} | ${cell(row.quietWindowLongestMs)} |`;
    }),
    '',
    'Frames > 33 ms count input plus the first 2 s for gestures, and the whole interaction otherwise.',
    '',
  ].join('\n');
}

async function main() {
  if (values['capture-reference']) values.url ??= production;
  if (!values.url) throw Error('Usage: node web/scripts/felt_check.mjs --url <url> [--dist <dir>] [--reference <production-json>] [--resolution 1080p|1440p|4k] [--gpu-throttle] [--gl-audit|--flicker], or --capture-reference');
  const url = new URL(values.url);
  const dist = values.dist && resolve(values.dist);
  const isProduction = url.origin === new URL(production).origin && url.pathname === '/';
  const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname) && url.protocol === 'http:';
  if (!isProduction && !isLocal) throw Error('Use an HTTP localhost candidate URL, or --capture-reference for the production reference');
  if (values['capture-reference'] && (!isProduction || dist || values.reference || values['gl-audit'] || values.flicker)) throw Error('--capture-reference only captures https://magna-urbis.org/');
  if (dist && !isLocal) throw Error('--dist requires a localhost URL');
  if ((values['gl-audit'] || values.flicker) && !isLocal) throw Error('GL and flicker audits require a localhost URL');
  if (values['gl-audit'] && values.flicker) throw Error('Run the GL and flicker audits separately');
  if (!values['gl-audit'] && url.searchParams.getAll('debug').includes('gl')) throw Error('Run the felt gate with GL debug validation disabled');
  const viewport = resolutions.get(values.resolution);
  if (!viewport) throw Error('Resolution must be 1080p, 1440p or 4k');
  const profile = { viewport, dpr: 1.5, cpuRate: values['gpu-throttle'] ? 2 : 1 };
  const fixture = await loadInputs();
  const sharedRegister = resolve(web, '../../../magna-urbis/BUILD_COORDINATION.md');
  const register = await registerPath(
    process.env.MAGNA_BUILD_REGISTER ??
      (await readFile(sharedRegister).then(
        () => sharedRegister,
        () => undefined,
      )),
  );
  const out = resolve(web, 'out/fb2');
  await mkdir(out, { recursive: true });
  const label = (dist ? basename(dist) : isProduction ? 'magna-urbis.org' : `local-${url.port || '80'}`).replace(/[^\w.-]/g, '_');
  const prefix = `felt-fast-${label}-${values.resolution}${values['gpu-throttle'] ? '-throttled' : ''}`;
  const save = async (role, data) => {
    const output = join(out, `${prefix}-${role}.json`);
    await writeFile(output, JSON.stringify(data) + '\n');
    console.log(output);
  };
  const capture = async (role, target, targetDist, keep = true) => {
    const result = await inGroundWindow({ register, purpose: 'felt gate', run: `${prefix} ${role} d3d11`, headed: true }, withPage =>
      withPage({ backend: 'd3d11', viewport, deviceScaleFactor: profile.dpr }, async (page, { renderer, pids }) => {
        const close = targetDist ? await serve(targetDist, target) : undefined;
        try {
          console.log(renderer);
          page.setDefaultTimeout(9000);
          const cdp = await page.context().newCDPSession(page);
          try {
            return await session(page, cdp, target, targetDist, fixture, renderer, pids, profile, role);
          } finally {
            await cdp.detach().catch(() => {});
          }
        } finally {
          await close?.();
        }
      }),
    );
    if (keep) await save(role, result);
    return result;
  };
  if (values['capture-reference']) {
    const build = await productionBuild();
    const result = await capture('production', url, undefined, false);
    const after = await productionBuild();
    if (after.indexSha256 !== build.indexSha256) throw Error('Production changed during the capture; capture again');
    const capturedAt = new Date().toISOString();
    const reference = { kind: 'production-reference', capturedAt, build, ...result };
    await mkdir(referenceDir, { recursive: true });
    const path = join(referenceDir, `production-${capturedAt.slice(0, 10)}${profileSuffix()}.json`);
    await writeFile(path, JSON.stringify(reference) + '\n');
    await writeFile(path.replace(/\.json$/, '.md'), referenceSummary(reference, path));
    console.log(path);
    console.log(path.replace(/\.json$/, '.md'));
    if (result.errors.length || result.interactions.some(item => item.status === 'error')) process.exitCode = 1;
    return;
  }
  if (isProduction || values['gl-audit'] || values.flicker) {
    const result = await capture(isProduction ? 'production' : values.flicker ? 'flicker' : 'gl-audit', url, dist);
    console.table(
      result.interactions.map(({ label, status, settledMs, rAF, quietWindowLongestMs, rebuilds, flicker }) => ({
        interaction: label,
        settleMs: settledMs ?? status,
        p50: rAF.p50Ms,
        p95: rAF.p95Ms,
        over33: rAF.over33,
        longestMs: Math.max(rAF.longestMs, quietWindowLongestMs),
        rebuilt: rebuilds ? Object.keys(rebuilds).length : '—',
        ...(flicker && { flickers: flicker.events.length }),
      })),
    );
    if (values.flicker) {
      const bySource = new Map();
      for (const { flicker } of result.interactions)
        for (const event of flicker?.events ?? []) {
          const row = bySource.get(event.source) ?? { events: 0, regions: 0 };
          row.events++;
          row.regions += event.regions.length;
          bySource.set(event.source, row);
        }
      console.table([...bySource].map(([source, row]) => ({ source, ...row })).sort((a, b) => b.events - a.events));
    }
    if (result.errors.length || result.interactions.some(item => item.status === 'error')) process.exitCode = 1;
    return;
  }
  // Candidates read the stored production reference; production is only revisited by --capture-reference.
  const referencePath = values.reference ? resolve(values.reference) : await latestReference();
  const reference = JSON.parse(await readFile(referencePath, 'utf8'));
  if (reference.kind !== 'production-reference') throw Error(`${referencePath} is not a stored production reference`);
  console.log(`Reference ${referencePath} (production build ${reference.build.id}, captured ${reference.capturedAt})`);
  const live = await productionBuild().catch(error => console.warn(`Production build id unavailable: ${error.message}`));
  if (live && live.indexSha256 !== reference.build.indexSha256) console.warn(`Production has changed since the reference (now ${live.id}). Recapture with --capture-reference.`);
  const candidate = await capture('candidate', url, dist);
  const gate = feltGate(reference, candidate, { storedReference: true });
  await save('verdict', { reference: referencePath, referenceBuild: reference.build.id, ...gate });
  console.log('Timing columns show settle or release-to-sharp / frames over 33 ms / longest frame.');
  console.log('For fast gestures, frame counts cover input plus 2 s. Coverage shows blank / stand-in / blurry / missing vectors.');
  console.table(gate.rows.map(({ limits, failures, ...row }) => ({ ...row, failures: failures.join(', ') })));
  for (const warning of gate.warnings) console.warn(warning);
  for (const problem of gate.problems) console.error(problem);
  console.log(gate.pass ? 'PASS' : 'FAIL');
  if (!gate.pass) process.exitCode = 1;
}

main().catch(error => {
  console.error('FAIL', error);
  process.exitCode = 1;
});
