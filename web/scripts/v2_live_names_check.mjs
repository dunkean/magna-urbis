/**
 * Live names overlay (E17 / E31): a name edited in the names editor is redrawn by the vector text layer alone, in the
 * top view and in the tilted 3D view, without a new display of the map (no client.show, no ground or town pass).
 *
 * Imports a fresh editing fixture, renames a drawn label through the UI in each view and checks:
 *  - the names-only path ran (__muNames.updates) and the presented display request did not change;
 *  - the text layer uploaded new glyph instances and draws glyphs; the edited id is reported drawn;
 *  - the map pixels around the label changed (the new glyphs are on screen);
 *  - visibility changes are reflected in the tilted frame, and the project and SVG exports keep the edited text.
 * LOCAL ONLY: MAGNA_V2_URL (default http://127.0.0.1:5174), a capture card (requireCaptureGpu), ?test=1.
 */
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { capturePage, launchV2Chrome, requireCaptureGpu, settleV2 } from './v2_browser_driver.mjs';
import { generateEditingFixture } from './v2_editing_qa_helpers.mjs';

const out = 'out/v2-live-names';
const fixturePath = process.env.MAGNA_LIVE_NAMES_FIXTURE ?? generateEditingFixture(`${out}/fixture.json`);
const base = process.env.MAGNA_V2_URL ?? 'http://127.0.0.1:5174';
const controlTimeout = { timeout: 8000 };
await mkdir(out, { recursive: true });

const browser = await launchV2Chrome({ viewport: { width: 1500, height: 1000 }, acceptDownloads: true });
const report = { fixture: fixturePath, views: {} };
const errors = [];
try {
  const page = await capturePage(browser);
  page.on('pageerror', e => errors.push(e.message));
  page.setDefaultTimeout(60000);
  await page.goto(`${base}/v2.html?empty&test=1&lang=en`);
  await page.locator('#boot-splash').waitFor({ state: 'hidden' });
  report.renderer = await requireCaptureGpu(page);
  await page.locator('#import-open').click();
  await page.locator('#project-file').setInputFiles(fixturePath);
  await page.locator('#import-dialog').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => window.__v2Test?.world()?.names && document.querySelector('#app')?.getAttribute('aria-busy') === 'false');
  await settleV2(page);

  await page.locator('#family-tab-map').click(controlTimeout);
  const namesButton = page.locator('#labels-open');
  const labels = page.locator('.map-label-editor');

  if (!(await labels.isVisible())) await namesButton.click(controlTimeout);
  await labels.waitFor({ state: 'visible', ...controlTimeout });

  const target = await page.evaluate(() => {
    const world = window.__v2Test.world();
    return world.names.entries.find(entry => entry.id === 'river:1' && entry.text && world.names.bank?.[entry.id]) ?? world.names.entries.find(entry => entry.kind === 'river' && entry.text && world.names.bank?.[entry.id]);
  });
  assert(target, 'the imported fixture has a named river recorded in the name bank');
  const row = labels.locator(`[data-label-id=${JSON.stringify(target.id)}]`);
  const field = row.locator('.map-label-name');
  const search = labels.getByRole('searchbox', { name: 'Search names' });
  const card = labels.locator('.map-label-card');
  const activeName = card.getByRole('textbox', { name: 'Object name', exact: true });
  const visibility = card.getByRole('group', { name: 'Name visibility' });
  const eye = row.locator('[data-label-action="visibility"]');
  await search.fill(target.text, controlTimeout);
  await field.focus(controlTimeout);
  const enableText = card.getByRole('button', { name: 'Enable the text layer', exact: true });
  if (await enableText.isVisible()) await enableText.click(controlTimeout);
  // Keep the same point label under the centre of both cameras. Its anchor makes the screenshot region specific.
  await visibility.getByRole('button', { name: 'Always show', exact: true }).click(controlTimeout);
  await search.fill('', controlTimeout);

  const state = () =>
    page.evaluate(id => {
      const hook = window.__v2Test;
      const { request, frame } = hook.frameState();
      const names = window.__muNames;
      const text = window.__muLive.layers.text;
      return {
        request,
        presentedRequest: frame?.request,
        presenter: frame?.presenter,
        camera: frame?.view,
        passes: JSON.parse(document.querySelector('#map-canvas')?.dataset.renderPasses ?? '[]'),
        updates: names.updates,
        drawn: names.drawn(),
        glyphs: text.glyphs,
        instanceUploads: text.instanceUploads,
        drawCalls: text.drawCalls,
        name: hook.world().names.entries.find(entry => entry.id === id)?.text,
        stored: hook.settings().naming?.labels?.[id]?.text,
      };
    }, target.id);

  function assertPresented(snapshot, camera) {
    assert(Number.isInteger(snapshot.request), 'the map has a render request');
    assert(snapshot.passes.length > 0, 'the display reports its appearance passes');
    assert.equal(snapshot.presentedRequest, snapshot.request);
    assert.equal(snapshot.presenter, 'composed');
    assert(Math.abs((snapshot.camera?.pitch ?? 0) - camera.pitch) < 0.01, 'the frame uses the requested pitch');
    assert(Math.abs((snapshot.camera?.yaw ?? 0) - camera.yaw) < 0.01, 'the frame uses the requested yaw');
  }

  async function nameCrop() {
    const marker = await page.locator('.map-label-marker').boundingBox();
    assert(marker, 'the selected label anchor is in the view');
    return { x: Math.round(marker.x + marker.width / 2 - 180), y: Math.round(marker.y + marker.height / 2 - 45), width: 360, height: 90 };
  }
  async function shot(name, clip) {
    await settleV2(page);
    return page.screenshot({ path: `${out}/${name}.png`, clip, animations: 'disabled', style: '.map-label-marker { visibility: hidden !important }' });
  }

  async function editIn(viewName, camera, text) {
    await page.evaluate(camera => window.__v2Test.setCamera3d(camera), camera);
    await settleV2(page);
    const framed = await state();
    assertPresented(framed, camera);
    try {
      assert(await labels.isVisible(), `${viewName}: the Names panel stayed open`);
      assert(await activeName.isVisible(), `${viewName}: the active name card stayed open`);
      assert.equal(await activeName.inputValue(controlTimeout), framed.name, `${viewName}: camera changes keep the same active name`);
      await search.fill(framed.name, controlTimeout);
      await field.waitFor({ state: 'visible', ...controlTimeout });
      await field.focus(controlTimeout);
      assert.equal(await field.inputValue(controlTimeout), framed.name);
    } catch (error) {
      const details = await page.evaluate(id => {
        const toggle = document.querySelector('#labels-open');
        const input = document.querySelector(`.map-label-editor [data-label-id="${CSS.escape(id)}"] [data-label-action="text"]`);
        return {
          camera: window.__v2Test.camera3d(),
          presentedCamera: window.__v2Test.frameState()?.frame?.view,
          activeTool: document.querySelector('#active-tool')?.textContent,
          panelExpanded: toggle?.getAttribute('aria-expanded'),
          panelDisabled: toggle?.disabled,
          search: document.querySelector('.map-label-editor input[type="search"]')?.value,
          target: id,
          targetRowValue: input?.value,
        };
      }, target.id);
      report.views[viewName] = { controls: details };
      throw new Error(`${viewName}: the name field could not be activated after setting the camera: ${JSON.stringify(details)}`, { cause: error });
    }
    await settleV2(page);
    const before = await state();
    assertPresented(before, camera);
    assert(before.drawn.includes(target.id), `${viewName}: the original name is drawn`);
    assert.notEqual(before.name, text, `${viewName}: the edit changes the name`);
    const clip = await nameCrop();
    const shotBefore = await shot(`${viewName}-before`, clip);
    const started = Date.now();
    await field.fill(text, controlTimeout);
    await field.press('Enter', controlTimeout);
    await page.waitForFunction(({ previous, id, text }) => window.__muNames.updates > previous && window.__v2Test.world().names.entries.some(entry => entry.id === id && entry.text === text), { previous: before.updates, id: target.id, text }, { timeout: 15000 });
    await settleV2(page);
    const after = await state();
    const ms = Date.now() - started;
    const shotAfter = await shot(`${viewName}-after`, clip);
    assertPresented(after, camera);
    assert.equal(after.request, before.request, `${viewName}: no new display request (no client.show)`);
    assert.deepEqual(after.passes, before.passes, `${viewName}: the appearance passes did not run again`);
    assert(after.updates > before.updates, `${viewName}: the names-only path ran`);
    assert(after.instanceUploads > before.instanceUploads, `${viewName}: the text layer uploaded the new glyphs`);
    assert(after.glyphs > 0 && after.drawCalls > 0, `${viewName}: glyphs are drawn`);
    assert.equal(after.name, text);
    assert.equal(after.stored, text);
    assert(after.drawn.includes(target.id), `${viewName}: the edited name ${target.id} is drawn`);
    assert(!shotBefore.equals(shotAfter), `${viewName}: the map pixels around the name changed`);
    await search.fill(text, controlTimeout);
    assert.equal(await field.inputValue(controlTimeout), text);
    assert.match(await eye.getAttribute('title', controlTimeout), /Forced · Drawn in this view/);
    report.views[viewName] = { id: target.id, text, ms, before, after };
  }

  const top = await page.evaluate(() => window.__v2Test.camera3d());
  const anchor = target.labelAnchor ?? target.anchor;
  Object.assign(top, { ...anchor, pitch: 0, yaw: 0, navigation: 'orbit' });
  const tilted = { ...top, pitch: (65 * Math.PI) / 180, yaw: 0.4 };
  await editIn('top', top, 'Live Name Top');
  await editIn('tilted', tilted, 'Live Name Tilted');

  // The actual drawn state follows the visibility controls even while the 3D camera stays in place.
  await visibility.getByRole('button', { name: 'Hide', exact: true }).click(controlTimeout);
  await page.waitForFunction(id => !window.__muNames.drawn().includes(id), target.id);
  await settleV2(page);
  const hidden = await state();
  assertPresented(hidden, tilted);
  assert.equal(hidden.request, report.views.tilted.after.request);
  assert.match(await eye.getAttribute('title', controlTimeout), /Hidden · Not drawn in this view/);
  await visibility.getByRole('button', { name: 'Always show', exact: true }).click(controlTimeout);
  await page.waitForFunction(id => window.__muNames.drawn().includes(id), target.id);
  await settleV2(page);
  assert.match(await eye.getAttribute('title', controlTimeout), /Forced · Drawn in this view/);
  await page.evaluate(camera => window.__v2Test.setCamera3d(camera), top);
  await settleV2(page);
  assert(await labels.isVisible(), 'returning to 2D keeps the Names panel open');
  assert.equal(await activeName.inputValue(controlTimeout), 'Live Name Tilted');

  async function exportText(format) {
    await page.locator('#export-open').click();
    await page.locator('#export-format').selectOption(format);
    if (format === 'svg') await page.locator('#export-crop').uncheck();
    const downloaded = page.waitForEvent('download');
    await page.locator('#export-go').click();
    const file = await readFile(await (await downloaded).path(), 'utf8');
    await page.locator('#export-dialog').waitFor({ state: 'hidden' });
    return file;
  }
  const saved = JSON.parse(await exportText('project'));
  assert.equal(saved.settings?.naming?.labels?.[target.id]?.text, 'Live Name Tilted', 'the exported project keeps the edited name');
  assert.equal(saved.settings?.naming?.labels?.[target.id]?.hidden, false);
  const svg = await exportText('svg');
  const svgNames = await page.evaluate(svg => [...new DOMParser().parseFromString(svg, 'image/svg+xml').querySelectorAll('.layer-labels text')].map(entry => entry.textContent.toLowerCase()), svg);
  assert(svgNames.includes('live name tilted'), 'the SVG labels contain the edited name');
  assert.deepEqual(errors, []);
  report.ok = true;
} finally {
  report.errors = errors;
  await writeFile(`${out}/report.json`, JSON.stringify(report, null, 2));
  await browser.close();
}
console.log(JSON.stringify(report.views, null, 2));
