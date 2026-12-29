/** Browser check of the isolated build served by atelier_pilot.ps1 -Preview. */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.V2_BASE ?? 'http://127.0.0.1:5299';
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
  const shot=async label=>{await page.screenshot({path:'out/atelier/pilot-v2/'+label+'.png'})};
  const inspect=async name=>{
    const a=await read();
    console.log(name,a.design.name,a.plan?.storeys.map(s=>s.rooms.length),a.warning,await page.locator('aside label').allTextContents().then(ls=>ls.find(l=>l.includes('pièces'))?.slice(0,40)));
    assert(a.plan.storeys.every(s=>!s.furniture?.length));
    assert(a.scene);
    await shot(name);
    return a;
  };
  await mkdir('out/atelier/pilot-v2',{recursive:true});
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
  await shot('khan3');
  const fourth=await click('Relancer le tirage');
  await shot('khan4');
  for(const kind of ['hall','workshop']){
    const position=a=>{
      const r=a.plan.storeys[0].rooms.find(r=>r.kind===kind);
      return [r.body,...['x','y'].map(axis=>r.outline.reduce((n,p)=>n+p[axis],0)/r.outline.length)];
    };
    const points=[khan,other,fourth].map(position);
    console.log(kind,points);
    for (let i=1;i<points.length;i++){
      const [a,x,y]=points[i-1], [b,u,v]=points[i];
      assert(a!==b || Math.hypot(u-x,v-y)>3,kind+' did not move');
    }
  }
  assert.deepEqual((await click('Rétablir la graine')).plan,khan.plan);
  const change=async(name,value)=>{
    const input=page.getByLabel(name,{exact:true});
    await input.fill(value);
    await input.press('Tab');
    return read();
  };
  await change('Nom du bâtiment','Le relais des Dunes');
  await change('Murs (cm)','39');
  await page.getByRole('combobox',{name:'Appliquer les textures',exact:true}).selectOption('all');
  await page.getByRole('combobox',{name:'Façade',exact:true}).selectOption({index:1});
  await read();
  await page.getByRole('combobox',{name:'Fenêtres du niveau',exact:true}).selectOption('none');
  await read();
  const index=khan.plan.storeys[1].rooms.findIndex(r=>r.kind==='chamber');
  await page.locator('aside select').filter({has:page.locator('option[value="1/'+index+'"]')}).selectOption('1/'+index);
  await page.getByRole('combobox',{name:'Sol',exact:true}).selectOption({index:1});
  const edited=await read();
  assert(edited.design.levels[1].fixed.rooms[index].floor);
  const rerolled=await click('Relancer le tirage');
  assert.equal(rerolled.design.name,'Le relais des Dunes');
  assert.equal(rerolled.design.levels[0].wallThickness,0.39);
  assert(edited.design.levels[0].wallMaterial);
  assert(rerolled.design.levels.every(l=>l.wallMaterial===edited.design.levels[0].wallMaterial));
  assert.equal(rerolled.plan.storeys[0].windows.length,0);
  assert.deepEqual(rerolled.design.levels.map(l=>l.parts),edited.design.levels.map(l=>l.parts));
  assert.deepEqual(rerolled.design.levels[1],edited.design.levels[1]);
  assert.notDeepEqual(rerolled.plan.storeys[0].rooms,edited.plan.storeys[0].rooms);
  await page.keyboard.press('Control+z');
  assert.deepEqual((await read()).design,edited.design);
  await click('Relancer le tirage');
  await page.reload();
  await page.waitForFunction(()=>window.__v2Test?.atelier);
  await read();
  const again=await click('Relancer le tirage');
  assert.equal(again.design.seed,4);
  // Session storage is JSON. A direction component of -0 reopens as 0.
  assert.deepEqual(again.design.levels[1],JSON.parse(JSON.stringify(edited.design.levels[1])));
  await click('Étage 1 ◆');
  assert(!(await click('Déverrouiller')).design.levels[1].fixed);
  console.log('Room edit, name, walls, windows, volume IDs, locked stairs, undo and reload OK');
  for(const id of ['small','home','family','storey','shop']){
    await page.getByRole('combobox',{name:'Cas',exact:true}).selectOption(id);
    const a=await inspect(id);
    assert(a.plan.storeys[0].rooms.some(r=>r.kind==='privy'));
    await click('Témoin MU nu');
    assert.deepEqual((await click('Nouveau plan nu')).plan,a.plan);
    if(id==='home'){
      await click('Volumes');
      await change('Hauteur (m)','4.2');
      const enlarged=await click('+ 10 %');
      assert.notDeepEqual(enlarged.design.levels[0].parts,a.design.levels[0].parts);
      const fresh=await click('Relancer le tirage');
      assert.deepEqual(fresh.design.levels[0].parts,enlarged.design.levels[0].parts);
      assert.equal(fresh.design.levels[0].height,4.2);
      await click('Verrouiller');
      await button('Relancer le tirage').click();
      await settleV2(page);
      assert.match(await page.locator('.plans-pilot-status').textContent(),/protégés/);
      assert.deepEqual((await page.evaluate(()=>window.__v2Test.atelier())).plan,fresh.plan);
      await click('Déverrouiller');
      console.log('Resized body, height and all-locked refusal OK');
    }
  }
  await page.getByRole('spinbutton',{name:'Graine',exact:true}).fill('71');
  const b=await click('Appliquer la graine');
  assert.equal(b.design.seed,71);
  await page.reload();
  await page.waitForFunction(()=>window.__v2Test?.atelier);
  assert.deepEqual((await read()).plan,JSON.parse(JSON.stringify(b.plan)));
  assert.equal(await page.evaluate(()=>Object.keys(localStorage).filter(k=>k.startsWith('mu-atelier:')).length),0);
  await button('Retour à l’atelier').click();
  await page.waitForURL(url=>!url.searchParams.has('plans'));
  await page.waitForFunction(()=>window.__v2Test?.atelier);
  await settleV2(page);
  assert.equal(await page.locator('.plans-pilot').count(),0);
  assert.deepEqual(errors,[]);
  console.log('Pilot comparison, seeds, undo and draft isolation OK');
} finally { await browser.close(); }
