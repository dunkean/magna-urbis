/** Browser check of the isolated build served by atelier_pilot.ps1 -Preview. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.V2_BASE ?? 'http://127.0.0.1:5298';
const browser = await launchV2Chrome({profileWorker:'atelier-pilot',backend:'default',freshProfile:true,viewport:{width:1680,height:1040}});
try {
  const page=await capturePage(browser);
  console.log(captureProfile(browser).renderer);
  const errors=[];
  page.on('pageerror', e=>errors.push(String(e)));
  page.setDefaultTimeout(10000);
  const read=async()=>{
    await settleV2(page);
    const status=await page.locator('.plans-pilot-status').textContent();
    assert(!status.startsWith('Échec'),status);
    return page.evaluate(()=>window.__v2Test.atelier());
  };
  const button=name=>page.getByRole('button',{name,exact:true});
  const click=async name=>{await button(name).click();return read()};
  const shot=async label=>{await page.screenshot({path:'out/atelier/pilot-v1/'+label+'.png'})};
  const inspect=async name=>{
    const a=await read();
    console.log(name,a.design.name,a.plan?.storeys.map(s=>s.rooms.length),a.warning,await page.locator('aside label').allTextContents().then(ls=>ls.find(l=>l.includes('pièces'))?.slice(0,40)));
    assert(a.plan.storeys.every(s=>!s.furniture?.length));
    assert(a.scene);
    await shot(name);
    return a;
  };
  await mkdir('out/atelier/pilot-v1',{recursive:true});
  await page.goto(base+'/v2.html?atelier=1&plans=1&lang=fr&test=1');
  await page.waitForFunction(()=>window.__v2Test?.atelier);
  const khan=await inspect('khan');
  for (const name of ['Relancer les plans','Autre plan','Redistribuer les fonctions']) {
    assert.equal(await button(name).count(),0);
  }
  assert.equal(khan.design.role,'commerce.caravanserai');
  assert.equal(khan.plan.storeys.length,3);
  assert.equal(khan.design.seed,2);
  assert(khan.plan.storeys[0].rooms.some(r=>r.kind==='stable'&&r.area>=27));
  await click('Étage 1'); await inspect('gallery');
  await click('Étage 2'); await inspect('top');
  await click('RDC');
  await click('Témoin MU nu');
  const old=await inspect('baseline');
  assert.notDeepEqual(old.plan,khan.plan);
  assert.deepEqual(old.design.levels.map(l=>l.parts.map(p=>p.outer)),khan.design.levels.map(l=>l.parts.map(p=>p.outer)));
  await page.keyboard.press('Control+z');
  assert.deepEqual((await read()).plan,khan.plan);
  assert.equal(await button('Nouveau plan nu').getAttribute('aria-pressed'),'true');
  const other=await click('Relancer le tirage');
  assert.equal(other.design.seed,3);
  assert.notDeepEqual(other.plan,khan.plan);
  assert.deepEqual((await click('Rétablir la graine')).plan,khan.plan);
  for(const id of ['small','home','family','storey','shop']){
    await page.getByRole('combobox',{name:'Cas',exact:true}).selectOption(id);
    const a=await inspect(id);
    assert(a.plan.storeys[0].rooms.some(r=>r.kind==='privy'));
    await click('Témoin MU nu');
    assert.deepEqual((await click('Nouveau plan nu')).plan,a.plan);
  }
  await page.getByRole('spinbutton',{name:'Graine',exact:true}).fill('71');
  const b=await click('Appliquer la graine');
  assert.equal(b.design.seed,71);
  await page.reload();
  await page.waitForFunction(()=>window.__v2Test?.atelier);
  assert.deepEqual((await read()).plan,b.plan);
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('mu-atelier:')).length),0);
  await button('Retour à l’atelier').click();
  await page.waitForURL(url=>!url.searchParams.has('plans'));
  await page.waitForFunction(()=>window.__v2Test?.atelier);
  await settleV2(page);
  assert.equal(await page.locator('.plans-pilot').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Pilot comparison, seeds, undo and draft isolation OK');
} finally { await browser.close(); }
