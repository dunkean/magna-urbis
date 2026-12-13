import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { settleV2 } from './v2_browser_driver.mjs';

export function generateEditingFixture(destination) {
  const path = resolve(destination);
  execFileSync(process.execPath, ['--import', './scripts/shaderModuleStubs.mjs', '--import', 'tsx', 'scripts/v2_editing_fixture.ts', path], { cwd: new URL('..', import.meta.url), windowsHide: true });
  return path;
}

export async function openEditingCategory(page, category) {
  const control = page.locator(`[data-editor-open="${category}"]`);
  if ((await control.getAttribute('aria-expanded')) !== 'true') await control.click();
  assert.equal(await control.getAttribute('aria-expanded'), 'true', `The ${category} panel opened from its visible button`);
}

export async function editScreenshot(page, path, timeout) {
  await settleV2(page, timeout);
  await page.screenshot({ path });
}

export async function editFailure(page) {
  return page.evaluate(() => ({
    url: location.href,
    busy: document.querySelector('#app')?.getAttribute('aria-busy'),
    categories: [...document.querySelectorAll('[data-editor-open]')].map(button => [button.dataset.editorOpen, button.getAttribute('aria-expanded')]),
    tools: [...document.querySelectorAll('[data-network-quick], [data-network-tool]')].map(button => ({
      tool: button.dataset.networkQuick ?? button.dataset.networkTool,
      visible: !!button.getClientRects().length,
      pressed: button.getAttribute('aria-pressed'),
      disabled: button.disabled,
      reason: button.title,
    })),
    toast: document.querySelector('#toast:not([hidden])')?.textContent,
    view: window.__v2Test?.getView(),
    frame: window.__v2Test?.frameState(),
    lastClicks: window.__v2Test?.editTrace?.report().clicks.slice(-12),
  }));
}
