/** Run against a running V2 preview with MAGNA_V2_URL or the driver's default URL. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { capturePage, launchV2Chrome, openV2, requireCaptureGpu, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5174';
const extent = 4000,
  population = 1000,
  culture = 'european-organic';
const recipe = {
  extent,
  options: { population, culture, seed: 'parcel-merge', mapSize: extent },
  terrain: { relief: 'flat' },
  region: { autoBuildPopulation: 0, placement: { mode: 'list', list: [{ key: 'main', name: '', population, culture, siteType: 'auto', sitePrefs: {} }] }, demography: { isolatedCount: 0 } },
  places: 'main',
};

const browser = await launchV2Chrome({ viewport: { width: 1500, height: 1000 } });
try {
  const page = await capturePage(browser);
  const renderer = await requireCaptureGpu(page);
  page.setDefaultTimeout(30_000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    const draw = WebGL2RenderingContext.prototype.drawArrays;
    const counts = new WeakMap();
    const pending = new WeakSet();
    const frames = new WeakMap();
    WebGL2RenderingContext.prototype.drawArrays = function (...args) {
      draw.apply(this, args);
      const { canvas } = this;
      if (!(canvas instanceof HTMLCanvasElement) || !canvas.closest('.building-window-3d')) return;
      counts.set(canvas, (counts.get(canvas) ?? 0) + 1);
      if (pending.delete(canvas)) {
        const program = this.getParameter(this.CURRENT_PROGRAM);
        const matrix = Array.from(this.getUniform(program, this.getUniformLocation(program, 'matrix')));
        // All draw calls for this animation frame finish before presentation clears the WebGL framebuffer.
        queueMicrotask(() => {
          const width = this.drawingBufferWidth,
            height = this.drawingBufferHeight;
          const pixels = new Uint8Array(width * height * 4);
          this.readPixels(0, 0, width, height, this.RGBA, this.UNSIGNED_BYTE, pixels);
          let bytes = '';
          for (let i = 0; i < pixels.length; i += 8192) bytes += String.fromCharCode(...pixels.subarray(i, i + 8192));
          frames.set(canvas, { width, height, matrix, painted: pixels.some((value, i) => i % 4 === 3 && value > 0), rgba: btoa(bytes) });
        });
      }
    };
    window.buildingPreviewDraws = canvas => counts.get(canvas) ?? 0;
    window.buildingPreviewFrame = canvas => frames.get(canvas);
    window.requestBuildingPreviewFrame = canvas => {
      frames.delete(canvas);
      pending.add(canvas);
      canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 0, cancelable: true }));
    };
  });
  await openV2(page, base, { profile: 'web' });
  const report = await page.evaluate(async recipe => {
    const api = window.__v2Test;
    const settings = api.settings();
    settings.urban ??= { backend: 'rust' };
    settings.urban.architecture = 'compact';
    settings.urban.layout = { ...settings.urban.layout, fortification: 'none' };
    await api.loadSettings(settings);
    await api.runRegion(recipe);
    return api.stageReport('main');
  }, recipe);
  assert.equal(report.backend.urban, 'rust-wasm-cpu');
  const [a, b] = await page.evaluate(() => {
    const world = window.__v2Test.world();
    const town = world.settlements.find(place => place.main);
    const city = world.debug.v2RustCities[town.key];
    const compact = new Set(city.scene.buildings.filter(building => building.function === 'domestic' && building.simplification === 'architectural_plan' && !building.volumes.some(volume => volume.roof_mesh?.faces.length)).map(building => building.id));
    const inside = (ring, point) => {
      let contained = false;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const a = ring[i],
          b = ring[j];
        if (a.y > point.y !== b.y > point.y && point.x < ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x) contained = !contained;
      }
      return contained;
    };
    const candidates = (town.urban ?? world.urban).buildings.flatMap(building => {
      const { nativeId, nativeRequestId, poly, courtyards = [] } = building;
      if (!compact.has(nativeId) || !nativeRequestId) return [];
      const mean = poly.reduce((sum, point) => ({ x: sum.x + point.x / poly.length, y: sum.y + point.y / poly.length }), { x: 0, y: 0 });
      const samples = [
        mean,
        ...poly.map((p, index) => {
          const q = poly[(index + 1) % poly.length];
          return { x: 0.4 * (p.x + q.x) + 0.2 * mean.x, y: 0.4 * (p.y + q.y) + 0.2 * mean.y };
        }),
      ];
      const point = samples.find(p => inside(poly, p) && !courtyards.some(hole => inside(hole, p)));
      return point ? [{ point, request: nativeRequestId }] : [];
    });
    for (const first of candidates) {
      const other = candidates.find(({ point, request }) => {
        const distance = Math.hypot(point.x - first.point.x, point.y - first.point.y);
        return request !== first.request && distance > 18 && distance < 95;
      });
      if (other) return [first, other];
    }
    return [];
  });
  assert(a && b, 'the procedural city contains two nearby selectable compact houses');
  await page.locator('#family-tab-map').click();
  const picker = page.locator('#inspect-target');
  if (!(await picker.isVisible())) await page.locator('[data-editor-open=city]').click();
  await picker.selectOption('house');
  const select = page.locator('#select-tool');
  if ((await select.getAttribute('aria-pressed')) !== 'true') await select.click();
  const view = await page.evaluate(({ a, b }) => window.__v2Test.setView({ cx: (a.point.x + b.point.x) / 2 + 150, cy: (a.point.y + b.point.y) / 2 + 45, scale: 2, pitch: 0, yaw: 0 }), { a, b });
  await settleV2(page);
  const tool = page.locator('#building-window-tool');
  const root = page.locator('#building-window');
  const title = root.locator('h2');
  const plan = root.locator('.building-window-plan');
  const canvas = root.locator('.building-window-3d canvas');
  const spin = root.locator('.building-window-spin');
  const loadDetail = root.getByRole('button', { name: 'Load exterior detail' });
  const close = root.getByRole('button', { name: 'Close the building window' });
  const pick = async ({ point }) => {
    const box = await page.locator('#map').boundingBox();
    await page.mouse.click(box.x + box.width / 2 + (point.x - view.cx) * view.scale, box.y + box.height / 2 + (point.y - view.cy) * view.scale);
  };
  const assertPicked = async target => assert.equal(await page.locator('#house-native-controls').getAttribute('data-request-id'), target.request, 'the map click opened the expected house');
  const planImage = () => plan.evaluate(element => element.toDataURL());
  const draws = () => canvas.evaluate(element => window.buildingPreviewDraws(element));
  const afterFrames = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))));
  const waitForModel = count => page.waitForFunction(count => window.buildingPreviewDraws(document.querySelector('.building-window-3d canvas')) > count, count);
  const captureModel = async () => {
    await settleV2(page);
    await canvas.evaluate(element => window.requestBuildingPreviewFrame(element));
    await page.waitForFunction(() => window.buildingPreviewFrame(document.querySelector('.building-window-3d canvas')));
    const { rgba, painted, ...camera } = await canvas.evaluate(element => window.buildingPreviewFrame(element));
    assert(painted, 'the 3D framebuffer contains visible model pixels');
    return { camera, hash: createHash('sha256').update(rgba).digest('hex') };
  };
  await pick(a);
  await assertPicked(a);
  const comparisonSize = await page.addStyleTag({ content: '#building-window .building-window-3d { width: 240px; height: 200px; box-sizing: border-box; }' });
  // Pause through the real control as it becomes available, before the first animation frame changes the camera.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const spin = document.querySelector('#building-window .building-window-spin[aria-pressed="true"]:not([hidden])');
      if (spin) {
        observer.disconnect();
        spin.click();
      }
    });
    observer.observe(document.querySelector('.map-area'), { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden'] });
  });
  const openedAt = performance.now();
  await tool.click();
  await plan.waitFor();
  const planMs = performance.now() - openedAt;
  const firstTitle = await title.textContent();
  assert(firstTitle, 'A has a building title');
  const firstPlan = await planImage();
  await waitForModel(0);
  const modelMs = performance.now() - openedAt;
  assert.equal(await spin.getAttribute('aria-pressed'), 'false');
  const firstModel = await captureModel();
  const beforeB = await draws();

  await pick(b);
  await assertPicked(b);
  assert.notEqual(await title.textContent(), firstTitle);
  assert.notEqual(await planImage(), firstPlan);
  await waitForModel(beforeB);
  const secondModel = await captureModel();
  assert.equal(secondModel.camera.width, firstModel.camera.width);
  assert.equal(secondModel.camera.height, firstModel.camera.height);
  assert.notEqual(secondModel.hash, firstModel.hash, 'B draws a different model');
  const beforeRapidPick = await draws();
  await pick(a);
  await pick(b);
  await pick(a);
  await assertPicked(a);
  assert.equal(await title.textContent(), firstTitle);
  assert.equal(await planImage(), firstPlan);
  await waitForModel(beforeRapidPick);
  const lastModel = await captureModel();
  assert.deepEqual(lastModel.camera, firstModel.camera, 'the first and last A use the same camera matrix and framebuffer size');
  assert.equal(lastModel.hash, firstModel.hash, 'the last A restores the matching compact model');
  await comparisonSize.evaluate(style => style.remove());

  await spin.click();
  await waitForModel(await draws());
  await spin.click();
  await afterFrames();
  const paused = await draws();
  await afterFrames();
  assert.equal(await draws(), paused, 'pause stops the draw loop');

  await loadDetail.click();
  await root.getByText('Detailed', { exact: true }).waitFor();
  await pick(b);
  await pick(a);
  await root.getByText('Detailed', { exact: true }).waitFor();
  assert.equal(await loadDetail.count(), 0, 'returning to A reuses its detail');
  await page.evaluate(() => window.__v2Test.projectRoundTrip());
  assert.equal(await title.textContent(), firstTitle);
  assert.equal(await planImage(), firstPlan);

  const size = await canvas.evaluate(element => [element.width, element.height]);
  // A narrower viewport changes the preview aspect and canvas backing size.
  await page.setViewportSize({ width: 740, height: 700 });
  await page.waitForFunction(size => {
    const element = document.querySelector('.building-window-3d canvas');
    return element.width > 0 && element.height > 0 && (element.width !== size[0] || element.height !== size[1]);
  }, size);
  const beforeZoom = await draws();
  await canvas.hover();
  await page.mouse.wheel(0, -160);
  await waitForModel(beforeZoom);

  await canvas.evaluate(element => element.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
  const retry = root.getByRole('button', { name: 'Retry 3D preview' });
  await retry.waitFor();
  assert(
    await plan.evaluate(element =>
      element
        .getContext('2d')
        .getImageData(0, 0, element.width, element.height)
        .data.some((value, i) => i % 4 === 3 && value > 0),
    ),
  );
  await retry.click();
  await waitForModel(0);
  assert.equal(await spin.getAttribute('aria-pressed'), 'false', 'context recovery retains pause');

  await spin.click();
  await waitForModel(await draws());
  await root.evaluate(element => {
    element.hidden = true;
  });
  await afterFrames();
  const hidden = await draws();
  await afterFrames();
  assert.equal(await draws(), hidden, 'a hidden spinning preview stops submitting frames');
  await root.evaluate(element => {
    element.hidden = false;
  });
  await waitForModel(hidden);
  await page.setViewportSize({ width: 1500, height: 1000 });
  for (let i = 0; i < 20; i++) {
    await close.click();
    assert.equal(await root.count(), 0);
    await tool.click();
    assert.equal(await title.textContent(), firstTitle);
    await waitForModel(0);
  }
  await close.click();
  assert.deepEqual(errors, []);
  console.log({ renderer, planMs: Math.round(planMs), modelMs: Math.round(modelMs), reopened: 20 });
} finally {
  await browser.close();
}
