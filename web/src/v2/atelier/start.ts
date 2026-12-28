import './atelier.css';
import { copyKey, saveModel } from './modelLibrary';

import { saveFile, fileName } from '../battlemap/dom';
import { createBoard } from './board';
import { createScene } from './scene';
import { propose } from './propose';
import { createGenerator } from './generator';
import { exposedIds, roofLevel, setProfile } from './roofTarget';
import { drawingButtons, profileButtons } from './toolstrip';
import { editPlan } from './edit';
import { setFacade } from './facade';
import { roomAt } from './editGeometry';
import { insideRing } from '../interiors/walls';
import { drawWall } from './looseWalls';
import { distToSeg } from '../../gen/geo/poly';
import { OUTER_WALL, PARTITION, type PlanStorey } from '../interiors/contract';
import type { FloorLook } from '../interiors/floors';
import { drawSurface, type Drawing } from './surfaces';
import { wallChoices, coverChoices, floorChoices } from './catalogue';
import { prepareLayouts } from './preserve';
import { members, mergeRoofs, splitRoofs } from './roofLayer';
import { uid } from './document';
import { area, transform, validateDesign } from './geometry';
import { Journal, draftKey, example, level, part, readDesign, transferKey, type Snapshot } from './document';
import { t, fr, rooms, roofs, fittings } from './catalogue';
import { el, row, icon, button, select, number, commands } from './controls';
import type { Design, InteriorPlan, Part, Shape, Roof, Level, Point } from './types';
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
const fileButton = button(t('Importer', 'Import'), () => file.click());
const save = button(t('Enregistrer', 'Save'), () => download());
const viewSwitch = button('3D', () => {
  root.classList.toggle('view3d');
  viewSwitch.textContent = root.classList.contains('view3d') ? 'Plan' : '3D';
});
viewSwitch.className = 'switch';
save.className = 'primary';
file.type = 'file';
file.accept = '.json,.mub,.muproj';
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
let proposing = false;
async function suggest(build: () => Promise<Design>): Promise<boolean> {
  const before = current();
  if (proposing || busy || (doc().levels.some(l => l.fixed) && !confirm(t('Remplacer ce bâtiment et ses plans protégés ? Vous pourrez annuler.', 'Replace this building and its locked layouts? You can undo this.')))) return false;
  proposing = true;
  refresh();
  try {
    const generated = await build();
    if (current() !== before) return false;
    // Keep the accepted building onscreen until the complete replacement,
    // including its editable layouts, can be opened from the saved file.
    const result = await propose(generated);
    if (current() !== before) return false;
    generated.levels.forEach((l, i) => {
      if (!l.fixed) l.layout = result.plan.storeys[i];
    });
    replace(validateDesign(generated), result.warnings);
    return true;
  } catch (e) {
    if (generator.dialog.open) generator.error(String(e));
    else tell(e);
    return false;
  } finally {
    proposing = false;
    refresh();
  }
}
const current = () => journal.now,
  doc = () => current().design,
  floor = () => doc().levels[current().level],
  chosen = () => floor().parts.find(p => p.id === current().selected);
let plan: InteriorPlan | undefined,
  tool: Tool = 'select',
  operation: Drawing = 'add',
  cut = false,
  snap = 0.5,
  labels = true,
  layout = false,
  selectedRoom: number | undefined,
  roofMode = false,
  roofSelection: string[] = [],
  ghostAbove = true,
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
let projectRoom: ((p: Point, height: number) => [number, number]) | undefined;
let pickStart: PointerEvent | undefined;
function pickRoom(id: number) {
  selectedRoom = id < 0 ? undefined : id;
  panel.scrollTop = 0;
  refresh();
}
volume.addEventListener('pointerdown', e => {
  pickStart = tool === 'pickRoom' && cut && e.isPrimary && e.button === 0 ? e : undefined;
});
volume.addEventListener('pointermove', e => {
  if (pickStart && Math.hypot(e.clientX - pickStart.clientX, e.clientY - pickStart.clientY) > 4) pickStart = undefined;
});
volume.addEventListener('pointerup', e => {
  const project = projectRoom;
  if (!project || !plan || !pickStart || pickStart.pointerId !== e.pointerId || tool !== 'pickRoom' || !cut) return;
  pickStart = undefined;
  const rect = volume.getBoundingClientRect();
  const at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  const height = doc()
    .levels.slice(0, current().level)
    .reduce((sum, l) => sum + l.height, 0.15);
  pickRoom(
    plan.storeys[current().level].rooms.findIndex(({ outline }) =>
      insideRing(
        outline.map(p => {
          const [x, y] = project(p, height);
          return { x, y };
        }),
        at,
      ),
    ),
  );
});
safely(() => {
  scene = createScene(volume, project => {
    projectRoom = project;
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
    if (!anchor || layout || roofMode || busy || plan?.storeys[current().level]?.wall === 0) {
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
  select(id, additive) {
    if (roofMode) {
      const ids = id ? roofMembers([id]) : [];
      roofSelection = additive && id ? (roofSelection.includes(id) ? roofSelection.filter(x => !ids.includes(x)) : [...roofSelection, ...ids]) : ids;
      current().selected = roofSelection[0];
    } else current().selected = id;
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
    if (!plan || busy) return false;
    const i = current().level,
      previous = plan,
      storey = previous.storeys[i];
    if (kind === 'pickRoom') {
      pickRoom(roomAt(storey.rooms, from));
      return true;
    }
    try {
      const loose = floor().looseWalls ?? [];
      if (kind === 'erase') {
        const hit = loose.findIndex(w => distToSeg(from, w.a, w.b) <= Math.max(0.13, (storey.partition ?? PARTITION) / 2));
        if (hit >= 0)
          return update((_, l) => {
            l.looseWalls!.splice(hit, 1);
          });
      }
      const wall = kind === 'drawWall' ? drawWall(previous, i, loose, from, to, fr) : undefined;
      const revised = wall?.plan ?? (kind === 'window' && wholeFacade ? setFacade(previous, i, from, facadeCount, options.width, fr) : editPlan(previous, i, kind, from, to, options));
      selectedRoom = undefined;
      return update((d, l) => {
        if (wall) l.looseWalls = wall.walls;
        revised.storeys.forEach((s, j) => {
          if ((wall && i === j) || JSON.stringify(s) !== JSON.stringify(previous.storeys[j])) d.levels[j].fixed = undecorate(d.levels[j], s);
        });
      });
    } catch (e) {
      tell(e);
      return false;
    }
  },
  hint(text) {
    help.textContent = text || commands[tool][1];
  },
});
const title = (i: number) => (i === 0 ? t('RDC', 'Ground') : t('Étage ', 'Floor ') + i);
// Store only the underlying MU layout. Thickness and unfinished partitions
// belong to the level and are shared by both renderers.
function undecorate(l: Level, s: PlanStorey): PlanStorey {
  const { partition, looseWalls, ...clean } = s;
  if (l.wallThickness !== undefined && clean.wall !== 0) clean.wall = (l.fixed ?? l.layout)?.wall;
  return clean;
}
function displayPlan(value: InteriorPlan): InteriorPlan {
  return {
    ...value,
    storeys: value.storeys.map((s, i) => {
      const l = doc().levels[i];
      return { ...s, ...(l.wallThickness !== undefined && s.wall !== 0 ? { wall: l.wallThickness } : {}), ...(l.partitionThickness ? { partition: l.partitionThickness } : {}), ...(l.looseWalls?.length ? { looseWalls: l.looseWalls } : {}) };
    }),
  };
}
function update(fn: (d: Design, l: Level, s: Snapshot) => void): boolean {
  try {
    const next = structuredClone(current());
    fn(next.design, next.design.levels[next.level], next);
    next.design = validateDesign(next.design);
    const notes = prepareLayouts(doc(), next.design);
    if (JSON.stringify(next.design) === JSON.stringify(doc())) return true;
    journal.commit(next);
    changed(false, notes);
    return true;
  } catch (e) {
    tell(e);
    refresh();
    return false;
  }
}
function planMessages(messages: string[]) {
  const grouped = new Map<string, string[]>();
  for (const message of new Set(messages)) {
    const match = /^Niveau (\d+) — (.+)$/.exec(message);
    const key = match?.[2] ?? message;
    if (!grouped.has(key)) grouped.set(key, []);
    if (match) grouped.get(key)!.push(match[1]);
  }
  return Array.from(grouped, ([msg, levels]) => {
    if (!levels.length) return msg;
    const title = levels.length === 1 ? t('Niveau', 'Level') : t('Niveaux', 'Levels');
    return title + ' ' + levels.join(', ') + ' — ' + msg;
  }).join(' ');
}
function changed(fit = false, notes: string[] = []) {
  lift.hidden = true;
  board.cancel();
  plan = undefined;
  if (doc().generationNote) notes = [doc().generationNote!, ...notes];
  warning.textContent = planMessages(notes);
  roofSelection = roofSelection.filter(id => floor().parts.some(p => p.id === id));
  busy = true;
  safely(() => storage.setItem(draftKey, JSON.stringify(doc())));
  refresh();
  if (fit) board.fit();
  void journal
    .compute(propose)
    .then(value => {
      if (!value) return;
      value.plan.storeys.forEach((storey, i) => {
        const l = doc().levels[i];
        if (!l.fixed) l.layout = storey;
        else if (l.extend) l.fixed = storey;
        delete l.extend;
      });
      plan = displayPlan(value.plan);
      safely(() => storage.setItem(draftKey, JSON.stringify(doc())));
      busy = false;
      warning.textContent = planMessages([...notes, ...value.warnings]);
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
  if (journal.travel(back)) {
    generator.sync();
    selectedRoom = undefined;
    roofSelection = roofMode && current().selected ? roofMembers([current().selected!]) : [];
    changed();
  }
}
function replace(d: Design, notes: string[] = []) {
  journal.commit({ design: d, level: 0, selected: d.levels[0].parts[0]?.id });
  layout = roofMode = false;
  roofSelection = [];
  selectedRoom = undefined;
  tool = 'select';
  operation = 'add';
  cut = false;
  generator.sync();
  panel.scrollTop = 0;
  changed(true, notes);
}
function setTool(next: Tool) {
  board.cancel();
  if (next !== 'pickRoom') selectedRoom = undefined;
  tool = next;
  refresh();
}
function addShape(shape: Shape, moving?: Part) {
  update((_, l, s) => {
    const result = drawSurface(
      l.parts.filter(p => p.id !== moving?.id),
      shape,
      moving ? 'add' : operation,
      s.selected,
      moving,
    );
    if (!result) throw Error(t('Vérifiez le recouvrement et la surface restante.', 'Check the overlap and remaining area.'));
    l.parts = result.parts;
    s.selected = result.selected;
  });
}
function changeShape(id: string, shape: Shape) {
  const moving = floor().parts.find(p => p.id === id);
  if (moving) addShape(shape, moving);
}
function remove() {
  if (layout || roofMode || !chosen()) return;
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
  selectedRoom = undefined;
  if (roofMode) selectExposed();
  panel.scrollTop = 0;
  refresh();
}
function ascend(copy: 'empty' | 'selected' | 'all') {
  update((d, l, s) => {
    const parts = (copy === 'empty' ? [] : copy === 'selected' ? l.parts.filter(p => p.id === s.selected) : l.parts).map(p => part(p, p));
    const upper = level(parts, l.height);
    if (copy === 'all') {
      Object.assign(upper, { ...l, id: upper.id, parts, fixed: undefined, layout: structuredClone(l.fixed ?? l.layout) });
      if (upper.layout) {
        upper.layout.doors = upper.layout.doors.filter(d => d.rooms[1] !== null);
        upper.layout.stairs = [];
      }
    }
    d.levels.splice(++s.level, 0, upper);
    s.selected = parts[0]?.id;
  });
  layout = roofMode = false;
  roofSelection = [];
  selectedRoom = undefined;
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
function roofMembers(ids: string[]) {
  return members(floor(), ids).map(p => p.id);
}
function selectExposed() {
  const ids = exposedIds(doc(), current().level);
  const id = ids.find(k => k === current().selected) ?? ids[0];
  roofSelection = id ? roofMembers([id]) : [];
  current().selected = id;
}
function changeRoof(patch: Partial<Part>) {
  const ids = roofMode ? roofSelection : current().selected ? roofMembers([current().selected!]) : [];
  if (roofMode && !ids.length) return;
  if (roofMode) cut = false;
  update((_, l) => {
    for (const p of l.parts)
      if (!ids.length || ids.includes(p.id)) {
        if (patch.roof) setProfile(p, patch.roof);
        else Object.assign(p, patch);
      }
  });
  refresh();
}
function libraryList() {
  library.replaceChildren(
    new Option(t('Bibliothèque', 'Library'), ''),
    new Option(t('Nouveau · vide', 'New · blank'), 'blank'),
    new Option(t('Exemple · auberge', 'Sample · inn'), 'inn'),
    new Option(t('Garder une copie', 'Keep a copy'), 'keep'),
    new Option(t('Ajouter aux modèles de cette culture', 'Add model for this culture'), 'culture'),
    new Option(t('Ajouter aux modèles de toutes les cultures', 'Add model for all cultures'), 'all'),
  );
  safely(() => {
    for (const k of Object.keys(localStorage)
      .filter(k => k.startsWith(copyKey))
      .sort())
      library.add(new Option(k.slice(copyKey.length), k));
  });
}
library.onchange = () =>
  safely(() => {
    const k = library.value;
    library.value = '';
    if (k === 'blank' || k === 'inn') replace(example(fr, k === 'blank'));
    else if (k === 'keep' || k === 'culture' || k === 'all') {
      if (busy || proposing || !doc().levels.some(l => l.parts.length)) return tell(t('Attends la fin du calcul ou dessine un volume.', 'Wait for the plan or draw a volume first.'));
      const key = copyKey + doc().name;
      if (localStorage.getItem(key) && !confirm(t('Remplacer cette copie ?', 'Replace this copy?'))) return;
      saveModel(localStorage, doc(), k === 'keep' ? undefined : k);
      generator.relist();
      libraryList();
      tell(k === 'keep' ? t('Copie enregistrée localement.', 'Local copy saved.') : k === 'all' ? t('Modèle disponible pour toutes les cultures.', 'Model available in every culture.') : t('Modèle ajouté à cette culture.', 'Model added to this culture.'));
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
    const before = current();
    const { importBuildings } = await import('./importBuilding');
    const entries = await importBuildings(f);
    if (before !== current()) return;
    if (!entries.length) throw Error(t('Aucun bâtiment dans ce fichier.', 'No buildings in this file.'));
    if (entries.length === 1) {
      replace(entries[0].load());
      return;
    }
    const picker = el('dialog', 'models picker'),
      search = el('input'),
      list = el('div', 'model-list'),
      error = el('div', 'warning');
    search.type = 'search';
    search.placeholder = t('Rechercher…', 'Search…');
    const fill = () => {
      const matches = entries.filter(item => item.name.toLowerCase().includes(search.value.toLowerCase()));
      list.replaceChildren(
        ...matches.slice(0, 200).map(item =>
          button(item.name, () => {
            try {
              replace(item.load());
              picker.close();
            } catch (e) {
              error.textContent = String(e);
            }
          }),
        ),
      );
      if (matches.length > 200) list.append(el('small', '', t('Affichage limité aux 200 premiers résultats. Affine ta recherche.', 'Showing the first 200 results. Refine your search.')));
    };
    search.oninput = fill;
    fill();
    picker.append(
      row(
        heading(t('Importer un bâtiment', 'Import a building')),
        button(t('Fermer', 'Close'), () => picker.close()),
      ),
      search,
      error,
      list,
    );
    picker.onclose = () => picker.remove();
    root.append(picker);
    picker.showModal();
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
  ['pickRoom', 'drawWall', 'room', 'split', 'merge', 'wall', 'door', 'window', 'furniture', 'stairs', 'move', 'erase'],
];
function changeMode(inside: boolean, roofs = false) {
  selectedRoom = undefined;
  roofMode = roofs;
  panel.scrollTop = 0;
  roofSelection = [];
  if (roofs) {
    const target = roofLevel(doc(), current().level);
    if (target >= 0 && target !== current().level) {
      current().level = target;
      current().selected = undefined;
      tell(t('Toiture visible · ', 'Exposed roof · ') + title(target));
    }
    selectExposed();
  }
  tools.scrollLeft = 0;
  layout = inside;
  cut = inside;
  setTool(inside ? 'pickRoom' : 'select');
}
const exterior = button(t('Volumes', 'Volumes'), () => changeMode(false)),
  interior = button(t('Intérieur', 'Interior'), () => changeMode(true));
const roofTab = button(t('Toits', 'Roofs'), () => changeMode(false, true));
mode.append(exterior, interior, roofTab);
const grid = select(t('Grille', 'Grid'), { '0': t('Libre', 'Free'), '0.1': '10 cm', '0.5': '50 cm', '1': '1 m' }, String(snap), v => {
  snap = +v;
  refresh();
});
const home = icon('fit', t('Cadrer', 'Fit'), () => board.fit());
const labelButton = button(t('Noms', 'Names'), () => {
  labels = !labels;
  refresh();
});
const upperButton = button(t('Étage supérieur', 'Floor above'), () => {
  ghostAbove = !ghostAbove;
  refresh();
});
paperTools.append(home, labelButton, upperButton);
modelTools.append(
  cutButton,
  icon('fit', t('Recentrer la vue 3D', 'Reset 3D view'), () => scene?.reset()),
);
const generator = createGenerator(doc, suggest, (role, culture) => {
  if (role !== doc().role && doc().levels.some(l => l.fixed)) {
    tell(t('Le changement de fonction exige de déverrouiller les plans ou de générer un nouveau bâtiment.', 'Unlock all layouts or generate a new building to change its use.'));
    return;
  }
  selectedRoom = undefined;
  if (
    update(d => {
      if (d.role !== role) {
        delete d.variant;
        for (const l of d.levels) for (const p of l.parts) delete p.program;
      }
      d.role = role;
      d.culture = culture;
      delete d.generationNote;
    })
  )
    generator.sync();
});
root.insertBefore(generator.bar, mode);
root.append(generator.dialog);
header.insertBefore(generator.toggle, library);
function heading(s: string) {
  return el('h2', '', s);
}
function showRoom() {
  const index = selectedRoom;
  if (index === undefined || !plan) return;
  const storey = plan.storeys[current().level],
    room = storey?.rooms[index];
  if (!room) return;
  const assign = (patch: Partial<typeof room>) =>
    update((_, l) => {
      l.fixed = structuredClone(undecorate(l, storey));
      Object.assign(l.fixed.rooms[index], patch);
    });
  const group = el('section', 'chosen-room');
  group.append(
    heading(t('Pièce choisie', 'Selected room') + ' · ' + room.area.toFixed(1) + ' m²'),
    select(t('Pièce', 'Room'), rooms(plan), room.kind, kind => assign({ kind })),
    select<FloorLook | 'auto'>(t('Sol', 'Flooring'), floorChoices, room.floor ?? 'auto', value => assign({ floor: value === 'auto' ? undefined : value })),
  );
  panel.append(group);
}
function showMaterials(l: Level) {
  const material = (key: 'wallMaterial' | 'innerMaterial' | 'coverMaterial', label: string) =>
    select<string>(label, key === 'coverMaterial' ? coverChoices : wallChoices, l[key] ?? 'auto', v =>
      update((_, l) => {
        l[key] = v === 'auto' ? undefined : v;
      }),
    );
  const storey = l.fixed ?? l.layout;
  if (storey?.wall === 0) return;
  panel.append(heading(t('Parois et textures', 'Walls and finishes')));
  panel.append(
    row(
      number(t('Murs (cm)', 'Walls (cm)'), Math.round((l.wallThickness ?? storey?.wall ?? OUTER_WALL) * 100), 8, 150, 1, v => update((_, l) => (l.wallThickness = v / 100))),
      number(t('Cloisons (cm)', 'Partitions (cm)'), Math.round((l.partitionThickness ?? PARTITION) * 100), 4, 80, 1, v => update((_, l) => (l.partitionThickness = v / 100))),
    ),
    material('wallMaterial', t('Façade', 'Exterior')),
    material('innerMaterial', t('Parois intérieures', 'Interior walls')),
    material('coverMaterial', t('Couverture', 'Roof finish')),
  );
}
function renderPanel() {
  const scroll = panel.scrollTop,
    l = floor(),
    p = chosen();
  panel.replaceChildren();
  const levelName = title(current().level);
  const scope = el('div', 'scope');
  scope.append(el('strong', '', levelName), el('span', '', l.parts.reduce((sum, p) => sum + area(p), 0).toFixed(1) + ' m²'));
  panel.append(scope);
  const again = button(t('Relancer les plans', 'Reroll all layouts'), () => update(d => d.seed++), false, t('Nouveau plan pour tous les niveaux automatiques', 'New plan for every automatic floor'));
  again.disabled = doc().levels.every(x => !!x.fixed);
  const lock = button(
    l.fixed ? t('Déverrouiller', 'Unlock') : t('Verrouiller', 'Lock'),
    () => {
      if (l.fixed) {
        update((_, l) => {
          l.layout = l.fixed;
          delete l.fixed;
        });
      } else if (plan) update((_, l) => (l.fixed = undecorate(l, plan!.storeys[current().level])));
    },
    !!l.fixed,
  );
  lock.disabled = !l.fixed && (busy || !l.parts.length || !plan);
  const roll = button(t('Autre plan', 'Reroll floor'), () => update((_, l) => l.seed++));
  roll.disabled = !!l.fixed || !l.parts.length;
  if (roofMode) {
    const available = exposedIds(doc(), current().level);
    const all = button(t('Tout sélectionner', 'Select all'), () => {
      roofSelection = available;
      current().selected = available[0];
      refresh();
    });
    const merge = button(t('Fusionner les toits', 'Merge roofs'), () => update((_, l) => mergeRoofs(l, roofSelection, uid())));
    merge.disabled = roofSelection.length < 2 || (!!p?.roofGroup && roofSelection.every(id => l.parts.find(k => k.id === id)?.roofGroup === p.roofGroup));
    const split = button(t('Séparer', 'Separate'), () => update((_, l) => splitRoofs(l, roofSelection)));
    split.disabled = !l.parts.some(p => p.roofGroup && roofSelection.includes(p.id));
    if (!available.length) {
      panel.append(heading(t('Aucun toit exposé', 'No exposed roof')), el('small', '', t('Choisis un niveau avec une surface à couvrir.', 'Choose a floor with an exposed surface.')));
      for (const [i] of doc().levels.entries()) if (exposedIds(doc(), i).length) panel.append(button(t('Toits · ', 'Roofs · ') + title(i), () => go(i)));
    } else {
      panel.append(heading(roofSelection.length > 1 ? roofSelection.length + t(' surfaces choisies', ' selected surfaces') : p ? t('Surface choisie', 'Selected surface') : t('Sélectionne un toit', 'Select a roof')));
      panel.append(row(all, split), merge);
      panel.append(el('small', '', t('Maj + clic pour ajouter ou retirer une surface.', 'Shift-click to add or remove a surface.')));
      if (p) {
        const ref = p;
        const mixed = l.parts.some(a => roofSelection.includes(a.id) && a.roof !== ref.roof);
        panel.append(
          select<Roof | 'mixed'>(t('Toiture', 'Roof'), mixed ? { mixed: t('Profils différents', 'Mixed profiles'), ...roofs } : roofs, mixed ? 'mixed' : ref.roof, roof => {
            if (roof !== 'mixed') changeRoof({ roof });
          }),
        );
        if (!mixed && ref.roof !== 'none' && ref.roof !== 'flat')
          panel.append(
            row(
              number(ref.roof === 'auto' ? t('Pente ° · 0 auto', 'Pitch ° · 0 auto') : t('Pente (°)', 'Pitch (°)'), ref.pitch, ref.roof === 'auto' ? 0 : 1, 80, 1, pitch => changeRoof({ pitch })),
              number(t('Faîte (°)', 'Ridge (°)'), ref.turn, -3600, 3600, 15, turn => changeRoof({ turn })),
            ),
          );
        panel.append(number(t('Surélévation (m)', 'Extra height (m)'), ref.extra ?? 0, 0, 60, 0.1, extra => changeRoof({ extra })));
      }
      panel.append(
        select<string>(t('Couverture du niveau', 'Floor roof finish'), coverChoices, l.coverMaterial ?? 'auto', value => {
          cut = false;
          update((_, l) => (l.coverMaterial = value === 'auto' ? undefined : value));
        }),
      );
    }
    panel.append(
      button(t('Tout couvrir selon le style', 'Auto-roof all'), () => {
        cut = false;
        update(d =>
          d.levels.forEach(l =>
            l.parts.forEach(p => {
              setProfile(p, 'auto');
              p.turn = 0;
            }),
          ),
        );
      }),
    );
  } else if (!layout) {
    panel.append(number(t('Hauteur (m)', 'Height (m)'), l.height, 2.2, 15, 0.1, v => update((_, l) => (l.height = v))));
  }
  if (layout) {
    if (tool === 'pickRoom') showRoom();
    if (selectedRoom === undefined) panel.append(heading(commands[tool][0]));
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
  } else if (!roofMode && l.parts.length) {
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
  }
  if (!roofMode && l.parts.length) {
    panel.append(heading(t('Plan du niveau', 'Floor layout')), row(roll, lock));
    if (l.fixed) panel.append(el('small', '', t('Plan protégé des relances.', 'Layout protected from rerolls.')));
    else panel.append(select(t('Fenêtres', 'Windows'), { auto: t('Automatiques', 'Automatic'), more: t('Plus nombreuses', 'More'), none: t('Aucune', 'None') }, l.windows, v => update((_, l) => (l.windows = v))));
    panel.append(again);
    showMaterials(l);
  }
  if (!roofMode && doc().levels.length > 1) panel.append(button(t('Supprimer le niveau', 'Delete floor'), deleteLevel));
  panel.prepend(warning);
  panel.scrollTop = scroll;
}
function refresh() {
  if (document.activeElement !== name) name.value = doc().name;
  generator.refresh(proposing || busy);
  undo.disabled = !journal.undoable;
  redo.disabled = !journal.redoable;
  exterior.setAttribute('aria-pressed', String(!layout && !roofMode));
  interior.setAttribute('aria-pressed', String(layout));
  roofTab.setAttribute('aria-pressed', String(roofMode));
  upperButton.hidden = !doc().levels[current().level + 1];
  upperButton.setAttribute('aria-pressed', String(ghostAbove));
  tools.replaceChildren(
    ...toolset[Number(layout)].map(k => {
      const b = icon(k, commands[k][0], () => setTool(k), tool === k);
      b.append(el('span', '', commands[k][0]));
      return b;
    }),
  );
  if (roofMode) {
    const active = chosen()?.roof;
    const mixed = floor().parts.some(p => roofSelection.includes(p.id) && p.roof !== active);
    const buttons = profileButtons(mixed ? undefined : active, roof => changeRoof({ roof }));
    for (const b of buttons) b.disabled = !roofSelection.length;
    tools.replaceChildren(...buttons);
  } else if (!layout) {
    const divider = el('i', 'divider');
    tools.append(
      divider,
      ...drawingButtons(operation, key => {
        operation = key;
        if (tool === 'select' || tool === 'entrance') setTool('rectangle');
        else refresh();
      }),
      grid,
    );
  } else if (tool === 'drawWall' || tool === 'split') tools.append(grid);
  help.textContent = roofMode ? t('Sélectionnez les surfaces à couvrir sur le plan.', 'Select surfaces to cover on the plan.') : commands[tool][1];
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
  progress.textContent = proposing ? t('Création du bâtiment…', 'Generating building…') : busy ? t('Calcul du plan…', 'Planning…') : '';
  board.update({ design: doc(), level: current().level, selected: current().selected, selectedRoom, ghostAbove, roofMode, roofSelection, plan, tool, snap, labels, french: fr });
  const empty = !doc().levels.some(l => l.parts.length);
  volume.style.visibility = empty ? 'hidden' : '';
  if (empty && !proposing) progress.textContent = t('Tracez votre première forme sur le plan.', 'Draw your first shape on the plan.');
  if (plan && !empty) safely(() => scene?.update(doc(), plan!, cut ? current().level : -1, selectedRoom));
}
document.addEventListener('keydown', e => {
  if (root.querySelector('dialog[open]')) return;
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
  } else if (key === 'escape') setTool(layout ? 'pickRoom' : 'select');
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
      async atelierProbe(role: string, variant = 'auto', interiors = false) {
        const d = await generator.build(role, variant);
        if (interiors) {
          const result = await propose(d);
          result.plan.storeys.forEach((s, i) => (d.levels[i].layout = s));
          validateDesign(d);
          return { recipe: result.plan.recipe, rooms: result.plan.storeys.map(s => s.rooms.length), warnings: result.warnings, note: d.generationNote };
        }
        return { levels: d.levels.length, parts: d.levels[0]?.parts.length, note: d.generationNote };
      },
      atelier: () => structuredClone({ design: doc(), plan, warning: warning.textContent, scene: !!scene, selectedRoom, roofSelection, ghostAbove, active: current().level }),
    },
  });
}
