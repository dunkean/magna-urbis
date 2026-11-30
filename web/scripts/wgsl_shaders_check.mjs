/**
 * Compiles the generated WGSL of the WebGPU map renderer in a headless Chrome (Tint), on top
 * of naga's validation in the shader generator. Exits 1 on any error.
 *
 *   npm run shaders:wgsl:check
 */
import { captureProfile, launchV2Chrome } from './v2_browser_driver.mjs';
import { createServer } from 'node:http';
import * as generated from '../src/ui/terrainWgsl.generated.ts';

const modules = Object.fromEntries(Object.entries(generated).flatMap(([key, value]) => (typeof value === 'string' ? [[`map.${key}`, value]] : [])));
// WebGPU needs a secure context: a local page, not about:blank.
const server = createServer((_, response) => {
  response.setHeader('content-type', 'text/html');
  response.end('<!doctype html><title>wgsl</title>');
}).listen(0, '127.0.0.1');
await new Promise(resolve => server.once('listening', resolve));
let browser;
try {
  browser = await launchV2Chrome({ backend: 'default', webgpu: true, profileWorker: 'wgsl-check' });
  const page = browser.pages()[0];
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result = await page.evaluate(async modules => {
    const adapter = await navigator.gpu?.requestAdapter();
    if (!adapter) throw new Error('WebGPU adapter unavailable.');
    const device = await adapter.requestDevice();
    const out = {};
    for (const [key, code] of Object.entries(modules)) {
      const info = await device.createShaderModule({ code }).getCompilationInfo();
      out[key] = info.messages.filter(m => m.type === 'error').map(m => `${m.lineNum}:${m.linePos} ${m.message}`);
    }
    return out;
  }, modules);
  console.log(`adapter: ${JSON.stringify(captureProfile(browser).dawnAdapter)}`);
  let failed = false;
  for (const [key, errors] of Object.entries(result)) {
    console.log(`${key}: ${errors.length ? errors.join('; ') : 'ok'}`);
    failed ||= errors.length > 0;
  }
  process.exitCode = failed ? 1 : 0;
} finally {
  try {
    await browser?.close();
  } finally {
    server.close();
  }
}
