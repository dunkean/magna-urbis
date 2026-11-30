import { execFile, execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { capturePage, launchV2Chrome, settleV2 } from './v2_browser_driver.mjs';

const label = process.argv.slice(2).find(arg => !arg.startsWith('--')) ?? 'after',
  village = process.argv.includes('--village');
const out = resolve('out/canvas-budget-20261111');
mkdirSync(out, { recursive: true });
const samples = [],
  phases = {},
  start = Date.now();
let browser,
  monitor,
  stop = false,
  aborted = false,
  browserPid,
  peakGb = 0,
  phase = 'launch';
const mark = value => {
  phase = value;
  phases[value] = Date.now() - start;
  console.log(value, phases[value]);
};
try {
  browser = await launchV2Chrome({ viewport: { width: 1600, height: 1000 }, locale: 'en-US' });
  const cdp = await browser.browser().newBrowserCDPSession();
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
  await cdp.detach();
  browserPid = processInfo.find(p => /^browser$/i.test(p.type))?.id;
  const gpuPid = processInfo.find(p => /^gpu$/i.test(p.type))?.id;
  if (!browserPid || !gpuPid) throw new Error('Chrome did not report its browser and GPU processes');
  // Separate process: sampling continues while the renderer's main thread is busy.
  monitor = execFile('powershell.exe', [
    '-NoProfile',
    '-Command',
    `while ($p = Get-Process -Id ${gpuPid} -ErrorAction SilentlyContinue) { Write-Output "$($p.Id) $($p.PrivateMemorySize64)"; Start-Sleep -Seconds 2 }`,
  ], { windowsHide: true });
  monitor.stdout.on('data', data => {
    for (const line of String(data).trim().split(/\r?\n/)) {
      const [pid, bytes] = line.trim().split(/\s+/).map(Number);
      if (!bytes) continue;
      const gb = bytes / 2 ** 30;
      peakGb = Math.max(peakGb, gb);
      samples.push({ ms: Date.now() - start, phase, pid, gb });
      console.log('GPU', gb.toFixed(2), phase);
      if (gb > 20 && !aborted) {
        aborted = true;
        console.log('CAP EXCEEDED: closing owned browser', browserPid);
        void browser.close().catch(() => {});
        setTimeout(() => {
          if (!stop) {
            try {
              execFileSync('taskkill', ['/PID', String(browserPid), '/T', '/F']);
            } catch {}
          }
        }, 3000);
      }
    }
  });
  const page = await capturePage(browser);
  await page.route('**/src/render/canvas.ts*', async route => {
    const response = await route.fetch();
    let body = await response.text();
    body = body.replace(/return stats;/g, '{ globalThis.__canvasFrames?.push({t:performance.now(),view:{...view},live:activeLive,...stats}); return stats; }');
    await route.fulfill({ response, body });
  });
  await page.addInitScript(() => {
    window.__canvasFrames = [];
    window.__longTasks = [];
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) window.__longTasks.push({ t: e.startTime, ms: e.duration });
    }).observe({ entryTypes: ['longtask'] });
  });
  page.on('pageerror', e => console.log('PAGE ERROR', String(e).slice(0, 300)));
  const watchdog = setTimeout(() => {
    console.log('Probe deadline');
    void browser.close();
  }, 600000);
  try {
    await page.goto('http://127.0.0.1:5199/v2.html?test=1&quality=full&lang=en&source=procedural&profile=local&localServer=http://127.0.0.1:8791', { waitUntil: 'domcontentloaded', timeout: 120000 });
    await page.waitForFunction(() => window.__v2Test?.ready, null, { timeout: 120000 });
    mark('ready');
    const request = village
      ? { decor: 'city-01-river-plain-s', culture: 'european-organic', population: 500, seed: 'canvas-budget-village', autoPosition: true, site: 'plain' }
      : {
          decor: 'city-v8r-formes--circle--persian-l-hr',
          culture: 'persian',
          population: 20000,
          seed: 'v8r-formes--circle--persian',
          autoPosition: true,
          site: 'bridge',
          options: ['streetFrontage', 'alignEnclosedGrid', 'hideUnusedQuarters', 'naturalCampApproaches'],
          params: { organicBranchVariation: '0.5', ribbonWidthVariation: '0.5' },
          footprint: 'circle',
        };
    await page.evaluate(req => window.__v2Test.prepare(req), request);
    mark('prepared');
    mark('run-start');
    await page.evaluate(() => window.__v2Test.run());
    mark('chain-return');
    await page.waitForFunction(() => window.__canvasFrames.some(f => f.live && f.rasterPending === 0), null, { timeout: 180000 });
    mark('first-full-2d');
    await page.evaluate(() => {
      const select = document.querySelector('#map-style');
      select.value = 'parchment';
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await page.evaluate(async () => {
      window.__viewAt = performance.now();
      window.__targetView = await window.__v2Test.view('2d');
    });
    mark('view');
    await page.waitForFunction(() => window.__canvasFrames.some(f => f.live && f.rasterPending === 0 && f.t >= window.__viewAt && f.view.scale === window.__targetView.scale), null, { timeout: 180000 });
    mark('full-live-frame');
    await page.waitForTimeout(3000);
    await settleV2(page);
    mark('capture-start');
    await page.evaluate(() => window.__v2Test.prepareCapture());
    mark('capture-end');
    await page.locator('.map-area').screenshot({ path: resolve(out, `${label}.png`), timeout: 120000 });
    const measurements = await page.evaluate(() => ({ summary: window.__v2Test.summary(), frames: window.__canvasFrames, longTasks: window.__longTasks }));
    writeFileSync(resolve(out, `${label}-frames.json`), JSON.stringify(measurements, null, 1));
    await page.waitForTimeout(8000);
    mark('done');
  } finally {
    clearTimeout(watchdog);
  }
} catch (error) {
  console.log('PROBE ERROR', String(error));
} finally {
  stop = true;
  if (monitor) monitor.kill();
  if (browser) await browser.close().catch(() => {});
  writeFileSync(resolve(out, `${label}-samples.json`), JSON.stringify({ peakGb, aborted, phases, samples }, null, 1));
  console.log('RESULT', JSON.stringify({ label, peakGb, aborted, phases }));
}
