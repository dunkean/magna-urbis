// Local workshop builds only. Use MU's own FMG import route and the
// existing Kullervola fixture so the pilot needs no external files or server.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const city = JSON.parse(readFileSync(new URL('./fixtures/kullervola.json', import.meta.url), 'utf8'));
city.population = 4550;
city.magnaUrbis = { culture: 'european-organic', size: 'normal' };
const hash = new URLSearchParams({ city: JSON.stringify(city), previewMode: 'detailed', previewStyle: 'satellite', previewQuality: 'full' });
writeFileSync(
  join(process.argv[2], 'ville.html'),
  `<!doctype html><html lang="fr"><meta charset="utf-8">
<title>Magna Urbis · Kullervola</title>
<body style="background:#201f19;color:#ebd5a5;font:18px Georgia;padding:5vw">Ouverture de Kullervola…
<script>
const role = new URLSearchParams(location.search).get('visite') || 'civic.townhall';
const url = new URL('./v2.html',location.href);
url.search = new URLSearchParams({lang:'fr',quality:'full',villeUltra:'1',visite:role,tirage:new URLSearchParams(location.search).get('tirage') || '0'});
url.hash = ${JSON.stringify(hash.toString())};
location.replace(url);
</script></body></html>`,
);
