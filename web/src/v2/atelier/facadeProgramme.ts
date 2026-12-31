import { familyOf } from '../interiors/families';
import { indoorSanitation } from './habitat';
import type { Design } from './types';

// A cultural palette constrains the available fittings. The building's
// purpose then selects which of them are appropriate at the entrance.
const traditions = {
  torch: 'maori-pa pnw-plank-village native-plains native-iroquoian native-pueblo guarani-village kraal mississippian budj-bim yoruba great-zimbabwe stilt-town lizardfolk-swamp aztec maya inca',
  log: 'barbarian barbarian-norse barbarian-celtic norse-ringfort celtic-oppidum slavic-gord russian-kremlin caucasian-highland orcish giant-hold goblin-warren',
  camp: 'nomad-camp siberian-camp mongol-ordu inuit-camp',
  horn: 'european-organic medieval-england bastide flemish-cloth-town rynek-town halfling hanseatic venetian-lagoon italian-comune',
  pierced: 'medina maghreb al-andalus ottoman persian ksar-oasis oasis-caravan hadhrami-tower hausa-kano swahili-stone-town',
  oil: 'sahel egyptian-planned nubian-fortified ethiopian-highland levantine-tell indus-planned mesopotamian roman-core byzantine-greek indian-temple dravidian-temple khmer javanese-courts himalayan-terraces newar bagan rajput-fort tibetan-monastery',
  paper: 'chinese korean japanese-jokamachi vietnamese-citadel',
  forge: 'dwarven duergar-hold gnomish dieselpunk',
  crystal: 'wizard-city drow-enclave necropolis',
  living: 'elven myconid-colony merfolk-tidal biopunk-organic-city',
  gas: 'industrial-victorian haussmannian belle-epoque',
  strip: 'cyberpunk corporate-arcology futuristic-space-colony atompunk-retrofuturist',
} as const;
const palettes = new Map<string, keyof typeof traditions>();
for (const [group, ids] of Object.entries(traditions)) for (const id of ids.split(' ')) palettes.set(id, group as keyof typeof traditions);

export type EntranceLight = 'none' | 'torch' | 'basket' | 'horn' | 'oil' | 'pierced' | 'paper' | 'forge' | 'crystal' | 'living' | 'gas' | 'strip' | 'electric';
export function facadeProgramme(d: Pick<Design, 'culture' | 'role' | 'condition' | 'lot'>) {
  const family = familyOf(d.role);
  const group = palettes.get(d.culture) ?? (indoorSanitation(d.culture) ? 'electric' : 'unknown');
  const publicHall = ['public', 'palace', 'moot', 'theatre', 'school', 'library', 'hospital', 'temple', 'church', 'mosque', 'monastery', 'shrine'].includes(family);
  const defence = ['fort', 'gate', 'watch', 'barracks', 'prison'].includes(family);
  const trade = ['inn', 'tavern', 'shop', 'market', 'craft'].includes(family);
  const dwelling = ['house', 'mansion', 'farm', 'lodging'].includes(family);
  const service = ['store', 'mill', 'works', 'kiln', 'latrine', 'stable', 'vault', 'waterTower', 'power', 'growing', 'wash', 'kitchen', 'tomb'].includes(family);
  const wealth = d.lot?.wealth ?? 0.5;
  const notable = defence || publicHall || trade;
  const active = d.condition !== 'ruin' && d.condition !== 'neglected';
  const simple = group === 'torch' || group === 'log' || group === 'camp';
  const urban = group === 'electric' || group === 'gas' || group === 'strip';
  let light: EntranceLight = 'none';
  if (active && group !== 'unknown' && group !== 'camp' && (!service || urban)) {
    if (group === 'torch' || group === 'log') light = notable ? (group === 'log' && defence ? 'basket' : 'torch') : 'none';
    else if (defence && ['horn', 'oil', 'pierced'].includes(group)) light = 'basket';
    else if (group === 'pierced' && !notable && wealth < 0.7) light = 'oil';
    else if (group === 'oil' && !notable && wealth < 0.45) light = 'none';
    else if (group === 'paper' && !notable && wealth < 0.35) light = 'none';
    else if (group === 'strip' && !notable && service) light = 'electric';
    else light = group;
  }
  const fitted = group !== 'unknown' && !simple && group !== 'living' && group !== 'crystal';
  const signs = active && trade && fitted;
  const plants = active && (dwelling || family === 'inn' || family === 'tavern') && wealth >= 0.28 && ['horn', 'gas', 'paper', 'living', 'electric'].includes(group) && d.culture !== 'myconid-colony' && d.culture !== 'merfolk-tidal';
  return {
    group,
    light,
    count: light === 'none' ? 0 : publicHall || defence ? 2 : 1,
    signs,
    plants,
    ceramic: group === 'pierced' || group === 'oil',
    trim: fitted,
    joists: group === 'log' || group === 'paper' || group === 'horn',
    ivy: group === 'horn' || group === 'gas' || group === 'living' || group === 'paper',
    urban,
  };
}
