import type { RenderTarget } from '../appearanceRecipe';
import type { MaterialModule, PassDraft } from './spec';

/**
 * What a layer reads and what it draws (R-5 layer model, docs/RENDER_PIPELINES_PLAN.md). A layer draws one input product with one
 * output mechanism under recipe parameters, so the kinds follow from the resolved pass inputs and material modules alone.
 */
export const LAYER_INPUT_KINDS = ['raster', 'vector', 'multi-source', 'noise'] as const;
export const LAYER_OUTPUT_KINDS = ['raster', 'vector', 'brush', '3d'] as const;
export type LayerInputKind = (typeof LAYER_INPUT_KINDS)[number];
export type LayerOutputKind = (typeof LAYER_OUTPUT_KINDS)[number];
export type LayerKinds = Readonly<{ input: readonly LayerInputKind[]; output: readonly LayerOutputKind[] }>;

/** Material modules that join several owners (forest field with occupation) or read seeded lattices. */
const JOINED: readonly MaterialModule[] = ['occupation', 'forest', 'symbols'];
const SEEDED: readonly MaterialModule[] = ['paper', 'land', 'forest', 'symbols', 'brushes', 'painted-map'];

const kinds = (input: (LayerInputKind | false)[], output: (LayerOutputKind | false)[]): LayerKinds =>
  Object.freeze({ input: Object.freeze(LAYER_INPUT_KINDS.filter(k => input.includes(k))), output: Object.freeze(LAYER_OUTPUT_KINDS.filter(k => output.includes(k))) });

export function passKinds(pass: PassDraft, modules: readonly MaterialModule[], target: RenderTarget): LayerKinds {
  switch (pass.id) {
    case 'ground':
      return kinds(['raster', modules.some(m => JOINED.includes(m)) && 'multi-source', modules.some(m => SEEDED.includes(m)) && 'noise'], ['raster', target === 'view3d' && '3d']);
    case 'water':
      return kinds(['multi-source'], ['vector', 'raster']);
    case 'landuse':
      // Vector woods stamp the forest field's roots through the shared placement gate (R5-4).
      return pass.inputs.woods ? kinds(['vector', 'raster', 'multi-source', 'noise'], ['vector', 'brush']) : kinds(['vector'], ['vector']);
    case 'overlay':
      return kinds(['vector', pass.inputs.contours.visible && 'raster'], ['vector']);
    case 'stamps':
      return kinds(['raster', 'multi-source', 'noise', !!pass.inputs.options.followLanduse && 'vector'], ['brush']);
    case 'city':
      return kinds(['vector'], ['vector', pass.inputs.farSilhouette && 'raster']);
    case 'buildings':
      return kinds(['vector'], ['3d']);
    case 'trees':
      return kinds(['raster', 'multi-source', 'noise'], ['3d']);
    case 'banks':
      return kinds(['multi-source', 'noise'], ['3d']);
    case 'cave':
      return kinds(['raster', 'noise'], ['3d']);
    case 'text':
    case 'furniture':
      return kinds(['vector'], ['vector']);
  }
}

type Lang = 'en' | 'fr';
const WORDS: Readonly<Record<LayerInputKind | LayerOutputKind, readonly [string, string]>> = {
  raster: ['raster', 'raster'],
  vector: ['vector', 'vecteur'],
  'multi-source': ['multi-source', 'multi-source'],
  noise: ['noise', 'bruit'],
  brush: ['brush', 'brosse'],
  '3d': ['3D', '3D'],
};
const PASS_NAMES: Readonly<Record<PassDraft['id'], readonly [string, string]>> = {
  ground: ['Ground', 'Sol'],
  water: ['Water', 'Eau'],
  landuse: ['Land use', 'Occupation du sol'],
  overlay: ['Roads and contours', 'Routes et courbes'],
  stamps: ['Brush stamps', 'Tampons de brosse'],
  city: ['Town plan', 'Plan de ville'],
  buildings: ['Buildings', 'Bâtiments'],
  trees: ['Standing trees', 'Arbres debout'],
  banks: ['Bank plants', 'Plantes de berge'],
  cave: ['Cave', 'Grotte'],
  text: ['Text', 'Texte'],
  furniture: ['Map furniture', 'Habillage'],
};
const COPY = {
  title: ['Style layers: input and output kinds', 'Couches des styles : types d’entrée et de sortie'],
  generated: [
    'Generated from the resolved style recipes (`web/src/render/style/layerKinds.ts`, tilted view, default settings). Do not edit: run `UPDATE_STYLE_LAYERS=1 npx vitest run tests/render.styleLayerKinds.test.ts` from `web/`. The test fails when this table drifts from the recipes.',
    'Généré à partir des recettes de style résolues (`web/src/render/style/layerKinds.ts`, vue inclinée, réglages par défaut). Ne pas modifier : lancer `UPDATE_STYLE_LAYERS=1 npx vitest run tests/render.styleLayerKinds.test.ts` depuis `web/`. Le test échoue quand ce tableau s’écarte des recettes.',
  ],
  legend: [
    '*Raster*: DEM, forest field, holding grid, material planes. *Vector*: land-use rings, roads, water, town plan. *Multi-source*: products that join owners (occupation, water regime, vegetation snapshot). *Noise*: seeded lattice hashes. Outputs: *raster* tiles or drape, *vector* fills, strokes and text, *brush* stamps and marks, *3D* relief, volumes and instanced trees. Each layer is listed as it draws once switched on (3D trees, bank plants and the cave follow settings and the map).',
    '*Raster* : MNT, champ forestier, grille des tenures, plans de matériau. *Vecteur* : anneaux d’occupation du sol, routes, eau, plan de ville. *Multi-source* : produits qui joignent plusieurs propriétaires (occupation, régime des eaux, instantané de végétation). *Bruit* : hachages de treillis à graine. Sorties : tuiles ou drapé *raster*, remplissages, traits et texte *vecteur*, tampons et marques de *brosse*, relief, volumes et arbres instanciés *3D*. Chaque couche figure telle qu’elle dessine une fois allumée (arbres 3D, plantes de berge et grotte suivent les réglages et la carte).',
  ],
  head: ['| Layer | Input → output | Styles |', '| Couche | Entrée → sortie | Styles |'],
} as const;

export interface LayerKindRow {
  style: readonly [string, string];
  passes: readonly (Readonly<{ id: PassDraft['id'] }> & LayerKinds)[];
}

/** Markdown table grouping, per layer in paint order, the styles that share each input → output signature. */
export function layerKindsTable(rows: readonly LayerKindRow[], lang: Lang): string {
  const at = lang === 'en' ? 0 : 1;
  const words = (list: readonly (LayerInputKind | LayerOutputKind)[]) => list.map(k => WORDS[k][at]).join(' + ') || '—';
  const groups = new Map<string, { id: PassDraft['id']; signature: string; styles: string[] }>();
  for (const row of rows)
    for (const pass of row.passes) {
      const signature = `${words(pass.input)} → ${words(pass.output)}`;
      const key = `${pass.id}|${signature}`;
      const group = groups.get(key) ?? groups.set(key, { id: pass.id, signature, styles: [] }).get(key)!;
      group.styles.push(row.style[at]);
    }
  const order = Object.keys(PASS_NAMES);
  const lines = [...groups.values()].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id)).map(g => `| ${PASS_NAMES[g.id][at]} | ${g.signature} | ${g.styles.join(', ')} |`);
  return [`# ${COPY.title[at]}`, '', COPY.generated[at], '', COPY.legend[at], '', COPY.head[at], '|---|---|---|', ...lines, ''].join('\n');
}
