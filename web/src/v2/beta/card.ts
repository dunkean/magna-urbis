/**
 * The card of the selected object, beside it on the map: its address (house, lot, block, quarter, town, map), then its
 * settings. The page's sheet (page/entitySheet.ts) and inspectors do the work; the card holds them, borrowed, and
 * adds the parts other modules register (slots.ts).
 */
import type { PageActions, PageState } from '../page/contract';
import type { Entity, EntityKind } from '../entityPick';
import { entityLabel } from '../entityFacts';
import { entityEditors, SHEET_EVENT } from '../page/entitySheet';
import { line, make, query, setPlain, setText, square } from './dom';
import type { Loan } from './loan';
import { fillCard } from './slots';

const INSPECTED = new Set<EntityKind>(['building', 'parcel', 'block', 'quarter', 'settlement']);
const LEVELS: EntityKind[] = ['settlement', 'quarter', 'block', 'parcel'];
const GAP = 26;

export interface Card {
  element: HTMLElement;
  sync(): void;
  close(): void;
  lend(): void;
}
export function mountCard(state: PageState, actions: PageActions, loan: Loan, active: () => boolean, room: () => { left: number; top: number; right: number; bottom: number }): Card {
  const element = make('aside', 'bt-pane bt-card'),
    path = make('nav', 'bt-path'),
    parts = make('div', 'bt-card-parts'),
    body = make('div', 'bt-card-body');
  element.id = 'beta-card';
  element.hidden = true;
  const head = make('header');
  head.append(
    path,
    square('close', 'Close', () => close()),
  );
  element.append(head, parts, body);
  const editors = entityEditors(state, actions);
  let chain: readonly Entity[] = [],
    empty = (): void => {},
    opening = false,
    placedFor: Entity | undefined;

  const input = () => ({ world: state.world!, settings: state.settings, reachedPopulation: actions.reachedPopulation });
  function drawPath(): void {
    const parents = chain.slice(1).filter(entity => LEVELS.includes(entity.kind)),
      nodes: Node[] = [];
    const whole = make('button', '', 'Map');
    whole.onclick = close;
    nodes.push(whole);
    for (const entity of [...parents].reverse()) {
      const link = make('button');
      setPlain(link, entityLabel(entity, input()));
      link.onclick = () => show(chain.slice(chain.indexOf(entity)));
      nodes.push(line('right'), link);
    }
    if (chain[0]) {
      const here = make('b');
      setPlain(here, entityLabel(chain[0], input()));
      nodes.push(line('right'), here);
    }
    path.replaceChildren(...nodes);
  }
  /** Beside the object, on the side with room; the map under it stays in sight. */
  function place(): void {
    const [entity] = chain;
    if (!entity || element.hidden || placedFor === entity) return;
    placedFor = entity;
    const area = room(),
      projection = state.client.viewer.projection(),
      at: [number, number] = [0, 0];
    let left = Infinity,
      right = -Infinity,
      top = Infinity;
    for (const point of entity.rings.flat().length ? entity.rings.flat() : [entity.point]) {
      if (!projection.project(point.x, point.y, at)) continue;
      left = Math.min(left, at[0]);
      right = Math.max(right, at[0]);
      top = Math.min(top, at[1]);
    }
    const width = element.offsetWidth,
      fitsRight = right + GAP + width <= area.right,
      fitsLeft = left - GAP - width >= area.left;
    const x = fitsRight ? right + GAP : fitsLeft ? left - GAP - width : area.right - width;
    element.style.left = `${Math.round(Math.max(area.left, Math.min(area.right - width, x)))}px`;
    const y = Math.max(area.top, Math.min(Number.isFinite(top) ? top - 40 : area.top, area.bottom - Math.min(element.scrollHeight, area.bottom - area.top)));
    element.style.top = `${Math.round(y)}px`;
    element.style.maxHeight = `${Math.round(area.bottom - y)}px`;
  }
  function show(next: readonly Entity[]): void {
    const [entity] = next;
    if (!entity || !state.world) return close();
    chain = next;
    empty();
    parts.replaceChildren();
    empty = fillCard(parts, { kind: entity.kind, town: entity.town, chain });
    if (INSPECTED.has(entity.kind) && (entity.town !== undefined || entity.hit)) {
      opening = true;
      try {
        if (entity.kind === 'building') editors.building(entity);
        else if (entity.kind === 'settlement') editors.settlement(entity);
        else editors.subdivision(entity);
      } finally {
        opening = false;
      }
    }
    lend();
    element.dataset.kind = entity.kind;
    drawPath();
    sync();
    body.scrollTop = 0;
  }
  function lend(): void {
    loan.take(query('#inspector'), body);
    loan.take(query('#entity-sheet'), body);
  }
  function sync(): void {
    if (!active()) return;
    const inspector = query('#inspector'),
      sheet = query('#entity-sheet'),
      filled = (!!inspector && !inspector.hidden) || (!!sheet && !sheet.hidden);
    if (filled) lend();
    if (element.hidden === filled) {
      element.hidden = !filled;
      placedFor = undefined;
    }
    if (!filled) {
      chain = [];
      empty();
      empty = () => {};
    } else if (!chain.length) {
      // Opened from the list of places: the card has no object under the pointer to stand beside.
      element.dataset.kind = 'settlement';
      setText(path.appendChild(make('b')), '');
      path.replaceChildren();
      const area = room();
      Object.assign(element.style, { left: `${area.left}px`, top: `${area.top}px`, maxHeight: `${area.bottom - area.top}px` });
    }
    place();
  }
  function close(): void {
    if (!query('#inspector')?.hidden) actions.closeInspector();
    query<HTMLButtonElement>('#entity-sheet .entity-sheet-close')?.click();
    state.selectionOutline.set();
    chain = [];
    sync();
  }
  window.addEventListener(SHEET_EVENT, event => {
    if (!active() || opening) return;
    const picked = (event as CustomEvent<readonly Entity[]>).detail;
    // After the sheet has finished drawing itself.
    if (picked.length) queueMicrotask(() => show(picked));
    else queueMicrotask(sync);
  });
  const inspector = query('#inspector');
  if (inspector) new MutationObserver(() => active() && sync()).observe(inspector, { attributes: true, attributeFilter: ['hidden'] });
  return { element, sync, close, lend };
}
