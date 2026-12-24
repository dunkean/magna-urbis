/**
 * E25 water dependency review in the entity sheet: for a river, lake, bridge or quay, the crossings, confluences, lakes,
 * quays and settlements it holds, each with a way to show it, and for a regional crossing the suggested bridge, ford or
 * end of road. A change is reviewed first (what it does, then Apply / Cancel) and goes through the undoable direct map
 * edit; it is refused when the map changed since the review.
 */
import type { PageActions, PageState } from './contract';
import type { TerrainLayer, Vec2, World } from '../../gen/types';
import { byHand } from '../cityCode';
import { registerMessages, translate } from '../i18n';
import { endRoadAtCrossing, refreshRiverCrossings, setRoadCrossingKind } from '../networkEdits';
import { CROSSING_INVALID, CROSSING_REASON, waterDependencies, type CrossingChoice, type WaterDependency } from '../waterDependencies';
import type { Entity } from '../entityPick';

const MESSAGES: Record<string, string> = {
  'Water dependencies': 'Dépendances de l’eau',
  'Nothing depends on this water.': 'Rien ne dépend de cette eau.',
  '{n} invalid crossing(s)': '{n} franchissement(s) invalide(s)',
  'Regional bridge': 'Pont régional',
  'Regional ford': 'Gué régional',
  'Lake causeway': 'Chaussée sur le lac',
  'Town bridge': 'Pont de ville',
  'Tributary (confluence)': 'Affluent (confluence)',
  'Flows into': 'Se jette dans',
  Mouth: 'Embouchure',
  River: 'Rivière',
  Lake: 'Lac',
  Quay: 'Quai',
  Settlement: 'Localité',
  sea: 'mer',
  lake: 'lac',
  edge: 'bord de carte',
  Show: 'Voir',
  Select: 'Sélectionner',
  Bridge: 'Pont',
  Ford: 'Gué',
  'End road': 'Arrêter la voie',
  suggested: 'suggéré',
  Apply: 'Appliquer',
  Cancel: 'Annuler',
  'Repair crossings': 'Réparer les franchissements',
  'Recompute every regional crossing over the current water, keeping the chosen bridges and fords.': 'Recalculer chaque franchissement régional sur l’eau actuelle, en gardant les ponts et gués choisis.',
  'Repairing needs vector hydrology on this map.': 'La réparation nécessite une hydrologie vectorielle sur cette carte.',
  'This crossing becomes a bridge. The road keeps its course and junctions.': 'Ce franchissement devient un pont. La route garde son tracé et ses carrefours.',
  'This crossing becomes a ford. The bridge over it is removed; the road keeps its course.': 'Ce franchissement devient un gué. Le pont est retiré ; la route garde son tracé.',
  'The road stops at both banks: the wet run and a margin are removed, leaving dead ends. Other roads are unchanged.': 'La route s’arrête aux deux rives : le passage mouillé et une marge sont retirés, laissant des impasses. Les autres routes ne changent pas.',
  'The map changed since this review. Review again.': 'La carte a changé depuis cet examen. Examinez à nouveau.',
  'Crossing updated.': 'Franchissement mis à jour.',
  'Crossings repaired.': 'Franchissements réparés.',
  [CROSSING_REASON.causeway]: 'Chaussée sur le lac : la garder, ou arrêter la route au rivage.',
  [CROSSING_REASON.narrowMinor]: 'Ruisseau étroit sur une petite voie : un gué suffit.',
  [CROSSING_REASON.wideMinor]: 'Eau trop large pour une petite voie : arrêter la route à la rive (embarcadère).',
  [CROSSING_REASON.bridge]: 'Eau permanente sur cette route : un pont.',
  [CROSSING_INVALID.dry]: 'Franchissement sur terrain sec : l’eau a été déplacée ou retirée.',
  [CROSSING_INVALID.fordMain]: 'Gué sur une route principale ou une grande route.',
  [CROSSING_INVALID.fordWide]: 'Gué sur une eau large.',
  [CROSSING_INVALID.missing]: 'La route traverse l’eau sans pont ni gué. Réparez les franchissements.',
  'Missing crossing': 'Franchissement manquant',
};
registerMessages(Object.fromEntries(Object.entries(MESSAGES).map(([en, fr]) => [en, { en, fr }])));

const KIND_LABEL: Record<WaterDependency['kind'], string> = {
  bridge: 'Regional bridge',
  ford: 'Regional ford',
  causeway: 'Lake causeway',
  missing: 'Missing crossing',
  'town-bridge': 'Town bridge',
  tributary: 'Tributary (confluence)',
  receiving: 'Flows into',
  mouth: 'Mouth',
  river: 'River',
  lake: 'Lake',
  quay: 'Quay',
  settlement: 'Settlement',
};
const CHOICE_LABEL: Record<CrossingChoice, string> = { bridge: 'Bridge', ford: 'Ford', end: 'End road' };
const CHOICE_EFFECT: Record<CrossingChoice, string> = {
  bridge: 'This crossing becomes a bridge. The road keeps its course and junctions.',
  ford: 'This crossing becomes a ford. The bridge over it is removed; the road keeps its course.',
  end: 'The road stops at both banks: the wet run and a margin are removed, leaving dead ends. Other roads are unchanged.',
};

/** The world after a crossing choice (pure; throws on a refused edit). */
export function applyCrossingChoice(world: World, item: WaterDependency, choice: CrossingChoice): World {
  if (item.road === undefined || item.crossing === undefined) throw new Error('Not a regional crossing.');
  return choice === 'end' ? endRoadAtCrossing(world, item.road, item.crossing) : setRoadCrossingKind(world, item.road, item.crossing, choice);
}
/** Re-derived crossings over the current water, or undefined without vector hydrology. */
export function repairCrossings(world: World): World | undefined {
  const terrain = world.terrain as TerrainLayer & { v2NativeTerrain?: { water?: unknown } };
  return terrain.v2NativeTerrain?.water ? refreshRiverCrossings(world, terrain as unknown as Parameters<typeof refreshRiverCrossings>[1]) : undefined;
}

export interface WaterReviewHost {
  state: PageState;
  actions: PageActions;
  /** Select another entity at a point (the sheet's own pick). */
  inspect(point: Vec2): void;
  /** Centre the camera on a point. */
  focus(point: Vec2): void;
}

/** The review section for a water entity, or undefined for other kinds. */
export function waterReviewSection(host: WaterReviewHost, entity: Entity, tolerance: number): HTMLElement | undefined {
  const world = host.state.world;
  if (!world || !['river', 'lake', 'bridge', 'harbour'].includes(entity.kind)) return undefined;
  const review = waterDependencies(world, entity, Math.max(tolerance, 2));
  if (!review) return undefined;
  const section = document.createElement('section');
  section.className = 'entity-sheet-water';
  section.dataset.l10nKeep = '';
  const heading = document.createElement('h3');
  heading.textContent = translate('Water dependencies');
  section.append(heading);
  if (review.invalid) {
    const warn = document.createElement('p');
    warn.className = 'entity-sheet-warning';
    warn.textContent = translate('{n} invalid crossing(s)').replace('{n}', String(review.invalid));
    section.append(warn);
  }
  if (!review.items.length) {
    const none = document.createElement('p');
    none.textContent = translate('Nothing depends on this water.');
    section.append(none);
  }
  const list = document.createElement('ul');
  list.className = 'entity-sheet-water-list';
  for (const item of review.items) list.append(row(host, world, item));
  section.append(list);
  if (review.items.some(i => i.road !== undefined || i.invalid)) {
    const repair = small('Repair crossings', () => {
      const next = guard(host, world, () => repairCrossings(world));
      if (next === null) return;
      if (!next) return host.actions.toast(translate('Repairing needs vector hydrology on this map.'), true);
      void commit(host, next, 'Crossings repaired.');
    });
    repair.title = translate('Recompute every regional crossing over the current water, keeping the chosen bridges and fords.');
    section.append(repair);
  }
  return section;
}

function small(label: string, run: () => void): HTMLButtonElement {
  const node = document.createElement('button');
  node.type = 'button';
  node.className = 'small';
  node.textContent = translate(label);
  node.onclick = run;
  return node;
}
/** Run an edit against the reviewed world only; null when the map changed meanwhile or the edit was refused. */
function guard(host: WaterReviewHost, reviewed: World, edit: () => World | undefined): World | undefined | null {
  if (host.state.world !== reviewed) {
    host.actions.toast(translate('The map changed since this review. Review again.'), true);
    return null;
  }
  try {
    return edit();
  } catch (error) {
    host.actions.toast(error instanceof Error ? error.message : String(error), true);
    return null;
  }
}
async function commit(host: WaterReviewHost, next: World, message: string): Promise<void> {
  try {
    await host.actions.applyDirectMapEdit(byHand(next));
    host.actions.toast(translate(message));
    host.actions.refreshEntitySheet();
  } catch (error) {
    host.actions.toast(error instanceof Error ? error.message : String(error), true);
  }
}
function row(host: WaterReviewHost, world: World, item: WaterDependency): HTMLLIElement {
  const li = document.createElement('li');
  li.className = `entity-sheet-water-item${item.invalid ? ' invalid' : ''}`;
  const label = document.createElement('span');
  const detail = item.mouth ? ` — ${translate(item.mouth)}` : item.town ? ` — ${(world.settlements?.find(s => s.key === item.town) as { name?: string } | undefined)?.name ?? item.town}` : item.road !== undefined ? ` #${item.road + 1}` : '';
  label.textContent = translate(KIND_LABEL[item.kind]) + detail;
  li.append(label);
  if (item.invalid) {
    const why = document.createElement('small');
    why.className = 'entity-sheet-warning';
    why.textContent = ` ${translate(item.invalid)}`;
    li.append(why);
  }
  const bar = document.createElement('span');
  bar.className = 'entity-sheet-water-actions';
  bar.append(small('Show', () => host.focus(item.point)));
  if (item.kind === 'tributary' || item.kind === 'receiving' || item.kind === 'river' || item.kind === 'lake') bar.append(small('Select', () => host.inspect(selectPoint(world, item))));
  li.append(bar);
  const proposal = item.proposal;
  if (proposal && item.road !== undefined) {
    const reason = document.createElement('small');
    reason.textContent = translate(proposal.reason);
    const choices = document.createElement('span');
    choices.className = 'entity-sheet-water-choices';
    const confirm = document.createElement('div');
    confirm.className = 'entity-sheet-water-confirm';
    confirm.hidden = true;
    for (const choice of proposal.options) {
      const current = choice === item.kind;
      const button = small(`${translate(CHOICE_LABEL[choice])}${choice === proposal.choice ? ` (${translate('suggested')})` : ''}`, () => {
        // Explicit review: say what the change does, then Apply or Cancel.
        const effect = document.createElement('p');
        effect.textContent = translate(CHOICE_EFFECT[choice]);
        const cancel = small('Cancel', () => {
          confirm.hidden = true;
          confirm.replaceChildren();
        });
        const apply = small('Apply', () => {
          const next = guard(host, world, () => applyCrossingChoice(world, item, choice));
          if (next) void commit(host, next, 'Crossing updated.');
        });
        confirm.replaceChildren(effect, apply, cancel);
        confirm.hidden = false;
      });
      button.disabled = current;
      button.setAttribute('aria-pressed', String(current));
      if (choice === proposal.choice) button.classList.add('suggested');
      choices.append(button);
    }
    li.append(document.createElement('br'), reason, choices, confirm);
  }
  return li;
}
/** A point on the dependency's own feature that picks it (not the shared confluence point). */
function selectPoint(world: World, item: WaterDependency): Vec2 {
  if (item.river !== undefined) {
    const path = world.terrain.rivers[item.river]?.path;
    if (path?.length) return path[Math.floor(path.length / 2)];
  }
  if (item.lake !== undefined) {
    const ring = world.terrain.lakes[item.lake];
    if (ring?.length) return { x: ring.reduce((s, p) => s + p.x, 0) / ring.length, y: ring.reduce((s, p) => s + p.y, 0) / ring.length };
  }
  return item.point;
}
