import assert from 'node:assert/strict';
import { mkdir, readFile } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.V2_BASE ?? 'http://127.0.0.1:5303';
const dir = 'out/atelier/pilot-v4/';
await mkdir(dir, { recursive: true });
const browser = await launchV2Chrome({ profileWorker: 'atelier-sheets', backend: 'default', freshProfile: true, viewport: { width: 1540, height: 1040 } });
try {
  const page = await capturePage(browser);
  console.log(captureProfile(browser).renderer);
  const errors = [];
  page.on('pageerror', e => {
    errors.push(String(e));
    console.error(e.stack);
  });
  page.setDefaultTimeout(15000);
  const target = base + '/v2.html?atelier=1&plans=1&lang=fr&test=1&planches=1';
  const picture = page.locator('.picture');
  const menus = page.locator('header select');
  async function loaded(role){
    const row=page.locator('section[data-role="'+role+'"]');
    await row.scrollIntoViewIfNeeded();
    await row.locator('article').nth(4).locator('footer button:last-child:enabled').waitFor({timeout:60000});
    assert.equal(await row.locator('article').count(),5);
    console.log(role,await row.locator('.failed').count(),'refused');
    assert.equal(await row.locator('canvas').evaluateAll(elements=>elements.some(c=>!c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(n=>n>0))),false);
    return row;
  }
  await page.goto(target);
  await page.locator('section.sheet-row').nth(693).waitFor({state:'attached'});
  assert.equal(await page.locator('section.sheet-row').count(),694);
  for(const c of ['european-organic','medina','elven']){
    await menus.nth(0).selectOption(c);
    await loaded('commerce.caravanserai');
    await loaded('commerce.inn');
    await loaded('defence.castle.european');
    await page.locator('.review-grid').evaluate(n=>n.scrollTop=0);
    await page.screenshot({path:dir+'sheet10-'+c+'.png'});
    const roles=await page.locator('section.sheet-row').evaluateAll(els=>els.map(e=>e.dataset.role));
    assert.equal(new Set(roles).size,694);
    await page.locator('select.jump').selectOption(roles[350]);
    await loaded(roles[350]);
    await page.locator('select.jump').selectOption(roles[693]);
    await loaded(roles[693]);
    await page.locator('select.jump').selectOption(roles[0]);
    await loaded(roles[0]);
    assert((await page.locator('article').count())<100);
  }
  const first=page.locator('article').first();
  await first.locator('footer button').last().click();
  await first.locator('input').fill('Entrée');
  await page.locator('aside button').first().click();
  assert.equal(await page.locator('[data-status="ok"]').count(),4);
  const download=page.waitForEvent('download');
  await page.getByText('Exporter les avis').click();
  const path=dir+'avis10.json';
  await (await download).saveAs(path);
  const saved=JSON.parse(await readFile(path,'utf8'));
  assert.equal(saved.reviews.length,5);
  assert.equal(saved.reviews.find(r=>r.status==='fix').comment,'Entrée');
  await menus.nth(2).selectOption('fix');
  await loaded('commerce.caravanserai');
  await page.reload();
  await loaded('commerce.caravanserai');
  assert.equal(await first.locator('input').inputValue(),'Entrée');
  await menus.nth(3).selectOption('cut');
  await loaded('commerce.caravanserai');
  await page.screenshot({path:dir+'sheet10-cut.png'});
  await menus.nth(2).selectOption('all');
  await page.locator('input[type=search]').fill('commerce.caravanserai');
  await menus.nth(0).selectOption('medina');
  await menus.nth(1).selectOption('85');
  await menus.nth(3).selectOption('outside');
  await loaded('commerce.caravanserai');
  assert.equal(await page.locator('[data-status="fix"]').count(),0);
  const pending=page.waitForEvent('popup');
  await picture.first().click();
  const popup=await pending;
  await popup.waitForURL(/v2.html/,{timeout:30000});
  await page.close();
  await popup.waitForFunction(() => window.__v2Test?.atelier);
  await settleV2(popup);
  const { design } = await popup.evaluate(() => window.__v2Test.atelier());
  assert.equal(design.role, 'commerce.caravanserai');
  assert.equal(design.culture, 'medina');
  assert.equal(design.lot.wealth, 0.85);
  assert.equal(design.seed, 631);
  assert(design.levels[0].layout.rooms.length);
  assert.deepEqual(errors, []);
  await popup.screenshot({ path: dir + 'sheet10-editor.png' });
  console.log('Sheets OK');
} finally {
  await browser.close();
}
