#!/usr/bin/env node
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { createHash } from 'node:crypto';
import { preview } from 'vite';
import { feltGestures, playFeltGesture } from './felt_gestures.mjs';
import { installFeltProbe } from './felt_probe.mjs';
import { inGroundWindow } from './ground-compare/chrome.mjs';
import { groundFixture, selectFixtureStyle } from './ground-compare/fixtures.mjs';
import { inputHash, qualificationRenderer, registerPath, web } from './ground-compare/inputs.mjs';
import { openV2, runV2Stage, settleV2 } from './v2_browser_driver.mjs';

const styles = ['atlas', 'topographic', 'cadastre', 'parchment', 'painted-map', 'satellite', 'satellite-2', 'minimal', 'illustration'];
const operations = ['cold', 'rest', 'pan', 'zoom', 'tilt', 'warm'];
const viewport = { width: 2560, height: 1440 };
const dpr = 1.5;
const backend = 'd3d11';
const settleTimeout = 60_000;
const profileRates = { full: 1, light: 2 };
const illustrationVariant = 'fantasy-color';
const switchSource = style => (style === 'minimal' || style === 'illustration' ? 'parchment' : 'minimal');
const gestureNames = { pan: ['Fling west', 'Fling east'], zoom: ['Cursor zoom zigzags'], tilt: ['Tilt orbit + zoom'] };
const round = value => Math.round(value * 100) / 100;
const hostTime = () => performance.timeOrigin + performance.now();

function summary(values) {
  const sorted = values.filter(Number.isFinite).sort((a, b) => a - b);
  const at = p => (sorted.length ? round(sorted[Math.ceil(sorted.length * p) - 1]) : null);
  return { n: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}

function subset(value, allowed, option) {
  if (!value) return allowed;
  const requested = value.split(',');
  if (new Set(requested).size !== requested.length || requested.some(entry => !allowed.includes(entry))) throw Error(`--${option} must select from ${allowed.join(', ')}`);
  return requested;
}

async function bundleHash(dist) {
  const hash = createHash('sha256');
  const assets = (await readdir(join(dist, 'assets'), { recursive: true, withFileTypes: true }))
    .filter(entry => entry.isFile())
    .map(entry => relative(dist, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .sort();
  for (const asset of ['v2.html', ...assets])
    hash.update(asset + '\0').update(
      createHash('sha256')
        .update(await readFile(join(dist, asset)))
        .digest(),
    );
  return hash.digest('hex');
}

function gesturesFor(crop) {
  const at = feltGestures(crop, { x: crop.x + crop.width / 2, y: crop.y + crop.height / 2 });
  return Object.fromEntries(
    Object.entries(gestureNames).map(([operation, names]) => {
      let offset = 0;
      const events = names.flatMap(name => {
        const events = at[name].map(event => ({ ...event, ms: event.ms + offset }));
        offset = events.at(-1).ms + 100;
        return events;
      });
      return [operation, events];
    }),
  );
}

async function runCell(page, cdp, operation, { events, select, camera }) {
  const before = await page.evaluate(() => {
    const live = window.__muLive;
    live.reset();
    return { submitted: live.frames, groundTier: Number(live.layers.ground?.tier), programs: window.__v2Test.display().programs.map(program => program.startedAt), started: window.__felt.start() };
  });
  let release;
  if (events) ({ inputEnd: release } = await playFeltGesture(cdp, events));
  else {
    await (select ? select() : page.evaluate(view => window.__v2Test.setView(view), camera));
    release = hostTime();
  }
  await settleV2(page, settleTimeout);
  const completion = await page.evaluate(() => performance.timeOrigin + performance.now());
  // Give asynchronous GPU queries time to be reported and observe any submissions while resting.
  await sleep(350);
  const { timing, layers, programs } = await page.evaluate(() => ({ timing: window.__felt.stop(), layers: structuredClone(window.__muLive.layerGpuMs ?? {}), programs: window.__v2Test.display().programs }));
  const until = (operation === 'rest' ? timing.timeOrigin + timing.end : completion) - timing.timeOrigin;
  let last = before.submitted;
  const frames = timing.frames.filter(frame => frame.at <= until);
  const submitted = frames.filter(frame => {
    const changed = frame.mapFrame > last;
    last = frame.mapFrame;
    return changed;
  });
  if (submitted.length === 0) throw Error(`No map submissions for ${operation}`);
  const blurry = submitted.filter(frame => frame.coverage?.[4] || frame.layers.drape?.drapeOtherTier || frame.layers.ground?.tier < before.groundTier).length;
  const blank = submitted.filter(frame => frame.coverage?.[0] === 'blank').length;
  const linked = programs.filter(program => !before.programs.includes(program.startedAt));
  if (!Object.values(layers).some(samples => samples.length)) throw Error(`No GPU layer timings for ${operation}`);
  return {
    durationMs: round(completion - before.started),
    releaseToCurrentMs: round(Math.max(0, completion - release)),
    frameMs: summary(frames.slice(1).map(frame => frame.gap)),
    mapCpuMs: summary(submitted.map(frame => frame.mapCpuMs)),
    gpuLayersMs: Object.fromEntries(Object.entries(layers).map(([name, values]) => [name, summary(values)])),
    submissions: submitted.length,
    blurry,
    blank,
    blurShare: round(blurry / submitted.length),
    blankShare: round(blank / submitted.length),
    standInShare: round(submitted.filter(frame => frame.coverage?.[0] === 'stand-in').length / submitted.length),
    linkedPrograms: linked.length,
    jobs: Object.fromEntries(Object.entries(timing.after).map(([name, total]) => [name, total - timing.before[name]])),
  };
}

async function profileMatrix(page, url, profile, profileStyles, profileOps, fixture, record) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: profileRates[profile] });
  await page.context().addInitScript(installFeltProbe, { recordState: true, traceFlicker: true });
  await page.context().route(
    url => ['8791', '8792', '8793'].includes(url.port),
    route => route.abort(),
  );
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  try {
    for (const style of profileStyles) {
      // Reload for every target. Shared programs the source itself needs may still be hot on the first switch.
      const opened = hostTime();
      await openV2(page, url, { quality: profile, source: 'procedural', renderer: 'webgl', gpu: 'layers' });
      const loadMs = round(hostTime() - opened);
      const source = switchSource(style);
      const select = async preset => {
        if (style === 'illustration') {
          await page.evaluate(({ preset, season }) => window.__v2Test.setShotAppearance(preset, season), { preset, season: fixture.recipe.appearance.composition.effects.season });
        } else await selectFixtureStyle(page, preset);
        const observed = await page.evaluate(() => window.__v2Test.settings().appearance.composition.preset);
        if (observed !== preset) throw Error(`Expected preset ${preset}, got ${observed}`);
      };
      await page.evaluate(recipe => window.__v2Test.loadSettings(recipe), fixture.recipe);
      await select(source);
      for (const stage of ['region', 'settlements', 'cities']) await runV2Stage(page, stage);
      const settleCamera = async () => {
        await page.evaluate(view => window.__v2Test.setView(view), fixture.camera);
        await settleV2(page, settleTimeout);
      };
      await settleCamera();
      const firstRootMs = round(hostTime() - opened);
      const display = await page.evaluate(() => window.__v2Test.display());
      const renderer = display.renderers.compositor;
      if (!qualificationRenderer(renderer, backend)) throw Error(`Unexpected V2 compositor renderer: ${JSON.stringify(display.renderers)}`);
      const collapse = page.locator('#places-collapse[aria-expanded="true"]');
      if (await collapse.isVisible()) await collapse.click();
      const crop = await page.locator('#map-canvas').boundingBox();
      if (!crop) throw Error('Map canvas is not visible');
      const gestures = gesturesFor(crop);
      const measureCell = async (operation, input) => {
        const result = await runCell(page, cdp, operation, { camera: fixture.camera, ...input });
        if (errors.length) throw Error(errors[0]);
        if (profileOps.includes(operation)) await record({ profile, style, operation, source, loadMs, firstRootMs, gestureHash: inputHash(gestures), presetVerified: true, ...result });
      };
      const last = Math.max(...profileOps.map(operation => operations.indexOf(operation)));
      // Earlier operations warm the same tiles and programs, even if only a subset is reported.
      await measureCell('cold', { select: () => select(style) });
      for (const operation of ['rest', 'pan', 'zoom', 'tilt']) {
        if (operations.indexOf(operation) > last) break;
        await settleCamera();
        await measureCell(operation, { events: gestures[operation] });
      }
      if (profileOps.includes('warm')) {
        await settleCamera();
        await select(source);
        await settleV2(page, settleTimeout);
        await measureCell('warm', { select: () => select(style) });
      }
    }
  } finally {
    await cdp.detach().catch(() => {});
  }
}

const measures = {
  durationMs: cell => cell.durationMs,
  releaseToCurrentMs: cell => cell.releaseToCurrentMs,
  frameP95: cell => cell.frameMs.p95,
  worstFrame: cell => cell.frameMs.max,
  mapCpuP95: cell => cell.mapCpuMs.p95,
  blurShare: cell => cell.blurShare,
  blankShare: cell => cell.blankShare,
  standInShare: cell => cell.standInShare,
};
const cellKey = ({ profile, style, operation }) => `${profile}/${style}/${operation}`;

function compare(current, baseline) {
  if (current.routeHash !== baseline.routeHash || current.hardware !== baseline.hardware) throw Error('Baseline route or graphics driver differs');
  if (!baseline.complete || baseline.samples.length < 2) throw Error('Comparison requires at least two complete baseline runs');
  return current.samples.flat().map(cell => {
    const reference = baseline.samples.map(run => run.find(row => cellKey(row) === cellKey(cell)));
    if (reference.some(row => !row || row.gestureHash !== cell.gestureHash)) throw Error(`Missing or changed baseline cell ${cellKey(cell)}`);
    const gpuLayers = new Set([cell, ...reference].flatMap(row => Object.keys(row.gpuLayersMs)));
    const gpuMeasures = [...gpuLayers].map(layer => [`gpuP95/${layer}`, row => row.gpuLayersMs[layer]?.p95]);
    const metrics = Object.fromEntries(
      [...Object.entries(measures), ...gpuMeasures].map(([name, metric]) => {
        const values = reference.map(metric);
        const measured = metric(cell);
        if (![...values, measured].every(Number.isFinite)) return [name, null];
        const min = Math.min(...values);
        const max = Math.max(...values);
        const band = round(max - min);
        const delta = round(measured - (min + max) / 2);
        return [name, { band, delta, slower: measured > max + band, faster: measured < min - band }];
      }),
    );
    return { cell: cellKey(cell), metrics };
  });
}

async function main() {
  const { values } = parseArgs({ options: { dist: { type: 'string' }, out: { type: 'string' }, compare: { type: 'string' }, styles: { type: 'string' }, ops: { type: 'string' }, profiles: { type: 'string' }, repeat: { type: 'string' }, resume: { type: 'boolean' } } });
  if (!values.dist || !values.out) throw Error('Usage: node web/scripts/style_matrix.mjs --dist <V2 build> --out <json> [--profiles full,light] [--styles ...] [--ops ...] [--repeat 2] [--compare baseline.json]');
  const selectedStyles = subset(values.styles, styles, 'styles');
  const selectedOps = subset(values.ops, operations, 'ops');
  const profiles = subset(values.profiles, Object.keys(profileRates), 'profiles');
  const repeat = Number(values.repeat ?? 1);
  if (!Number.isSafeInteger(repeat) || repeat < 1) throw Error('--repeat requires a positive integer');
  const dist = resolve(values.dist);
  const out = resolve(values.out);
  const fixture = await groundFixture('surface');
  fixture.recipe.appearance.city = { ...fixture.recipe.appearance.city, trees3d: true, treeDistance: 1400 };
  const routeHash = inputHash(1, fixture.recipe, fixture.camera, viewport, dpr, profileRates, gesturesFor({ x: 0, y: 0, ...viewport }), illustrationVariant, styles.map(switchSource));
  const baseline = values.compare ? JSON.parse(await readFile(values.compare, 'utf8')) : undefined;
  const result = { routeHash, bundle: await bundleHash(dist), viewport, dpr, hardware: undefined, profiles, styles: selectedStyles, operations: selectedOps, samples: [], complete: false };
  if (values.resume) {
    const interrupted = JSON.parse(await readFile(out, 'utf8'));
    if (interrupted.bundle !== result.bundle || interrupted.routeHash !== routeHash || interrupted.samples.length > repeat) throw Error('Cannot resume with different assets, route or number of runs');
    result.hardware = interrupted.hardware;
    result.samples = interrupted.samples.map(run => run.filter(cell => profiles.includes(cell.profile) && selectedStyles.includes(cell.style) && selectedOps.includes(cell.operation) && (cell.style !== 'illustration' || cell.presetVerified)));
  }
  await mkdir(dirname(out), { recursive: true });
  const save = () => writeFile(out, JSON.stringify(result, null, 2) + '\n');
  const register = await registerPath();
  const server = await preview({ configFile: join(web, 'vite.v2.config.ts'), logLevel: 'warn', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false } });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/v2.html`;
  try {
    for (let i = 0; i < repeat; i++) {
      const run = (result.samples[i] ??= []);
      for (const profile of profiles) {
        const remaining = selectedStyles.filter(style => selectedOps.some(operation => !run.some(row => row.profile === profile && row.style === style && row.operation === operation)));
        if (!remaining.length) continue;
        await inGroundWindow({ register, purpose: 'style matrix', run: `${backend} ${profile} ${i + 1}/${repeat}` }, withPage =>
          withPage({ backend, viewport, deviceScaleFactor: dpr, cold: true }, async (page, { renderer }) => {
            const hardware = `${renderer} | Chrome ${page.context().browser().version()}`;
            if (result.hardware && result.hardware !== hardware) throw Error('Graphics adapter or browser changed between profiles');
            result.hardware = hardware;
            console.log(hardware);
            await profileMatrix(page, url, profile, remaining, selectedOps, fixture, async cell => {
              const previous = run.findIndex(row => cellKey(row) === cellKey(cell));
              if (previous >= 0) run.splice(previous, 1);
              run.push(cell);
              console.log(cellKey(cell), cell.durationMs, 'ms, frame p95', cell.frameMs.p95, 'ms');
              await save();
            });
          }),
        );
      }
    }
    if (baseline) result.comparison = compare(result, baseline);
    result.complete = true;
  } finally {
    await server.close();
    await save();
  }
  const lines = result.samples.flatMap((run, i) => run.map(cell => `| ${i + 1} | ${cellKey(cell)} | ${cell.durationMs} | ${cell.frameMs.p95 ?? '—'} | ${cell.releaseToCurrentMs} | ${cell.blurry}/${cell.submissions} |`));
  const comparison = result.comparison?.flatMap(({ cell, metrics }) => Object.entries(metrics).flatMap(([name, metric]) => (metric?.slower || metric?.faster ? [`| ${cell} | ${name} | ${metric.delta} | ${metric.band} |`] : [])));
  await writeFile(
    out.replace(/(?:\.json)?$/, '.md'),
    [
      `# V2 style matrix`,
      '',
      result.hardware,
      '',
      `Route hash ${routeHash}`,
      '',
      '| Run | Cell | Current (ms) | Frame p95 (ms) | Release to current (ms) | Blur frames |',
      '| --- | --- | --- | --- | --- | --- |',
      ...lines,
      ...(comparison?.length ? ['', '| Cell | Metric | Delta | Baseline spread |', '| --- | --- | --- | --- |', ...comparison] : []),
      '',
    ].join('\n'),
  );
}

await main();
