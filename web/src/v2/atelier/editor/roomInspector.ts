/** Inspector of the chosen room: use, furniture, access, and the decision on an addition. */
import type { PlanStorey } from '../../interiors/contract';
import type { FloorLook } from '../../interiors/floors';
import { displayRoutes } from '../accessGraph';
import { fittings, floorChoices, fr, t } from '../catalogue';
import { button, el, field, row, select } from '../controls';
import { repairPartitions } from '../joinAccess';
import { accessProblem } from '../joinReview';
import { incoming } from '../planOpenings';
import { clearRoom, functionsOf, refurnish, roomUse, turnItem } from '../roomEdit';
import { inRoom, lightenRoom } from '../roomFurnish';
import { roomLabel } from '../roomLabels';
import { board } from './boardView';
import { changeMode, go, pickRoom, setTool } from './edits';
import { showView } from './header';
import { heading, panel, root, screenSize, tell } from './page';
import { undecorate, update } from './planning';
import { refresh } from './refresh';
import { current, doc, ground, title } from './session';
import { state } from './state';

export function showRoom() {
  const index = state.selectedRoom;
  if (index === undefined || !state.plan) return;
  const storey = state.plan.storeys[current().level],
    room = storey?.rooms[index];
  if (!room) return;
  const revise = (apply: (s: PlanStorey) => void) => {
    update((_, l) => {
      const copy = structuredClone(storey);
      apply(copy);
      l.fixed = undecorate(l, copy);
    });
  };
  const populate = (id?: string) => {
    const notes: string[] = [];
    state.selectedItem = undefined;
    update((d, l, s) => {
      const copy = structuredClone(storey);
      if (id) Object.assign(copy.rooms[index], roomUse(id));
      notes.push(...refurnish(copy, index, d.seed + s.level));
      l.fixed = undecorate(l, copy);
    }, notes);
  };
  const group = el('section', 'chosen-room');
  group.append(
    heading(t('Pièce choisie', 'Selected room') + ' · ' + room.area.toFixed(1) + ' m²'),
    select<string>(t('Pièce', 'Room'), functionsOf(state.plan), room.purpose ?? room.kind, populate),
    select<FloorLook | 'auto'>(t('Sol', 'Flooring'), floorChoices, room.floor ?? 'auto', value => revise(s => (s.rooms[index].floor = value === 'auto' ? undefined : value))),
  );
  const contents = (storey.furniture ?? []).flatMap((f, i) => (inRoom(storey, index, f) ? [i] : []));
  const id = state.selectedItem;
  const item = id === undefined ? undefined : storey.furniture?.[id];
  group.append(
    heading(t('Mobilier', 'Furniture') + ' · ' + contents.length),
    row(
      button(t('Remeubler', 'Refurnish'), () => populate()),
      button(
        t('Alléger', 'Thin out'),
        () =>
          revise(s => {
            if (!lightenRoom(s, index, room.furnishingSeed ?? doc().seed)) throw Error(t('Il ne reste que les équipements indispensables ou protégés.', 'Only required or protected items remain.'));
            state.selectedItem = undefined;
          }),
        false,
        t('Retirer un meuble facultatif au hasard', 'Remove one optional item at random'),
      ),
      button(t('Vider', 'Clear'), () =>
        revise(s => {
          state.selectedItem = undefined;
          clearRoom(s, index);
        }),
      ),
    ),
    el('small', '', t('Les objets épinglés restent en place. Cliquez sur un objet du plan pour le modifier.', 'Pinned items stay in place. Click an item in the plan to edit it.')),
  );
  if (contents.length) {
    const labels: Record<string, string> = { '-1': t('Choisir un objet', 'Pick an item') };
    contents.forEach((i, j) => {
      const f = storey.furniture![i];
      labels[i] = j + 1 + ' · ' + ((fittings as Record<string, string>)[f.kind] ?? f.kind) + (f.pinned ? ' ◆' : '');
    });
    group.append(
      select<string>(t('Objet', 'Item'), labels, String(id !== undefined && contents.includes(id) ? id : -1), value => {
        state.selectedItem = +value >= 0 ? +value : undefined;
        refresh();
      }),
    );
  }
  if (id !== undefined && item && contents.includes(id)) {
    group.append(
      row(
        button(item.pinned ? t('Détacher', 'Unpin') : t('Épingler', 'Pin'), () => revise(s => (s.furniture![id].pinned = !item.pinned)), !!item.pinned),
        button(t('Retirer', 'Remove'), () =>
          revise(s => {
            s.furniture!.splice(id, 1);
            state.selectedItem = undefined;
          }),
        ),
      ),
      row(
        ...[15, 90].map(angle => button('↻ ' + angle + '°', () => revise(s => turnItem(s, index, s.furniture![id], (angle * Math.PI) / 180)))),
        button(t('Déplacer', 'Move'), () => setTool('move')),
      ),
    );
  }
  panel.append(group);
}

export function roomFinder() {
  const value = state.plan;
  if (!value) return;
  const { nodes, review } = displayRoutes(value, ground());
  if (!nodes.length) return;
  const list = el('select');
  list.add(new Option(t('Trouver une pièce…', 'Find a room…'), ''));
  const group = (label: string, items: typeof nodes) => {
    if (!items.length) return;
    const g = el('optgroup');
    g.label = label;
    for (const n of items) {
      const room = roomLabel(value, n.room, fr);
      const option = new Option((review.has(n) ? '⚠ ' : '') + room + ' · ' + title(n.level) + ' · ' + Math.round(n.room.area) + ' m²', n.level + '/' + n.index);
      g.append(option);
    }
    list.append(g);
  };
  group(t('Accès à vérifier', 'Check access'), [...review]);
  for (const i of doc().levels.keys())
    group(
      title(i),
      nodes.filter(n => n.level === i && !review.has(n)),
    );
  if (state.selectedRoom !== undefined) list.value = current().level + '/' + state.selectedRoom;
  list.onchange = () => {
    if (!list.value) return;
    const [level, index] = list.value.split('/').map(Number);
    const target = nodes.find(n => n.level === level && n.index === index)!;
    state.showAccess = review.has(target) || state.showAccess;
    if (root.dataset.view === 'model') showView(screenSize.matches ? 'plan' : 'both');
    go(level);
    state.tool = 'pickRoom';
    pickRoom(index);
    board.fit(state.showAccess ? undefined : target.room.outline);
  };
  panel.append(field(nodes.length + t(' pièces', ' rooms') + (review.size ? '  ·  ' + review.size + t(' accès à vérifier', ' routes to check') : ''), list));
}
export function joinInspector(scope: HTMLElement) {
  const index = current().level;
  const area = el('div', 'access-note');
  area.setAttribute('role', 'status');
  const cancel = button(t('Abandonner', 'Discard'), () => {
    state.pendingJoin = undefined;
    refresh();
  });
  if (state.pendingJoin) {
    area.classList.add('access-blocked');
    area.append(
      el('strong', '', state.pendingJoin.report.cut ? t('Découpe en attente', 'Cut pending') : t('Ajout en attente', 'Addition pending')),
      el('p', '', state.pendingJoin.advice.message),
      ...(state.pendingJoin.report.affectedLevel === undefined ? [] : [el('p', '', t('Accès compromis à un autre niveau — ', 'Access affected on another floor — ') + title(state.pendingJoin.report.affectedLevel))]),
      ...(state.pendingJoin.advice.hint ? [el('p', 'threshold-key', t('Le trait vert indique un seuil libre sur le mur actuel.', 'The green line shows a free threshold on the current wall.'))] : []),
      row(cancel, button(t('Garder et corriger', 'Keep and edit'), state.pendingJoin.keep)),
    );
    panel.prepend(area);
    return;
  }
  if (!state.plan?.storeys[index]?.checkedAccess) return;
  if (state.showAccess && state.layout && state.tool === 'pickRoom') {
    const { nodes, floors, review } = displayRoutes(state.plan, ground());
    const selected = floors[index][state.selectedRoom ?? -1];
    const key = (n: (typeof nodes)[number]) => n.level + '/' + n.index;
    const start = el('select');
    start.add(new Option(t('Entrée ou cour', 'Entrance or courtyard'), ''));
    for (const n of nodes) {
      const label = roomLabel(state.plan, n.room, fr) + ' · ' + title(n.level) + ' · ' + Math.round(n.room.area) + ' m²';
      start.add(new Option(label, key(n)));
    }
    start.value = state.routeStart;
    start.onchange = () => {
      state.routeStart = start.value;
      refresh();
    };
    const defects = nodes.filter(n => review.has(n));
    const issue = selected ? review.has(selected) || !state.inspectedJourney?.rooms.length : defects.length > 0;
    if (issue) area.classList.add('access-blocked');
    area.append(el('strong', '', issue ? t('Accès à corriger', 'Check access') : t('Trajet', 'Route')));
    area.append(field(t('Depuis', 'From'), start));
    area.append(
      el(
        'p',
        '',
        selected
          ? review.has(selected)
            ? accessProblem(state.plan, selected)
            : state.inspectedJourney?.text || t('Aucun trajet adapté entre ces deux pièces.', 'No suitable route between these rooms.')
          : t('Choisissez une pièce pour voir le chemin. Les pièces sans accès adapté sont en rouge.', 'Pick a room to trace its route. Red marks unsuitable access.'),
      ),
    );
    if (defects.length && (defects.length > 1 || defects[0] !== selected)) {
      const next = defects[(defects.findIndex(n => n === selected) + 1) % defects.length];
      const label = defects.length === 1 ? t('Repérer le problème', 'Find issue') : t('Problème suivant', 'Next issue');
      area.append(
        button(label + ' · ' + title(next.level), () => {
          state.routeStart = '';
          if (next.level !== index) go(next.level);
          pickRoom(next.index);
          board.fit();
        }),
      );
    }
    if (floors[index].some(n => review.has(n))) {
      area.append(
        button(
          t('Relier les pièces', 'Connect rooms'),
          () => {
            if (!state.plan || state.busy) return;
            const repair = repairPartitions(state.plan.storeys[index], index - ground(), incoming(state.plan.storeys, index, ground()));
            if (!repair.added) {
              tell(t('Aucun seuil libre vers une circulation. Déplacez une cloison ou dégagez le passage.', 'No clear doorway to a passage. Move a partition or clear the approach.'));
              return;
            }
            if (update((_, l) => (l.fixed = undecorate(l, repair.storey)))) {
              tell(t(`Portes ajoutées · ${repair.added}`, `Doors added · ${repair.added}`));
            }
          },
          false,
          t('Ajoute des portes intérieures sans modifier les cloisons ni les meubles.', 'Add interior doors and keep partitions and furnishings in place.'),
        ),
      );
    }
    scope.after(area);
  } else if (state.lastJoin?.level === index && !state.roofMode && !state.layout && state.lastJoin.doors.length) {
    const report = state.lastJoin;
    const count = report.doors.length;
    const summary = count === 1 ? t('1 porte ajoutée ou déplacée', '1 new or moved door') : t(`${count} portes ajoutées ou déplacées`, `${count} new or moved doors`);
    const focus = button(t('Voir le trajet', 'Trace route'), () => {
      state.showAccess = true;
      changeMode(true);
      pickRoom(report.target);
      board.fit();
    });
    const outside = !report.cut && index === ground() && report.doors.some(d => d.rooms[0] === report.target && d.rooms[1] === null && d.courtDoor);
    area.append(el('strong', '', outside ? t('Accès par l’extérieur', 'Outdoor access') : report.cut ? t('Accès ajustés', 'Access updated') : report.passages ? t('Passage aménagé', 'Passage created') : t('Extension reliée', 'Wing connected')), el('p', '', summary), focus);
    scope.after(area);
  }
}
