import { readFileSync,writeFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';

export async function auditIsolated(server,load,urban,dir) {
  const { isolatedScene, isolatedNames, hasBank }=await load('isolatedSites');
  const { sheetSeeds }=await load('sheetReview');
  const { isolated }=JSON.parse(readFileSync('../rust/crates/core/src/urban/services.json'));
  const { sites }=JSON.parse(readFileSync('../rust/crates/core/src/urban/activities.json'));
  const rows=[];
  const samples = Object.keys(isolated).filter(id=>id!=='activity').concat(sites.map(s=>s.id));
  assert.deepEqual(Object.keys(isolatedNames(true)).sort(),[...samples].sort());
  for (const id of samples) {
    for (const culture of ['european-organic','myconid-colony','elven','giant-hold']) for (const seed of sheetSeeds) {
      const row={id,culture,seed,river:hasBank(id)};rows.push(row);
      try {
        const {model,requests}=isolatedScene(urban,id,culture,seed);
        row.roles=requests.map(r=>r.programme?.role);
        row.parts=requests.reduce((n,r)=>n+(r.preview?.length??0),0);
        row.massing=requests.reduce((n,r)=>n+(r.programme?.massing?.length??0),0);
        row.faces=model.count/3;
        if(!row.parts || !row.faces || !model.data.every(Number.isFinite)) row.issue='empty or invalid';
        else if(row.massing!==row.parts) row.issue='massing';
      } catch(e) {row.issue=String(e).slice(0,200);}
    }
  }
  writeFileSync(dir+'isolated.json',JSON.stringify(rows,null,2));
  const issues=rows.filter(r=>r.issue);
  console.log('cases',rows.length,'issues',issues.length,issues.slice(0,3));
  assert.equal(issues.length,0);
}
