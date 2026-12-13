/**
 * The parents of the inspector's selection, as a clickable address: town › quarter › block › lot › house. Each parent
 * opens that level in the same inspector (and sets the selection level to it), so the user climbs from a house to its
 * town without leaving the panel or picking again on the map.
 */
import type { Vec2, World } from '../../gen/types';
import type { V2Settings } from '../contracts';
import { entitiesAt, type Entity } from '../entityPick';
import { entityLabel } from '../entityFacts';
import { settlementDisplayName } from '../mapPresentation';
import { registerMessages, translate } from '../i18n';

registerMessages(
  Object.fromEntries(
    Object.entries({ 'Parents of the selection': 'Parents de la sélection', House: 'Maison', Lot: 'Parcelle', Block: 'Îlot', Quarter: 'Quartier' }).map(([en, fr]) => [en, { en, fr }]),
  ),
);

export type SelectionLevel = 'settlement' | 'quarter' | 'block' | 'parcel' | 'house';
const ORDER: SelectionLevel[] = ['settlement', 'quarter', 'block', 'parcel', 'house'];
const LEVEL_NAMES: Record<SelectionLevel, string> = { settlement: 'Settlement', quarter: 'Quarter', block: 'Block', parcel: 'Lot', house: 'House' };
/** Inside a parcel: the picker's detailed levels need a tolerance below its quarter threshold. */
const PARENT_TOLERANCE = 0.5;

/** The levels strictly above `current`, largest first. */
export function levelsAbove(current: SelectionLevel): SelectionLevel[] {
  return ORDER.slice(0, ORDER.indexOf(current));
}

export interface ParentCrumb<T> {
  level: SelectionLevel;
  /** Where the parent was found: the point that reopens it. */
  point: Vec2;
  entity?: T;
}

/** For each level above `current`, the area of town `key` found at the point; the town itself is always listed, a level
 * missing at the point (a stage not built, a lot outside any block) is skipped. */
export function selectionParents<T extends Pick<Entity, 'kind' | 'town'>>(found: T[], key: string, current: SelectionLevel, point: Vec2): ParentCrumb<T>[] {
  return levelsAbove(current).flatMap((level): ParentCrumb<T>[] => {
    if (level === 'settlement') return [{ level, point }];
    const entity = found.find(e => e.kind === level && e.town === key);
    return entity ? [{ level, point, entity }] : [];
  });
}

export interface SelectionParentsApi {
  world: World;
  settings: V2Settings;
  key: string;
  current: SelectionLevel;
  point: Vec2;
  open(level: SelectionLevel, point: Vec2): void;
}

/** The address bar of the selection, placed first in `host` (an earlier one is replaced). */
export function mountSelectionParents(host: HTMLElement, api: SelectionParentsApi): HTMLElement | undefined {
  host.querySelector(':scope > .selection-parents')?.remove();
  const found = entitiesAt(api.world, api.point, PARENT_TOLERANCE),
    crumbs = selectionParents(found, api.key, api.current, api.point);
  if (!crumbs.length) return undefined;
  const nav = document.createElement('nav');
  nav.className = 'selection-parents';
  nav.dataset.l10nKeep = '';
  nav.setAttribute('aria-label', translate('Parents of the selection'));
  const input = { world: api.world, settings: api.settings, reachedPopulation: () => undefined };
  for (const crumb of crumbs) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'quiet small';
    button.dataset.parentLevel = crumb.level;
    const name = crumb.level === 'settlement' ? (settlementDisplayName(api.world, api.key, api.settings) ?? api.key) : crumb.entity ? entityLabel(crumb.entity, input) : '';
    button.textContent = name || translate(LEVEL_NAMES[crumb.level]);
    button.title = `${translate(LEVEL_NAMES[crumb.level])} · ${button.textContent}`;
    button.onclick = () => api.open(crumb.level, crumb.point);
    nav.append(button, ' › ');
  }
  const here = document.createElement('span');
  here.setAttribute('aria-current', 'location');
  here.textContent = translate(LEVEL_NAMES[api.current]);
  nav.append(here);
  host.prepend(nav);
  return nav;
}
