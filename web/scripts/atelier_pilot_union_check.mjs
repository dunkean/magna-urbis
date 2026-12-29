import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile, settleV2 } from './v2_browser_driver.mjs';

const base = process.env.V2_BASE ?? 'http://127.0.0.1:5301';
const dir = 'out/atelier/pilot-v4/';
await mkdir(dir, {recursive:true});
const browser = await launchV2Chrome({profileWorker:'atelier-union',backend:'default',freshProfile:true,viewport:{width:1680,height:1040}});
try {
  const page = await capturePage(browser);
  console.log(captureProfile(browser).renderer);
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.setDefaultTimeout(10000);
  const read = async () => {
    await settleV2(page);
    return page.evaluate(()=>window.__v2Test.atelier());
  };
  const button = name => page.getByRole('button',{name,exact:true});
  const click = async name => {await button(name).click(); return read()};
  const shot = async label => {await settleV2(page); await page.screenshot({path:dir+label+'.png'})};
  await page.goto(base+'/v2.html?atelier=1&plans=1&lang=fr&test=1');
  await page.waitForFunction(()=>window.__v2Test?.atelier);
  const initial = await read();
  const map = async data => {
    const box = await page.locator('.drawing canvas').boundingBox();
    const points = data.design.levels.flatMap(l => l.parts.flatMap(p => p.outer)).concat(data.design.entrance);
    const extent = key => [Math.min(...points.map(p=>p[key])), Math.max(...points.map(p=>p[key]))];
    const [x0,x1] = extent('x'), [y0,y1] = extent('y');
    const scale = Math.min((box.width-128)/(x1-x0),(box.height-128)/(y1-y0));
    return ([x,y]) => page.mouse.move(box.x+box.width/2+(x-(x0+x1)/2)*scale, box.y+box.height/2+(y-(y0+y1)/2)*scale,{steps:5});
  };
  let move = await map(initial);
  const draw = async (from,to,op='Union') => {
    await click('Rectangle');
    await click(op);
    await move(from);
    await page.mouse.down();
    await move(to);
    await page.mouse.up();
    return read();
  };
  const undo = async () => {await page.keyboard.press('Control+z'); return read()};

  const samples = [
    [[-7.5,-3],[2.5,3]], [[-7,-3],[1,1]], [[-7,-3],[2.5,1.5]], [[-7.5,-3],[1.5,3.5]],
    [[-7,-3],[2.5,5]], [[-7,-3],[-1,3]], [[-1,-3],[3,2]], [[-7,1],[-3,5]], [[-7.5,7],[-2.5,12]], [[-2,9],[2,13]]
  ];
  // Independent of the editor's own validator. Do not use any other floor.
  const check = (data, original) => {
    const s = data.plan.storeys[0], old = original.plan.storeys[0];
    assert(s.rooms.length>old.rooms.length);
    assert.deepEqual(data.plan.storeys.slice(1),original.plan.storeys.slice(1));
    assert.deepEqual(s.stairs,old.stairs);
    assert.equal(s.furniture?.length??0,0);
    assert.equal(s.doors.filter(d=>d.front).length,1);
    assert(!s.doors.some(d=>d.rooms[1]!==null && (d.pilotCourt||d.front)));
    const publicRooms = new Set(['hall','passage','landing','gallery','shop','porch','gateway','court']);
    const reached = new Set(s.doors.filter(d=>d.rooms[1]===null&&(d.front||d.pilotCourt)).map(d=>d.rooms[0]));
    for(const n of reached) {
      if(!publicRooms.has(s.rooms[n].kind))continue;
      for(const {rooms:[a,b]} of s.doors)if(b!==null){
        if(a===n)reached.add(b);
        if(b===n)reached.add(a);
      }
    }
    for(const [j,r] of s.rooms.entries()){
      if(['passage','landing','hall','privy','stable','kitchen','shop'].includes(r.kind))assert(reached.has(j),r.kind+' '+j);
      if(j>=old.rooms.length)assert(s.doors.some(d=>d.rooms.includes(j)),'no door on added room');
    }
    const privy = s.rooms.findIndex(r=>r.kind==='privy');
    const wcDoors = s.doors.filter(d=>d.rooms.includes(privy));
    assert.equal(wcDoors.length,1);
    for(const d of wcDoors) for(const n of d.rooms)
      if(n!==privy&&n!==null)assert(publicRooms.has(s.rooms[n].kind),'private shortcut via '+s.rooms[n].kind);
    return s;
  };
  for(const [i,args] of samples.entries()){
    const data = await draw(...args);
    const s = check(data,initial);
    if(i<8)assert.deepEqual(s.doors.find(d=>d.front),initial.plan.storeys[0].doors.find(d=>d.front));
    console.log(i,'new:',s.rooms.slice(14).map(r=>r.kind).join(','),'notes:',data.warning);
    if(i===3) {
      assert.equal(await button('Voir le trajet').count(),1);
      await shot('joined-thresholds');
      await click('Intérieur');
      await shot('joined');
      await click('Accès');
      const privy = s.rooms.findIndex(r=>r.kind==='privy');
      await page.getByRole('combobox',{name:/pièces/}).selectOption('0/'+privy);
      await read();
      await click('Cadrer');
      const path=await page.locator('.access-note').innerText();
      console.log(path);
      assert.match(path,/Couloir → Latrines/);
      await shot('joined-route');
      const hall = s.rooms.findIndex(r=>r.kind==='hall');
      await page.getByRole('combobox',{name:'Depuis',exact:true}).selectOption('0/'+hall);
      await read();
      assert.match(await page.locator('.access-note p').innerText(),/Salle commune → Couloir → Latrines/);
      await shot('hall-to-privy');
      await click('Effacer');
      const at = s.doors.find(d=>d.rooms.includes(privy)).at;
      const locate = await map(data);
      await locate([at.x,at.y]);
      await page.mouse.down();
      await page.mouse.up();
      const isolated = await read();
      assert.equal(isolated.plan.storeys[0].doors.length,s.doors.length-1);
      await page.getByRole('group',{name:'Intérieur',exact:true}).getByRole('button',{name:'Sélection',exact:true}).click();
      await read();
      const repaired = await click('Relier les pièces');
      assert(repaired.plan.storeys[0].doors.some(d=>d.rooms.includes(privy)));
      assert.deepEqual(repaired.plan.storeys[0].rooms,s.rooms);
      assert.deepEqual((await undo()).design,isolated.design);
      assert.deepEqual((await undo()).design,data.design);
      assert.deepEqual((await undo()).design,initial.design);
      await page.keyboard.press('Control+y');
      assert.deepEqual((await read()).design,data.design);
    }
    assert.deepEqual((await undo()).design,initial.design);
  }

  const grown=await draw(...samples[3]);
  const rolled=await click('Relancer le tirage');
  assert.equal(rolled.design.seed,3);
  assert.deepEqual(rolled.design.levels.map(l=>l.parts),grown.design.levels.map(l=>l.parts));
  assert.notDeepEqual(rolled.plan.storeys[0].rooms,grown.plan.storeys[0].rooms);
  const repeat=await click('Rétablir la graine');
  assert.deepEqual(repeat.plan.storeys[0].rooms,grown.plan.storeys[0].rooms);
  await page.reload();
  await page.waitForFunction(()=>window.__v2Test?.atelier);
  assert.deepEqual((await read()).design,JSON.parse(JSON.stringify(repeat.design)));
  await page.getByRole('combobox',{name:'Cas',exact:true}).selectOption('storey');
  await read();
  await click('Plan');
  await click('Étage 1');
  const upper=await click('Cadrer');
  move = await map(upper);
  const blocked=await draw([-4,6],[1,10]);
  assert.deepEqual(blocked.design,upper.design);
  assert.equal(await button('Garder et corriger').count(),1);
  await shot('blocked');
  await click('Abandonner');
  assert.deepEqual((await read()).design,upper.design);
  await draw([-4,6],[1,10]);
  const override=await click('Garder et corriger');
  assert.notDeepEqual(override.design,upper.design);
  assert.match(await page.locator('.access-note').innerText(),/corriger/);
  assert.deepEqual((await undo()).design,upper.design);
  assert.deepEqual(errors,[]);
  console.log('Union checks passed');
} finally { await browser.close(); }
