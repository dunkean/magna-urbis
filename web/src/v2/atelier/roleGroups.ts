import services from '../../../../rust/crates/core/src/urban/services.json';

/** Presentation only. Never rewrite a saved role or a city's service weights.
 * The first member is preferred unless the active design or culture supplies another. */
const synonyms = [
  'civic.arch arch',
  'civic.arena arena',
  'defence.arsenal arsenal',
  'craft.bakery bakery',
  'storage.barn barn',
  'rural.barrow barrow',
  'craft.brewery brewery',
  'rural.cairn cairn',
  'rural.wayside.calvary calvary',
  'commerce.caravanserai caravanserai',
  'cart-shed cart_shed',
  'open.cemetery cemetery',
  'rural.charcoal charcoal',
  'worship.church church',
  'rural.cliff-monastery cliff_monastery',
  'open.common common',
  'civic.hall hall',
  'civic.council-house council_house',
  'civic.courthouse court_house',
  'defence.gate gate',
  'rural.dovecote dovecote',
  'rural.ferry ferry',
  'defence.fort fort',
  'civic.forum forum',
  'open.garden garden',
  'civic.ghat ghat',
  'rural.glasshouse glasshouse',
  'storage.granary granary',
  'civic.hammam hammam',
  'rural.hermitage hermitage',
  'rural.holy-well holy_well',
  'civic.hospice road_hospice',
  'civic.healer healer_house',
  'civic.infirmary monastic_infirmary',
  'civic.hospital hospital',
  'rural.hunting-lodge hunting-lodge hunting_lodge',
  'rural.icehouse ice_house',
  'commerce.inn inn',
  'craft.kiln kiln',
  'civic.library library',
  'rural.limekiln lime_kiln limekiln',
  'elite.manor manor',
  'commerce.market market',
  'funerary.mausoleum mausoleum',
  'rural.megalith megalith',
  'rural.memorial memorial',
  'civic.monument monument',
  'worship.pagoda pagoda',
  'open.plaza plaza',
  'commerce.warehouse warehouse',
  'civic.prison prison',
  'rural.quarry quarry',
  'civic.thermae thermae',
  'craft.ropewalk ropewalk',
  'rural.saltworks saltworks',
  'rural.sheepfold sheepfold',
  'rural.summit-temple summit_temple',
  'rural.tollhouse tollhouse',
  'rural.watchtower watchtower',
  'civic.tank tank',
  'civic.school school',
  'craft.shipyard shipyard',
  'craft.smithy smithy',
  'commerce.stable stable',
  'civic.stepwell stepwell',
  'worship.stupa stupa',
  'craft.tannery tannery',
  'commerce.tavern tavern',
  'civic.theatre theatre',
  'threshing-floor threshing_floor',
  'worship.ushnu ushnu',
  'civic.vault vault',
  'commerce.market.hall market_hall',
  'civic.customs customs_house',
  'civic.bathhouse public_bathhouse baths bath',
  'worship.temple temple',
  'elite.palace palace',
].map(group => group.split(' '));

const groups = new Map<string, string[]>();
for (const group of synonyms) for (const id of group) groups.set(id, group);

export function roleGroup(id: string): readonly string[] {
  return groups.get(id) ?? [id];
}

export function visibleRoles(ids: readonly string[], local: ReadonlySet<string>, selected = ''): string[] {
  const available = new Set(ids);
  return ids.filter(id => {
    const group = groups.get(id);
    if (!group) return true;
    if (available.has(selected) && group.includes(selected)) return id === selected;
    const preferred = group.find(r => available.has(r) && local.has(r)) ?? group.find(r => available.has(r));
    return id === preferred;
  });
}

// Offer city services and common workshop-only types first. A selected custom or
// historical ID is always kept, including when switching cultures.
const extras = new Set(['defence.castle.european', 'arcane_alchemy_tower', 'cottage', 'rural.windmill', 'rural.dovecote', 'rural.watchtower', 'rural.hunting-lodge', 'public_latrine', 'well', 'silo', 'rural.hermitage', 'rural.sheepfold', 'rural.cliff-monastery']);
export const workshopEssentials = (ids: readonly string[], local: ReadonlySet<string>, selected: string) => visibleRoles(ids, local, selected).filter(id => id === selected || local.has(id) || extras.has(id) || Object.hasOwn(services.labels, id));
