// One production coverage pass and one fresh-profile cold generation on the capture card (capture_gpu.mjs).
import { stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { inGroundWindow } from './ground-compare/chrome.mjs';
import { groundFixture, selectFixtureStyle } from './ground-compare/fixtures.mjs';
import { qualificationRenderer, registerPath, web } from './ground-compare/inputs.mjs';
import { installProbe, navigate } from './ground-compare/probe.mjs';
import { inspectGround, installQuickProbe } from './ground-compare/quick-probe.mjs';
import { openV2 } from './v2_browser_driver.mjs';

const { values } = parseArgs({ options: { dist: { type: 'string' }, tree: { type: 'string' } } });
const backend = 'd3d11';
const viewport = { width: 1600, height: 1000 };
const paintTimeout = 45_000;
let failures = 0,
  deadline;
const oneLine = error =>
  String(error?.message ?? error)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 400);
const ms = value => `${Math.round(value)} ms`;

async function step(name, work, limit = 60_000) {
  let timer;
  try {
    const remaining = Math.min(limit, deadline - performance.now());
    if (remaining <= 0) throw Error('quick gate exceeded its time budget');
    const output = await Promise.race([
      Promise.resolve().then(work),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(Error(`timed out after ${ms(remaining)}`)), remaining);
      }),
    ]);
    console.log(`PASS ${name}${output ? ` | ${output}` : ''}`);
    return true;
  } catch (error) {
    failures++;
    console.error(`FAIL ${name} | ${oneLine(error)}`);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function open(page, url, cold) {
  const messages = [];
  page.on('pageerror', error => messages.push(error.message));
  page.on('console', message => {
    if (['warning', 'error'].includes(message.type()) && /\bWebGL:\s*(?:INVALID_|OUT_OF_MEMORY|CONTEXT_LOST|too many errors)|\bWebGL2? (?:error|context lost)\b/i.test(message.text())) messages.push(message.text());
  });
  await page.context().route(
    url => ['8791', '8792', '8793'].includes(url.port),
    route => route.abort(),
  );
  await page.context().addInitScript(installQuickProbe, { warmups: cold });
  if (!cold) await page.context().addInitScript(installProbe);
  await openV2(page, url, { quality: 'full', source: 'procedural', renderer: 'webgl' });
  return async () => {
    const errors = [...messages, ...(await page.evaluate(() => window.__quickGround.errors))];
    if (errors.length) throw Error(errors[0]);
  };
}

async function generation(page, fixture, style, stages) {
  await page.evaluate(recipe => window.__v2Test.loadSettings(recipe), fixture.recipe);
  await selectFixtureStyle(page, style);
  return page.evaluate(
    async ({ stages, camera, style }) => {
      const api = window.__v2Test;
      const preset = api.settings().appearance?.composition?.preset;
      if (preset !== style) throw Error(`expected generation preset ${style}, got ${preset}`);
      const started = performance.now(),
        timings = {};
      for (const stage of stages) {
        const result = await api.runStage(stage);
        if (result.status !== 'done') throw Error(`${stage}: ${result.error ?? result.status}`);
        timings[stage] = result.wallMs;
      }
      const ended = performance.now();
      api.setView(camera);
      return { started, ended, timings };
    },
    { stages, camera: fixture.camera, style },
  );
}

async function expectGround(page, expected, checkErrors) {
  const result = await page.evaluate(inspectGround, paintTimeout);
  await checkErrors();
  if (result.failures.length) throw Error(result.failures[0]);
  if (!result.ready) throw Error('current request never reached visible-complete on the compositor');
  if (!qualificationRenderer(result.renderer, backend)) throw Error(`live compositor on ${result.renderer ?? 'unknown renderer'}`);
  if (result.family !== expected.family || result.variant !== expected.variant || result.recipe !== expected.recipe.kind) throw Error(`expected ${expected.variant}/${expected.family}/${expected.recipe.kind}, got ${result.variant}/${result.family}/${result.recipe}`);
  return `${result.family} / ${result.variant} / visible-complete`;
}

async function main() {
  if (!values.dist) throw Error('Usage: node web/scripts/quick_check.mjs --dist <dist> [--tree <tree>]');
  const dist = resolve(values.dist);
  const treeWeb = resolve(values.tree ?? join(web, '..'), 'web');
  if (!(await stat(join(dist, 'v2.html'))).isFile()) throw Error('Production dist must contain v2.html');
  const register = await registerPath();
  const [surface, underdark] = await Promise.all([groundFixture('surface'), groundFixture('underdark')]);
  const { preview } = await import(pathToFileURL(join(treeWeb, 'node_modules/vite/dist/node/index.js')));
  const stages = ['region', 'settlements', 'cities'];
  await inGroundWindow({ register, purpose: 'quick check', run: backend }, async withPage => {
    const started = performance.now();
    deadline = started + 570_000;
    const server = await preview({ configFile: join(treeWeb, 'vite.v2.config.ts'), logLevel: 'warn', build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0, strictPort: true, open: false } });
    const url = `http://127.0.0.1:${server.httpServer.address().port}/v2.html`;
    console.log(`Preview ${url} | ${dist}`);
    try {
      await withPage({ backend, viewport, cold: false }, async (page, { renderer }) => {
        let checkErrors;
        if (
          !(await step('open production page', async () => {
            checkErrors = await open(page, url, false);
            return renderer;
          }))
        )
          return;
        const generated = await step(
          'surface generation in Minimal',
          async () => {
            const result = await generation(page, surface, 'minimal', stages);
            await page.evaluate(timeout => window.__v2Test.settled({ timeout }), paintTimeout);
            await checkErrors();
            return ms(result.ended - result.started);
          },
          120_000,
        );
        if (generated) {
          for (const style of ['satellite', 'satellite/render3d', 'painted-map', 'topographic', 'parchment', 'illustration']) {
            const expected = surface.styles[style];
            const selected = await step(style, async () => {
              await selectFixtureStyle(page, style, expected.variant);
              return expectGround(page, expected, checkErrors);
            });
            if (selected && style === 'satellite') {
              await step(
                'Satellite zoom, pan, zoom out',
                async () => {
                  const start = surface.camera;
                  const near = { ...start, scale: start.scale * 3 };
                  const pan = { ...near, cx: near.cx + 650, cy: near.cy - 450 };
                  const steps = [
                    { name: 'zoom-in', ms: 250, to: near },
                    { name: 'pan', ms: 600, to: pan },
                    { name: 'zoom-out', ms: 250, to: { ...pan, scale: start.scale } },
                  ];
                  const result = await page.evaluate(navigate, { start, steps });
                  if (result.error) throw Error(result.error);
                  for (const entry of result.results) if (!Number.isFinite(entry.settleMs)) throw Error(`${entry.name} did not settle`);
                  await expectGround(page, expected, checkErrors);
                  await page.evaluate(view => window.__v2Test.setView(view), start);
                  return result.results.map(entry => `${entry.name} ${ms(entry.settleMs)}`).join(', ');
                },
                115_000,
              );
            }
          }
        }
        await step(
          'Underdark',
          async () => {
            const result = await generation(page, underdark, 'minimal', ['region']);
            // Styles remember their edits: the earlier satellite/render3d step would otherwise come back with Satellite.
            await selectFixtureStyle(page, 'satellite/render-v2');
            return `${await expectGround(page, underdark.styles.satellite, checkErrors)} | region ${ms(result.timings.region)}`;
          },
          100_000,
        );
      });
      await withPage({ backend, viewport, cold: true }, async page => {
        await step(
          'cold Satellite generation',
          async () => {
            const checkErrors = await open(page, url, true);
            const result = await generation(page, surface, 'satellite', stages);
            await expectGround(page, surface.styles.satellite, checkErrors);
            const warmups = await page.evaluate(() => window.__quickGround.warmups);
            const first = warmups.find(time => time >= result.started);
            if (!Number.isFinite(first)) throw Error('no ground warm-up draw observed during the cold Satellite run');
            const delta = first - result.ended;
            return `${ms(result.ended - result.started)} (region ${ms(result.timings.region)}, settlements ${ms(result.timings.settlements)}, cities ${ms(result.timings.cities)}) | first warm-up ${ms(Math.abs(delta))} ${delta < 0 ? 'before' : 'after'} Cities returned`;
          },
          160_000,
        );
      });
    } finally {
      await server.close();
    }
    console.log(`Quick gate ${failures ? 'FAILED' : 'passed'} | ${(Math.round(performance.now() - started) / 1000).toFixed(1)} s`);
  });
}

try {
  await main();
} catch (error) {
  failures++;
  console.error(`FAIL setup or cleanup | ${oneLine(error)}`);
}
process.exitCode = failures ? 1 : 0;
