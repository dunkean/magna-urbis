// Three complete offline sheets from the exact browser meshes, one GPU page.
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { launchV2Chrome, capturePage, captureProfile } from './v2_browser_driver.mjs';
import assert from 'node:assert/strict';
const dir = 'out/atelier/pilot-v4/sheets12/';
await mkdir(dir, { recursive: true });
const base = process.env.V2_BASE ?? 'http://127.0.0.1:5303';
const browser = await launchV2Chrome({ profileWorker: 'atelier-sheets', backend: 'default', freshProfile: true, viewport: { width: 1540, height: 1040 } });
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
try {
  const page = await capturePage(browser);
  console.log(captureProfile(browser).renderer);
  page.on('pageerror', e => {
    console.error(e.stack);
    process.exitCode = 1;
  });
  await page.goto(base + '/v2.html?atelier=1&plans=1&lang=fr&test=1&planches=1&bake=1');
  await page.waitForFunction(() => window.workshopSheets);
  const meta = await page.evaluate(() => {
    const { roles, labels, cultures, seeds } = window.workshopSheets;
    return { roles, labels, cultures, seeds };
  });
  assert.equal(meta.roles.length, 694);
  for (const culture of ['elven', 'european-organic', 'medina']) {
    const start = Date.now(),
      issues = [];
    const title = 'Magna Urbis · ' + meta.cultures[culture];
    const html = [
      `<!doctype html><html lang="fr"><meta charset="utf-8"><title>${title}</title>
<style>
*{box-sizing:border-box}body{background:#24241d;color:#e8e4d7;margin:0;font:15px system-ui}header{position:sticky;top:0;background:#1a1b16;padding-top:10px;z-index:2}nav,section{display:grid;grid-template-columns:16% repeat(5,1fr);align-items:center;text-align:center;border-bottom:1px solid #827455}section{content-visibility:auto;contain-intrinsic-size:auto 10.36vw;break-inside:avoid}aside{text-align:left;padding:.8vw;overflow-wrap:anywhere}img{grid-column:2/-1;width:100%;display:block}b,h1{display:inline;color:#f0c77d;font:normal clamp(13px,1.3vw,26px) Georgia}h1{padding:0 12px}small{display:block;color:#b8b59f;font-size:clamp(10px,.87vw,16px)}input{font:inherit;background:#39392e;color:white;border:1px solid #827455;padding:6px;margin-right:12px}button{font:inherit;font-size:12px;background:#39392e;color:#eadbb7;border:1px solid #827455;cursor:pointer;padding:4px 8px}aside button{margin-top:5px}@media print{button{display:none}}nav{padding:7px 0;color:#e8be79}section[hidden]{display:none}
@media print{header{position:static}section{content-visibility:visible}input{display:none}@page{size:A3 landscape}}
</style><header><h1>${title}</h1><input type="search" placeholder="Rechercher une fonction…"> <button id="hiddenRows"></button> <span></span> · Richesse 55 % · Études de volumes, ouvertures indicatives<nav><div>Fonction</div>${meta.seeds.map(n => '<div>Graine ' + n + '</div>').join('')}</nav></header>`,
    ];
    for (let i = 0; i < meta.roles.length; i += 8) {
      const ids = meta.roles.slice(i, i + 8);
      const batch = await page.evaluate(
        async ({ ids, culture }) => {
          const out = [];
          for (const role of ids) out.push(await window.workshopSheets.row(culture, role));
          return out;
        },
        { ids, culture },
      );
      for (const [j, { image, lot, errors }] of batch.entries()) {
        const role = ids[j];
        if (errors.length) {
          issues.push({ role, errors });
          console.log('Error', culture, role, errors);
        }
        assert(image.length > 850);
        html.push(
          `<section><aside><small>${i + j + 1} / ${meta.roles.length}</small><b>${escape(meta.labels[role])}</b><small>${escape(role)}</small><small>${lot}</small><button>Retirer la ligne</button></aside><img width="1560" style="aspect-ratio:1560/192" loading="lazy" src="${image}" alt="${escape(role)}"></section>`,
        );
      }
      if (i % 80 === 0) console.log(culture, i, Math.round((Date.now() - start) / 100) / 10 + ' s');
      if (process.env.ATELIER_LIMIT && i + ids.length >= Number(process.env.ATELIER_LIMIT)) break;
    }
    html.push(
      `<script>const rows=Array.from(document.querySelectorAll('section'));const clean=s=>s.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();const search=document.querySelector('input');const key='mu-workshop-hidden/${culture}';let show=false;let hidden=new Set();try{hidden=new Set(JSON.parse(localStorage.getItem(key)||'[]'))}catch{}const toggle=document.querySelector('#hiddenRows');const id=row=>row.querySelector('img').alt;toggle.onclick=()=>{show=!show;filter()};for(const row of rows){const btn=row.querySelector('button');btn.onclick=()=>{if(show)hidden.delete(id(row));else hidden.add(id(row));try{localStorage.setItem(key,JSON.stringify([...hidden]))}catch{}filter(false)}}function filter(reset=true){toggle.textContent=show?'Toutes les fonctions':'Retirées ('+hidden.size+')';let n=0;for(const row of rows){row.querySelector('button').textContent=show?'Rétablir':'Retirer la ligne';row.hidden=hidden.has(id(row))!==show||!clean(row.textContent).includes(clean(search.value));if(!row.hidden)n++}document.querySelector('span').textContent=n+' fonctions · '+n*5+' vues';if(reset)scrollTo(0,0)}search.oninput=filter;filter()</script></html>`,
    );
    const file = dir + culture + '.html';
    await writeFile(file, html.join('\n'));
    const count = (await readFile(file, 'utf8')).split('<section>').length - 1;
    if (!process.env.ATELIER_LIMIT) assert.equal(count, meta.roles.length);
    await writeFile(dir + culture + '.json', JSON.stringify({ count, issues }));
    // Continue through all cultures for diagnostics, but never certify a
    // sheet containing a failed mesh as a complete run.
    if (issues.length) process.exitCode = 1;
    console.log('Saved', file, count, issues.length, Date.now() - start);
  }
} finally {
  await browser.close();
}
