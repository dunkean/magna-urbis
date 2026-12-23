// CPU profiles, worker replies and navigation latency of a native V2 city.
// From web/: node scripts/city_perf_browser.mjs [--map <decor id>] [--server <engine URL>] [--gpu] [--architecture compact] [--no-buildings]
import { mkdirSync, writeFileSync } from 'node:fs';
import { capturePage, launchV2Chrome, openV2, prepareV2City, requireCaptureGpu, runV2Stage, settleV2, V2_BASE } from './v2_browser_driver.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : fallback);
const server = option('server', 'http://127.0.0.1:8791');
const map = option('map', 'city-01-river-plain-l');
const out = option('out', 'out/city-perf/browser');
const architecture = option('architecture', 'silhouette');
const gpu = args.includes('--gpu');
const report = { map, server, architecture, gpu, stages: {}, camera: [], errors: [] };
mkdirSync(out, { recursive: true });
const browser = await launchV2Chrome({ gpu, args: ['--enable-precise-memory-info'], viewport: { width: 1500, height: 1000 } });
try {
  const page = await capturePage(browser);
  page.on('pageerror', error => report.errors.push(error.message));
  await page.addInitScript(() => {
    const longTasks = [],
      workerMessages = [];
    window.__cityPerf = { longTasks, workerMessages };
    if (PerformanceObserver.supportedEntryTypes.includes('longtask'))
      new PerformanceObserver(list => {
        for (const item of list.getEntries()) longTasks.push({ at: item.startTime, ms: item.duration });
      }).observe({ type: 'longtask', buffered: true });
    window.Worker = class extends Worker {
      constructor(...args) {
        super(...args);
        this.addEventListener('message', event => {
          const message = { at: performance.now(), kind: event.data?.type ?? Object.keys(event.data ?? {}).join(',') };
          workerMessages.push(message);
          setTimeout(() => {
            message.handledMs = performance.now() - message.at;
          }, 0);
        });
      }
    };
  });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 500 });
  await openV2(page, option('url', V2_BASE), { profile: 'local', localServer: server, quality: 'full' });
  if (gpu) report.renderer = await requireCaptureGpu(page);
  await prepareV2City(page, map, { architecture });
  await runV2Stage(page, 'region');
  await runV2Stage(page, 'settlements');

  async function profile(work) {
    const from = await page.evaluate(() => performance.now());
    await cdp.send('Profiler.start');
    const started = performance.now();
    let result, profile;
    try {
      result = await work();
    } finally {
      ({ profile } = await cdp.send('Profiler.stop'));
    }
    const wallMs = Math.round(performance.now() - started);
    const { longTasks, workerMessages } = await page.evaluate(from => ({ longTasks: window.__cityPerf.longTasks.filter(item => item.at >= from), workerMessages: window.__cityPerf.workerMessages.filter(item => item.at >= from) }), from);
    const { usedSize } = await cdp.send('Runtime.getHeapUsage');
    return { result, wallMs, longTasks, workerMessages, heapMB: Math.round(usedSize / 2 ** 20), profile: summarize(profile) };
  }
  const stages = ['city-quarters', 'city-parcels'];
  if (!args.includes('--no-buildings')) stages.push('city-buildings');
  for (const stage of stages) {
    report.stages[stage] = await profile(async () => {
      const result = await runV2Stage(page, stage);
      await settleV2(page);
      return result;
    });
    const {
      center: { x: cx, y: cy },
      radius,
    } = await page.evaluate(() => window.__v2Test.cityProbe());
    for (const [zoom, mpp] of Object.entries({ far: 14, mid: 4.5, near: 1.5, close: 0.4 })) {
      const views = Array.from({ length: 12 }, (_, i) => {
        const angle = (i * Math.PI) / 6;
        return { cx: cx + Math.cos(angle) * Math.min(radius, 600 * mpp), cy: cy + Math.sin(angle) * Math.min(radius, 250 * mpp), scale: 1 / mpp };
      });
      await page.evaluate(view => window.__v2Test.setView(view), views[0]);
      await settleV2(page);
      const measurement = await profile(() =>
        page.evaluate(async views => {
          const steps = [];
          let last = performance.now();
          for (const view of views) {
            const before = performance.now();
            window.__v2Test.setView(view);
            const setViewMs = performance.now() - before;
            const after = await new Promise(resolve => requestAnimationFrame(() => resolve(performance.now())));
            steps.push({ setViewMs, frameMs: after - last });
            last = after;
          }
          return steps;
        }, views),
      );
      report.camera.push({ stage, zoom, mpp, ...measurement });
    }
  }
  report.display = await page.evaluate(() => window.__v2Test.display());
  await settleV2(page);
  await page.locator('#map').screenshot({ path: `${out}/${map}-${architecture}${gpu ? '-gpu' : ''}.png` });
  if (report.errors.length) process.exitCode = 1;
} finally {
  await browser.close();
  writeFileSync(`${out}/${map}-${architecture}${gpu ? '-gpu' : ''}.json`, JSON.stringify(report, null, 2));
}

function summarize(profile) {
  const locations = new Map(profile.nodes.map(({ id, callFrame }) => [id, callFrame]));
  const self = new Map();
  for (const [i, id] of (profile.samples ?? []).entries()) {
    const { functionName, url, lineNumber } = locations.get(id);
    if (functionName === '(idle)') continue;
    const name = functionName || '(anonymous)';
    const key = url ? `${name} ${url.split('/').at(-1).split('?')[0]}:${lineNumber + 1}` : name;
    self.set(key, (self.get(key) ?? 0) + (profile.timeDeltas[i] ?? 0) / 1000);
  }
  return [...self]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14)
    .map(([functionName, ms]) => ({ functionName, ms: Math.round(ms) }));
}
