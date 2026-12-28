import './atelier.css';
import { saveFile, fileName } from '../battlemap/dom';
import { createBoard } from './board';
import { createScene } from './scene';
import { propose } from './propose';
import { townDesign } from './massing';
import services from '../../../../rust/crates/core/src/urban/services.json';
import { familyOf, isSite } from '../interiors/families';
import { editPlan } from './edit';
import { setFacade } from './facade';
import { area, combine, transform, validateDesign } from './geometry';
import { Journal, draftKey, example, level, part, readDesign, transferKey, type Snapshot } from './document';
import { t, fr, uses, cultures, rooms, roofs, fittings } from './catalogue';
import { el, row, icon, button, field, select, number, commands } from './controls';
import type { Design, InteriorPlan, Operation, Part, Shape, Roof, Level } from './types';
import type { Tool, EditOptions } from './tools';

const root = el('main', 'atelier');
document.documentElement.lang = fr ? 'fr' : 'en';
document.title = t('Atelier des bâtiments', 'Building workshop') + ' · Magna Urbis';
document.querySelector('#app')!.append(root);
const header = el('header'),
  brand = el('strong', 'brand', 'Magna Urbis'),
  name = el('input', 'name'),
  tools = el('div', 'tools'),
  planBox = el('section', 'drawing'),
  viewBox = el('section', 'model'),
  planCanvas = el('canvas'),
  volume = el('canvas'),
  panel = el('aside'),
  floors = el('nav', 'floors'),
  status = el('footer'),
  help = el('span'),
  info = el('span', 'measure'),
  warning = el('div', 'warning'),
  notice = el('div', 'notice'),
  progress = el('span', 'waiting'),
  cutButton = button('', () => {
    cut = !cut;
    refresh();
  }),
  views = el('div', 'views'),
  paperTools = el('div', 'viewport-tools'),
  modelTools = el('div', 'viewport-tools'),
  mode = el('div', 'modes'),
  file = el('input'),
  library = el('select', 'library');
const undo = icon('undo', t('Annuler', 'Undo') + ' (Ctrl+Z)', () => travel(true)),
  redo = icon('redo', t('Rétablir', 'Redo') + ' (Ctrl+Y)', () => travel(false));
const fileButton = button(t('Ouvrir', 'Open'), () => file.click());
const save = button(t('Enregistrer', 'Save'), () => download());
const viewSwitch = button('3D', () => {
  root.classList.toggle('view3d');
  viewSwitch.textContent = root.classList.contains('view3d') ? 'Plan' : '3D';
});
viewSwitch.className = 'switch';
save.className = 'primary';
file.type = 'file';
file.accept = '.json,.mub';
file.hidden = true;
name.maxLength = 100;
name.setAttribute('aria-label', t('Nom du bâtiment', 'Building name'));
library.setAttribute('aria-label', t('Bibliothèque locale', 'Local library'));
header.append(brand, name, undo, redo, viewSwitch, library, fileButton, file, save);
planCanvas.setAttribute('aria-label', t('Plan modifiable', 'Editable plan'));
volume.setAttribute('aria-label', t('Aperçu 3D', '3D preview'));
views.append(planBox, viewBox);
planBox.append(planCanvas, paperTools, info);
viewBox.append(volume, modelTools, progress);
status.append(help);
warning.setAttribute('role', 'status');
notice.setAttribute('role', 'status');
root.append(header, mode, tools, views, panel, floors, status, notice);
document.querySelector('#boot-splash')?.remove();

let timer: number | undefined;
function tell(message: unknown) {
  notice.textContent = message instanceof Error ? message.message : String(message);
  clearTimeout(timer);
  timer = window.setTimeout(() => (notice.textContent = ''), 5500);
}
function safely(run: () => void) {
  try {
    run();
  } catch (error) {
    tell(error);
  }
}
const storage = sessionStorage.getItem(transferKey) || sessionStorage.getItem('mu-atelier:copy-tab') ? sessionStorage : localStorage;
function initial() {
  try {
    const transfer = sessionStorage.getItem(transferKey);
    if (transfer) {
      sessionStorage.removeItem(transferKey);
      sessionStorage.setItem('mu-atelier:copy-tab', '1');
      return readDesign(transfer);
    }
    const draft = storage.getItem(draftKey);
    if (draft) return readDesign(draft);
  } catch (e) {
    tell(e);
  }
  return example(fr);
}
const first = initial(),
  journal = new Journal({ design: first, level: 0, selected: first.levels[0].parts[0]?.id });
let lotWidth = 24,
  lotDepth = 18,
  proposing = false;
async function suggest() {
  const before = current();
  if (proposing || (doc().levels.some(l => l.fixed) && !confirm(t('Créer de nouveaux volumes à la place des plans protégés ? Cette action est annulable.', 'Replace the locked plans with new volumes? You can undo this.')))) return;
  proposing = true;
  renderPanel();
  try {
    const generated = await townDesign(before.design, lotWidth, lotDepth);
    if (current() === before) replace(validateDesign(generated));
  } catch (e) {
    tell(e);
  } finally {
    proposing = false;
    renderPanel();
  }
}
const current = () => journal.now,
  doc = () => current().design,
  floor = () => doc().levels[current().level],
  chosen = () => floor().parts.find(p => p.id === current().selected);
let plan: InteriorPlan | undefined,
  tool: Tool = 'select',
  operation: Operation | 'add' = 'add',
  cut = false,
  snap = 0.5,
  labels = true,
  layout = false,
  busy = false;
let options: EditOptions = { room: 'hall', furniture: 'table', width: 1, angle: 0, french: fr };
let facadeCount = 3,
  wholeFacade = false;
let scene: ReturnType<typeof createScene> | undefined;
const lift = el('button', 'lift');
lift.title = t('Glissez verticalement pour régler la hauteur du niveau', 'Drag vertically to set the floor height');
lift.hidden = true;
viewBox.append(lift);
let raising: { start: number; height: number; current: number; px: number; level: Level } | undefined;
let pixelsPerMetre = 30;
safely(() => {
  scene = createScene(volume, project => {
    const l = floor(),
      parts = chosen() ? [chosen()!] : l.parts;
    const height = raising?.current ?? l.height;
    const top =
      doc()
        .levels.slice(0, current().level)
        .reduce((s, l) => s + l.height, 0.15) + height;
    const corners = parts
      .flatMap(p => p.outer)
      .map(p => ({ p, at: project(p, top) }))
      .filter(a => a.at.every(Number.isFinite));
    const anchor = corners.sort((a, b) => b.at[0] - a.at[0])[0];
    if (!anchor || layout || busy || plan?.storeys[current().level]?.wall === 0) {
      lift.hidden = true;
      return;
    }
    const [x, y] = anchor.at;
    pixelsPerMetre = Math.max(15, Math.abs(y - project(anchor.p, top - 1)[1]));
    lift.style.left = Math.max(4, Math.min(volume.clientWidth - 80, x + 6)) + 'px';
    lift.style.top = Math.max(50, Math.min(volume.clientHeight - 44, y - 16)) + 'px';
    lift.textContent = '↕ ' + height.toFixed(1) + ' m';
    lift.hidden = false;
  });
});
lift.onpointerdown = e => {
  if (!plan || busy || e.button !== 0) return;
  lift.setPointerCapture(e.pointerId);
  const height = floor().height;
  raising = { start: e.clientY, height, current: height, level: floor(), px: pixelsPerMetre };
};
lift.onpointermove = e => {
  if (!raising || !scene || !plan || raising.level !== floor()) return;
  const h = Math.min(15, Math.max(2.2, Math.round((raising.height + (raising.start - e.clientY) / raising.px) * 10) / 10));
  if (h === raising.current) return;
  raising.current = h;
  const preview = { ...doc(), levels: doc().levels.map(l => (l === floor() ? { ...l, height: h } : l)) };
  scene.update(preview, plan, cut ? current().level : -1);
};
lift.onpointerup = () => {
  const drag = raising;
  raising = undefined;
  if (drag?.level === floor()) update((_, l) => (l.height = drag.current));
};
lift.onlostpointercapture = () => {
  if (raising) {
    raising = undefined;
    refresh();
  }
};
lift.onkeydown = e => {
  if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
    e.preventDefault();
    update((_, l) => (l.height = Math.min(15, Math.max(2.2, Math.round((l.height + (e.key === 'ArrowUp' ? 0.1 : -0.1)) * 10) / 10))));
  }
};
if (!scene) viewBox.append(el('p', 'no3d', t('Aperçu 3D indisponible. Le plan reste modifiable.', '3D unavailable. You can still edit the plan.')));
const board = createBoard(planCanvas, {
  select(id) {
    current().selected = id;
    refresh();
  },
  draw(shape) {
    safely(() => addShape(shape));
  },
  change(id, shape) {
    safely(() => changeShape(id, shape));
  },
  entrance(at) {
    if (current().level !== 0 || floor().fixed) return tell(t('Sélectionnez un rez-de-chaussée déverrouillé.', 'Select an unlocked ground floor.'));
    update(d => (d.entrance = at));
    setTool('select');
  },
  edit(kind, from, to) {
    if (!plan || busy) return;
    safely(() => {
      const previous = plan!;
      const revised = kind === 'window' && wholeFacade ? setFacade(previous, current().level, from, facadeCount, options.width, fr) : editPlan(previous, current().level, kind, from, to, options);
      update(d =>
        revised.storeys.forEach((s, i) => {
          if (JSON.stringify(s) !== JSON.stringify(previous.storeys[i])) d.levels[i].fixed = s;
        }),
      );
    });
  },
  hint(text) {
    help.textContent = text || commands[tool][1];
  },
});
const title = (i: number) => (i === 0 ? t('RDC', 'Ground') : t('Étage ', 'Floor ') + i);
function update(fn: (d: Design, l: Level, s: Snapshot) => void) {
  safely(() => {
    const next = structuredClone(current());
    fn(next.design, next.design.levels[next.level], next);
    next.design = validateDesign(next.design);
    if (JSON.stringify(next.design) === JSON.stringify(doc())) return;
    journal.commit(next);
    changed();
  });
}
function changed(fit = false) {
  lift.hidden = true;
  board.cancel();
  plan = undefined;
  warning.textContent = '';
  busy = true;
  safely(() => storage.setItem(draftKey, JSON.stringify(doc())));
  refresh();
  if (fit) board.fit();
  void journal
    .compute(propose)
    .then(value => {
      if (!value) return;
      plan = value.plan;
      busy = false;
      warning.textContent = [...new Set(value.warnings)].join(' ');
      refresh();
      if (fit) scene?.reset();
    })
    .catch(e => {
      busy = false;
      warning.textContent = String(e);
      refresh();
    });
}
function travel(back: boolean) {
  if (journal.travel(back)) changed();
}
function replace(d: Design) {
  journal.commit({ design: d, level: 0, selected: d.levels[0].parts[0]?.id });
  layout = false;
  tool = 'select';
  operation = 'add';
  cut = false;
  changed(true);
}
function setTool(next: Tool) {
  board.cancel();
  tool = next;
  refresh();
}
function unlocked() {
  if (!floor().fixed) return true;
  tell(t('Plan protégé. Déverrouillez le niveau pour redessiner son contour.', 'Locked layout. Unlock this floor before changing its outline.'));
  return false;
}
function addShape(shape: Shape) {
  if (!unlocked()) return;
  update((_, l, s) => {
    const parts = l.parts;
    if (operation === 'add' || !parts.length) {
      if (parts.length && combine(parts, [shape], 'intersection').some(a => area(a) > 0.001)) throw Error(t('Les surfaces se chevauchent. Choisissez Union ou Retrait.', 'Overlapping outlines. Choose Union or Subtract.'));
      const p = part(shape);
      parts.push(p);
      s.selected = p.id;
    } else {
      const picked = chosen();
      const targets = picked ? [picked] : parts;
      const result = combine(targets, [shape], operation);
      if (!result.length) throw Error(t('Cette opération effacerait toute la sélection.', 'This would remove the selection.'));
      const created = result.map((a, i) => ({ ...part(a, picked), ...(i === 0 && picked ? { id: picked.id } : {}) }));
      const others = picked ? parts.filter(p => p.id !== picked.id) : [];
      if (others.length && combine(others, created, 'intersection').some(a => area(a) > 0.001)) throw Error(t('La sélection empiète sur un autre volume.', 'Another volume overlaps the selection.'));
      l.parts = [...others, ...created];
      s.selected = created[0].id;
    }
  });
}
function changeShape(id: string, shape: Shape) {
  if (!unlocked()) return;
  update((_, l) => {
    const others = l.parts.filter(p => p.id !== id);
    if (others.length && combine(others, [shape], 'intersection').some(a => area(a) > 0.001)) throw Error(t('Deux volumes se chevauchent.', 'Volumes overlap.'));
    const p = l.parts.find(p => p.id === id)!;
    p.outer = shape.outer;
    p.holes = shape.holes;
  });
}
function remove() {
  if (layout || !chosen() || !unlocked()) return;
  update((_, l, s) => {
    l.parts = l.parts.filter(p => p.id !== s.selected);
    s.selected = undefined;
  });
}
function go(i: number) {
  board.cancel();
  current().level = i;
  current().selected = doc().levels[i].parts[0]?.id;
  if (layout) cut = true;
  refresh();
}
function ascend(copy: 'empty' | 'selected' | 'all') {
  update((d, l, s) => {
    const parts = (copy === 'empty' ? [] : copy === 'selected' ? l.parts.filter(p => p.id === s.selected) : l.parts).map(p => part(p, p));
    const upper = level(parts, l.height);
    d.levels.splice(++s.level, 0, upper);
    s.selected = parts[0]?.id;
  });
  layout = false;
  tool = 'select';
  operation = 'add';
  cut = false;
  refresh();
}
function deleteLevel() {
  if (doc().levels.length < 2 || !confirm(t('Supprimer ce niveau et son plan ?', 'Delete this floor and its layout?'))) return;
  update((d, _, s) => {
    d.levels.splice(s.level, 1);
    s.level = Math.min(s.level, d.levels.length - 1);
    s.selected = d.levels[s.level].parts[0]?.id;
  });
}
function changeRoof(patch: Partial<Part>) {
  update((_, l, s) => {
    for (const p of l.parts) if (!s.selected || s.selected === p.id) Object.assign(p, patch);
  });
}
function libraryList() {
  library.replaceChildren(new Option(t('Bibliothèque', 'Library'), ''), new Option(t('Nouveau · vide', 'New · blank'), 'blank'), new Option(t('Exemple · auberge', 'Sample · inn'), 'inn'), new Option(t('Garder une copie', 'Keep a copy'), 'keep'));
  safely(() => {
    for (const k of Object.keys(localStorage)
      .filter(k => k.startsWith('mu-atelier:item:'))
      .sort())
      library.add(new Option(k.slice('mu-atelier:item:'.length), k));
  });
}
library.onchange = () =>
  safely(() => {
    const k = library.value;
    library.value = '';
    if (k === 'blank' || k === 'inn') replace(example(fr, k === 'blank'));
    else if (k === 'keep') {
      const key = 'mu-atelier:item:' + doc().name;
      if (localStorage.getItem(key) && !confirm(t('Remplacer cette copie ?', 'Replace this copy?'))) return;
      localStorage.setItem(key, JSON.stringify(doc()));
      libraryList();
      tell(t('Copie enregistrée localement.', 'Local copy saved.'));
    } else if (k) replace(readDesign(localStorage.getItem(k)!));
  });
function download() {
  saveFile(new Blob([JSON.stringify(doc())], { type: 'application/json' }), fileName(doc().name) + '.mub.json');
}
file.onchange = async () => {
  const f = file.files?.[0];
  file.value = '';
  if (!f) return;
  try {
    if (f.size > 8_000_000) throw Error('8 MB maximum');
    replace(readDesign(await f.text()));
  } catch (e) {
    tell(e);
  }
};
name.onchange = () => {
  const next = name.value.trim();
  if (next) update(d => (d.name = next));
  name.value = doc().name;
};
libraryList();

const toolset: Tool[][] = [
  ['select', 'rectangle', 'circle', 'polygon', 'entrance'],
  ['room', 'split', 'merge', 'wall', 'door', 'window', 'furniture', 'stairs', 'move', 'erase'],
];
function changeMode(inside: boolean) {
  layout = inside;
  cut = inside;
  setTool(inside ? 'room' : 'select');
}
const exterior = button(t('Volumes', 'Volumes'), () => changeMode(false)),
  interior = button(t('Intérieur', 'Interior'), () => changeMode(true));
mode.append(exterior, interior);
const operations = { add: t('Nouvelle forme', 'New shape'), union: 'Union', difference: t('Retrait', 'Subtract'), intersection: 'Intersection' };
const op = select(t('Tracé', 'Drawing'), operations, operation as typeof operation | Operation, v => {
  operation = v;
  refresh();
});
const grid = select(t('Grille', 'Grid'), { '0': t('Libre', 'Free'), '0.1': '10 cm', '0.5': '50 cm', '1': '1 m' }, String(snap), v => {
  snap = +v;
  refresh();
});
const home = icon('fit', t('Cadrer', 'Fit'), () => board.fit());
const labelButton = button(t('Noms', 'Names'), () => {
  labels = !labels;
  refresh();
});
paperTools.append(home, labelButton);
modelTools.append(
  cutButton,
  icon('fit', t('Recentrer la vue 3D', 'Reset 3D view'), () => scene?.reset()),
);
const usage = select(t('Fonction', 'Use'), uses, doc().role, v => update(d => (d.role = v)));
const culture = select(t('Architecture', 'Architecture'), cultures, doc().culture, v => update(d => (d.culture = v)));
function heading(s: string) {
  return el('h2', '', s);
}
function renderPanel() {
  const scroll = panel.scrollTop,
    l = floor(),
    p = chosen();
  const set = (f: HTMLElement, id: string) => {
    const s = f.querySelector('select')!;
    if (!Array.from(s.options).some(o => o.value === id)) s.add(new Option(id, id));
    s.value = id;
  };
  set(usage, doc().role);
  set(culture, doc().culture);
  const again = button(t('Relancer les plans', 'Reroll all layouts'), () => update(d => d.seed++), false, t('Nouveau plan pour tous les niveaux automatiques', 'New plan for every automatic floor'));
  again.disabled = doc().levels.every(x => !!x.fixed);
  panel.replaceChildren(heading(t('Bâtiment', 'Building')), usage, culture);
  if (!layout && Object.hasOwn(services.labels, doc().role) && !isSite(familyOf(doc().role))) {
    const create = button(proposing ? t('Calcul…', 'Working…') : t('Proposer des volumes', 'Suggest volumes'), () => void suggest());
    create.disabled = proposing;
    const lot = el('details'),
      summary = el('summary', '', t('Parcelle', 'Lot') + ' · ' + lotWidth + ' × ' + lotDepth + ' m');
    lot.append(
      summary,
      row(
        number(t('Largeur', 'Width'), lotWidth, 4, 200, 1, v => (lotWidth = v)),
        number(t('Profondeur', 'Depth'), lotDepth, 4, 200, 1, v => (lotDepth = v)),
      ),
    );
    panel.append(lot, create);
  }
  panel.append(again, heading(title(current().level)));
  const lock = button(
    l.fixed ? t('Déverrouiller', 'Unlock') : t('Verrouiller', 'Lock'),
    () => {
      if (l.fixed) {
        if (confirm(t('Revenir au plan automatique pour cet étage ? Vous pourrez annuler.', 'Return to an automatic layout on this floor? You can undo this.'))) update((_, l) => delete l.fixed);
      } else if (plan) update((_, l) => (l.fixed = plan!.storeys[current().level]));
    },
    !!l.fixed,
  );
  lock.disabled = !l.fixed && (busy || !l.parts.length || !plan);
  const roll = button(t('Autre plan', 'Reroll floor'), () => update((_, l) => l.seed++));
  roll.disabled = !!l.fixed || !l.parts.length;
  panel.append(
    number(t('Hauteur (m)', 'Height (m)'), l.height, 2.2, 15, 0.1, v => update((_, l) => (l.height = v))),
    row(roll, lock),
  );
  if (l.fixed) panel.append(el('small', '', t('Plan protégé des relances.', 'Layout protected from rerolls.')));
  else panel.append(select(t('Fenêtres', 'Windows'), { auto: t('Automatiques', 'Automatic'), more: t('Plus nombreuses', 'More'), none: t('Aucune', 'None') }, l.windows, v => update((_, l) => (l.windows = v))));
  if (layout) {
    panel.append(heading(commands[tool][0]));
    if (tool === 'room' && plan) panel.append(select(t('Pièce', 'Room'), rooms(plan), options.room, v => (options.room = v)));
    if (tool === 'furniture') panel.append(select(t('Objet', 'Object'), fittings, options.furniture, v => (options.furniture = v)));
    if (tool === 'door' || tool === 'window') panel.append(number(t('Largeur (m)', 'Width (m)'), options.width, 0.4, 4, 0.1, v => (options.width = v)));
    if (tool === 'window') {
      panel.append(
        select(t('Répartition', 'Distribution'), { one: t('Une fenêtre', 'One window'), all: t('Toute la façade', 'Whole façade') }, wholeFacade ? 'all' : 'one', v => {
          wholeFacade = v === 'all';
          renderPanel();
        }),
      );
      if (wholeFacade) panel.append(number(t('Nombre · 0 pour fermer', 'Count · 0 for blank wall'), facadeCount, 0, 64, 1, v => (facadeCount = Math.floor(v))));
    }
    if (tool === 'stairs' || tool === 'furniture') panel.append(number(t('Orientation (°)', 'Angle (°)'), options.angle, -360, 360, 15, v => (options.angle = v)));
    panel.append(el('small', '', commands[tool][1]), el('small', '', t('Une modification protège le plan de cet étage.', 'Editing locks this floor’s layout.')));
  } else if (l.parts.length) {
    const ref = p ?? l.parts[0];
    panel.append(heading(p ? t('Surface choisie', 'Selected surface') : t('Toutes les surfaces', 'All surfaces')));
    if (p) {
      const adjust = (angle = 0, scale = 1, mirror = false) => safely(() => changeShape(p.id, transform(p, { x: 0, y: 0 }, angle, scale, mirror)));
      panel.append(
        row(
          button('↻ 15°', () => adjust(15)),
          button(t('Miroir', 'Mirror'), () => adjust(0, 1, true)),
          button(t('Retirer', 'Remove'), remove),
        ),
        row(
          button('− 10 %', () => adjust(0, 0.9)),
          button('+ 10 %', () => adjust(0, 1.1)),
          button(t('Monter', 'Raise'), () => ascend('selected')),
        ),
      );
    }
    panel.append(number(t('Surélévation hors étage (m)', 'Extra wall height (m)'), ref.extra ?? 0, 0, 60, 0.1, extra => changeRoof({ extra })));
    panel.append(select(t('Toiture', 'Roof'), roofs, ref.roof, (roof: Roof) => changeRoof({ roof, pitch: roof === 'auto' ? 0 : ref.pitch || 35 })));
    if (ref.roof !== 'none' && ref.roof !== 'flat')
      panel.append(
        row(
          number(ref.roof === 'auto' ? t('° · 0 auto', '° · 0 auto') : t('Pente (°)', 'Pitch (°)'), ref.pitch, 0, 80, 5, pitch => changeRoof({ pitch })),
          number(t('Faîte (°)', 'Ridge (°)'), ref.turn, -3600, 3600, 15, turn => changeRoof({ turn })),
        ),
      );
    panel.append(
      button(t('Tout couvrir selon le style', 'Auto-roof all'), () =>
        update(d =>
          d.levels.forEach(l =>
            l.parts.forEach(p => {
              p.roof = 'auto';
              p.turn = 0;
              p.pitch = 0;
            }),
          ),
        ),
      ),
    );
  }
  if (doc().levels.length > 1) panel.append(button(t('Supprimer le niveau', 'Delete floor'), deleteLevel));
  panel.prepend(warning);
  panel.scrollTop = scroll;
}
function refresh() {
  if (document.activeElement !== name) name.value = doc().name;
  undo.disabled = !journal.undoable;
  redo.disabled = !journal.redoable;
  exterior.setAttribute('aria-pressed', String(!layout));
  interior.setAttribute('aria-pressed', String(layout));
  tools.replaceChildren(
    ...toolset[Number(layout)].map(k => {
      const b = icon(k, commands[k][0], () => setTool(k), tool === k);
      b.append(el('span', '', commands[k][0]));
      return b;
    }),
  );
  if (!layout) {
    op.querySelector('select')!.value = operation;
    tools.append(op, grid);
  }
  help.textContent = commands[tool][1];
  floors.replaceChildren(
    ...doc().levels.map((l, i) => button(title(i) + (l.fixed ? ' ◆' : ''), () => go(i), i === current().level)),
    button(t('+ Vide', '+ Empty'), () => ascend('empty')),
    button(t('+ Dupliquer', '+ Duplicate'), () => ascend('all')),
  );
  renderPanel();
  labelButton.setAttribute('aria-pressed', String(labels));
  cutButton.textContent = cut ? t('Voir le toit', 'Show roof') : t('Coupe', 'Cutaway');
  cutButton.setAttribute('aria-pressed', String(cut));
  info.textContent = (chosen() ? area(chosen()!) : floor().parts.reduce((s, p) => s + area(p), 0)).toFixed(1) + ' m²';
  progress.textContent = busy ? t('Calcul du plan…', 'Planning…') : '';
  board.update({ design: doc(), level: current().level, selected: current().selected, plan, tool, snap, labels, french: fr });
  const empty = !doc().levels.some(l => l.parts.length);
  volume.style.visibility = empty ? 'hidden' : '';
  if (empty) progress.textContent = t('Tracez votre première forme sur le plan.', 'Draw your first shape on the plan.');
  if (plan && !empty) safely(() => scene?.update(doc(), plan!, cut ? current().level : -1));
}
document.addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  const key = e.key.toLowerCase();
  if (e.ctrlKey || e.metaKey) {
    if (key === 's') {
      e.preventDefault();
      download();
    }
    if (key === 'z' || key === 'y') {
      e.preventDefault();
      travel(key === 'z' && !e.shiftKey);
    }
  } else if (key === 'escape') setTool(layout ? 'move' : 'select');
  else if (key === 'delete') remove();
});
window.addEventListener('pagehide', e => {
  if (!e.persisted) {
    board.destroy();
    scene?.destroy();
  }
});
changed(true);

if (new URLSearchParams(location.search).get('test') === '1') {
  Object.assign(window, {
    __v2Test: {
      async settled({ timeout = 30000 } = {}) {
        const start = performance.now();
        do {
          if (performance.now() - start > timeout) throw Error('Workshop did not settle');
          await new Promise(requestAnimationFrame);
        } while (busy || proposing);
        await new Promise(requestAnimationFrame);
        if (!plan) throw Error(warning.textContent ?? 'No plan');
      },
      atelier: () => structuredClone({ design: doc(), plan, warning: warning.textContent, scene: !!scene, active: current().level }),
    },
  });
}
