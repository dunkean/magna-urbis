/**
 * Bake the pictures and the near-tree table of the forest's species (forest_species.mjs, forest_leaves.mjs). No dependency, no asset:
 * every tree is grown here. From web/, all of them or some:
 *   node scripts/bake_forest_species.mjs [oak beech … | plans]
 * Then the sheet of the flat map's crowns, from every strip there is (town-plans.webp, forestPlans.ts); `plans` draws that one alone.
 * One strip of 14 cells per species: the pictures of looks.json, the crown from straight above (11), the same without its leaves (12) and
 * one spray of leaves (13). The pictures draw the very boughs and sprays the nearest trees draw. One local page on the processor.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { launchV2Chrome } from './v2_browser_driver.mjs';
import { growSpecies, packSpecies, SPECIES } from './forest_species.mjs';
import { crownLobes } from './forest_shapes.mjs';

const out = 'src/render/world/forest/species',
  looks = JSON.parse(readFileSync('src/render/world/forest/looks.json', 'utf8')),
  asked = process.argv.slice(2),
  names = asked[0] === 'plans' ? [] : asked.length ? asked : Object.keys(SPECIES),
  table = existsSync(`${out}/species.json`) ? JSON.parse(readFileSync(`${out}/species.json`, 'utf8')) : {};
/** Cells of the plan sheet: the species by number (vegetation/species.ts PLAN_CELLS), then the second fir and the crowns without their leaves. */
const PLANS = {
  columns: 8,
  species: [
    'fir',
    'oak',
    'beech',
    'ash',
    'alder',
    'birch',
    'willow',
    'holmOak',
    'aleppoPine',
    'stonePine',
    'cypress',
    'olive',
    'umbrellaAcacia',
    'forkedAcacia',
    'tallPalm',
    'shortPalm',
    'scotsPine',
    'lime',
    'poplar',
    'baobab',
    'cedar',
    'weepingWillow',
    'saguaro',
    'candelabra',
    'pricklyPear',
  ],
  bare: ['fir', 'oak', 'beech', 'ash', 'alder', 'birch', 'willow', 'lime', 'poplar', 'baobab', 'weepingWillow'],
};
mkdirSync(out, { recursive: true });
/** The table of boughs and sprays: a row of packSpecies per species, by number (forestSprays.ts). The fir's stays empty. */
const ROW = 12 * 312,
  sprays = Buffer.alloc(ROW * PLANS.species.length);
// A new species takes the next number: the rows of the others keep their places.
if (existsSync(`${out}/sprays.bin`)) readFileSync(`${out}/sprays.bin`).copy(sprays);
/** How far the wood inside a crown is lost in its foliage: all of it in a cypress, little in a birch. Our choice. */
const HIDE = { cypress: 1, holmOak: 0.85, alder: 0.75, birch: 0.4, olive: 0.5 };
const grown = names.map(name => {
  const kind = SPECIES[name],
    tree = growSpecies(kind, kind.seed),
    thick = kind.thick ?? 0.047,
    { bytes, tall, long, crown, wide } = packSpecies(tree, crownLobes, thick);
  return {
    name,
    leaf: kind.leaf,
    bark: kind.bark,
    // The stem above, where its bark differs; half width of the thickest bough over the crown's; width of the stem at its head over its foot.
    top: kind.top ?? kind.bark,
    thick,
    taper: kind.trunk.taper ?? 0.45,
    girth: kind.trunk.girth / 2 / tree.height,
    bytes: [...bytes],
    tall,
    long,
    crown,
    wide: kind.spray.wide / kind.spray.long,
    hide: kind.hide ?? HIDE[name] ?? 0.6,
    conifer: kind.leaf === 'needles' || kind.leaf === 'scales',
    ratio: tree.height / wide,
  };
});
const context = await launchV2Chrome({ freshProfile: true, gpu: false, viewport: { width: 800, height: 600 } });
try {
  const page = context.pages()[0];
  page.setDefaultTimeout(600000);
  page.on('console', m => console.log(m.text().slice(0, 300)));
  await page.route('http://forest.local/**', route => {
    const name = new URL(route.request().url()).pathname.slice(1);
    if (/^[a-zA-Z]+\.webp$/.test(name)) return route.fulfill({ contentType: 'image/webp', body: readFileSync(out + '/' + name) });
    if (!name) return route.fulfill({ contentType: 'text/html', body: '<!doctype html>' });
    return /^forest_(leaves|shapes|picture|fir)\.mjs$/.test(name) ? route.fulfill({ contentType: 'text/javascript', body: readFileSync('scripts/' + name) }) : route.abort();
  });
  await page.goto('http://forest.local/');
  for (const tree of grown) {
    const images = await page.evaluate(async ([tree, looks]) => (await import('/forest_picture.mjs')).pictures(tree, looks), [tree, looks]);
    for (const [i, size] of ['', '-compact', '-small'].entries()) writeFileSync(`${out}/${tree.name}${size}.webp`, Buffer.from(images[i].split(',')[1], 'base64'));
    const { name, bytes, leaf, ...shape } = tree;
    table[name] = Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, typeof v === 'number' ? +v.toFixed(4) : Array.isArray(v) ? v.map(x => +x.toFixed(4)) : v]));
    if (bytes.length !== ROW || !PLANS.species.includes(name)) throw new Error(`No row for the sprays of ${name}`);
    sprays.set(bytes, ROW * PLANS.species.indexOf(name));
    console.log(name, images.map(i => Math.round((i.length * 3) / 4 / 1024) + ' KB').join(' '), 'tall', tree.tall.toFixed(2));
  }
  writeFileSync(out + '/species.json', JSON.stringify(table, null, 1) + '\n');
  writeFileSync(out + '/sprays.bin', sprays);
  const plans = await page.evaluate(async sheet => (await import('/forest_picture.mjs')).plans(sheet), PLANS);
  writeFileSync('src/render/world/forest/town-plans.webp', Buffer.from(plans.split(',')[1], 'base64'));
} finally {
  await context.close();
}
