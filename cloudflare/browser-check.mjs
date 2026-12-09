/** CI browser proof of cross-origin threaded WASM and the ordinary-host fallback. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const base = new URL(process.argv[2] ?? 'https://magna-urbis.magna-urbis-dunkean.workers.dev').origin;
const directR2 = process.argv.includes('--direct-r2');
const server = createServer((request, response) => {
  const isolated = request.url.startsWith('/isolated');
  const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };
  if (isolated) {
    headers['Cross-Origin-Opener-Policy'] = 'same-origin';
    headers['Cross-Origin-Embedder-Policy'] = 'require-corp';
    headers['Permissions-Policy'] = `cross-origin-isolated=(self "${base}")`;
  }
  response.writeHead(200, headers);
  response.end(`<!doctype html><meta charset="utf-8"><title>Magna Urbis deployment check</title>
    <h1>${isolated ? 'Isolated' : 'Ordinary'} cross-origin host</h1>
    <iframe title="Magna Urbis test city" allow="cross-origin-isolated" style="width:640px;height:420px"
    src="${base}/embed.html?preview=1&amp;name=Cloudflare%20Test&amp;population=300&amp;seed=12340007&amp;threads=2&amp;walls=0"></iframe>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const host = `http://127.0.0.1:${server.address().port}`;
const results = [];
let browser;
try {
  browser = await chromium.launch({ headless: true, args: ['--disable-gpu'] });
  for (const isolated of [true, false]) {
    const context = await browser.newContext();
    try {
      const page = await context.newPage();
      await page.goto(`${host}/${isolated ? 'isolated' : 'ordinary'}`);
      assert.equal(await page.evaluate(() => crossOriginIsolated), isolated);
      const frame = page.frameLocator('iframe');
      await frame.locator('html[data-state="ready"], html[data-state="error"]').waitFor({ timeout: 180_000 });
      const result = await frame.locator('html').evaluate(element => ({
        isolated: element.ownerDocument.defaultView.crossOriginIsolated,
        mode: element.dataset.wasmMode,
        state: element.dataset.state,
        status: element.ownerDocument.getElementById('progress-label')?.textContent,
      }));
      assert.equal(result.state, 'ready', JSON.stringify(result));
      assert.equal(result.isolated, isolated, JSON.stringify(result));
      if (isolated) assert.equal(result.mode, 'threads', JSON.stringify(result));
      else assert.equal(result.mode, 'single', JSON.stringify(result));
      results.push({ hostIsolated: isolated, ...result });
      console.log(`PASS browser iframe ${isolated ? 'threaded' : 'single-thread fallback'} ${JSON.stringify(result)}`);
      if (isolated && directR2) {
        const assets = Object.entries(JSON.parse(await readFile(new URL('./large-assets.json', import.meta.url), 'utf8')));
        const targets = [assets.find(([path]) => path.endsWith('.wasm')),
          assets.find(([path]) => path.startsWith('/neural/models/coarse.'))];
        assert.ok(targets.every(Boolean), 'Expected both WASM and model files in R2');
        for (const [path, asset] of targets) {
          const bytes = await frame.locator('html').evaluate(async (element, input) => {
            const response = await element.ownerDocument.defaultView.fetch(input, { headers: { Range: 'bytes=0-63' } });
            return { status: response.status, url: response.url, length: (await response.arrayBuffer()).byteLength };
          }, path);
          assert.deepEqual(bytes, { status: 206, url: asset.url, length: 64 });
          console.log(`PASS browser direct R2 download ${path}`);
        }
      }
    } finally {
      await context.close();
    }
  }
  await writeFile('browser-verification.json', JSON.stringify(results, null, 2) + '\n');
} finally {
  await browser?.close();
  await new Promise(resolve => server.close(resolve));
}
