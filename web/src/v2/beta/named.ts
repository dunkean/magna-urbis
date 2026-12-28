/** The names of the map, for the search: streets, rivers, woods, quarters, churches, and the buildings of its towns. */
import { inscribed } from '../../gen/geo/poly';
import { CULTURE_LABELS } from '../../gen/options';
import { uiRoleLocale } from '../../render/cityRoles';
import type { NameEntry } from '../../gen/names/types';
import type { Vec2, World } from '../../gen/types';
import { buildingPlaces } from '../buildingPlaceSearch';
import { townUrban } from '../edits';
import { numberLocale, translate } from '../i18n';
import { entitiesAt, type EntityKind } from '../entityPick';
import { settlementDisplayName } from '../mapPresentation';
import type { PageActions, PageState } from '../page/contract';
import { SHEET_EVENT } from '../page/entitySheet';
import { query, words } from './dom';
import type { Answer } from './finder';

export interface Named {
  label: string;
  /** Its kind, in the page's words (English). */
  kind: string;
  town?: string;
  /** Folded text the query is looked for in. */
  search: string;
  go(): void;
}
const KINDS: Partial<Record<NameEntry['kind'], [label: string, picks: EntityKind[]]>> = {
  street: ['Street', ['street']],
  road: ['Road', ['road']],
  river: ['River', ['river']],
  lake: ['Lake', ['lake']],
  sea: ['Sea', []],
  forest: ['Forest', []],
  hill: ['Hill', []],
  farm: ['Farm', ['farm']],
  quarter: ['Quarter', ['quarter']],
  square: ['Square', []],
  gate: ['Gate', ['gate']],
  church: ['Church', ['building']],
  castle: ['Castle', ['building']],
};
export const fold = (text: string): string =>
  text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** Closest matches first: the whole text, its beginning, the beginning of a word, then anywhere. */
export function closeness(text: string, wanted: string): number {
  const at = text.indexOf(wanted);
  if (at < 0) return -1;
  return text === wanted ? 4 : at === 0 ? 3 : text[at - 1] === ' ' ? 2 : 1;
}

type Settled = NonNullable<World['settlements']>[number];
type TownMap = Pick<PageState, 'world' | 'settings'>;
function mapPlaces({ world, settings }: TownMap) {
  if (!world) return [];
  return (world.settlements ?? []).map(place => ({ label: settlementDisplayName(world, place.key, settings) || (place.main ? words('Main settlement') : place.key), place }));
}
/** The places whose name holds the folded words `wanted`. */
export function placesNamed(state: TownMap, wanted: string, limit: number): { label: string; place: Settled }[] {
  return mapPlaces(state)
    .filter(({ label }) => fold(label).includes(wanted))
    .slice(0, limit);
}
export function townsOf(state: TownMap) {
  return mapPlaces(state).sort((a, b) => b.place.population - a.place.population);
}

export function townAnswers(state: TownMap, choose: (place: Settled) => void, wanted = ''): Answer[] {
  const towns = wanted ? placesNamed(state, wanted, 6) : townsOf(state);
  return towns.map(({ label, place }) => {
    const culture = CULTURE_LABELS.find(([id]) => id === place.culture)?.[1] ?? place.culture;
    const details = [place.population.toLocaleString(numberLocale()), translate(culture)];
    if (!townUrban(state.world!, place.key)) details.push(words('not built'));
    return { label, where: details.join(' · '), run: () => choose(place) };
  });
}
/** Brings a place to the middle of the map, whole. */
export function goToPlace({ client: { viewer } }: PageState, { center, core, radius }: Settled): void {
  const point = core ?? center;
  viewer.setView({ ...viewer.getView(), cx: point.x, cy: point.y, scale: (0.3 * query('#map')!.clientHeight) / Math.max(1, radius) });
}

export function namedThings(state: PageState, actions: PageActions): (wanted: string, limit: number) => Named[] {
  let world: World | undefined,
    all: Named[] = [];
  function visit(point: Vec2, picks: readonly EntityKind[], near: number): void {
    const { viewer } = state.client,
      view = viewer.getView();
    viewer.setView({ ...view, cx: point.x, cy: point.y, scale: Math.max(view.scale, near) });
    if (!state.world || !picks.length) return;
    const found = entitiesAt(state.world, point, 4),
      at = found.findIndex(entity => picks.includes(entity.kind));
    if (at >= 0) window.dispatchEvent(new CustomEvent(SHEET_EVENT, { detail: found.slice(at) }));
  }
  function read(from: World): Named[] {
    const out: Named[] = [],
      known = new Set<string>();
    const add = (thing: Named): void => {
      const key = `${thing.label}/${thing.kind}/${thing.town ?? ''}`;
      if (!known.has(key)) out.push(thing);
      known.add(key);
    };
    for (const entry of from.names?.entries ?? []) {
      const kind = KINDS[entry.kind];
      if (!kind || !entry.text?.trim() || entry.hidden) continue;
      const point = entry.path?.length ? entry.path[Math.floor(entry.path.length / 2)] : entry.anchor;
      add({ label: entry.text, kind: kind[0], search: fold(`${entry.text} ${kind[0]}`), go: () => visit(point, kind[1], entry.path?.length && entry.kind !== 'street' ? 0.3 : 1.5) });
    }
    for (const place of from.settlements ?? []) {
      const town = settlementDisplayName(from, place.key, state.settings);
      for (const found of buildingPlaces(from, place.key, state.settings, uiRoleLocale()))
        add({
          label: found.title,
          kind: found.type,
          town,
          search: found.search,
          go() {
            const point = inscribed(found.building.poly, found.building.courtyards).c;
            visit(point, [], 2);
            actions.showBuilding({ settlement: place.key, index: found.index, building: found.building });
          },
        });
    }
    return out;
  }
  return (wanted, limit) => {
    if (!state.world || wanted.length < 2) return [];
    if (world !== state.world) all = read((world = state.world));
    return (
      all
        .map(thing => ({ thing, rank: Math.max(closeness(fold(thing.label), wanted), closeness(thing.search, wanted)) }))
        // A name is known by the start of one of its words.
        .filter(({ rank }) => rank > 1)
        .sort((a, b) => b.rank - a.rank)
        .slice(0, limit)
        .map(({ thing }) => thing)
    );
  };
}
