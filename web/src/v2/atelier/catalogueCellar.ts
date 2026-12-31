import { bbox } from '../../gen/core/geom';
import { Rng } from '../../gen/core/rng';
import { familyOf } from '../interiors/families';
import { auditRoutes } from './accessGraph';
import { addBasement } from './basement';
import { area, has, LEVEL_LIMIT, validateDesign } from './geometry';
import { habitat } from './habitat';
import { copyKey } from './modelLibrary';
import { fits } from './planFootprint';
import { cellarOrigin } from './pilotRoles';
import { propose } from './propose';
import type { Design, InteriorPlan, Level } from './types';

// The cellar belongs to the building draw. Its probability must not depend
// on layout retries, the ordering of the catalogue or a generated UUID.
const frequency: Partial<Record<InteriorPlan['recipe'], number>> = {
  inn: 0.85,
  tavern: 0.9,
  lodging: 0.55,
  kitchen: 0.5,
  fort: 0.85,
  barracks: 0.55,
  palace: 0.7,
  mansion: 0.68,
  house: 0.38,
  farm: 0.5,
  shop: 0.48,
  craft: 0.4,
  monastery: 0.5,
  church: 0.28,
  library: 0.32,
  office: 0.25,
};

function excavate(d: Design, seed: number) {
  const { role, culture } = d;
  if (/^(venetian-lagoon|lizardfolk-swamp|merfolk-tidal|mongol-ordu|elven|myconid-colony)$/.test(culture) || /hut|shelter|stilt|platform|tent|pit-house|^ger$/.test(role)) return false;
  if (d.city?.building.pieces?.some(({ massing }) => massing.footing?.way === 'stilts' || massing.volumes?.some(v => !v.minor && (v.stilts_m || /^(yurt|tipi|igloo|tree|mushroom)$/.test(v.form ?? ''))))) return false;
  if (role === 'winery_cellar' || role === 'rural.winery_cellar') return true;
  const rate = /brewery|wine_press_house|press\.wine|cider_press_house|press\.cider/.test(role) ? 0.95 : /bakery|cheese_house|dairy_house/.test(role) ? 0.65 : frequency[familyOf(role)];
  if (!rate) return false;
  const style = habitat(culture, d.lot?.wealth ?? 0.55);
  const tradition = /^(dwarven|duergar-hold|gnomish)$/.test(culture) ? 0.28 : style.communal ? -0.22 : style.dry ? -0.12 : style.row ? 0.1 : 0;
  return new Rng('atelier-cellar/' + seed + '/' + role).chance(rate + tradition + 0.3 * (style.wealth - 0.5));
}

/** Dig under one inhabited range, preferably beneath an existing shaft.
 * The courtyard, ramparts, gate and detached yard services stay untouched. */
export function catalogueCellar(d: Design): Level | undefined {
  if (
    d.massingSeed === undefined ||
    d.basements !== undefined ||
    d.authored ||
    d.isolated ||
    d.variant?.startsWith(copyKey) ||
    d.variant === 'collection' ||
    d.variant === 'mixed' ||
    d.levels.length >= LEVEL_LIMIT ||
    d.levels.some(l => l.authored || l.fixed || l.extend || l.looseWalls?.length) ||
    !excavate(d, d.massingSeed)
  )
    return;
  const street = d.levels[0];
  const plan = street.layout;
  if (!plan || !plan.rooms.some(cellarOrigin)) return;
  const wings = street.parts.flatMap((p, i) => {
    if (p.annexUse || (p.program && p.program !== 'keep' && p.program !== 'nave')) return [];
    const footprint = area(p);
    const { minX, maxX, minY, maxY } = bbox(p.outer);
    if (footprint < 22 || footprint > 600 || Math.min(maxX - minX, maxY - minY) < 3.5) return [];
    const shaft = plan.stairs.some(f => has(p, f.head) && has(p, f.foot));
    const access = plan.rooms.some(r => r.body === i && cellarOrigin(r));
    return [{ p, footprint, score: (shaft ? 4 : 0) + (access ? 2 : 0) + Number(p.program === 'keep') }];
  });
  const wing = wings.sort((a, b) => b.score - a.score || b.footprint - a.footprint)[0];
  if (!wing) return;
  const draft = { ...d, levels: [...d.levels] };
  addBasement(draft, wing.p.id);
  return draft.levels[0];
}

/** Plan downwards from a previously accepted building. Only the ground floor
 * can acquire an extra flight. No other change above ground is necessary. */
export async function connectCellar(surface: Design, level: Level, walk: (plan: InteriorPlan, levels: Level[]) => Promise<[number, number][] | undefined>): Promise<Design | undefined> {
  const cellar: Level = { ...level, layout: undefined };
  const street = { ...surface.levels[0] };
  const draft = { ...surface, basements: 1, levels: [cellar, street, ...surface.levels.slice(1)] };
  const { plan } = await propose(draft, true);
  const [below, ground] = plan.storeys;
  const storage = below.rooms.filter(r => r.kind === 'store' || r.kind === 'buttery');
  if (!storage.length || !below.stairs.length || below.windows.length || below.doors.some(d => d.rooms[1] === null) || !fits(below, cellar.parts) || auditRoutes(plan, 1).review.size || (await walk(plan, draft.levels))?.length) return;
  const family = familyOf(surface.role);
  if (family === 'inn' || family === 'tavern' || /winery_cellar|wine_press_house|press\.wine/.test(surface.role)) {
    storage[0].kind = 'store';
    storage[0].purpose = 'wineCellar';
  }
  for (const r of storage) if (r.kind === 'buttery') r.purpose = 'pantry';
  delete below.furniture;
  cellar.layout = below;
  street.layout = ground;
  return validateDesign(draft);
}
