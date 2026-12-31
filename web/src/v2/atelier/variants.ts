import { millProfiles, millRole } from './millSites';
import { plotOptions } from './sitePlots';
import { towers } from './highRise';
/** The planner knows many more names (farm buildings, isolated sites, etc.)
 * than the free-plot endpoint. Select a town form without losing the original
 * programme sent to the interior worker. */
import groups from '../../../../rust/crates/interiors/src/families.json';
import modern from '../../../../rust/crates/core/src/urban/forms/styles_modern.json';
import services from '../../../../rust/crates/core/src/urban/services.json';
import { familyOf, isSite } from '../interiors/families';
import { CASTLE, CASTLE_MIN } from '../standaloneCastle';
import { buildingTypeOf, cultureRoles } from '../urbanEditOptions';
import { urbanRoleChoices } from '../urbanRoleNames';

type Variant = { id: string; fr: string; en: string };
// Explicit choices preserve the selected role. Keep local specialisations such
// as chapels, yurts and fortified keeps out of the random large-lot draw.
const compounds = {
  'campus.dormitories': { names: ['Campus avec dortoirs', 'Campus with dormitories'], roles: ['school', 'civic.academy', 'civic.school', 'civic.university'], lot: [46, 54] },
  'church.rectory': { names: ['Église et presbytère', 'Church and rectory'], roles: ['church', 'worship.parish', 'worship.church', 'worship.cathedral'], lot: [42, 56] },
  'palace.courts': { names: ['Palais à cours et pavillons', 'Palace with courts and pavilions'], roles: ['palace', 'elite.palace', 'civic.palace', 'lore.palace'], lot: [52, 62] },
  'fort.bailey': { names: ['Fort à basse-cour', 'Fort with bailey'], roles: ['fort', 'defence.fort', 'defence.fortress', 'defence.castle'], lot: [52, 64] },
  'tomb.galleries': { names: ['Mausolée à galeries', 'Mausoleum with galleries'], roles: ['tomb', 'mausoleum', 'funerary.mausoleum'], lot: [38, 42] },
} satisfies Record<string, { names: [string, string]; roles: string[]; lot: [number, number] }>;
export type ComplexVariant = keyof typeof compounds;
export function complexVariant(role: string): ComplexVariant | undefined {
  return (Object.keys(compounds) as ComplexVariant[]).find(id => compounds[id].roles.includes(role));
}
const custom: Record<string, [string, string]> = {
  ...towers,
  ...millProfiles,
  ...Object.fromEntries(Object.entries(compounds).map(([id, value]) => [id, value.names])),
  auto: ['Automatique', 'Automatic'],
  [CASTLE]: ['Château européen', 'European castle'],
  'worship.church': ['Église à nef unique', 'Single-nave church'],
  'site.rect': ['Enclos rectangulaire', 'Rectangular site'],
  'site.round': ['Enclos ovale', 'Oval site'],
  'tower.round': ['Tour ronde', 'Round tower'],
  'tower.square': ['Tour carrée', 'Square tower'],
  'lot.long': ['Parcelle profonde', 'Deep lot'],
  'lot.wide': ['Large façade', 'Wide frontage'],
};
const names = new Map(urbanRoleChoices().map(({ value, label }) => [value, label]));
const labels: Record<string, string> = services.labels;
function option(id: string): Variant {
  const [fr, en] = custom[id] ?? [labels[id], names.get(id)!];
  return { id, fr, en };
}

// Rust free_plot.rs accepts only services.labels and excludes open spaces.
// The planner's groups are also the authority for related workshop variants.
const familyForms = { ...groups.buildings, ...groups.sites } as Record<string, string[]>;
const defaults: Record<string, string> = {
  house: 'dwelling.house',
  farm: 'dwelling.farm',
  shop: 'dwelling.shop',
  works: 'craft.workshop',
  store: 'storage.barn',
  fort: 'defence.fort',
  watch: 'defence.tower',
  public: 'civic.hall',
  school: 'civic.school',
  office: 'commerce.office-block',
  craft: 'craft.workshop',
  kitchen: 'craft.bakery',
  wash: 'craft.fullonica',
  temple: 'worship.temple',
  market: 'commerce.market.hall',
  palace: 'elite.palace',
  baths: 'civic.bathhouse',
  tomb: 'funerary.mausoleum',
};
const bindings: Record<string, string> = {
  // Geometry bindings are deliberately independent of the menu vocabulary.
  // Keep the requested programme even when using a named urban form.
  arch: 'civic.arch',
  arena: 'civic.arena',
  arsenal: 'defence.arsenal',
  bakery: 'craft.bakery',
  barn: 'storage.barn',
  brewery: 'craft.brewery',
  bath: 'civic.bathhouse',
  baths: 'civic.bathhouse',
  public_bathhouse: 'civic.bathhouse',
  caravanserai: 'commerce.caravanserai',
  council_house: 'civic.council-house',
  fort: 'defence.fort',
  granary: 'storage.granary',
  hall: 'civic.hall',
  hammam: 'civic.hammam',
  hospital: 'civic.hospital',
  inn: 'commerce.inn',
  kiln: 'craft.kiln',
  library: 'civic.library',
  manor: 'elite.manor',
  market_hall: 'commerce.market.hall',
  mausoleum: 'funerary.mausoleum',
  monument: 'civic.monument',
  palace: 'elite.palace',
  prison: 'civic.prison',
  ropewalk: 'craft.ropewalk',
  school: 'civic.school',
  shipyard: 'craft.shipyard',
  smithy: 'craft.smithy',
  stable: 'commerce.stable',
  stepwell: 'civic.stepwell',
  stupa: 'worship.stupa',
  tannery: 'craft.tannery',
  tavern: 'commerce.tavern',
  temple: 'worship.temple',
  theatre: 'civic.theatre',
  thermae: 'civic.thermae',
  ushnu: 'worship.ushnu',
  vault: 'civic.vault',
  warehouse: 'commerce.warehouse',
};
const aliases: Record<string, string> = {
  cottage: 'dwelling.house',
  'worship.church': 'worship.parish',
  'defence.castle.european': CASTLE,
  garrison_keep: 'defence.keep',
  chapel_nave: 'worship.chapel',
  pilgrim_chapel: 'worship.chapel',
  cemetery_chapel: 'worship.chapel',
  'rural.chapel.cemetery': 'worship.chapel',
  'rural.chapel.pilgrim': 'worship.chapel',
  pagoda: 'worship.pagoda',
  'rural.sawmill': 'craft.sawmill',
  mechanical_sawmill: 'craft.sawmill',
  mine_smithy: 'craft.smithy',
  farrier_shop: 'craft.smithy',
  potter_workshop: 'craft.potter',
  weaving_house: 'craft.weaver',
  boat_house: 'craft.boatshed',
  canoe_house: 'craft.boatshed',
  customs_house: 'civic.customs',
  arcane_alchemy_tower: 'civic.wizard-tower',
  silo: 'storage.elevator',
  longhouse: 'civic.longhall',
  road_hospice: 'civic.hospice',
  healer_house: 'civic.healer',
  monastic_infirmary: 'civic.infirmary',
  court_house: 'civic.courthouse',
};
function buildable(role: string, culture: string) {
  return names.has(role) && !['common', 'market', 'open_space'].includes(buildingTypeOf(culture, role).function);
}

const ownShapes = new Set(['minaret', 'pigeon-tower', 'dovecote', 'rural.dovecote', 'rural.windmill', 'wind_gristmill', 'public_latrine', 'monastic_dormitory']);

export function townForm(role: string, culture: string): string | undefined {
  const family = familyOf(role);
  if (ownShapes.has(role)) return undefined;
  if ((role === 'worship.chapel' || aliases[role] === 'worship.chapel') && !Object.hasOwn(modern.cultures, culture)) return 'worship.parish';
  if (aliases[role]) return aliases[role];
  if ((role.includes('.') || role === 'dwelling' || role === 'housing') && buildable(role, culture)) return role;
  if (isSite(family)) return undefined;
  const equivalent = familyForms[family]?.find(id => id.endsWith('.' + role) && buildable(id, culture));
  return equivalent ?? defaults[family] ?? familyForms[family]?.find(id => buildable(id, culture));
}

export function cityRole(role: string, culture: string) {
  // A shared interior family alone is never evidence of a matching city model.
  const direct = (id: string) => Object.hasOwn(labels, id) && buildable(id, culture);
  if (direct(role)) return role;
  const adaptation = bindings[role] ?? aliases[role];
  return adaptation && direct(adaptation) ? adaptation : undefined;
}

export function variantsFor(role: string, culture: string): Variant[] {
  const family = familyOf(role);
  const local = new Set(cultureRoles(culture));
  const related = (familyForms[family] ?? []).filter(id => id.includes('.') && (custom[id] || buildable(id, culture)));
  // A role can intentionally switch programmes when an explicit relative
  // is chosen. Keep the current form first, then the local culture's forms.
  if (family === 'house') related.push('dwelling.farm', 'dwelling.mansion');
  if (role === 'worship') related.push('worship.parish', 'worship.cathedral', 'worship.monastery', 'worship.masjid');
  const rank = (id: string) => (id === role ? 0 : local.has(id) ? 1 : 2);
  related.sort((a, b) => rank(a) - rank(b));
  if (isSite(family)) related.push('site.rect', 'site.round');
  else if (family === 'watch' || (family !== 'gate' && townForm(role, culture) === 'defence.tower')) related.push('tower.round', 'tower.square');
  else if (related.length < 2) related.push('lot.long', 'lot.wide');
  const extra = complexVariant(role);
  if (extra) related.unshift(extra);
  if (millRole(role)) related.unshift(...Object.keys(millProfiles));
  const list = [...new Set(['auto', ...(role === 'commerce.skyscraper' ? Object.keys(towers) : related)])].map(option);
  for (const [id, [fr, en]] of Object.entries(plotOptions(role))) list.push({ id, fr, en });
  const form = cityRole(role, culture);
  if (!isSite(family) && form && role !== CASTLE)
    list.splice(1, 0, form === role ? { id: 'mu.city', fr: 'Ville MU · parcelle libre', en: 'MU city · free plot' } : { id: 'mu.city', fr: 'Adaptation MU · ' + (labels[form] ?? form), en: 'MU adaptation · ' + (names.get(form) ?? form) });
  return list;
}

export function variantRole(role: string, variant: string) {
  return names.has(variant) || variant === CASTLE || variant === 'worship.church' ? variant : role;
}

type Lot = [number, number];
const minimum: Record<string, Lot> = {
  'commerce.skyscraper': [22, 22],
  [CASTLE]: [CASTLE_MIN, CASTLE_MIN],
  'defence.keep': [10, 10],
  'defence.castle': [30, 34],
  'defence.fort': [22, 24],
  'defence.kasbah': [24, 26],
  'defence.fortress': [40, 44],
  'defence.tower': [8, 8],
  'worship.parish': [12, 26],
  'worship.cathedral': [26, 48],
  'worship.monastery': [26, 26],
  'worship.masjid': [14, 14],
  'worship.mosque.friday': [24, 24],
  'worship.temple.major': [24, 28],
  'dwelling.farm': [20, 24],
  'commerce.inn': [18, 19],
  'commerce.caravanserai': [22, 22],
  'civic.university': [22, 24],
  'elite.palace': [22, 24],
};
export const minimumLot = (id: string): Lot => minimum[id] ?? [8, 8];
const sizes: Record<string, Lot> = {
  boat_gristmill: [14, 23],
  'commerce.skyscraper': [34, 40],
  [CASTLE]: [52, 64],
  'defence.castle': [44, 54],
  'defence.keep': [18, 22],
  'defence.fort': [32, 38],
  'defence.kasbah': [38, 42],
  'defence.fortress': [60, 74],
  'defence.tower': [14, 16],
  'worship.church': [12, 28],
  'worship.parish': [24, 40],
  'worship.cathedral': [40, 72],
  'worship.chapel': [12, 22],
  'worship.monastery': [40, 46],
  'worship.masjid': [20, 20],
  'worship.mosque.friday': [40, 44],
  'dwelling.farm': [32, 40],
  'dwelling.mansion': [26, 30],
  'dwelling.courtyard': [22, 24],
  'dwelling.compound': [24, 28],
  'commerce.inn': [26, 30],
  'commerce.funduq': [25, 33],
  'commerce.dharamshala': [25, 33],
  'civic.harbour': [24, 30],
  'civic.bathhouse': [23, 27],
  'civic.hammam': [23, 27],
  'commerce.exchange': [24, 30],
  'commerce.market': [30, 34],
  'commerce.market.hall': [26, 34],
  'commerce.warehouse': [21, 30],
  arcane_alchemy_tower: [17, 22],
  'civic.wizard-tower': [18, 19],
  'civic.observatory': [15, 20],
};

export function recommendedLot(role: string, culture: string, variant = 'auto'): Lot {
  const extra = complexVariant(role);
  if (extra && (variant === extra || variant === 'auto')) return [...compounds[extra].lot];
  role = variantRole(role, variant);
  const form = townForm(role, culture) ?? role;
  if (form === 'worship.parish' && role.includes('chapel')) return [12, 26];
  if (sizes[role] || sizes[form]) return [...(sizes[role] ?? sizes[form])];
  if (form === 'dwelling' || form.startsWith('dwelling.')) {
    if (culture === 'myconid-colony') return [18, 24];
    if (culture === 'giant-hold') return [32, 42];
    return [12, 18];
  }
  const [w, d] = minimumLot(form);
  // Same two-storey allowance as the standalone building window, bounded
  // to a lot on which the workshop's interior planner can detail the rooms.
  const side = Math.min(68, Math.sqrt(0.8 * (buildingTypeOf(culture, form).area ?? 600)));
  return [Math.max(10, w, Math.round(side)), Math.max(16, d, Math.round(side * 1.3))];
}
