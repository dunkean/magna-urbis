import { chromium } from 'playwright';

export const V2_BASE = process.env.V2_BASE ?? 'http://127.0.0.1:5174';

export function launchV2Chrome({ gpu = true, args = [], ...options } = {}) {
  const env = { ...process.env, VK_LOADER_DEVICE_ID_FILTER: '0x2684' };
  delete env.MAGNA_TEST_ADAPTER_LUID;
  return chromium.launch({ channel: 'chrome', headless: true, ...options, env, args: [...(gpu ? ['--use-angle=vulkan', '--enable-unsafe-webgpu', '--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--disable-gpu', '--enable-unsafe-swiftshader']), ...args] });
}

export async function require4090(page) {
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    const info = gl?.getExtension('WEBGL_debug_renderer_info');
    const name = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : null;
    gl?.getExtension('WEBGL_lose_context')?.loseContext();
    return name;
  });
  if (!/RTX\s+4090\b/i.test(renderer ?? '')) throw new Error(`Expected RTX 4090, got ${renderer ?? 'no hardware WebGL2 renderer'}`);
  return renderer;
}

export async function openV2(page, base = V2_BASE, params = {}) {
  const url = new URL(base);
  if (!url.pathname.endsWith('/v2.html')) url.pathname = url.pathname.replace(/\/$/, '') + '/v2.html';
  url.search = new URLSearchParams({ test: '1', empty: '1', lang: 'en', ...params });
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => window.__v2Test?.ready, undefined, { timeout: 120000 });
}

export async function runV2Stage(page, stage, options) {
  const result = await page.evaluate(([stage, options]) => window.__v2Test.runStage(stage, options), [stage, options]);
  if (result.status !== 'done') throw new Error(`${stage}: ${result.error ?? result.status}`);
  return result;
}

export function assertV2Backend(report, expected) {
  for (const [part, wanted] of Object.entries(expected)) {
    const actual = report.backend?.[part];
    if (!(Array.isArray(wanted) ? wanted : [wanted]).includes(actual)) throw new Error(`${report.stage}: expected ${part} backend ${wanted}, got ${actual ?? 'unreported'}`);
  }
}

export function settleV2(page, timeout = 180000) {
  let timer;
  const frame = page.evaluate(timeout => window.__v2Test.settled({ timeout }), timeout);
  const watchdog = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`V2 did not respond to settled() after ${timeout + 10000} ms`)), timeout + 10000);
  });
  return Promise.race([frame, watchdog]).finally(() => clearTimeout(timer));
}

export async function setV2GroundVariant(page, variant) {
  const select = page.locator('select[data-setting-path="appearance.composition.ground.variant"]');
  await select.evaluate((control, wanted) => {
    if (![...control.options].some(option => option.value === wanted && !option.disabled)) throw new Error(`Ground variant unavailable: ${wanted}`);
    control.value = wanted;
    control.dispatchEvent(new Event('change', { bubbles: true }));
  }, variant);
}

export async function assertV2GroundVariant(page, variant) {
  if (!variant) return;
  const { requested, drawn } = await page.evaluate(() => ({ requested: window.__v2Test.groundVariant(), drawn: window.__v2Test.display().style }));
  if (requested !== variant || drawn !== variant) throw new Error(`Expected ground variant ${variant}, settings requested ${requested ?? 'none'}, frame drew ${drawn ?? 'none'}`);
}

/** Prepare the main settlement retained in a catalogue decor, with optional scenario overrides. */
export function prepareV2City(page, decor, overrides = {}) {
  return page.evaluate(request => window.__v2Test.prepare(request), { decor, ...overrides });
}

export function setV2Style(page, style) {
  return page.locator('#map-style').evaluate((select, wanted) => {
    if (![...select.options].some(option => option.value === wanted && !option.disabled)) throw new Error(`Map style unavailable: ${wanted}`);
    select.value = wanted;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }, style);
}
