/** Headless Chrome on the RTX 4090 using its current Windows adapter LUID. */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';

const BASE_ARGS = ['--enable-unsafe-webgpu', '--ignore-gpu-blocklist'];

/** Reads `high,low` LUID of the card with the given PCI device id from chrome://gpu. */
export async function findAdapterLuid() {
  const deviceId = '0x2684';
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: BASE_ARGS, timeout: 30000 });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    await page.goto('chrome://gpu');
    const want = `device=${deviceId.toLowerCase()}`;
    for (let attempt = 0; attempt < 60; attempt++) {
      const text = await page.evaluate(() => {
        const walk = n => (n.shadowRoot ? walk(n.shadowRoot) : '') + [...n.childNodes].map(c => (c.nodeType === 3 ? c.textContent : walk(c) + '\n')).join('');
        return walk(document.body);
      });
      const line = text.split('\n').find(l => l.toLowerCase().includes(want) && l.includes('LUID='));
      const match = line?.match(/LUID=\{(\d+),(\d+)\}/);
      if (match) return `${match[1]},${match[2]}`;
      await page.waitForTimeout(250);
    }
    throw new Error(`no adapter with ${want} in chrome://gpu`);
  } finally {
    await browser.close();
  }
}

/** Launches headless Chrome whose WebGL and WebGPU both run on the RTX 4090. */
export async function launchWebGpuChrome(options = {}) {
  const luid = await findAdapterLuid();
  return chromium.launch({ channel: 'chrome', headless: true, timeout: 30000, ...options, args: [...BASE_ARGS, `--use-adapter-luid=${luid}`, ...(options.args ?? [])] });
}

/** Returns a one-line description of the WebGPU adapter and WebGL renderer seen by a page. */
export async function describeAdapter(page) {
  return page.evaluate(async () => {
    const adapter = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    const gl = document.createElement('canvas').getContext('webgl2');
    const ext = gl?.getExtension('WEBGL_debug_renderer_info');
    const webgl = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : 'none';
    return `webgpu=${adapter ? `${adapter.info.vendor}/${adapter.info.architecture}` : 'none'} webgl=${webgl}`;
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // WebGPU needs a secure context: serve a blank local page.
  const server = createServer((_, r) => {
    r.setHeader('content-type', 'text/html');
    r.end('<!doctype html><title>gpu</title>');
  }).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  let browser;
  try {
    browser = await launchWebGpuChrome();
    const page = await browser.newPage();
    page.setDefaultTimeout(20000);
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const line = await describeAdapter(page);
    console.log(line);
    process.exitCode = line.startsWith('webgpu=none') || !/RTX\s+4090\b/i.test(line) ? 1 : 0;
  } finally {
    if (browser) await browser.close();
    server.close();
  }
}
