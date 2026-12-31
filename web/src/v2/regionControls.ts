import type { V2Settings } from './contracts';
import { effectiveRegion, regionSpec } from './regionSettings';
import { mountParameterForm, readSettingPath, writeSettingPath, type ParameterField, type ParameterForm } from './parameterForm';
import { CULTURE_LABELS, SITE_ARCHETYPES } from '../gen/options';
import { explain } from './fieldHelp';
import { registerMessages, setText, bindTree, onLanguageChange, translate } from './i18n';
import { say } from './simple/messages';
import { mountRegionalExitsPanel } from './regionalExitsPanel';

const messages: Record<string, { en: string; fr: string }> = {};
const copy = (en: string, fr: string): string => {
  messages[en] = { en, fr };
  return en;
};
const enumFrench: Record<string, string> = {
  auto: 'Automatique',
  primitive: 'Primitif',
  rural: 'Rural',
  developed: 'Développé',
  imperial: 'Impérial',
  dirt: 'Terre',
  gravel: 'Gravier',
  paved: 'Pavé',
  flagstone: 'Dalles',
  medieval: 'Médiéval',
  roman: 'Romain',
  'east-asian': 'Est-asiatique',
  caravan: 'Caravanier',
  andean: 'Andin',
  mesoamerican: 'Mésoaméricain',
  tribal: 'Tribal',
  elven: 'Elfe',
  dwarven: 'Nain',
};
/** Site labels shared by the regional selects and native site-rule suggestions. */
export const siteArchetypeNames: Record<string, readonly [string, string]> = {
  bridge: ['Bridge', 'Pont'],
  confluence: ['Confluence', 'Confluence'],
  meander: ['Meander', 'Méandre'],
  harbor: ['Harbour', 'Port'],
  estuary: ['Estuary', 'Estuaire'],
  valley: ['Valley', 'Vallée'],
  hilltop: ['Hilltop', 'Sommet de colline'],
  plain: ['Plain', 'Plaine'],
  lakeshore: ['Lakeshore', 'Rive de lac'],
  island: ['Island', 'Île'],
  spur: ['Spur', 'Éperon'],
  pass: ['Mountain pass', 'Col de montagne'],
};
const choice = (values: readonly string[]) => values.map(value => ({ value, label: copy(...(siteArchetypeNames[value] ?? ([value, enumFrench[value] ?? value] as const))) }));
const n = (path: string, en: string, fr: string, min = 0, max = 10, step = 0.1, help?: string): ParameterField => ({ path, label: copy(en, fr), type: 'number', min, max, step, help });
export const regionControlFields: ParameterField[] = [
  {
    path: 'placement.mode',
    label: copy('Regional composition', 'Composition régionale'),
    type: 'select',
    options: [
      { value: 'auto', label: copy('Automatic composition', 'Composition automatique') },
      { value: 'counts', label: copy('Counts by settlement class', 'Effectifs par classe de lieu') },
      { value: 'list', label: copy('Explicit list and positions', 'Liste explicite et positions') },
    ],
  },
  {
    path: 'placement.distribution',
    label: copy('Population distribution', 'Distribution des populations'),
    type: 'select',
    options: [
      { value: 'classes', label: copy('Population classes', 'Classes de population') },
      { value: 'zipf', label: copy('Zipf rank-size law', 'Loi rang-taille de Zipf') },
    ],
  },
  { path: 'placement.main.name', label: copy('Main settlement name', 'Nom du lieu principal'), type: 'text' },
  { path: 'placement.main.siteType', label: copy('Main settlement site', 'Site du lieu principal'), type: 'select', options: choice(['auto', ...SITE_ARCHETYPES]) },
  { ...n('placement.main.position.x', 'Main position X (m)', 'Position principale X (m)', 0, 100000, 1), optional: true },
  { ...n('placement.main.position.y', 'Main position Y (m)', 'Position principale Y (m)', 0, 100000, 1), optional: true },
  n('placement.main.sitePrefs.mountainFace', 'Main mountain face preference', 'Préférence des parois du lieu principal', 0, 10, 0.05),
  n('placement.main.sitePrefs.woodland', 'Main woodland preference', 'Préférence des bois du lieu principal', 0, 10, 0.05),
  ...SITE_ARCHETYPES.map(key => ({ ...n('placement.main.sitePrefs.weights.' + key, `${key} · main site weight`, `${key} · poids du site principal`, 0, 10, 0.1), optional: true })),
  n('placement.density', 'Settlement density', 'Densité de peuplement', 0, 10, 0.05),
  n('placement.zipfExponent', 'Zipf exponent', 'Exposant de Zipf', 0.3, 3, 0.05),
  n('placement.minPopulation', 'Minimum population', 'Population minimale', 1, 100000, 1),
  n('placement.populationJitter', 'Population variation', 'Variation des populations', 0, 1, 0.05),
  n('placement.farmDensity', 'Dispersed farms density', 'Densité des fermes dispersées', 0, 10, 0.05),
  n(
    'placement.remotePlaces',
    'Remote places frequency (0 = none)',
    'Fréquence des lieux reculés (0 = aucun)',
    0,
    10,
    0.05,
    copy(
      'Rare single places where nobody expects a building: summit temples, cliff monasteries, hermitages on sea stacks, lost ruins. Some are reached by a stair cut in the rock, some by no path at all.',
      'Lieux uniques et rares, là où l’on n’attend aucun bâtiment : temples de sommet, monastères de falaise, ermitages sur un îlot rocheux, ruines perdues. Certains s’atteignent par un escalier taillé dans le roc, d’autres par aucun chemin.',
    ),
  ),
  ...['city', 'town', 'village', 'hamlet', 'farmstead'].map((key, index) =>
    n('placement.counts.' + key, copy(['Cities', 'Towns', 'Villages', 'Hamlets', 'Farmsteads'][index], ['Cités', 'Villes', 'Villages', 'Hameaux', 'Fermes'][index]), ['Cités', 'Villes', 'Villages', 'Hameaux', 'Fermes'][index], 0, 1000, 1),
  ),
  n('placement.spread', 'Spacing multiplier', 'Multiplicateur d’espacement', 0.1, 100, 0.1),
  n('placement.mainClear', 'Main settlement clearance', 'Dégagement du lieu principal', 0, 100, 0.1),
  n('placement.clustering', 'Satellite clustering', 'Regroupement en satellites', 0, 100, 0.05),
  n('placement.edgeMargin', 'Edge margin / map width', 'Marge au bord / largeur de carte', 0, 0.3, 0.01),
  ...(['flatness', 'buildable', 'freshWater', 'river', 'coast', 'flood', 'defense', 'variation'] as const).map((key, index) =>
    n(
      'placement.' + key + 'Weight',
      ['Flatness weight', 'Buildable land weight', 'Fresh water weight', 'River access weight', 'Coast access weight', 'Flood avoidance weight', 'Defensible ground weight', 'Site variation weight'][index],
      ['Poids des terrains plats', 'Poids des terrains constructibles', 'Poids de l’eau douce', 'Poids des rivières', 'Poids des côtes', 'Évitement des crues', 'Poids des sites défensifs', 'Variation du choix des sites'][index],
      0,
      100,
      0.1,
    ),
  ),
  n('placement.elevation', 'Elevation preference (low → high)', 'Préférence d’altitude (basse → haute)', -1, 1, 0.05),
  ...SITE_ARCHETYPES.map(key => ({ ...n('placement.siteWeights.' + key, `${key} · regional weight`, `${key} · poids régional`, 0, 100, 0.1), optional: true })),
  { path: 'roads.level', label: copy('Road development level', 'Développement des routes'), type: 'select', options: choice(['primitive', 'rural', 'developed', 'imperial']) },
  { path: 'roads.surface', label: copy('Road surface', 'Revêtement des routes'), type: 'select', options: choice(['auto', 'dirt', 'gravel', 'paved', 'flagstone']) },
  { path: 'roads.culture', label: copy('Road construction profile', 'Profil de construction routier'), type: 'select', options: choice(['auto', 'medieval', 'roman', 'east-asian', 'caravan', 'andean', 'mesoamerican', 'tribal', 'elven', 'dwarven']) },
  n('roads.density', 'Road network density', 'Densité du réseau routier', 0, 1, 0.05),
  n('roads.gradeWeight', 'Slope cost', 'Coût des pentes', 0, 10, 0.1),
  n('roads.maxGrade', 'Maximum grade (0 = profile default)', 'Pente maximale (0 = profil)', 0, 1, 0.01),
  n('roads.crossingCost', 'Water crossing cost', 'Coût des franchissements', 0.05, 10, 0.1),
  n('roads.wobble', 'Road meandering', 'Sinuosité des routes', 0, 5, 0.1),
  n('roads.sharing', 'Shared road corridors', 'Partage des axes routiers', 0, 1, 0.05),
  { path: 'roads.activityAccess', label: copy('Tracks to activity sites (mills, quarries…)', 'Chemins vers les sites d’activité (moulins, carrières…)'), type: 'boolean' },
  n('resolution', 'Placement raster resolution', 'Résolution du raster d’implantation', 64, 1024, 1),
  n(
    'autoBuildPopulation',
    'Build small places automatically up to (inhabitants)',
    'Construire automatiquement les petits lieux jusqu’à (habitants)',
    0,
    5000,
    50,
    copy(
      'After the main town is shown, smaller places are built in bounded groups, larger neighbours first. A group never starts an unselected larger town. 0 = never.',
      'Une fois la ville principale affichée, les petits lieux sont construits par lots limités, les plus grands voisins d’abord. Un lot ne déclenche jamais une grande ville non sélectionnée. 0 = jamais.',
    ),
  ),
  n('cropSurplus', 'Farmland surplus (0 = subsistence, 2 = export)', 'Surplus agricole (0 = subsistance, 2 = export)', 0, 2, 0.05, copy('Base target per inhabitant = 0.7 ha × (1 + surplus).', 'Surface cible de base par habitant = 0,7 ha × (1 + surplus).')),
  {
    ...n(
      'farmingIntensity',
      'Farming intensity',
      'Intensité agricole',
      0,
      100,
      5,
      copy(
        'At 0, scattered fields aim for half the usual area. At 50, the target stays unchanged. At 100, connected fields aim for twice the usual area, where land and access allow. Clear for Auto.',
        'À 0, les champs dispersés visent la moitié de la surface habituelle. À 50, la cible reste inchangée. À 100, les champs se rejoignent et visent le double si le terrain et les accès le permettent. Effacez la valeur pour revenir en mode Auto.',
      ),
    ),
    optional: true,
    placeholder: copy('Auto', 'Auto'),
  },
  n(
    'farmlandShare',
    'Cultivated land',
    'Part des terres cultivées',
    0.05,
    1,
    0.01,
    copy('Share of the farmland a full map would hold. Lower it for maps that crop a larger countryside.', 'Part des terres cultivées qu’une carte complète porterait. Baissez-la pour les cartes qui recadrent une campagne plus vaste.'),
  ),
];
explain(regionControlFields);
copy('Placement and regional routes · Rust', 'Implantations et routes régionales · Rust');
copy('Farmland', 'Terres cultivées');
copy('Placement and demographics', 'Implantations et démographie');
copy('Site scoring and spacing', 'Critères des sites et espacement');
copy('Regional road generation', 'Génération des routes régionales');
copy('Manual settlement list', 'Liste manuelle des lieux');
copy('Add a place', 'Ajouter un lieu');
copy('Remove place', 'Retirer ce lieu');
copy('Use current sites as list', 'Reprendre les lieux actuels comme liste');
copy('Roads enabled', 'Activer les routes');
copy('Rust regional controls require the Rust terrain engine.', 'Les réglages régionaux Rust demandent le moteur de terrain Rust.');
copy('Counts include every inhabited place. Manual positions are in metres.', 'Les effectifs incluent tous les lieux habités. Les positions manuelles sont en mètres.');
copy('Choose a position on the map', 'Choisir une position sur la carte');
copy('Reroute without moving sites', 'Recalculer les routes sans déplacer les lieux');
registerMessages(messages);

export function mountRegionControls(
  root: HTMLElement,
  options: { getSettings: () => V2Settings; onChange: () => void; getWorld?: () => import('../gen/types').World | undefined; disabled?: () => boolean; roads?: { make(): void; made(): boolean; ready(): boolean }; onPickPosition?: (key: string) => void },
): ParameterForm {
  const get = options.getSettings;
  const forms: ParameterForm[] = [];
  const details = document.createElement('details');
  details.className = 'section region-controls';
  const summary = document.createElement('summary');
  setText(summary, 'Placement and regional routes · Rust');
  details.append(summary);
  const warning = document.createElement('p');
  warning.className = 'hint';
  setText(warning, 'Rust regional controls require the Rust terrain engine.');
  details.append(warning);
  const fieldset = document.createElement('fieldset');
  fieldset.className = 'parameter-fieldset';
  details.append(fieldset);
  root.append(details);
  const exitsPanel = mountRegionalExitsPanel(fieldset, {
    getSettings: get,
    getWorld: options.getWorld,
    onChange: () => {
      options.onChange();
      sync();
    },
    disabled: () => !!options.disabled?.() || get().runtime?.backend === 'typescript',
  });
  const note = document.createElement('p');
  note.className = 'hint';
  setText(note, 'Counts include every inhabited place. Manual positions are in metres.');
  fieldset.append(note);
  const set = (path: string, value: unknown) => {
    const settings = get();
    settings.region ??= {};
    if (path.startsWith('roads.') && settings.region.roads === null) settings.region.roads = {};
    writeSettingPath(settings.region, path, value);
    options.onChange();
    sync();
  };
  for (const [title, fields] of [
    ['Placement and demographics', regionControlFields.filter(f => f.path === 'autoBuildPopulation' || (f.path.startsWith('placement.') && !/Weight|spread|mainClear|clustering|edgeMargin|elevation/.test(f.path)))],
    ['Site scoring and spacing', regionControlFields.filter(f => f.path.startsWith('placement.') && /Weight|spread|mainClear|clustering|edgeMargin|elevation/.test(f.path))],
    ['Regional road generation', regionControlFields.filter(f => f.path.startsWith('roads.') || f.path === 'resolution')],
    ['Farmland', regionControlFields.filter(f => ['cropSurplus', 'farmlandShare', 'farmingIntensity'].includes(f.path))],
  ] as const) {
    const group = document.createElement('details');
    group.className = 'parameter-group';
    const heading = document.createElement('summary');
    setText(heading, title);
    group.append(heading);
    const host = document.createElement('div');
    group.append(host);
    fieldset.append(group);
    forms.push(mountParameterForm(host, fields, { getValue: path => readSettingPath(effectiveRegion(get()), path), setValue: set }));
  }
  const roads = document.createElement('label');
  roads.className = 'checkline';
  const enabled = document.createElement('input');
  enabled.type = 'checkbox';
  enabled.id = 'region-roads-enabled';
  roads.append(enabled);
  const roadsText = document.createElement('span');
  setText(roadsText, 'Roads enabled');
  roads.append(roadsText);
  fieldset.append(roads);
  enabled.onchange = () => {
    get().region ??= {};
    get().region!.roads = enabled.checked ? {} : null;
    options.onChange();
    sync();
  };
  const list = document.createElement('section');
  list.className = 'parameter-group';
  const listTitle = document.createElement('h4');
  listTitle.className = 'parameter-group-title';
  setText(listTitle, 'Manual settlement list');
  list.append(listTitle);
  const listHost = document.createElement('div');
  list.append(listHost);
  fieldset.append(list);
  const add = document.createElement('button');
  add.type = 'button';
  setText(add, 'Add a place');
  add.id = 'region-add-place';
  list.append(add);
  const use = document.createElement('button');
  use.type = 'button';
  setText(use, 'Use current sites as list');
  use.id = 'region-use-current';
  list.append(use);
  const specFields: ParameterField[] = [
    { path: 'key', label: copy('Stable place identifier', 'Identifiant stable du lieu'), type: 'text' },
    { path: 'name', label: copy('Place name', 'Nom du lieu'), type: 'text' },
    n('population', 'Population', 'Population', 1, 5000000, 1),
    { path: 'culture', label: copy('Culture', 'Culture'), type: 'select', options: CULTURE_LABELS.map(([value, label]) => ({ value, label })) },
    { path: 'kind', label: copy('Role label', 'Libellé du rôle'), type: 'text' },
    { path: 'siteType', label: copy('Site archetype', 'Type de site'), type: 'select', options: choice(['auto', ...SITE_ARCHETYPES]) },
    { ...n('position.x', 'Position X (m)', 'Position X (m)', 0, 100000, 1), optional: true },
    { ...n('position.y', 'Position Y (m)', 'Position Y (m)', 0, 100000, 1), optional: true },
    n('sitePrefs.mountainFace', 'Mountain face preference', 'Préférence des parois de montagne', 0, 10, 0.05),
    n('sitePrefs.woodland', 'Woodland preference', 'Préférence des bois', 0, 10, 0.05),
    ...SITE_ARCHETYPES.map(key => ({ ...n('sitePrefs.weights.' + key, `${key} · local weight`, `${key} · poids local`, 0, 10, 0.1), optional: true })),
  ];
  registerMessages(messages);
  let listForms: ParameterForm[] = [],
    listSignature = '';
  function renderList(): void {
    const specs = get().region?.placement?.list ?? [],
      sig = JSON.stringify(specs.map(s => s.key));
    if (sig === listSignature) {
      listForms.forEach(f => f.sync());
      return;
    }
    listSignature = sig;
    listForms.forEach(f => f.dispose());
    listForms = [];
    listHost.replaceChildren();
    specs.forEach((spec, index) => {
      const row = document.createElement('section');
      row.className = 'parameter-group';
      const title = document.createElement('h5');
      title.className = 'parameter-group-title';
      title.textContent = spec.name || spec.key;
      title.dataset.l10nKeep = '';
      row.append(title);
      const host = document.createElement('div');
      row.append(host);
      listHost.append(row);
      listForms.push(
        mountParameterForm(host, specFields, {
          getValue: path => readSettingPath(get().region?.placement?.list?.[index], path),
          setValue: (path, value) => {
            const target = get().region!.placement!.list![index];
            writeSettingPath(target, path, value);
            if (path.startsWith('position.') && (!Number.isFinite(target.position?.x) || !Number.isFinite(target.position?.y))) return;
            options.onChange();
          },
        }),
      );
      const remove = document.createElement('button');
      setText(remove, 'Remove place');
      remove.onclick = () => {
        get().region!.placement!.list!.splice(index, 1);
        listSignature = '';
        renderList();
        options.onChange();
      };
      row.append(remove);
      if (options.onPickPosition) {
        const pick = document.createElement('button');
        setText(pick, 'Choose a position on the map');
        pick.onclick = () => options.onPickPosition!(spec.key);
        row.append(pick);
      }
    });
    bindTree(listHost);
  }
  add.onclick = () => {
    const settings = get();
    settings.region ??= {};
    settings.region.placement ??= {};
    const p = settings.region.placement;
    p.mode = 'list';
    p.list ??= [];
    if (!p.list.length) p.list.push(effectiveRegion(settings).placement.main);
    let key = 'place-' + (p.list.length + 1);
    while (p.list.some(s => s.key === key)) key += 'x';
    p.list.push(regionSpec(key, 100));
    renderList();
    options.onChange();
    sync();
  };
  use.onclick = () => {
    const towns = options.getWorld?.()?.settlements;
    if (!towns?.length) return;
    const settings = get();
    settings.region ??= {};
    settings.region.placement = { ...settings.region.placement, mode: 'list', list: towns.map(s => ({ ...regionSpec(s.key, s.population), name: s.name ?? '', culture: s.culture, siteType: s.archetype, position: { ...s.center } })) };
    listSignature = '';
    renderList();
    options.onChange();
    sync();
  };
  // The roads alone: made from edge to edge before the places, or again between them without moving any.
  const roadsOnly = document.createElement('button');
  roadsOnly.id = 'roads-only';
  roadsOnly.hidden = !options.roads;
  roadsOnly.onclick = () => options.roads?.make();
  fieldset.append(roadsOnly);
  function sync(): void {
    exitsPanel.sync();
    forms.forEach(f => f.sync());
    warning.hidden = get().runtime?.backend !== 'typescript';
    fieldset.disabled = !!options.disabled?.() || get().runtime?.backend === 'typescript';
    enabled.checked = get().region?.roads !== null;
    if (options.roads) {
      roadsOnly.textContent = options.roads.made() ? translate('Reroute without moving sites') : say('Make the roads');
      roadsOnly.disabled = !options.roads.ready();
    }
    use.disabled = !options.getWorld?.()?.settlements?.length;
    renderList();
  }
  sync();
  const stop = onLanguageChange(sync);
  return {
    sync,
    dispose: () => {
      stop();
      exitsPanel.dispose();
      forms.forEach(f => f.dispose());
      listForms.forEach(f => f.dispose());
      root.replaceChildren();
    },
  };
}
