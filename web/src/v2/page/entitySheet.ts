import { buildingRings } from './worldPicking';
/**
 * The entity sheet: what the selection tool picked on the map (entityPick.ts) with its name, type and key facts
 * (entityFacts.ts), the entities that hold it, and the actions the page already has for it: rename, redraw, edit, centre
 * on it, pin it. The sheet follows the displayed world (a run, a rename, another language) and closes with the tool.
 */
import type { PageActions, PageState } from './contract';
import type { Vec2, World } from '../../gen/types';
import { inscribed } from '../../gen/geo/poly';
import { entitiesAt, type Entity, type EntityKind, type TownHit } from '../entityPick';
import { townUrban } from '../edits';
import { editableRuralRoads } from '../ruralRoadEditing';
import { editableUrbanRoads, urbanStreetEditTarget } from '../urbanRoadEditing';
import type { NetworkFeatureTarget } from '../networkEditor';
import { entityFacts, entityLabel, type EntityFacts, type EntityFactsInput } from '../entityFacts';
import { lineIcon } from '../editorIcons';
import { onLanguageChange, registerMessages, translate } from '../i18n';
import { nextToponymVisibility, renameToponym, setToponymVisibility, TOPONYM_MAX_LENGTH, toponymVisibility } from '../toponymOverrides';
import { settlementKeyOf } from '../mapLabels';
import { drawnLabelIds } from '../drawnLabels';
import { settingsComposition } from '../appearance';
import { onUnitsChange } from '../units';
import { showPlanView } from './editingToolbar';
import { buildingVolumeId } from './worldPicking';
import { pickBuilding, PICKED_EVENT } from './buildingWindow';
import { HOUSE_PREVIEW_EVENT } from './housePreview';
import { canOpen, insideOf, openInteriorOf } from '../interiors/open';
import { HouseShow } from '../interiors/show';
import { say } from '../simple/messages';
import { frameBattle } from './exportFrame';
import { M as INSIDE } from '../interiors/messages';
import { $ } from './dom';
import { areaId, mountAreaUse, selectionOfEntity, shapeToolsOf } from './shapeTools';
import { editFortification } from './wallEditor';
import { mountFarmEdit } from './farmEdit';
import { mountPaletteSection } from './paletteSection';
import { sitePaletteTarget } from '../buildingPalettes';
import { waterReviewSection } from './waterReviewPanel';
import '../entitySheet.css';

registerMessages(
  Object.fromEntries(
    Object.entries({
      'Selected entity': 'Élément sélectionné',
      'Close the sheet': 'Fermer la fiche',
      'Nothing to select here.': 'Rien à sélectionner ici.',
      Rename: 'Renommer',
      Edit: 'Modifier',
      Centre: 'Centrer',
      'Show the name on the map': 'Afficher le nom sur la carte',
      'Hide the name on the map': 'Masquer le nom sur la carte',
      'Redraw this place or area differently': 'Redessiner ce lieu ou cette zone autrement',
      'This street is not in the editable road network yet. Build the towns first.': 'Cette rue n’est pas encore dans le réseau modifiable. Construisez d’abord les villes.',
      Redraw: 'Redessiner',
    }).map(([en, fr]) => [en, { en, fr }]),
  ),
);
/** Announces the picked entity and those that hold it (`detail`), or nothing when the sheet closes. */
export const SHEET_EVENT = 'v2-entity-sheet';
/** Nothing was picked at the point (`detail`); `preventDefault` says that somebody else shows it. */
export const EMPTY_PICK_EVENT = 'v2-entity-none';
/** Pixels round the click within which a line (road, wall, river) is picked. */
const PICK_PX = 6;
/** Edit modes that keep the sheet: the selection itself and the runs it starts. */
const KEEPING_MODES = new Set(['buildings', 'selection', 'busy', 'family']);

/** The editors Edit opens, one per edited level; each says whether it opened. */
export interface EntityEditors {
  building(entity: Entity): boolean;
  subdivision(entity: Entity): boolean;
  settlement(entity: Entity): boolean;
  road(entity: Entity): boolean;
  street(entity: Entity): boolean;
  river(entity: Entity): boolean;
  walls(entity: Entity): boolean;
}
/** The editor of each kind; a kind without one shows no Edit. */
const EDITORS: Partial<Record<EntityKind, keyof EntityEditors>> = {
  building: 'building',
  parcel: 'subdivision',
  block: 'subdivision',
  quarter: 'subdivision',
  settlement: 'settlement',
  road: 'road',
  street: 'street',
  river: 'river',
  wall: 'walls',
  gate: 'walls',
  tower: 'walls',
  moat: 'walls',
  fort: 'walls',
};
export const entityEditor = (kind: EntityKind): keyof EntityEditors | undefined => EDITORS[kind];

/** The road tool's target for town street `entity`: the editable graph piece of that exact street at the click (the graph
 * splits streets at junctions and renumbers them) and a point on it that no other line ties. */
export function streetEditTarget(world: World, entity: Entity): { index: number; point: Vec2 } | undefined {
  const path = entity.town === undefined ? undefined : townUrban(world, entity.town)?.streets[entity.index]?.path;
  // The road tool's own graph (networkEditor `editable`), so the pick lands on the same piece.
  return path && urbanStreetEditTarget(editableUrbanRoads(editableRuralRoads(world)), entity.town!, path, entity.point);
}

/** Open a network tool on the picked feature and bring a tilted camera down over the point. */
export function editNetworkEntity(state: PageState, kind: 'road' | 'river', point: Vec2, target?: NetworkFeatureTarget, centre = false): boolean {
  if (state.chain.family() !== 'map') state.chain.selectFamily('map');
  showPlanView(state, point, centre);
  return kind === 'road' ? state.roadEditor.start('roads', point, target) : state.riverEditor.start('rivers', point, target);
}

/** The existing inspectors and map editors, opened on the picked entity: the road tool with that road selected, the river
 * tool with the river's deletion plan, and the chosen circuit's own editor. */
export function entityEditors(state: PageState, actions: PageActions): EntityEditors {
  return {
    building: entity => {
      actions.showBuilding(entity.hit!);
      return true;
    },
    subdivision: entity => actions.inspectSubdivision(entity.kind as 'parcel' | 'block' | 'quarter', entity.point, entity.town),
    settlement: entity => {
      actions.showInspector(entity.town!);
      return true;
    },
    road: entity => editNetworkEntity(state, 'road', entity.point, entity.index),
    street: entity => {
      const target = state.world && streetEditTarget(state.world, entity);
      if (!target) {
        actions.toast?.('This street is not in the editable road network yet. Build the towns first.', true);
        return false;
      }
      return editNetworkEntity(state, 'road', target.point, { graphIndex: target.index });
    },
    river: entity => editNetworkEntity(state, 'river', entity.point, entity.index),
    walls: ({ town, fortification, kind, index, point }) => {
      if (!town) return false;
      if (!fortification) return kind === 'wall' && actions.editWall(town, index);
      if (kind === 'gate') return editFortification(state, actions, town, fortification.key, { kind, id: fortification.gateId }, point);
      if (kind === 'tower') return editFortification(state, actions, town, fortification.key, { kind, index: fortification.towerIndex ?? -1 }, point);
      if (kind === 'wall' || kind === 'fort' || kind === 'moat') return editFortification(state, actions, town, fortification.key, { kind }, point);
      return false;
    },
  };
}

/** `heading` becomes a name field. An unnamed entity starts empty: the typed name goes to the label that names it.
 * `show`: the typed name is asked for on the map, whatever the room there. */
export function renameEntity(state: PageState, actions: PageActions, heading: HTMLElement, entity: Entity, facts: EntityFacts, done: () => void, show = false): void {
  const name = facts.name!,
    current = name.unnamed ? '' : facts.title;
  const field = document.createElement('input');
  field.type = 'text';
  field.className = 'place-title-input';
  field.maxLength = TOPONYM_MAX_LENGTH;
  field.value = current;
  field.placeholder = translate('Type a name');
  field.setAttribute('aria-label', translate(name.unnamed ? 'Name it' : 'Rename'));
  let ended = false;
  const finish = (commit: boolean): void => {
    if (ended) return;
    ended = true;
    if (commit && field.value.trim() !== current && renameToponym(state.settings, name, field.value)) {
      // An author label bound to the entity (a block) stands inside it.
      const edit = name.id.startsWith('free:') ? state.settings.naming?.labels?.[name.id] : undefined;
      if (edit && !edit.anchor && entity.rings[0]?.length) edit.anchor = inscribed(entity.rings[0], entity.rings.slice(1)).c;
      if (show) nameSwitch(state, actions, name).set(true);
      void actions.redrawNames();
    }
    done();
  };
  field.onkeydown = event => {
    if (event.key === 'Enter') finish(true);
    else if (event.key === 'Escape') {
      event.stopPropagation();
      finish(false);
    }
  };
  field.onblur = () => finish(true);
  heading.replaceChildren(field);
  field.focus();
  field.select();
}
/** Brings the camera over the entity, close enough to see it. */
/** `room`: the pixels of the map its size may take. */
export function centreOnEntity(state: PageState, entity: Entity, room = 0.5 * Math.min($('#map').clientWidth, $('#map').clientHeight)): void {
  const points = entity.rings.flat(),
    xs = points.map(p => p.x),
    ys = points.map(p => p.y);
  const near = ['building', 'gate', 'tower', 'moat', 'fort', 'wall', 'bridge', 'harbour', 'farm', 'isolated', 'parcel', 'block', 'quarter', 'settlement', 'lake'].includes(entity.kind) && points.length > 0;
  const view = state.client.viewer.getView(),
    focus: Vec2 = near ? { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 } : entity.point,
    span = near ? Math.max(30, Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) : 0;
  const fit = span ? Math.min(6, room / span) : view.scale;
  // A tilted camera stays tilted; a walk or a flight returns to the orbit there.
  state.client.viewer.setView({ cx: focus.x, cy: focus.y, scale: fit, pitch: view.eye === undefined ? view.pitch : 1, yaw: view.yaw });
}
/** Whether the map writes the name of an entity (its choice, else what the last frame drew), and the change of it. */
export function nameSwitch(state: PageState, actions: PageActions, name: NonNullable<EntityFacts['name']>): { shown(): boolean; set(shown: boolean): void; toggle(): void } {
  // A town is named by its place; its label on the map has the id of its name entry.
  const label = (name.town && state.world?.names?.entries.find(entry => settlementKeyOf(entry) === name.town)?.id) || name.id,
    shown = (): boolean => nextToponymVisibility(toponymVisibility(state.settings, label), drawnLabelIds()?.has(label)) === 'hide',
    set = (next: boolean): void => {
      setToponymVisibility(state.settings, { id: label, kind: name.kind }, next ? 'show' : 'hide');
      if (next && !settingsComposition(state.settings).text.visible) actions.writeRecipe('text.visible', true);
    };
  return {
    shown,
    set,
    toggle() {
      set(!shown());
      void actions.redrawNames('labels');
    },
  };
}

export function createEntitySheet(state: PageState, actions: PageActions) {
  let sheet: HTMLElement | undefined,
    /** The shown entity, then those that hold it. */
    chain: Entity[] = [],
    tolerance = 0;
  /** The building in 3D, storey by storey. */
  const house = new HouseShow();
  let palette: ReturnType<typeof mountPaletteSection> | undefined;
  window.addEventListener(HOUSE_PREVIEW_EVENT, () => {
    if (chain[0]?.hit && !sheet?.hidden && !document.body.classList.contains('beta-ui')) house.show(insideOf(state, chain[0]), state.settings.interiors);
  });
  const input = (): EntityFactsInput => ({ world: state.world!, settings: state.settings, reachedPopulation: actions.reachedPopulation }),
    editors = entityEditors(state, actions);

  function host(): HTMLElement {
    if (sheet) return sheet;
    sheet = document.createElement('aside');
    sheet.id = 'entity-sheet';
    sheet.className = 'entity-sheet glass';
    sheet.hidden = true;
    sheet.tabIndex = 0;
    $('.map-area').append(sheet);
    window.addEventListener('v2-edit-mode', event => {
      if (!KEEPING_MODES.has((event as CustomEvent<string>).detail)) close();
    });
    // One selection, one panel: the inspector opening (Edit here, a level click, the Places list, a name) takes it over.
    window.addEventListener('v2-inspector-open', close);
    onLanguageChange(render);
    onUnitsChange(render);
    // A building picked elsewhere (house inspector, buildings tool) becomes the open sheet's entity.
    window.addEventListener(PICKED_EVENT, () => {
      const hit = state.pickedBuilding,
        shown = chain[0]?.hit;
      if (!hit || !chain.length || (chain[0].kind === 'building' && shown?.settlement === hit.settlement && shown.index === hit.index)) return;
      const ring = hit.building.poly;
      inspectEntity({ x: ring.reduce((sum, p) => sum + p.x, 0) / ring.length, y: ring.reduce((sum, p) => sum + p.y, 0) / ring.length }, hit);
    });
    return sheet;
  }
  function close(): void {
    if (!chain.length) return;
    palette?.dispose();
    palette = undefined;
    chain = [];
    host().hidden = true;
    house.show(undefined);
    state.selectionOutline.set();
    shapeToolsOf(state)?.select();
    pickBuilding(state, null);
    announce();
  }
  const announce = (): void => void window.dispatchEvent(new CustomEvent<readonly Entity[]>(SHEET_EVENT, { detail: chain }));
  /** Outlines the shown entity and makes it the page's picked building (or clears that pick). */
  function outline(): void {
    const [entity] = chain;
    pickBuilding(state, entity?.kind === 'building' ? (entity.hit ?? null) : null, entity);
    if (entity) state.selectionOutline.set(entity.hit ? buildingRings(state.world, entity.hit) : entity.rings, entityLabel(entity, input()), entity.hit && buildingVolumeId(entity.hit.building));
    shapeToolsOf(state)?.select(entity && selectionOfEntity(state, entity));
  }
  /** Shows or hides the name of the entity on the map. */
  function nameButton(name: NonNullable<EntityFacts['name']>): HTMLButtonElement {
    const names = nameSwitch(state, actions, name),
      label = (): string => (names.shown() ? 'Hide the name on the map' : 'Show the name on the map'),
      item = button(label(), () => {
        names.toggle();
        item.textContent = item.title = translate(label());
      });
    return item;
  }
  function button(label: string, run: () => void, title = label): HTMLButtonElement {
    const node = document.createElement('button');
    node.type = 'button';
    node.className = 'small';
    node.textContent = translate(label);
    node.title = translate(title);
    node.onclick = run;
    return node;
  }
  /** Opens the editor of the entity, on the level it edits. A map editor closes the sheet (its own mode). */
  function edit(entity: Entity): boolean {
    const editor = entityEditor(entity.kind);
    if (!editor || !editors[editor](entity)) return false;
    // The inspectors took the selection over (this sheet closed as they opened) and outline it themselves, as from any
    // other entry; a map editor (road, river, wall) keeps the sheet's outline.
    if (editor !== 'settlement' && editor !== 'subdivision' && editor !== 'building' && chain[0] === entity) outline();
    return true;
  }
  function redraw(entity: Entity): void {
    if (state.busy) return;
    if (entity.kind === 'settlement') actions.rerollTown(entity.town!);
    else if (entity.kind === 'quarter' || entity.kind === 'block' || entity.kind === 'parcel') actions.rerollSubdivision(entity.kind, entity.point, entity.town);
  }
  function render(): void {
    palette?.dispose();
    palette = undefined;
    const [entity, ...parents] = chain,
      root = host();
    root.hidden = !entity;
    if (!entity || !state.world) return;
    const facts = entityFacts(entity, input());
    root.setAttribute('aria-label', translate('Selected entity'));
    root.replaceChildren();
    const shut = button('×', close, 'Close the sheet');
    shut.className = 'entity-sheet-close quiet';
    shut.setAttribute('aria-label', translate('Close the sheet'));
    const type = document.createElement('span');
    type.className = 'eyebrow';
    type.textContent = facts.type;
    const title = document.createElement('h2');
    title.dataset.l10nKeep = '';
    title.textContent = facts.title;
    if (facts.name) {
      const pencil = document.createElement('button');
      pencil.type = 'button';
      pencil.className = 'place-title-rename';
      pencil.append(lineIcon('pencil'));
      pencil.title = translate(facts.name.unnamed ? 'Name it' : 'Rename');
      pencil.setAttribute('aria-label', pencil.title);
      pencil.onclick = () => renameEntity(state, actions, title, entity, facts, render);
      title.append(pencil);
    }
    root.append(shut, type, title);
    if (parents.length) {
      const path = document.createElement('nav');
      path.className = 'entity-sheet-parents';
      path.dataset.l10nKeep = '';
      // Largest first, as an address: settlement, quarter, block, parcel.
      [...parents].reverse().forEach((parent, i) => {
        if (i) path.append(' › ');
        const link = button('', () => {
          chain = chain.slice(chain.indexOf(parent));
          render();
          root.scrollTop = 0;
          outline();
        });
        link.className = 'quiet';
        link.textContent = link.title = entityLabel(parent, input());
        path.append(link);
      });
      root.append(path);
    }
    const list = document.createElement('dl');
    list.className = 'local-facts-grid';
    list.dataset.l10nKeep = '';
    for (const [label, value] of facts.facts) {
      const term = document.createElement('dt'),
        detail = document.createElement('dd');
      term.textContent = label;
      detail.textContent = value;
      list.append(term, detail);
    }
    const bar = document.createElement('div');
    bar.className = 'entity-sheet-actions';
    // The sheet leaves the map to the frame.
    const battle = (): void => (close(), frameBattle(entity.point));
    const editor = entityEditor(entity.kind);
    if (editor && (editor !== 'walls' || entity.fortification)) bar.append(button('Edit', () => void edit(entity)));
    if (['parcel', 'block', 'quarter', 'settlement'].includes(entity.kind)) bar.append(button('Redraw', () => redraw(entity), 'Redraw this place or area differently'));
    if (canOpen(state.world, entity)) bar.append(button(INSIDE.open, () => void openInteriorOf(state, actions, entity, facts.title, battle), INSIDE.openHelp));
    if (entity.hit) bar.append(button('Duplicate', () => void import('../beta/duplicate').then(({ placeCopy }) => placeCopy(state, actions, entity.hit!)), say('Click where the copy goes')));
    if (entity.hit || entity.kind === 'settlement') bar.append(button(say('Frame a battle'), battle));
    bar.append(
      button('Centre', () => centreOnEntity(state, entity)),
      ...(facts.name && !facts.name.unnamed ? [nameButton(facts.name)] : []),
    );
    // The card of the new interface has its own view of the building.
    house.show(document.body.classList.contains('beta-ui') ? undefined : insideOf(state, entity), state.settings.interiors);
    root.append(house.element, list, bar);
    if (entity.kind === 'farm' && !state.busy) mountFarmEdit(root, state, actions, entity.index);
    if ((entity.kind === 'farm' || entity.kind === 'isolated') && !document.body.classList.contains('beta-ui')) palette = mountPaletteSection(root, state, actions, sitePaletteTarget(state.world, entity.kind, entity.index));
    if ((entity.kind === 'quarter' || entity.kind === 'block') && entity.town) {
      const id = areaId(state, entity.town, entity.kind, entity.index);
      if (id) mountAreaUse(root, state, { town: entity.town, kind: entity.kind, id, index: entity.index });
    }
    // E25: what this water holds (crossings, confluences, lakes, quays, towns), reviewed before any change.
    const water = waterReviewSection(
      {
        state,
        actions,
        inspect: point => inspectEntity(point),
        focus: point => {
          const view = state.client.viewer.getView();
          state.client.viewer.setView({ cx: point.x, cy: point.y, scale: Math.max(view.scale, 1), pitch: view.eye === undefined ? view.pitch : 1, yaw: view.yaw });
        },
      },
      entity,
      tolerance,
    );
    if (water) root.append(water);
  }

  /** The map click of the selection tool: the sheet of what lies at the point. */
  function inspectEntity(point: Vec2, picked?: TownHit, metresPerPixel = 1 / state.client.viewer.getView().scale): void {
    if (!state.world) return;
    const root = host();
    // A new pick is a new selection: an inspector still showing the previous one closes (no two panels, no stale one).
    if (!$('#inspector').hidden) actions.closeInspector();
    // In a tilted view a pixel spans what it does at the depth the click landed, not at the view's centre.
    tolerance = PICK_PX * metresPerPixel;
    const found = entitiesAt(state.world, point, tolerance, picked);
    if (!found.length) {
      close();
      // The land itself (a field, a wood) may have a card of its own.
      if (window.dispatchEvent(new CustomEvent<Vec2>(EMPTY_PICK_EVENT, { detail: point, cancelable: true }))) actions.toast('Nothing to select here.');
      return;
    }
    // Only what holds the picked entity is its address: the town levels, whatever line crosses the same point.
    const [first, ...others] = found,
      levels = ['parcel', 'block', 'quarter', 'settlement'];
    chain = [first, ...others.filter(e => levels.includes(e.kind) && (first.town === undefined || e.town === first.town) && levels.indexOf(e.kind) > levels.indexOf(first.kind))];
    render();
    root.scrollTop = 0;
    outline();
    announce();
  }
  /** The displayed world changed: the same entity, found again where it was picked. */
  function refreshEntitySheet(): void {
    const [shown] = chain;
    if (!shown || !state.world) return;
    // A boundary pulled across the picked point: the same area is found again by its new place.
    const found = entitiesAt(state.world, shapeToolsOf(state)?.anchor(shown) ?? shown.point, tolerance),
      at = found.findIndex(
        e => e.kind === shown.kind && e.town === shown.town && (!shown.fortification || (e.fortification?.key === shown.fortification.key && e.fortification?.gateId === shown.fortification.gateId && e.fortification?.towerIndex === shown.fortification.towerIndex)),
      );
    if (at < 0) {
      close();
      return;
    }
    const parents = chain.slice(1).flatMap(parent => found.find(e => e.kind === parent.kind && e.town === parent.town) ?? []);
    chain = [found[at], ...parents];
    render();
    outline();
  }
  return { inspectEntity, refreshEntitySheet };
}
