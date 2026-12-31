import { editOnMap } from '../interiors/editOnMap';
/**
 * The card of the selected object, beside it on the map: its address (house, lot, block, quarter, town, map), its name
 * (shown on the map or not) and key facts, a few settings and its usual actions (cardParts.ts). The page's own form and sheet stay whole, borrowed
 * and folded, under Advanced. Other modules add parts through slots.ts.
 */
import type { PageActions, PageState } from '../page/contract';
import type { LandArea, Vec2 } from '../../gen/types';
import { entitiesAt, townOutline, type Entity, type EntityKind, type TownHit } from '../entityPick';
import { sameBody, townUrban } from '../edits';
import { areaOf, type EntityFacts, entityFacts, entityLabel, isPlaced, surface } from '../entityFacts';
import { centreOnEntity, EMPTY_PICK_EVENT, entityEditor, entityEditors, nameSwitch, renameEntity, SHEET_EVENT } from '../page/entitySheet';
import { showPlanView } from '../page/editingToolbar';
import { selectionOfEntity, shapeToolsOf } from '../page/shapeTools';
import { landTypeOf } from '../landEdits';
import { LAND_TYPE_LABELS, landAt as areaAt, landShapes } from '../landShapes';
import { cardAction, cardRow, CARDS, PLACED, rowCaption, type CardAction } from './cardParts';
import { button, line, make, painted, press, query, setPlain, setText, setTitle, square, words } from './dom';
import type { Loan } from './loan';
import type { SettingsPanel } from './settings';
import { placeCopy } from './duplicate';
import { frameBattle } from '../page/exportFrame';
import { canOpen, insideOf, openInteriorOf } from '../interiors/open';
import { HouseShow } from '../interiors/show';
import { M } from '../interiors/messages';
import { HOUSE_PREVIEW_EVENT, housePreview } from '../page/housePreview';
import { movable } from './movable';
import { onLanguageChange } from '../i18n';
import { inscribed, pointInRing } from '../../gen/geo/poly';
import { onPickLevel, pickLevel } from './level';
import { onDrawnLabelsChange } from '../drawnLabels';
import { fillCard, onSlotsChange } from './slots';
import type { Tools } from './tools';

/** The kinds the page has a form for; the others show their facts. */
const FORMS = new Set<string>(['building', 'parcel', 'block', 'quarter', 'settlement']);
const BECOMES = new Set<string>(['block', 'quarter']);
const LEVELS: EntityKind[] = ['parcel', 'block', 'quarter', 'settlement'];
const GAP = 26;
/** A field, a wood or a marsh: not an entity of the page's picker. */
const LAND = 'land' as EntityKind;

export interface Card {
  element: HTMLElement;
  sync(): void;
  close(): void;
}
export function mountCard(
  state: PageState,
  actions: PageActions,
  loan: Loan,
  settings: SettingsPanel,
  active: () => boolean,
  room: () => { left: number; top: number; right: number; bottom: number },
  { choose, current: inHand, editingTown }: Pick<Tools, 'choose' | 'current' | 'editingTown'>,
  closed: () => void,
): Card {
  const element = make('aside', 'bt-pane bt-card'),
    path = make('nav', 'bt-path'),
    lead = make('div', 'bt-card-short bt-card-lead'),
    short = make('div', 'bt-card-short'),
    parts = make('div', 'bt-card-parts'),
    advanced = make('div', 'bt-advanced bt-card-advanced'),
    toggle = button(
      'Advanced',
      () => {
        unfold(!open);
        if (open) toggle.scrollIntoView({ block: 'start' });
      },
      'bt-fold',
      line('right'),
    ),
    count = make('small'),
    body = make('div', 'bt-card-body'),
    scroll = make('div', 'bt-card-scroll');
  element.id = 'beta-card';
  element.hidden = true;
  const head = make('header'),
    house = new HouseShow();
  head.append(
    path,
    square('close', 'Close', () => close()),
  );
  toggle.append(count);
  advanced.append(toggle, body);
  scroll.append(lead, house.element, short, parts, advanced);
  element.append(head, scroll);
  const parked = movable(element, head, () => {
    placedFor = '';
    place();
  });
  const editors = entityEditors(state, actions);
  let chain: readonly Entity[] = [],
    empty = (): void => {},
    opening = false,
    open = false,
    placedFor = '',
    world = state.world;

  /** The forms that hold a change the map does not show, by the object they belong to. */
  const unapplied = new Set<string>(),
    held = (): string => (chain[0]?.kind === 'building' && state.selectedBuilding ? `${state.selectedBuilding.settlement}/${state.selectedBuilding.index}` : `${chain[0]?.town}/${chain[0]?.kind}/${chain[0]?.index}`);
  const input = () => ({ world: state.world!, settings: state.settings, reachedPopulation: actions.reachedPopulation });
  const inspector = (): HTMLElement | null => query('#inspector');
  const formShown = (): boolean => !!inspector() && !inspector()!.hidden;

  /** The object of `kind` at `point` and the levels that hold it. */
  function chainAt(kind: EntityKind, point: Vec2, town?: string, hit?: TownHit): Entity[] {
    if (!state.world) return [];
    if (kind === LAND) return landAt(point);
    const found = entitiesAt(state.world, point, Math.min(1, 1 / state.client.viewer.getView().scale), hit),
      at = found.findIndex(entity => entity.kind === kind && (town === undefined || entity.town === town));
    if (at < 0) {
      const place = kind === 'settlement' ? state.world.settlements?.findIndex(each => each.key === town) : undefined;
      const each = place === undefined || place < 0 ? undefined : state.world.settlements![place];
      return each ? [{ kind: 'settlement', town: each.key, index: place!, rings: townOutline(state.world, each), point: each.core ?? each.center }] : [];
    }
    return [found[at], ...found.filter(entity => LEVELS.includes(entity.kind) && entity.town === found[at].town && LEVELS.indexOf(entity.kind) > LEVELS.indexOf(kind))];
  }
  function landAt(point: Vec2): Entity[] {
    const area = state.world && areaAt(state.world, point);
    return area ? [{ kind: LAND, index: state.world!.landuse!.areas.indexOf(area), rings: [area.poly, ...(area.holes ?? [])], point }] : [];
  }
  /** The land of the card: the shape in hand, else the one that was clicked. */
  let heldLand: LandArea | undefined;
  const landOf = (index: number): LandArea | undefined => {
    const shapes = landShapes(state, actions);
    // Removed: the card still speaks of the shape that was there.
    if (!shapes.emptied()) heldLand = shapes.selected()?.area ?? state.world?.landuse?.areas[index];
    return heldLand;
  };
  const landName = (index: number): string => {
    const area = landOf(index);
    return words(area ? LAND_TYPE_LABELS[landTypeOf(area)] : 'Land use');
  };
  const landRings = ({ index, rings }: Entity): Entity['rings'] => {
    const area = landOf(index);
    return area ? [area.poly, ...(area.holes ?? [])] : rings;
  };
  const labelOf = (entity: Entity): string => (entity.kind === LAND ? landName(entity.index) : entityLabel(entity, input()));

  const placed = (): boolean => !!state.world && isPlaced(state.world, chain[0].kind, chain[0].index);
  function drawPath(): void {
    const nodes: Node[] = [],
      whole = make('button', '', 'Map');
    whole.onclick = close;
    nodes.push(whole);
    for (const entity of [...chain.slice(1)].reverse()) {
      const link = make('button');
      setPlain(link, labelOf(entity));
      link.onclick = () => show(chain.slice(chain.indexOf(entity)));
      nodes.push(line('right'), link);
    }
    const here = make('b');
    // The full name follows, as the title.
    setText(here, placed() ? 'Placed building' : (KINDS[chain[0].kind] ?? 'Place'));
    nodes.push(line('right'), here);
    path.replaceChildren(...nodes);
  }

  function run(action: CardAction): void {
    const [entity] = chain;
    if (action.edit) {
      const editor = entity && entityEditor(entity.kind);
      if (editor === 'road' || editor === 'street') {
        // Leave selection first, otherwise closing the picked sheet can take
        // the pointer back between the mode event and the panel opening.
        close();
        choose('road');
        editors[editor](entity);
      } else if (editor === 'subdivision' && entity.kind === 'parcel') {
        const selection = selectionOfEntity(state, entity);
        if (!selection) return actions.toast('This area cannot be edited locally.', true);
        showPlanView(state, entity.point);
        centreOnEntity(state, entity);
        shapeToolsOf(state)?.select(selection);
        placedFor = '';
        placeSoon();
      } else if (editor) editors[editor](entity);
      return;
    }
    if (action.workshop) {
      return editOnMap(state, actions, entity, entityFacts(entity, input()).title);
    }
    if (action.copy) {
      const hit = entity?.hit;
      close();
      return void (hit && placeCopy(state, actions, hit));
    }
    if (action.inside) {
      const { point } = entity;
      return void openInteriorOf(state, actions, entity, entityFacts(entity, input()).title, () => (close(), frameBattle(point)));
    }
    if (action.battle) {
      const at = entity?.point;
      close();
      return void (at && frameBattle(at));
    }
    if (action.tool) return choose(action.tool);
    if (action.settings) return settings.open(...action.settings);
    const source = action.press ? query(action.press) : null;
    if (action.shows) {
      const part = query(`#inspector ${action.shows}`);
      if (!source || part?.closest('.house-edit-tools, #selection-status')) {
        unfold(true);
        if (part?.closest('details')) part.closest('details')!.open = true;
        part?.scrollIntoView({ block: 'center' });
      }
    }
    if (!action.opens || source?.getAttribute('aria-pressed') !== 'true') source?.click();
  }

  /** Whether the map writes the name of the object, and the way to change it. */
  let paintEye: (() => void) | undefined;
  function nameEye(tools: HTMLElement, title: HTMLElement, entity: Entity, facts: EntityFacts): () => void {
    const name = nameSwitch(state, actions, facts.name!),
      eye = make('button', 'bt-sq'),
      paint = (): void => {
        const shown = !facts.name!.unnamed && name.shown();
        eye.replaceChildren(line(shown ? 'eye' : 'eye-off'));
        eye.setAttribute('aria-pressed', String(shown));
        setTitle(eye, shown ? 'Hide the name on the map' : 'Show the name on the map');
      };
    // An object without a name gets one first: there is nothing to show yet.
    eye.onclick = () => {
      if (facts.name!.unnamed) return renameEntity(state, actions, title, entity, facts, drawShort, true);
      name.toggle();
      paint();
    };
    paint();
    tools.append(eye);
    return paint;
  }
  onDrawnLabelsChange(() => active() && chain.length && paintEye?.());

  function drawShort(): void {
    const [entity] = chain;
    if (!entity || !state.world) return;
    const def = placed() ? PLACED : (CARDS[entity.kind] ?? CARDS.land),
      land = entity.kind === LAND,
      facts = land ? undefined : entityFacts(entity, input()),
      hasForm = FORMS.has(entity.kind) && formShown();
    const heading = make('div', 'bt-card-head'),
      names = make('div'),
      title = make('h2'),
      summary = make('small'),
      tools = make('div', 'bt-card-tools');
    setPlain(title, facts?.title ?? landName(entity.index));
    if (facts?.name && !facts.name.unnamed) state.selectionOutline.rename(facts.title);
    const list: [string, string][] = facts ? facts.facts : [[words('Area'), surface(areaOf(landRings(entity)))]];
    // What a row below lets change is not said twice.
    const rows = new Set(hasForm ? (def.rows ?? []).map(rowCaption) : []);
    setPlain(
      summary,
      list
        .filter(([label]) => !rows.has(label))
        .slice(0, 3)
        .map(([label, value]) => `${label} ${value}`)
        .join(' · '),
    );
    names.append(title, summary);
    if (facts?.name) tools.append(square('pencil', facts.name.unnamed ? 'Name it' : 'Rename', () => renameEntity(state, actions, title, entity, facts, drawShort)));
    tools.append(square('fit', 'Centre', () => centre(entity)));
    paintEye = facts?.name && nameEye(tools, title, entity, facts);
    heading.append(painted(def.icon), names, tools);
    lead.replaceChildren(heading);
    const nodes: Node[] = [];
    if (hasForm)
      for (const row of def.rows ?? []) {
        const node = cardRow(row, () => {
          unapplied.add(held());
          drawFoot();
        });
        if (node) nodes.push(node);
      }
    else if (list.length > 3) {
      const more = make('dl', 'bt-facts');
      for (const [label, value] of list.slice(3)) {
        const term = make('dt'),
          detail = make('dd');
        setPlain(term, label);
        setPlain(detail, value);
        more.append(term, detail);
      }
      nodes.push(more);
    }
    const bar = make('div', 'bt-actions');
    for (const action of def.actions ?? []) {
      if ((action.edit && !entityEditor(entity.kind)) || (action.inside && !canOpen(state.world, entity))) continue;
      const item = cardAction(action, run);
      if (item) bar.append(item);
    }
    nodes.push(bar, foot);
    short.replaceChildren(...nodes);
    drawFoot();
    const fields = hasForm ? body.querySelectorAll('#inspector :is(select, input:not([type="range"]))').length : 0;
    setPlain(count, fields ? words('{n} settings', { n: fields }) : '');
    // The sheet's own facts are above; what it alone has (the review of a water) stays under Advanced.
    advanced.hidden = !hasForm && !query('#entity-sheet .entity-sheet-water');
    // The form fills after the click: the card may have grown.
    placedFor = '';
    placeSoon();
  }
  const foot = make('div', 'bt-card-foot'),
    footText = make('p'),
    apply = button('', () => press(CARDS[chain[0]?.kind]?.apply ?? ''), 'bt-redraw', make('span'));
  const cancel = button('Cancel', () => press('#house-roll-cancel'), 'bt-quiet');
  foot.append(footText, apply, cancel);
  /** The button of the form, said once the card holds a change the map does not show yet. */
  function drawFoot(): void {
    const def = chain[0] && (CARDS[chain[0].kind] ?? CARDS.land),
      source = def?.apply && formShown() ? query<HTMLButtonElement>(def.apply) : null;
    const preview = chain[0]?.kind === 'building' && housePreview(state, state.selectedBuilding);
    const rolling = !!preview && !!preview.roll;
    cancel.hidden = !rolling;
    foot.hidden = !source || (!rolling && !unapplied.has(held()));
    if (!source) return;
    footText.replaceChildren(make('b', 'bt-red', 'Replaces'), document.createTextNode(' '), make('span', '', def!.replaces!));
    setPlain(apply.firstElementChild as HTMLElement, source.textContent?.replace('↻', '').trim() ?? '');
    apply.disabled = source.disabled || (!!preview && rolling && (preview.waiting || !preview.scene || !!preview.refusal));
    apply.classList.add('bt-waiting');
  }
  function unfold(next: boolean): void {
    open = next;
    toggle.setAttribute('aria-expanded', String(open));
    advanced.classList.toggle('bt-open', open);
    placedFor = '';
    place();
  }

  /** Brings the object into the part of the map the card leaves free, and the card beside it. */
  function centre(entity: Entity): void {
    const map = query('#map')!,
      area = room(),
      wide = area.right - area.left - element.offsetWidth - GAP,
      beside = wide > element.offsetWidth / 2,
      free = beside ? { ...area, right: area.left + wide } : { ...area, bottom: Math.max(area.top + 80, element.offsetTop - 10) };
    centreOnEntity(state, entity, Math.min(free.right - free.left, free.bottom - free.top) * 0.68);
    const { viewer } = state.client,
      x = map.clientWidth - (free.left + free.right) / 2,
      y = map.clientHeight - (free.top + free.bottom) / 2,
      at = state.client.groundAt(x, y, map.clientWidth, map.clientHeight);
    if (at) viewer.setView({ ...viewer.getView(), cx: at.x, cy: at.y });
    placedFor = '';
    place();
  }

  /** Before the next frame: measured once, whatever changed on the page since, instead of at every synchronisation. */
  let placing = 0;
  function placeSoon(): void {
    placing ||= requestAnimationFrame(() => {
      placing = 0;
      place();
    });
  }
  /** Beside the object, on the side with room; the map under it stays in sight. */
  function place(): void {
    const [entity] = chain;
    if (!entity || element.hidden) return;
    const area = room(),
      key = `${entity.kind}/${entity.town}/${entity.index}/${open}/${area.left}/${area.right}/${area.bottom}`;
    if (parked()) {
      element.style.maxHeight = `${Math.max(160, area.bottom - area.top)}px`;
      return;
    }
    if (placedFor === key) return;
    placedFor = key;
    const projection = state.client.viewer.projection(),
      at: [number, number] = [0, 0];
    let left = Infinity,
      right = -Infinity,
      top = Infinity;
    // A long road or a large wood is seen from where it was clicked.
    const near = entity.rings.flat(),
      points = near.length && (LEVELS.includes(entity.kind) || entity.kind === 'building') ? near : [entity.point];
    for (const point of points) {
      if (!projection.project(point.x, point.y, at)) continue;
      left = Math.min(left, at[0]);
      right = Math.max(right, at[0]);
      top = Math.min(top, at[1]);
    }
    const width = element.offsetWidth,
      fitsRight = right + GAP + width <= area.right,
      fitsLeft = left - GAP - width >= area.left;
    const network = entity.kind === 'road' || entity.kind === 'street';
    // Keep the entire stroke accessible. If the picked point itself is in
    // the lower left, use the other corner instead of covering it.
    const bottom = area.bottom - element.offsetHeight;
    const overPick = left < area.left + width + GAP && top > bottom - GAP;
    const x = network ? (overPick ? area.right - width : area.left) : fitsRight ? right + GAP : fitsLeft ? left - GAP - width : area.right - width;
    const from = Math.round(Math.max(area.left, Math.min(area.right - width, x))),
      title = query('.bt-title'),
      // On the left, under the title of the map.
      above = title && from < title.offsetLeft + title.offsetWidth ? Math.max(area.top, title.offsetTop + title.offsetHeight + 10) : area.top;
    element.style.left = `${from}px`;
    element.style.maxHeight = `${Math.round(area.bottom - above)}px`;
    const y = Math.max(above, Math.min(!network && Number.isFinite(top) ? top - 40 : area.bottom, area.bottom - element.offsetHeight));
    element.style.top = `${Math.round(y)}px`;
  }

  /** Shows the first of `next`: its form is opened (unless it already is), then summed up. */
  function show(next: readonly Entity[], openForm = true): void {
    const [entity] = next;
    if (!entity || !state.world) return close();
    if (chain[0]?.kind !== entity.kind) open = false;
    chain = next;
    // What was waiting is on this new map.
    if (world !== state.world) unapplied.delete(held());
    world = state.world;
    if (openForm && FORMS.has(entity.kind) && (entity.town !== undefined || entity.hit)) {
      opening = true;
      try {
        if (entity.kind === 'building') editors.building(entity);
        else if (entity.kind === 'settlement') editors.settlement(entity);
        else editors.subdivision(entity);
      } finally {
        opening = false;
      }
    } else if (entity.kind === LAND) {
      if (formShown()) actions.closeInspector();
      state.selectionOutline.set(entity.rings, landName(entity.index));
    }
    loan.take(inspector(), body);
    loan.take(query('#entity-sheet'), body);
    element.dataset.kind = entity.kind;
    element.hidden = false;
    redraw();
    scroll.scrollTop = 0;
  }
  function redraw(): void {
    empty();
    parts.replaceChildren();
    // What an area becomes comes before how it looks; a farm or a field: its actions first.
    if (BECOMES.has(chain[0].kind)) short.before(parts);
    else short.after(parts);
    empty = fillCard(parts, { kind: chain[0].kind, town: chain[0].town, chain });
    drawHouse();
    drawPath();
    drawShort();
    unfold(open);
  }
  /** The house of the map, or the one its changed settings will put there. */
  function drawHouse(): void {
    const hit = chain[0].kind === 'building' ? state.selectedBuilding : undefined,
      next = housePreview(state, hit);
    house.show(insideOf(state, chain[0]), state.settings.interiors);
    house.say(next && (next.refusal ?? words(next.waiting ? M.previewWait : M.previewReady)), !!next?.refusal);
  }
  window.addEventListener(HOUSE_PREVIEW_EVENT, () => {
    if (!active() || !chain.length) return;
    drawHouse();
    drawFoot();
    placeSoon();
  });
  /** The house of the card in the displayed world, by its own identity, when it no longer covers the point it was picked at. */
  function movedHouse({ hit, town, point }: Entity): { point: Vec2; hit: TownHit } | undefined {
    const id = (hit?.building as { nativeId?: string } | undefined)?.nativeId,
      buildings = town !== undefined && state.world ? townUrban(state.world, town)?.buildings : undefined;
    if (!hit || !id || !buildings) return undefined;
    const index = sameBody(buildings, hit.building, building => (building as { nativeId?: string }).nativeId === id);
    if (index < 0 || pointInRing(buildings[index].poly, point)) return undefined;
    return { point: inscribed(buildings[index].poly, buildings[index].courtyards ?? []).c, hit: { settlement: hit.settlement, index, building: buildings[index] } };
  }
  /** The displayed world changed: the same object, found again where it was. */
  function follow(): void {
    world = state.world;
    const [shown] = chain;
    if (!shown || !state.world) return;
    // The shape in hand was changed, or just removed: the card keeps it, with what can be done next.
    const shapes = landShapes(state, actions);
    if (shown.kind === LAND && shapes.active() && shapes.emptied()) return;
    if (shown.kind === LAND && shapes.active() && shapes.selected()) return drawShort();
    // Its boundary may have been pulled across the point it was picked at, and a house moved away from it.
    const moved = shown.kind === 'building' ? movedHouse(shown) : undefined,
      next = moved
        ? chainAt('building', moved.point, shown.town, moved.hit)
        : chainAt(shown.kind, shapeToolsOf(state)?.anchor(shown) ?? shown.point, shown.town, shown.kind === 'building' && state.selectedBuilding?.settlement === shown.town ? (state.selectedBuilding ?? undefined) : undefined);
    if (!next.length) return close();
    unapplied.delete(held());
    chain = next;
    redraw();
  }
  function sync(): void {
    if (!active() || !chain.length) return;
    if (world !== state.world) return follow();
    drawFoot();
    place();
  }
  function close(): void {
    const had = chain.length > 0;
    chain = [];
    empty();
    empty = () => {};
    house.show(undefined);
    element.hidden = true;
    if (formShown()) actions.closeInspector();
    query<HTMLButtonElement>('#entity-sheet .entity-sheet-close')?.click();
    if (!had) return;
    state.selectionOutline.set();
    // The shape that was in hand held the map: a click selects again.
    closed();
  }

  /** The click taken at the level asked: a quarter, a block… wherever in it; elsewhere what was clicked. */
  function atLevel(picked: readonly Entity[]): readonly Entity[] {
    const wanted = inHand() === 'select' ? pickLevel() : '',
      [first] = picked;
    if (!wanted || first.kind === wanted || first.town === undefined) return picked;
    // A click on the street takes the block, the lot or the house beside it.
    for (const reach of [0, 3, 7, 12])
      for (let i = 0; i < (reach ? 8 : 1); i++) {
        const angle = (i * Math.PI) / 4,
          next = chainAt(wanted, { x: first.point.x + reach * Math.cos(angle), y: first.point.y + reach * Math.sin(angle) }, first.town);
        if (next.length) return next;
      }
    return picked;
  }
  onPickLevel(() => {
    if (!active() || !chain.length || chain[0].town === undefined) return;
    const next = atLevel(chain);
    if (next[0].kind !== chain[0].kind) show(next);
  });
  onLanguageChange(() => active() && chain.length && redraw());
  window.addEventListener(SHEET_EVENT, event => {
    if (!active() || opening) return;
    const picked = (event as CustomEvent<readonly Entity[]>).detail;
    // After the sheet has finished drawing itself.
    if (picked.length) queueMicrotask(() => show(atLevel(picked)));
    else
      queueMicrotask(() => {
        if (chain.length && chain[0].kind !== LAND && !FORMS.has(chain[0].kind)) close();
      });
  });
  window.addEventListener(EMPTY_PICK_EVENT, event => {
    const point = (event as CustomEvent<Vec2>).detail,
      // The ground is taken by the arrow alone: a tool that asks for a house or a name leaves it.
      found = active() && ['select', 'new'].includes(inHand()) ? landAt(point) : [];
    if (!found.length) return;
    event.preventDefault();
    show(found);
  });
  // A click elsewhere puts the shape down first: the click then selects what is there.
  let down = [0, 0];
  // The full interface has its own level of selection: left on one, it would answer in place of the level chosen here.
  const everyLevel = (): void => {
    const other = query<HTMLSelectElement>('#inspect-target');
    if (active() && other) other.value = 'any';
  };
  window.addEventListener(
    'pointerdown',
    event => {
      down = [event.clientX, event.clientY];
      everyLevel();
    },
    true,
  );
  window.addEventListener(
    'click',
    event => {
      if (!active() || chain[0]?.kind !== LAND || event.target !== state.canvas || state.busy || Math.hypot(event.clientX - down[0], event.clientY - down[1]) > 4) return;
      const tool = landShapes(state, actions);
      if (!tool.active() || tool.drawing()) return;
      close();
      if (document.body.dataset.betaPointer === 'select') press('#select-tool');
    },
    true,
  );
  // Another height or width of the window: the card fits it again, once the bars have moved.
  window.addEventListener('resize', () => active() && requestAnimationFrame(place));
  // A farm or a town being moved: the map is needed whole, once the tool has taken what was selected.
  window.addEventListener('v2-edit-mode', event => active() && chain.length && ['placement', 'town-move'].includes((event as CustomEvent<string>).detail) && queueMicrotask(close));
  // The page opens a form by itself: from the list of places, a name, a run that ends, a part of the form.
  window.addEventListener('v2-inspector-open', event => {
    if (!active() || opening) return;
    // The end of an edit made with another tool brings no card: that tool keeps the map.
    if (editingTown() || !['select', 'building', 'new', 'more', 'wall', 'town'].includes(inHand())) return queueMicrotask(() => formShown() && actions.closeInspector());
    const { key, scope } = (event as CustomEvent<{ key: string; scope: string }>).detail,
      [held] = chain;
    // The end of a run opens the form of its town: the wall that was pulled stays the one in hand.
    if (state.busy && held && scope === 'settlement' && held.town === key && !FORMS.has(held.kind) && held.kind !== LAND) {
      const next = chainAt(held.kind, held.point, key);
      if (next[0]?.kind === held.kind) {
        // The page's sheet closes on the same event, and the card with it: after that.
        setTimeout(() => {
          actions.closeInspector();
          state.selectionOutline.set(next[0].rings, entityLabel(next[0], input()));
          shapeToolsOf(state)?.select(selectionOfEntity(state, next[0]));
          show(next, false);
        });
        return;
      }
    }
    // The house in hand is gone: its lot is what stands there now.
    if (held?.kind === 'building' && scope === 'settlement' && held.town === key && world !== state.world) {
      const [lot, ...above] = chainAt('parcel', held.point, key);
      if (lot) return queueMicrotask(() => show([lot, ...above]));
    }
    queueMicrotask(() => {
      const hit = scope === 'house' ? (state.selectedBuilding ?? undefined) : undefined,
        ring = hit?.building.poly,
        place = state.world?.settlements?.find(each => each.key === key),
        point = ring ? { x: ring.reduce((sum, p) => sum + p.x, 0) / ring.length, y: ring.reduce((sum, p) => sum + p.y, 0) / ring.length } : (state.selectedSubdivision?.point ?? place?.core ?? place?.center);
      if (point && formShown()) show(chainAt((scope === 'house' ? 'building' : scope) as EntityKind, point, key, hit), false);
    });
  });
  // The form is rebuilt or closed by the page (an undo, a run, a click elsewhere).
  const form = inspector();
  let queued = false;
  if (form)
    new MutationObserver(changes => {
      if (!active() || queued || !chain.length || opening) return;
      if (!changes.some(change => change.target === form || (change.target as HTMLElement).id === 'building-inspector' || (change.target as HTMLElement).id === 'house-native-controls')) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        if (!chain.length) return;
        if (!formShown() && FORMS.has(chain[0].kind)) close();
        else if (world === state.world) drawShort();
      });
    }).observe(form, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true });
  onSlotsChange(() => active() && chain.length > 0 && redraw());
  return { element, sync, close };
}
const KINDS: Record<string, string> = {
  building: 'House',
  parcel: 'Lot',
  block: 'Block',
  quarter: 'Quarter',
  settlement: 'Town',
  wall: 'Wall',
  gate: 'Gate',
  tower: 'Tower',
  moat: 'Moat',
  fort: 'Fort',
  road: 'Road',
  street: 'Street',
  bridge: 'Bridge',
  river: 'River',
  lake: 'Lake',
  sea: 'Sea',
  harbour: 'Harbour',
  farm: 'Farm',
  isolated: 'Isolated building',
  land: 'Land use',
};
