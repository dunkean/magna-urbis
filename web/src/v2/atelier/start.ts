import { trackEditor } from './editorTab';
import { cells, type Plot, designInside, fitOrigin, localPlot, plotKey } from './plotLimit';
import { funeraryPlan } from '../interiors/funerary';
import type { RoofMode } from '../../render/roofMode';
import './atelier.css';
import { prepareCatalogue, pilotDraftKey } from './catalogueDraw';
import './workshop.css';
import { addBasement } from './basement';
import { quickWings, type Layout } from './quickWings';
import { roomLabel } from './roomLabels';
import { copyKey, saveModel } from './modelLibrary';

import { saveFile, fileName } from '../battlemap/dom';
import { createBoard } from './board';
import { createScene } from './scene';
import { propose } from './propose';
import { createGenerator } from './generator';
import { exposedIds, roofLevel, setProfile } from './roofTarget';
import { detached, singleAnnex } from './annex';
import type { AnnexUse } from './types';
import { annexButton, drawingButtons, profileButtons, repeatLevelsButton } from './toolstrip';
import { editPlan } from './edit';
import { setFacade } from './facade';
import { roomAt } from './editGeometry';
import { insideRing } from '../interiors/walls';
import { connect, incoming, limitNewWindows } from './planOpenings';
import { drawWall } from './looseWalls';
import { distToSeg } from '../../gen/geo/poly';
import { OUTER_WALL, PARTITION, type PlanStorey } from '../interiors/contract';
import type { FloorLook } from '../interiors/floors';
import { duplicateBody } from './duplicateBody';
import { accessGraph, accessIssues, displayRoutes } from './accessGraph';
import { accessProblem, journey, reviewJoin, type JoinReview, type Journey } from './pilotReview';
import { explainBlocked, repairPartitions } from './pilotInterfaces';
import { allocateProgramme, hasProgramme } from './programmeEngine';
import { duplicateFloor, inheritRoof, raiseVolume, repeatFloors, upperFloor, volumeLift } from './volumes';
import { drawSurface, type Drawing } from './surfaces';
import { wallChoices, coverChoices, floorChoices } from './catalogue';
import { prepareLayouts, type CutReview } from './preserve';
import { acceptsRoomDraw, checkPreservedRoutes, DrawConflict, keepBuildingEdits, keepRoomDraw, markDrawEdits, roomDrawInput } from './drawEdits';
import { fits, footprint } from './planFootprint';
import { members, mergeRoofs, splitRoofs } from './roofLayer';
import { uid } from './document';
import { area, LEVEL_LIMIT, transform, validateDesign } from './geometry';
import { Journal, draftKey, example, level, readDesign, transferKey, type Snapshot } from './document';
import { t, fr, roofs, fittings, uses, cultures, workshopLabels } from './catalogue';
import { clearRoom, functionsOf, refurnish, roomUse, turnItem } from './roomEdit';
import { upperSanitation } from './habitat';
import { furnishRooms, inRoom, lightenRoom } from './roomFurnish';
import { el, row, icon, button, field, select, number, commands } from './controls';
import type { Design, InteriorPlan, Part, Shape, Roof, Level, Point } from './types';
import type { Tool, EditOptions } from './tools';
import type { PilotPanel, PilotSelection } from './pilotPanel';

const pilotEnabled = import.meta.env.VITE_ATELIER_PILOT === '1' && new URLSearchParams(location.search).get('plans') !== '0';
const unifiedDraw = pilotEnabled && new URLSearchParams(location.search).get('compare') !== '1';

type WorkshopSnapshot = Snapshot & { shift?: Point; pilot?: PilotSelection; pilotEdited?: boolean };
let pilotPanel: PilotPanel | undefined;
let pilotStarting = pilotEnabled;
let revision = 0;
let planRevision = 0;
let lastJoin: JoinReview | undefined;
let pendingJoin: { report: JoinReview; keep: () => void; advice: ReturnType<typeof explainBlocked> } | undefined;
let routeStart = '';
let inspectedJourney: Journey | undefined;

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
  inspector = el('aside'),
  inspectorTabs = el('div', 'inspector-tabs'),
  panel = el('div', 'inspector-panel'),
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
  file = el('input'),
  library = el('select', 'library');
const undo = icon('undo', t('Annuler', 'Undo') + ' (Ctrl+Z)', () => travel(true)),
  redo = icon('redo', t('Rétablir', 'Redo') + ' (Ctrl+Y)', () => travel(false));
const fileButton = button(t('Importer', 'Import'), () => file.click());
const save = button(t('Enregistrer', 'Save'), () => download());
const compose = button(t('Composer un bâtiment', 'Create a building'), () => generator.open());
compose.className = 'compose primary';
compose.setAttribute('aria-label', compose.textContent!);
const targetKey = sessionStorage.getItem('mu-atelier:target');
const link = targetKey && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(targetKey) : undefined;
const boundary: Plot | undefined = link ? JSON.parse(sessionStorage.getItem(plotKey) ?? 'null') : undefined;
function plotOf(s: WorkshopSnapshot) {
  return boundary && (s.shift ? localPlot(boundary, s.shift) : boundary);
}
function requireFit(design: Design, plot?: Shape) {
  if (plot && !designInside(design, plot)) throw Error(t('Le bâtiment dépasse la limite en pointillés. Réduisez ou déplacez le volume.', 'Building outside the dashed plot boundary. Reduce or move the volume.'));
}
function placeReplacement(s: WorkshopSnapshot) {
  if (!boundary) return;
  s.shift = fitOrigin(s.design, boundary);
  requireFit(s.design, plotOf(s));
}
let applying = false;
const transfer = button(link ? t('Appliquer sur la carte', 'Apply to map') : t('Vers la carte', 'Send to map'), async () => {
  const design = doc();
  try {
    const { preparePlacement } = await import('./placement');
    if (link) {
      if (applying) return;
      requireFit(design, plotOf(current()));
      applying = true;
      transfer.disabled = true;
      const finish = (message: string) => {
        applying = transfer.disabled = false;
        window.clearTimeout(timeout);
        tell(message);
      };
      const timeout = window.setTimeout(() => finish(t('Carte sans réponse. Gardez son onglet ouvert.', 'No response. Keep the map tab open.')), 20000);
      link.onmessage = ({ data }) => {
        if (data.ok) savedDesign = design;
        finish(data.ok ? t('Bâtiment mis à jour sur la carte.', 'Map building updated.') : data.error);
      };
      // Keep the approved layout, including furniture and manual locks.
      const levels = design.levels.map((l, i) => (l.fixed || !plan?.storeys[i] ? l : { ...l, layout: plan.storeys[i] }));
      const source = JSON.stringify({ ...design, levels });
      link.postMessage(boundary ? { source, shift: current().shift } : source);
      return;
    }
    preparePlacement(design);
    tell(
      t(
        'Copie prête. Sur la carte de ce navigateur, ouvrez Bâtiment → Générer → Dernier envoi de l’atelier. Sur un autre serveur, utilisez le fichier .mub.json.',
        'Copy ready. On the map in this browser, choose Building → Generate → Latest workshop transfer. For another server use the .mub.json file.',
      ),
    );
  } catch (e) {
    tell(e);
  }
});
transfer.className = 'to-map';
transfer.setAttribute('aria-label', transfer.textContent!);
const deck = el('div', 'deck');
const meta = el('span', 'identity');
const tabs = el('div', 'view-tabs');
const screenSize = matchMedia('(max-width: 940px)');
function showView(which: string) {
  root.dataset.view = which;
  for (const b of Array.from(tabs.children)) b.setAttribute('aria-pressed', String((b as HTMLElement).dataset.view === which));
  if (which !== 'model') board.fit();
}
for (const [key, label] of [
  ['plan', t('Plan', 'Plan')],
  ['both', t('Double', 'Both')],
  ['model', '3D'],
]) {
  const b = button(label, () => showView(key));
  b.dataset.view = key;
  tabs.append(b);
}
if (!pilotEnabled) screenSize.onchange = () => showView(screenSize.matches ? 'plan' : 'both');
deck.append(meta, tabs);
file.type = 'file';
file.accept = '.json,.mub,.muproj';
file.hidden = true;
name.maxLength = 100;
name.setAttribute('aria-label', t('Nom du bâtiment', 'Building name'));
library.setAttribute('aria-label', t('Bibliothèque locale', 'Local library'));
header.append(brand, compose, name, undo, redo, library, fileButton, file, save, transfer);
if (unifiedDraw) {
  header.insertBefore(
    button(t('Planches', 'Sheets'), () => {
      const url = new URL(location.href);
      url.searchParams.set('planches', '1');
      url.searchParams.set('culture', doc().culture);
      url.searchParams.set('role', doc().role);
      url.searchParams.set('wealth', String(Math.round((doc().lot?.wealth ?? 0.55) * 100)));
      window.open(url, '_blank', 'noopener');
    }),
    undo,
  );
}
if (pilotEnabled) {
  compose.hidden = true;
}
planCanvas.setAttribute('aria-label', t('Plan modifiable', 'Editable plan'));
volume.setAttribute('aria-label', t('Aperçu 3D', '3D preview'));
views.append(planBox, viewBox);
planBox.append(planCanvas, paperTools, info);
viewBox.append(volume, modelTools, progress);
status.append(help);
warning.setAttribute('role', 'status');
notice.setAttribute('role', 'status');
tools.setAttribute('role', 'group');
tools.setAttribute('aria-label', t('Outils de l’atelier', 'Workshop tools'));
inspectorTabs.setAttribute('role', 'group');
inspectorTabs.setAttribute('aria-label', t('Onglets de l’inspecteur', 'Inspector tabs'));
panel.id = 'atelier-inspector';
inspector.append(inspectorTabs, panel);
root.append(header, deck, tools, views, inspector, floors, status, notice);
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
const storage = pilotEnabled || sessionStorage.getItem(transferKey) || sessionStorage.getItem('mu-atelier:copy-tab') ? sessionStorage : localStorage;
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
function snapshot(design: Design, index = design.basements ?? 0): WorkshopSnapshot {
  return { design, level: index, selected: design.levels[index].parts[0]?.id };
}
function readPilotDraft(): WorkshopSnapshot | undefined {
  try {
    const saved = storage.getItem(pilotDraftKey);
    if (!saved) return;
    const value = JSON.parse(saved);
    const first = snapshot(validateDesign(value.design));
    if (boundary && Number.isFinite(value.shift?.x) && Number.isFinite(value.shift?.y)) first.shift = value.shift;
    const pick = value.pilot;
    if (typeof pick?.id === 'string' && (pick.engine === 'mu' || pick.engine === 'pilot') && Number.isInteger(pick.draw) && pick.draw >= 0 && pick.draw <= 0xffffffff) {
      first.pilot = { id: pick.id, engine: pick.engine, draw: pick.draw };
      if (Number.isInteger(pick.core) && pick.core >= 0 && pick.core <= 0xffffffff) first.pilot.core = pick.core;
    }
    first.pilotEdited = value.pilotEdited === true;
    return first;
  } catch (e) {
    tell(e);
  }
}
const pilotDraft = pilotEnabled ? (sessionStorage.getItem(transferKey) ? snapshot(initial()) : readPilotDraft()) : undefined;
const journal = new Journal(pilotEnabled ? (pilotDraft ?? snapshot(example(fr, true))) : snapshot(initial()));
function persistDraft() {
  safely(() => {
    if (pilotEnabled) {
      const { design, pilot, pilotEdited, shift } = current();
      if (pilotDraft || pilot || revision > 1) storage.setItem(pilotDraftKey, JSON.stringify({ design, pilot, pilotEdited, shift }));
    } else {
      storage.setItem(draftKey, JSON.stringify(doc()));
    }
  });
}
let proposing = false;
let joining = false;

function cancelPreview() {
  pendingJoin = undefined;
  journal.cancelReplacement();
  if (joining || pilotPanel?.loading) {
    revision++;
    if (joining) joining = busy = false;
    pilotPanel?.sync();
  }
}
function beginReplacement(draw = false) {
  cancelPreview();
  if (pilotStarting && !pilotPanel) revision++;
  const signal = journal.beginReplacement();
  if (draw) {
    proposing = true;
    signal.addEventListener(
      'abort',
      () => {
        proposing = false;
      },
      { once: true },
    );
  }
  refresh();
  return signal;
}

async function suggest(build: (signal: AbortSignal) => Promise<Design>, abandonEdits = false): Promise<boolean> {
  const before = current();
  if (proposing || busy) return false;
  const fromModels = generator.models.open;
  const signal = beginReplacement(true);
  const stale = () => signal.aborted || (fromModels && !generator.models.open);
  let candidate: Design | undefined;
  try {
    candidate = await build(signal);
    if (stale()) return false;
    const generated = abandonEdits ? structuredClone(candidate) : keepBuildingEdits(before.design, candidate);
    // Keep the accepted building onscreen until the complete replacement,
    // including its editable layouts, can be opened from the saved file.
    if (pilotEnabled) {
      const result = await prepareCatalogue(generated);
      if (stale()) return false;
      if (!abandonEdits) checkPreservedRoutes(before.design, result);
      replace(result, [], { id: 'catalogue', draw: result.seed, engine: 'pilot' }, unifiedDraw);
      return true;
    }
    const result = await propose(generated);
    if (stale()) return false;
    generated.levels.forEach((l, i) => {
      if (!l.fixed) l.layout = result.plan.storeys[i];
    });
    if (!abandonEdits) checkPreservedRoutes(before.design, generated);
    replace(validateDesign(generated), result.warnings);
    return true;
  } catch (e) {
    if (stale()) return false;
    if (e instanceof DrawConflict && candidate) {
      const rejected = candidate;
      generator.conflict(e.message, () => (!stale() ? suggest(async () => rejected, true) : Promise.resolve(false)));
    } else if (generator.active) generator.error(String(e));
    else tell(e);
    return false;
  } finally {
    if (!signal.aborted) {
      proposing = false;
      refresh();
    }
  }
}
const current = (): WorkshopSnapshot => journal.now,
  doc = () => current().design,
  floor = () => doc().levels[current().level],
  chosen = () => floor().parts.find(p => p.id === current().selected);
let savedDesign = doc();
trackEditor(() => (applying ? 'saving' : doc() === savedDesign ? 'clean' : 'edited'));
type WorkshopDetail = RoofMode | 'editing';
let plan: InteriorPlan | undefined,
  tool: Tool = 'select',
  annexTool = false,
  annexUse: AnnexUse = 'workshop',
  operation: Drawing = 'add',
  detail: WorkshopDetail = 'crafted',
  cut = false,
  snap = 0.5,
  labels = true,
  showAccess = false,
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
lift.type = 'button';
lift.hidden = true;
viewBox.append(lift);
let raising: { frame?: number; previewed?: boolean; start: number; height: number; current: number; px: number; level: Level; part?: string } | undefined;
let liftBody: string | undefined;
let pixelsPerMetre = 30;
let projectRoom: ((p: Point, height: number) => [number, number]) | undefined;
let pickStart: PointerEvent | undefined;
let selectedItem: number | undefined;
function pickRoom(id: number, item?: number) {
  selectedItem = item;
  selectedRoom = id < 0 ? undefined : id;
  panel.scrollTop = 0;
  refresh();
}
volume.addEventListener('pointerdown', e => {
  pickStart = ((tool === 'pickRoom' && cut) || (tool === 'select' && !cut)) && e.isPrimary && e.button === 0 ? e : undefined;
});
volume.addEventListener('pointermove', e => {
  if (pickStart && Math.hypot(e.clientX - pickStart.clientX, e.clientY - pickStart.clientY) > 4) pickStart = undefined;
});
volume.addEventListener('pointerup', e => {
  const project = projectRoom;
  if (!project || !plan || !pickStart || pickStart.pointerId !== e.pointerId || busy) return;
  pickStart = undefined;
  const rect = volume.getBoundingClientRect();
  const at = { x: e.clientX - rect.left, y: e.clientY - rect.top };
  if (tool === 'select' && !cut) {
    const hit = scene?.pick(at, roofMode);
    if (!hit) return;
    const additive = e.shiftKey && hit.level === current().level;
    current().level = hit.level;
    current().selected = hit.id;
    if (roofMode) {
      const ids = roofMembers([hit.id]);
      roofSelection = additive ? (roofSelection.includes(hit.id) ? roofSelection.filter(x => !ids.includes(x)) : [...roofSelection, ...ids]) : ids;
      current().selected = roofSelection[0];
    }
    panel.scrollTop = 0;
    refresh();
    return;
  }
  if (tool !== 'pickRoom' || !cut) return;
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
    if (below() || layout || roofMode || cut || busy || plan?.storeys[current().level]?.wall === 0) {
      lift.hidden = true;
      return;
    }
    const l = floor();
    const target = volumeLift(doc(), current().level, current().selected);
    if (!target) {
      lift.hidden = true;
      return;
    }
    liftBody = target.part;
    const body = l.parts.find(p => p.id === liftBody);
    const height = raising?.current ?? (body ? (body.extra ?? 0) : l.height);
    const eave = doc()
      .levels.slice(0, current().level)
      .reduce((sum, level) => sum + level.height, 0.15);
    const top = eave + (body ? l.height + height : height + (l.parts[0].extra ?? 0));
    const corners = target.points.map(p => ({ p, at: project(p, top) })).filter(a => a.at.every(Number.isFinite));
    const anchor = corners.sort((a, b) => b.at[0] - a.at[0])[0];
    if (!anchor) {
      lift.hidden = true;
      return;
    }
    const [x, y] = anchor.at;
    pixelsPerMetre = Math.max(15, Math.abs(y - project(anchor.p, top - 1)[1]));
    lift.style.left = Math.max(4, Math.min(volume.clientWidth - 80, x + 6)) + 'px';
    lift.style.top = Math.max(50, Math.min(volume.clientHeight - 44, y - 16)) + 'px';
    lift.title = body ? t('Glissez verticalement pour surélever ce corps', 'Drag vertically to extend these walls') : t('Glissez verticalement pour régler la hauteur du niveau', 'Drag vertically to set the floor height');
    lift.textContent = (body ? '↕ +' : '↕ ') + height.toFixed(1) + ' m';
    lift.hidden = false;
  });
});
function liftHeight(l: Level, id?: string): number {
  return id ? (l.parts.find(p => p.id === id)?.extra ?? 0) : l.height;
}
function setLiftHeight(l: Level, height: number, id?: string): void {
  if (!id) {
    l.height = height;
    return;
  }
  const body = l.parts.find(p => p.id === id);
  if (!body) return;
  if (height) body.extra = height;
  else delete body.extra;
}
function clampLiftHeight(height: number, id?: string): number {
  return Math.min(id ? 60 : 15, Math.max(id ? 0 : 2.2, Math.round(height * 10) / 10));
}
lift.onpointerdown = e => {
  if (!plan || busy || e.button !== 0) return;
  lift.setPointerCapture(e.pointerId);
  const height = liftHeight(floor(), liftBody);
  raising = { start: e.clientY, height, current: height, level: floor(), part: liftBody, px: pixelsPerMetre };
};
lift.onpointermove = e => {
  const drag = raising;
  if (!drag || !scene || !plan || drag.level !== floor()) return;
  const h = clampLiftHeight(drag.height + (drag.start - e.clientY) / drag.px, drag.part);
  if (h === drag.current) return;
  drag.current = h;
  if (drag.frame !== undefined) return;
  drag.frame = requestAnimationFrame(() => {
    drag.frame = undefined;
    if (raising !== drag || !scene || !plan || drag.level !== floor()) return;
    const preview = { ...doc(), levels: [...doc().levels] };
    drag.previewed = true;
    const raised = structuredClone(drag.level);
    setLiftHeight(raised, drag.current, drag.part);
    preview.levels[current().level] = raised;
    scene.update(preview, plan, cut ? current().level : -1, undefined, detail !== 'editing', detail === 'ultra', roofModeForView());
  });
};
lift.onpointerup = () => {
  const drag = raising;
  if (drag?.frame !== undefined) cancelAnimationFrame(drag.frame);
  raising = undefined;
  if (drag?.level === floor() && drag.current !== drag.height) update((_, l) => setLiftHeight(l, drag.current, drag.part));
  else if (drag?.previewed) refresh();
};
lift.onlostpointercapture = () => {
  if (raising) {
    if (raising.frame !== undefined) cancelAnimationFrame(raising.frame);
    raising = undefined;
    refresh();
  }
};
lift.onkeydown = e => {
  if (busy || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
  e.preventDefault();
  const id = liftBody;
  const h = clampLiftHeight(liftHeight(floor(), id) + (e.key === 'ArrowUp' ? 0.1 : -0.1), id);
  update((_, l) => setLiftHeight(l, h, id));
};
if (!scene) viewBox.append(el('p', 'no3d', t('Aperçu 3D indisponible. Le plan reste modifiable.', '3D unavailable. You can still edit the plan.')));
const board = createBoard(
  planCanvas,
  {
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
      if (current().level !== ground() || floor().fixed) return tell(t('Sélectionnez un rez-de-chaussée déverrouillé.', 'Select an unlocked ground floor.'));
      update(d => (d.entrance = at));
      setTool('select');
    },
    edit(kind, from, to) {
      if (!plan || busy) return false;
      const i = current().level,
        previous = plan,
        storey = previous.storeys[i];
      if (kind === 'pickRoom') {
        const index = roomAt(storey.rooms, from);
        const item = storey.furniture?.reduce((picked, f, i) => (insideRing(f.outline, from) ? i : picked), -1);
        pickRoom(index, item !== undefined && item >= 0 ? item : undefined);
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
        const notes: string[] = [];
        if (revised.storeys[i].rooms.length > storey.rooms.length) {
          // Reuse MU's access repair without creating a new exterior door or deleting any fitting.
          const split = (revised.storeys[i] = structuredClone(revised.storeys[i]));
          const landings = incoming(revised.storeys, i, ground());
          if (pilotEnabled && split.pilotAccess) {
            if (wall) split.looseWalls = wall.walls;
            const repair = repairPartitions(split, i - ground(), landings);
            revised.storeys[i] = repair.storey;
            if (repair.missed) showAccess = true;
          } else if (!connect(split, i === ground(), true, true, landings)) notes.push(t('Vérifiez les accès après la division. Ajoutez une porte ou un escalier.', 'Check access after splitting. Add a door or stairs.'));
          selectedItem = undefined;
        }
        if (kind === 'room') {
          revised.storeys[i] = structuredClone(revised.storeys[i]);
          notes.push(...refurnish(revised.storeys[i], roomAt(storey.rooms, from), doc().seed + i));
        }
        if (revised.storeys[i].rooms.length > storey.rooms.length) {
          selectedRoom = revised.storeys[i].rooms.length - 1;
          tool = 'pickRoom';
        } else selectedRoom = undefined;
        return update((d, l) => {
          if (wall) l.looseWalls = wall.walls;
          revised.storeys.forEach((s, j) => {
            if ((wall && i === j) || JSON.stringify(s) !== JSON.stringify(previous.storeys[j])) d.levels[j].fixed = undecorate(d.levels[j], s);
          });
        }, notes);
      } catch (e) {
        tell(e);
        return false;
      }
    },
    hint(text) {
      help.textContent = text || commands[tool][1];
    },
  },
  { bedroomDoorSwing: pilotEnabled },
);
const ground = () => doc().basements ?? 0;
const below = () => current().level < ground();
function title(index: number) {
  const i = index - ground();
  return i < 0 ? t('Cave ', 'Cellar ') + -i : i === 0 ? t('RDC', 'Ground') : t('Étage ', 'Floor ') + i;
}
// Store only the underlying MU layout. Thickness and unfinished partitions
// belong to the level and are shared by both renderers.
function undecorate(l: Level, s: PlanStorey): PlanStorey {
  const { partition, looseWalls, ...clean } = s;
  if (l.wallThickness !== undefined && clean.wall !== 0) clean.wall = (l.fixed ?? l.layout)?.wall;
  return clean;
}
function displayPlan(value: InteriorPlan): InteriorPlan {
  value = funeraryPlan(value);
  return {
    ...value,
    storeys: value.storeys.map((s, i) => {
      const l = doc().levels[i];
      return { ...s, ...(l.wallThickness !== undefined && s.wall !== 0 ? { wall: l.wallThickness } : {}), ...(l.partitionThickness ? { partition: l.partitionThickness } : {}), ...(l.looseWalls?.length ? { looseWalls: l.looseWalls } : {}) };
    }),
  };
}
function update(fn: (d: Design, l: Level, s: WorkshopSnapshot) => void, messages: string[] = []): boolean {
  try {
    const next = structuredClone(current());
    fn(next.design, next.design.levels[next.level], next);
    next.design = validateDesign(next.design);
    requireFit(next.design, plotOf(next));
    markDrawEdits(doc(), next.design);
    const cuts = pilotEnabled && next.pilot?.engine === 'pilot' ? new Map<number, CutReview>() : undefined;
    const notes = prepareLayouts(doc(), next.design, cuts);
    if (JSON.stringify(next.design) === JSON.stringify(doc())) return true;
    if (next.pilot) next.pilotEdited = true;
    const cut = cuts?.get(next.level);
    if (pilotEnabled && next.pilot?.engine === 'pilot' && (next.design.levels[next.level].extend || cut)) {
      if (!plan || busy) {
        tell(t('Calcul en cours. Attendez la fin du calcul avant d’ajouter une surface.', 'Planning in progress. Wait before adding another surface.'));
        return false;
      }
      void previewJoin(next, plan, [...messages, ...notes], cut);
      return true;
    }
    journal.commit(next);
    changed(false, [...messages, ...notes]);
    return true;
  } catch (e) {
    tell(e);
    refresh();
    return false;
  }
}
/** Proposed additions are computed off-journal. If all viable thresholds
 * are blocked, leave both the file and undo stack alone until the user
 * explicitly chooses to keep a draft for manual correction. */
async function previewJoin(next: WorkshopSnapshot, previous: InteriorPlan, notes: string[], crop?: CutReview) {
  journal.cancelReplacement();
  const pick = next.pilot!;
  const index = next.level;
  const added = next.design.levels[index].extend ?? [];
  const ticket = ++revision;
  pendingJoin = lastJoin = undefined;
  joining = busy = true;
  pilotPanel?.sync();
  refresh();
  try {
    const { pilotAddition } = await import('./pilot');
    if (revision !== ticket || current().level !== index) return;
    const result = await pilotAddition(next.design, pick.id, pick.core ?? pick.draw);
    if (revision !== ticket || current().level !== index) return;
    if (!fits(result.plan.storeys[index], footprint(next.design.levels[index]).land)) {
      throw Error(t('Le plan ne recouvre pas exactement le tracé. Ajustez le contour. Votre plan est conservé.', 'The floor plan does not match the outline. Adjust the shape. Your previous plan is unchanged.'));
    }
    displayRoutes(result.plan, result.plan.ground, result.walk);
    const report = reviewJoin(previous, result.plan, index, added, crop);
    for (const [j, storey] of result.plan.storeys.entries()) {
      const l = next.design.levels[j];
      if (!l.fixed) l.layout = storey;
      else if (l.extend) l.fixed = storey;
      delete l.extend;
    }
    next.design = validateDesign(next.design);
    const keep = () => {
      if (ticket !== revision) return;
      const correction = !!pendingJoin;
      journal.commit(next);
      if (correction) {
        layout = cut = showAccess = true;
        roofMode = false;
        tool = 'pickRoom';
        selectedRoom = report.target;
        selectedItem = undefined;
      }
      panel.scrollTop = 0;
      changed(false, [...notes, ...result.warnings], report);
    };
    if (report.blocked.length || report.missingFront || report.affectedLevel !== undefined) {
      pendingJoin = { report, keep, advice: explainBlocked(previous, result.plan, report) };
      panel.scrollTop = 0;
    } else keep();
  } catch (e) {
    if (ticket === revision) tell(e);
  } finally {
    if (ticket === revision) {
      joining = busy = false;
      refresh();
    }
  }
}
function planMessages(messages: string[]) {
  const grouped = new Map<string, string[]>();
  for (const message of new Set(messages)) {
    const match = /^Niveau (-?\d+) — (.+)$/.exec(message);
    const key = match?.[2] ?? message;
    if (!grouped.has(key)) grouped.set(key, []);
    if (match) grouped.get(key)!.push(title(Number(match[1]) + ground()));
  }
  return Array.from(grouped, ([msg, levels]) => {
    if (!levels.length) return msg;
    return levels.join(', ') + ' — ' + msg;
  }).join(' ');
}
function changed(fit = false, notes: string[] = [], report?: JoinReview) {
  revision++;
  const ticket = ++planRevision;
  joining = false;
  pendingJoin = undefined;
  lastJoin = report;
  routeStart = '';
  lift.hidden = true;
  board.cancel();
  plan = undefined;
  if (doc().generationNote) notes = [doc().generationNote!, ...notes];
  warning.textContent = planMessages(notes);
  roofSelection = roofSelection.filter(id => floor().parts.some(p => p.id === id));
  busy = true;
  persistDraft();
  pilotPanel?.sync();
  refresh();
  if (fit) board.fit();
  void journal
    .compute(d => {
      const pick = current().pilot;
      if (pilotEnabled && pick?.engine === 'pilot') return import('./pilot').then(m => m.pilotAddition(d, pick.id, pick.core ?? pick.draw));
      return propose(d, pilotEnabled && !!pick);
    })
    .then(value => {
      if (ticket !== planRevision || !value) return;
      value.plan.storeys.forEach((storey, i) => {
        const l = doc().levels[i];
        if (!l.fixed) l.layout = storey;
        else if (l.extend) l.fixed = storey;
        delete l.extend;
      });
      plan = displayPlan(value.plan);
      if (value.walk?.length) displayRoutes(plan, ground(), value.walk);
      persistDraft();
      busy = false;
      warning.textContent = planMessages([...notes, ...value.warnings]);
      refresh();
      if (fit) scene?.reset();
    })
    .catch(e => {
      if (ticket !== planRevision) return;
      busy = false;
      warning.textContent = String(e);
      refresh();
    });
}
function travel(back: boolean) {
  if (pendingJoin || joining || proposing || pilotPanel?.loading) {
    cancelPreview();
    refresh();
    return;
  }
  if (journal.travel(back)) {
    generator.sync();
    selectedRoom = selectedItem = inspectedJourney = pickStart = projectRoom = undefined;
    roofSelection = roofMode && current().selected ? roofMembers([current().selected!]) : [];
    changed();
  }
}

async function redrawRooms(only?: number) {
  if (proposing || busy) return;
  if (pilotPanel && only !== undefined) return pilotPanel.redrawFloor(only);
  const before = current();
  const draft = roomDrawInput(before.design, only);
  const seed = only === undefined ? (draft.seed + 1) >>> 0 : (draft.levels[only].seed + 1) >>> 0;
  if (only === undefined) draft.seed = seed;
  else draft.levels[only].seed = seed;
  for (const [i, level] of draft.levels.entries()) if (acceptsRoomDraw(before.design, i, only)) delete level.layout;
  const signal = beginReplacement(true);
  try {
    const result = await propose(draft);
    if (signal.aborted) return;
    result.plan.storeys.forEach((s, i) => {
      if (!draft.levels[i].fixed) draft.levels[i].layout = s;
    });
    const design = validateDesign(keepRoomDraw(before.design, { ...draft, seed }, only));
    journal.commit({ ...before, design });
    generator.sync();
    changed(false, result.warnings);
  } catch (error) {
    if (!signal.aborted) tell(error);
  } finally {
    if (!signal.aborted) {
      proposing = false;
      refresh();
    }
  }
}

function replace(d: Design, notes: string[] = [], selection?: PilotSelection, exterior = false) {
  // The replacement owns its own floors. A matching storey number is
  // not a reference to the same floor, especially across a cellar change.
  const next = snapshot(d, d.basements ?? 0);
  placeReplacement(next);
  if (pilotEnabled && !selection) selection = { id: 'catalogue', draw: d.seed, engine: 'pilot' };
  if (selection) {
    next.pilot = selection;
    next.pilotEdited = true;
  }
  journal.commit(next);
  if (exterior && root.dataset.view === 'plan') showView('both');
  layout = !exterior && !!selection && d.levels.some(l => l.parts.length);
  roofMode = false;
  roofSelection = [];
  selectedRoom = undefined;
  tool = layout ? 'pickRoom' : 'select';
  annexTool = false;
  operation = 'add';
  cut = layout;
  selectedItem = inspectedJourney = pickStart = projectRoom = undefined;
  generator.sync();
  panel.scrollTop = 0;
  changed(true, notes);
}
function setTool(next: Tool) {
  annexTool = false;
  board.cancel();
  if (next !== 'pickRoom') selectedRoom = undefined;
  tool = next;
  refresh();
}
function addShape(shape: Shape, moving?: Part) {
  update((_, l, s) => {
    const op = moving ? 'add' : operation;
    const result = drawSurface(l.parts, shape, op, s.selected, moving);
    if (!result) {
      throw Error(op === 'add' ? t('La surface est entièrement occupée par les autres corps.', 'The other bodies already cover the entire surface.') : t('Vérifiez le recouvrement et la surface restante.', 'Check the overlap and remaining area.'));
    }
    if (!moving && s.level > (s.design.basements ?? 0) && (op === 'add' || op === 'overlay' || !l.parts.length)) {
      for (const body of result.parts) {
        if (op === 'add' ? !l.parts.includes(body) : body.id === result.selected) inheritRoof(body, s.design.levels[s.level - 1]);
      }
    }
    l.parts = result.parts;
    s.selected = result.selected;
    if (annexTool && !moving && s.level === (s.design.basements ?? 0)) {
      const p = l.parts.find(p => p.id === result.selected);
      if (!p || !detached(p, footprint(l).land) || Math.abs(area(p) - area(shape)) > 1e-6) throw Error(t('Laissez un espace libre autour de la dépendance. Utilisez Ajouter pour une aile attenante.', 'Leave open space around the outbuilding. Use Add for an attached wing.'));
      p.annexUse = annexUse;
    }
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
  if (joining && i !== current().level) cancelPreview();
  if (pendingJoin && pendingJoin.report.level !== i) pendingJoin = undefined;
  board.cancel();
  current().level = i;
  selectedItem = undefined;
  annexTool = false;
  if (tool === 'entrance' && i !== ground()) tool = 'select';
  current().selected = doc().levels[i].parts[0]?.id;
  if (below()) {
    roofMode = false;
    if (tool === 'entrance') tool = 'select';
    if (tool === 'window') tool = 'pickRoom';
    cut = true;
  } else cut = layout;
  selectedRoom = undefined;
  if (roofMode) selectExposed();
  panel.scrollTop = 0;
  refresh();
}
function excavate(id?: string) {
  if (
    !update((d, _, s) => {
      addBasement(d, id);
      s.level = 0;
      s.selected = d.levels[0].parts[0]?.id;
    })
  )
    return;
  changeMode(true);
  board.fit();
}
function ascend(copy: 'empty' | 'selected' | 'all', count = 1) {
  if (below()) return;
  if (
    !update((d, l, s) => {
      if (copy === 'selected') {
        for (let i = 0; i < count; i++) {
          s.selected = raiseVolume(d, s.level, s.selected).id;
          s.level++;
        }
        return;
      }
      const upper = copy === 'all' ? duplicateFloor(l) : upperFloor(l);
      if (pilotEnabled && current().pilot && copy === 'all') {
        delete upper.layout;
        delete upper.looseWalls;
        delete upper.extend;
      }
      d.levels.splice(++s.level, 0, upper);
      s.selected = upper.parts[0]?.id;
    })
  )
    return;
  if (pilotEnabled && current().pilot && copy !== 'empty') {
    changeMode(true);
    board.fit();
  } else resetVolumeTools();
}
function resetVolumeTools() {
  layout = roofMode = false;
  roofSelection = [];
  selectedRoom = undefined;
  tool = 'select';
  annexTool = false;
  operation = 'add';
  cut = false;
  refresh();
}
function openRepeatFloors() {
  const picker = el('dialog', 'models picker');
  const label = t('Répéter les niveaux', 'Repeat floors');
  picker.setAttribute('aria-label', label);
  const choices = doc().levels.map((_, i) => title(i));
  const first = el('select');
  const last = el('select');
  for (const control of [first, last]) {
    choices.forEach((text, i) => {
      if (i >= ground()) control.add(new Option(text, String(i)));
    });
    control.value = String(current().level);
  }
  const count = el('input');
  Object.assign(count, { type: 'number', min: 1, step: 1, value: '1', required: true });
  const apply = button(t('Répéter au sommet', 'Repeat above building'), () => {
    if (!count.reportValidity()) return;
    if (
      !update((d, _, s) => {
        s.level = repeatFloors(d, +first.value, +last.value, count.valueAsNumber);
        s.selected = d.levels[s.level].parts[0]?.id;
      })
    )
      return;
    picker.close();
    resetVolumeTools();
  });
  const updateRange = () => {
    const size = +last.value - +first.value + 1;
    const max = Math.floor((LEVEL_LIMIT - doc().levels.length) / size);
    count.max = String(max);
    apply.disabled = max < 1;
  };
  first.onchange = () => {
    if (+first.value > +last.value) last.value = first.value;
    updateRange();
  };
  last.onchange = () => {
    if (+last.value < +first.value) first.value = last.value;
    updateRange();
  };
  updateRange();
  picker.append(
    row(
      heading(label),
      button(t('Fermer', 'Close'), () => picker.close()),
    ),
    row(field(t('Premier niveau', 'First floor'), first), field(t('Dernier niveau', 'Last floor'), last)),
    row(field(t('Répétitions', 'Repetitions'), count), apply),
  );
  picker.onclose = () => picker.remove();
  root.append(picker);
  picker.showModal();
}
function deleteLevel() {
  if (ground() && current().level === ground()) return tell(t('Conservez le RDC tant que le bâtiment comporte des caves.', 'Keep the ground floor while the building has cellars.'));
  if (doc().levels.length < 2 || !confirm(t('Supprimer ce niveau et son plan ?', 'Delete this floor and its layout?'))) return;
  update((d, _, s) => {
    if (s.level < (d.basements ?? 0)) d.basements = (d.basements ?? 0) - 1;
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
    ...(pilotEnabled ? [] : [new Option(t('Exemple · auberge', 'Sample · inn'), 'inn')]),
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
      const data = pilotEnabled && current().pilot ? { ...doc(), atelierPilot: current().pilot } : doc();
      saveModel(localStorage, data, k === 'keep' ? undefined : k);
      generator.relist();
      libraryList();
      tell(k === 'keep' ? t('Copie enregistrée localement.', 'Local copy saved.') : k === 'all' ? t('Modèle disponible pour toutes les cultures.', 'Model available in every culture.') : t('Modèle ajouté à cette culture.', 'Model added to this culture.'));
    } else if (k) {
      const raw = localStorage.getItem(k)!;
      const design = readDesign(raw);
      const selection = pilotEnabled && JSON.parse(raw).atelierPilot;
      if (!selection) return replace(design);
      const signal = beginReplacement();
      void import('./pilot')
        .then(m => {
          if (!signal.aborted) replace(design, [], m.savedSelection(selection, design));
        })
        .catch(error => {
          if (!signal.aborted) tell(error);
        });
    }
  });
function download() {
  const data = pilotEnabled && current().pilot ? { ...doc(), atelierPilot: current().pilot } : doc();
  saveFile(new Blob([JSON.stringify(data)], { type: 'application/json' }), fileName(doc().name) + '.mub.json');
  savedDesign = doc();
}
file.onchange = async () => {
  const f = file.files?.[0];
  file.value = '';
  if (!f) return;
  const signal = beginReplacement();
  try {
    const { importBuildings } = await import('./importBuilding');
    if (signal.aborted) return;
    const entries = await importBuildings(f);
    if (signal.aborted) return;
    if (!entries.length) throw Error(t('Aucun bâtiment dans ce fichier.', 'No buildings in this file.'));
    if (entries.length === 1) {
      const design = entries[0].load();
      const selection = pilotEnabled && entries[0].atelierPilot ? (await import('./pilot')).savedSelection(entries[0].atelierPilot, design) : undefined;
      if (!signal.aborted) replace(design, [], selection);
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
            if (signal.aborted) return;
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
    picker.onclose = () => {
      if (!signal.aborted) journal.cancelReplacement();
      picker.remove();
    };
    signal.addEventListener('abort', () => picker.close(), { once: true });
    root.append(picker);
    picker.showModal();
  } catch (e) {
    if (!signal.aborted) tell(e);
  }
};
name.onchange = () => {
  const next = name.value.trim();
  if (next) update(d => (d.name = next));
  name.value = doc().name;
};
libraryList();

const volumeToolKeys: Tool[] = ['select', 'rectangle', 'circle', 'polygon', 'entrance'];
const interiorToolKeys: Tool[] = ['pickRoom', 'drawWall', 'room', 'split', 'merge', 'wall', 'door', 'window', 'furniture', 'stairs', 'move', 'erase'];
function changeMode(inside: boolean, roofs = false, next: Tool = inside ? 'pickRoom' : 'select') {
  selectedRoom = undefined;
  selectedItem = undefined;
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
  layout = inside;
  cut = inside || below();
  setTool(next);
}

const exterior = button(t('Volumes', 'Volumes'), () => {
  if (layout || roofMode) changeMode(false);
});
const interior = button(t('Intérieur', 'Interior'), () => {
  if (!layout) changeMode(true);
});
const roofTab = button(t('Toits', 'Roofs'), () => {
  if (!roofMode) changeMode(false, true);
});
for (const tab of [exterior, interior, roofTab]) tab.setAttribute('aria-controls', panel.id);
inspectorTabs.append(exterior, interior, roofTab);

function toolsFor(keys: Tool[], inside: boolean) {
  return keys.map(key => {
    const [label, hint] = commands[key];
    const b = icon(key, label, () => {
      if (root.dataset.view === 'model' && key !== 'select' && key !== 'pickRoom') showView(screenSize.matches ? 'plan' : 'both');
      if (layout !== inside || roofMode) changeMode(inside, false, key);
      else setTool(key);
    });
    b.title = label + ' · ' + hint;
    b.append(el('span', '', label));
    return b;
  });
}
function toolGroup(label: string, ...buttons: HTMLButtonElement[]) {
  const group = el('div', 'tool-group');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', label);
  group.append(...buttons);
  tools.append(group);
}
const volumeTools = toolsFor(volumeToolKeys, false);
const interiorTools = toolsFor(interiorToolKeys, true);
const booleanTools = drawingButtons(operation, key => {
  operation = key;
  if (root.dataset.view === 'model') showView(screenSize.matches ? 'plan' : 'both');
  if (layout || roofMode) changeMode(false, false, 'rectangle');
  else setTool(tool === 'select' || tool === 'entrance' ? 'rectangle' : tool);
});
const annex = annexButton(() => {
  if (root.dataset.view === 'model') showView(screenSize.matches ? 'plan' : 'both');
  if (current().level !== ground()) go(ground());
  operation = 'add';
  changeMode(false, false, 'rectangle');
  annexTool = true;
  panel.scrollTop = 0;
  refresh();
});
const repeat = repeatLevelsButton(openRepeatFloors, false);
const roofToolLabel = t('Toitures', 'Roofing');
const roofTool = button(
  '',
  () => {
    if (!roofMode) changeMode(false, true);
  },
  false,
  t('Sélectionner un toit', 'Select a roof'),
);
roofTool.className = 'icon';
roofTool.setAttribute('aria-label', roofToolLabel);
roofTool.setAttribute('aria-controls', panel.id);
roofTool.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 14l10-9 10 9M5 12v7h14v-7M10 19v-5h4v5"/></svg>';
roofTool.append(el('span', '', roofToolLabel));
toolGroup(t('Volumes', 'Volumes'), ...volumeTools);
toolGroup(t('Opérations sur les contours', 'Outline operations'), ...booleanTools, ...(pilotEnabled ? [annex] : []), repeat);
toolGroup(t('Intérieur', 'Interior'), ...interiorTools);
toolGroup(t('Toits', 'Roofs'), roofTool);
const grid = select(t('Grille', 'Grid'), { '0': t('Libre', 'Free'), '0.1': '10 cm', '0.5': '50 cm', '1': '1 m' }, String(snap), v => {
  snap = +v;
  refreshBoard();
});
const home = icon('fit', t('Cadrer', 'Fit'), () => board.fit());
const labelButton = button(t('Noms', 'Names'), () => {
  labels = !labels;
  refreshBoard();
});
const upperButton = button(t('Étage supérieur', 'Floor above'), () => {
  ghostAbove = !ghostAbove;
  refreshBoard();
});
const accessButton = button(
  t('Accès', 'Access'),
  () => {
    showAccess = !showAccess;
    if (pilotEnabled && showAccess && (!layout || tool !== 'pickRoom')) changeMode(true);
    refresh();
  },
  false,
  t('En vert, les circulations reliées à l’entrée. En rouge, celles qui obligent à traverser une pièce ou restent isolées.', 'Green routes lead to the front entrance. Red routes require crossing a room or are disconnected.'),
);
paperTools.append(home, labelButton, accessButton, upperButton);
function roofModeForView(): RoofMode {
  return detail === 'ultra' || detail === 'editing' ? 'crafted' : detail;
}
const detailControl = select<WorkshopDetail>(t('Détail', 'Detail'), { minimal: t('Faible', 'Low'), flat: t('Moyen', 'Medium'), v2: t('Élevé', 'High'), crafted: t('Extra MU', 'MU Extra'), ultra: 'Ultra', editing: t('Volumes éditables', 'Editable volumes') }, detail, value => {
  detail = value;
  refresh();
});
detailControl.className = 'exterior-detail';
const detailMenu = detailControl.querySelector('select')!;
detailMenu.setAttribute('aria-label', t('Détail', 'Detail'));
const stateControl = select<NonNullable<Design['condition']>>(
  t('État', 'Condition'),
  { new: t('Neuf', 'New'), maintained: t('Entretenu', 'Maintained'), weathered: t('Patiné', 'Weathered'), neglected: t('Dégradé', 'Neglected'), ruin: t('En ruine', 'Ruined') },
  'maintained',
  condition => {
    if (busy || proposing || pendingJoin) return;
    const next = structuredClone(current());
    next.design.condition = condition;
    cancelPreview();
    journal.commit(next);
    cut = false;
    if (detail === 'editing') detail = 'crafted';
    persistDraft();
    refresh();
  },
);
stateControl.className = 'exterior-state';
const stateMenu = stateControl.querySelector('select')!;
stateMenu.title = t('État du bâtiment', 'Building condition');
modelTools.append(
  detailControl,
  stateControl,
  cutButton,
  icon('fit', t('Recentrer la vue 3D', 'Reset 3D view'), () => scene?.reset()),
);
const generator = createGenerator(
  doc,
  suggest,
  (role, culture, wealth) => {
    if (role !== doc().role && doc().levels.some(l => l.fixed)) {
      tell(t('Le changement de fonction exige de déverrouiller les plans ou de générer un nouveau bâtiment.', 'Unlock all layouts or generate a new building to change its use.'));
      return;
    }
    selectedRoom = undefined;
    if (
      update((d, _, next) => {
        if (pilotEnabled) {
          next.pilot = { id: 'catalogue', draw: d.seed, engine: 'pilot' };
          if (d.lot) d.lot.wealth = wealth;
          else {
            const points = d.levels.flatMap(l => l.parts.flatMap(p => p.outer));
            const span = (v: number[]) => Math.max(4, Math.min(200, Math.ceil(Math.max(...v) - Math.min(...v))));
            d.lot = { width: span(points.map(p => p.x)), depth: span(points.map(p => p.y)), wealth };
          }
          for (const l of d.levels) if (!l.fixed) l.seed = (l.seed + 1) >>> 0;
        }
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
  },
  pilotEnabled,
  unifiedDraw,
  boundary,
);
root.insertBefore(generator.bar, deck);
root.append(generator.dialog, generator.models);
if (generator.picker) root.append(generator.picker);
generator.toggle.textContent = pilotEnabled ? t('Générateur', 'Generator') : t('Paramètres', 'Settings');
generator.toggle.title = t('Fonction, culture, variante et parcelle', 'Use, culture, variant and lot');
generator.toggle.addEventListener('click', () => generator.toggle.setAttribute('aria-expanded', String(generator.bar.classList.contains('expanded'))));
if (!unifiedDraw) deck.insertBefore(generator.toggle, tabs);
showView(pilotEnabled || !screenSize.matches ? 'both' : 'plan');
function heading(s: string) {
  return el('h2', '', s);
}
function showRoom() {
  const index = selectedRoom;
  if (index === undefined || !plan) return;
  const storey = plan.storeys[current().level],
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
    selectedItem = undefined;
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
    select<string>(t('Pièce', 'Room'), functionsOf(plan), room.purpose ?? room.kind, populate),
    select<FloorLook | 'auto'>(t('Sol', 'Flooring'), floorChoices, room.floor ?? 'auto', value => revise(s => (s.rooms[index].floor = value === 'auto' ? undefined : value))),
  );
  const contents = (storey.furniture ?? []).flatMap((f, i) => (inRoom(storey, index, f) ? [i] : []));
  const id = selectedItem;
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
            selectedItem = undefined;
          }),
        false,
        t('Retirer un meuble facultatif au hasard', 'Remove one optional item at random'),
      ),
      button(t('Vider', 'Clear'), () =>
        revise(s => {
          selectedItem = undefined;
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
        selectedItem = +value >= 0 ? +value : undefined;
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
            selectedItem = undefined;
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
let materialScope: 'level' | 'all' = 'level';
function showMaterials(l: Level) {
  const material = (key: 'wallMaterial' | 'innerMaterial' | 'coverMaterial', label: string) => {
    const choices = key === 'coverMaterial' ? coverChoices : wallChoices;
    const mixed = (materialScope === 'all' ? doc().levels : [l]).some(target => target[key] !== l[key] || (key === 'coverMaterial' && target.parts.some(p => p.coverMaterial !== undefined && p.coverMaterial !== l[key])));
    return select<string>(
      label,
      mixed ? { mixed: t('Textures différentes', 'Mixed finishes'), ...choices } : choices,
      mixed ? 'mixed' : (l[key] ?? 'auto'),
      v =>
        v !== 'mixed' &&
        update((d, l) => {
          for (const target of materialScope === 'all' ? d.levels : [l]) {
            target[key] = v === 'auto' ? undefined : v;
            if (key === 'coverMaterial') for (const part of target.parts) delete part.coverMaterial;
          }
        }),
    );
  };
  const storey = l.fixed ?? l.layout;
  if (storey?.wall === 0) return;
  panel.append(heading(t('Parois et textures', 'Walls and finishes')));
  panel.append(
    row(
      number(t('Murs (cm)', 'Walls (cm)'), Math.round((l.wallThickness ?? storey?.wall ?? OUTER_WALL) * 100), 8, 150, 1, v => update((_, l) => (l.wallThickness = v / 100))),
      number(t('Cloisons (cm)', 'Partitions (cm)'), Math.round((l.partitionThickness ?? PARTITION) * 100), 4, 80, 1, v => update((_, l) => (l.partitionThickness = v / 100))),
    ),
    select<typeof materialScope>(t('Appliquer les textures', 'Apply finishes'), { level: t('Ce niveau', 'This floor'), all: t('Tous les niveaux', 'All floors') }, materialScope, v => {
      materialScope = v;
      renderPanel();
    }),
    material('wallMaterial', t('Façade', 'Exterior')),
    material('innerMaterial', t('Parois intérieures', 'Interior walls')),
    material('coverMaterial', t('Couverture', 'Roof finish')),
  );
}
let copyGap = 0,
  copyMirror = false;
function duplicateControls(id: string) {
  const box = el('details', 'body-copy');
  const mirror = el('input');
  mirror.type = 'checkbox';
  mirror.checked = copyMirror;
  mirror.onchange = () => (copyMirror = mirror.checked);
  const actions = row();
  for (const [side, label] of [
    ['left', '←'],
    ['up', '↑'],
    ['down', '↓'],
    ['right', '→'],
  ] as const)
    actions.append(
      button(
        label,
        () => {
          if (
            update((d, _, s) => {
              s.selected = duplicateBody(d, s.level, id, side, copyGap, copyMirror);
            })
          )
            board.fit();
        },
        false,
        t('Copier vers ', 'Copy towards ') + label,
      ),
    );
  box.append(
    el('summary', '', t('Dupliquer cette aile', 'Copy this wing')),
    row(
      number(t('Écart (m)', 'Gap (m)'), copyGap, 0, 500, 0.5, v => (copyGap = v)),
      field(t('En miroir', 'Mirror copy'), mirror),
    ),
    actions,
  );
  return box;
}

function redistribute(setting = doc().setting) {
  if (!plan || busy) return;
  const notes: string[] = [];
  update(d => {
    d.setting = setting;
    const levels = d.levels.slice(d.basements ?? 0);
    const floors = levels.map(l => l.fixed ?? l.layout!);
    d.programmeSeed = ((d.programmeSeed ?? d.seed) + 1) >>> 0;
    notes.push(
      ...allocateProgramme(
        d.role,
        floors,
        d.programmeSeed,
        levels.map(l => l.fixed?.rooms.length ?? 0),
        levels.map(l => l.seed),
        d.variant,
        d.setting,
        undefined,
        [],
        upperSanitation(d.culture),
      ),
    );
  }, notes);
}

function floorActions() {
  const full = doc().levels.length >= LEVEL_LIMIT;
  const cave = button(t('+ Cave', '+ Cellar'), () => excavate(), false, t('Sous toute l’emprise du niveau le plus bas', 'Under the full lowest floor'));
  cave.disabled = busy || full || !doc().levels[0].parts.length;
  const actions = [cave];
  if (!below()) {
    const upper = button(
      t('+ Étage', '+ Floor'),
      () => ascend('all'),
      false,
      pilotEnabled && current().pilot ? t('Reprendre le contour et générer un nouveau plan', 'Reuse the outline and generate a new layout') : t('Reprendre le contour et le plan de ce niveau', 'Duplicate this floor and its layout'),
    );
    upper.disabled = full || busy || !floor().parts.length;
    const empty = button(t('+ Vide', '+ Empty'), () => ascend('empty'));
    empty.disabled = full;
    actions.push(upper, empty);
  }
  return actions;
}

function roomFinder() {
  const value = plan;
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
  if (pilotEnabled && selectedRoom !== undefined) list.value = current().level + '/' + selectedRoom;
  list.onchange = () => {
    if (!list.value) return;
    const [level, index] = list.value.split('/').map(Number);
    const target = nodes.find(n => n.level === level && n.index === index)!;
    showAccess = review.has(target) || (pilotEnabled && showAccess);
    if (root.dataset.view === 'model') showView(screenSize.matches ? 'plan' : 'both');
    go(level);
    tool = 'pickRoom';
    pickRoom(index);
    board.fit(pilotEnabled && showAccess ? undefined : target.room.outline);
  };
  panel.append(field(nodes.length + t(' pièces', ' rooms') + (review.size ? '  ·  ' + review.size + t(' accès à vérifier', ' routes to check') : ''), list));
}

function emptySite() {
  let width = 42,
    depth = 36,
    floors = 3;
  const group = el('div', 'quick-site');
  group.append(heading(t('Tracer des ailes', 'Lay out wings')), el('small', '', t('Dessinez sur le plan ou posez une première structure. Chaque aile reste indépendante.', 'Draw on the plan or start with a structure. Each wing stays editable.')));
  group.append(
    row(
      number(t('Largeur (m)', 'Width (m)'), width, 18, 120, 1, v => (width = v)),
      number(t('Profondeur (m)', 'Depth (m)'), depth, 18, 120, 1, v => (depth = v)),
    ),
    number(t('Niveaux hors sol', 'Above ground floors'), floors, 1, LEVEL_LIMIT, 1, v => (floors = v)),
  );
  const options = el('div', 'outlines');
  const patterns: [Layout, string, string][] = [
    ['court', t('Cour fermée', 'Courtyard'), 'M1 1h40v30H1Z M10 10v12h22V10Z'],
    ['open', t('En U', 'U plan'), 'M1 1h40v30h-9V10H10v21H1Z'],
    ['cross', t('En H', 'H plan'), 'M1 1h9v10h22V1h9v30h-9V21H10v10H1Z'],
    ['keep', t('Quatre tours', 'Four towers'), 'M1 1h11v3h18V1h11v10h-3v10h3v10H30v-3H12v3H1V21h3V11H1Z M12 11v10h18V11Z'],
  ];
  for (const [pattern, label, path] of patterns) {
    const b = button(label, () => {
      if (
        update((d, _, s) => {
          quickWings(d, pattern, width, depth, floors);
          s.selected = d.levels[0].parts[0].id;
        })
      ) {
        resetVolumeTools();
        board.fit();
        scene?.reset();
        generator.sync();
      }
    });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 42 32');
    svg.setAttribute('aria-hidden', 'true');
    const outline = document.createElementNS(svg.namespaceURI, 'path');
    outline.setAttribute('d', path);
    outline.setAttribute('fill-rule', 'evenodd');
    svg.append(outline);
    b.prepend(svg);
    options.append(b);
  }
  group.append(options);
  panel.append(group);
}

function joinInspector(scope: HTMLElement) {
  inspectedJourney = undefined;
  const index = current().level;
  const area = el('div', 'access-note');
  area.setAttribute('role', 'status');
  const cancel = button(t('Abandonner', 'Discard'), () => {
    pendingJoin = undefined;
    refresh();
  });
  if (pendingJoin) {
    area.classList.add('access-blocked');
    area.append(
      el('strong', '', pendingJoin.report.cut ? t('Découpe en attente', 'Cut pending') : t('Ajout en attente', 'Addition pending')),
      el('p', '', pendingJoin.advice.message),
      ...(pendingJoin.report.affectedLevel === undefined ? [] : [el('p', '', t('Accès compromis à un autre niveau — ', 'Access affected on another floor — ') + title(pendingJoin.report.affectedLevel))]),
      ...(pendingJoin.advice.hint ? [el('p', 'threshold-key', t('Le trait vert indique un seuil libre sur le mur actuel.', 'The green line shows a free threshold on the current wall.'))] : []),
      row(cancel, button(t('Garder et corriger', 'Keep and edit'), pendingJoin.keep)),
    );
    panel.prepend(area);
    return;
  }
  if (!plan?.storeys[index]?.pilotAccess) return;
  if (showAccess && layout && tool === 'pickRoom') {
    const { nodes, floors, review } = displayRoutes(plan, ground());
    const selected = floors[index][selectedRoom ?? -1];
    const key = (n: (typeof nodes)[number]) => n.level + '/' + n.index;
    const origin = nodes.find(n => key(n) === routeStart);
    const start = el('select');
    start.add(new Option(t('Entrée ou cour', 'Entrance or courtyard'), ''));
    for (const n of nodes) {
      const label = roomLabel(plan, n.room, fr) + ' · ' + title(n.level) + ' · ' + Math.round(n.room.area) + ' m²';
      start.add(new Option(label, key(n)));
    }
    start.value = routeStart;
    start.onchange = () => {
      routeStart = start.value;
      refresh();
    };
    if (selected) inspectedJourney = journey(plan, selected, origin);
    const defects = nodes.filter(n => review.has(n));
    const issue = selected ? review.has(selected) || !inspectedJourney?.rooms.length : defects.length > 0;
    if (issue) area.classList.add('access-blocked');
    area.append(el('strong', '', issue ? t('Accès à corriger', 'Check access') : t('Trajet', 'Route')));
    area.append(field(t('Depuis', 'From'), start));
    area.append(
      el(
        'p',
        '',
        selected
          ? review.has(selected)
            ? accessProblem(plan, selected)
            : inspectedJourney?.text || t('Aucun trajet adapté entre ces deux pièces.', 'No suitable route between these rooms.')
          : t('Choisissez une pièce pour voir le chemin. Les pièces sans accès adapté sont en rouge.', 'Pick a room to trace its route. Red marks unsuitable access.'),
      ),
    );
    if (defects.length && (defects.length > 1 || defects[0] !== selected)) {
      const next = defects[(defects.findIndex(n => n === selected) + 1) % defects.length];
      const label = defects.length === 1 ? t('Repérer le problème', 'Find issue') : t('Problème suivant', 'Next issue');
      area.append(
        button(label + ' · ' + title(next.level), () => {
          routeStart = '';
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
            if (!plan || busy) return;
            const repair = repairPartitions(plan.storeys[index], index - ground(), incoming(plan.storeys, index, ground()));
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
  } else if (lastJoin?.level === index && !roofMode && !layout && lastJoin.doors.length) {
    const report = lastJoin;
    const count = report.doors.length;
    const summary = count === 1 ? t('1 porte ajoutée ou déplacée', '1 new or moved door') : t(`${count} portes ajoutées ou déplacées`, `${count} new or moved doors`);
    const focus = button(t('Voir le trajet', 'Trace route'), () => {
      showAccess = true;
      changeMode(true);
      pickRoom(report.target);
      board.fit();
    });
    const outside = !report.cut && index === ground() && report.doors.some(d => d.rooms[0] === report.target && d.rooms[1] === null && d.pilotCourt);
    area.append(el('strong', '', outside ? t('Accès par l’extérieur', 'Outdoor access') : report.cut ? t('Accès ajustés', 'Access updated') : report.passages ? t('Passage aménagé', 'Passage created') : t('Extension reliée', 'Wing connected')), el('p', '', summary), focus);
    scope.after(area);
  }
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
  const storey = plan?.storeys[current().level];
  if (storey && storey.wall !== 0 && !busy && !proposing) {
    const count = (n: number, single: string, plural: string) => n + ' ' + (n === 1 ? single : plural);
    const summary = [count(storey.rooms.length, t('pièce', 'room'), t('pièces', 'rooms')), count(storey.doors.length, t('porte', 'door'), t('portes', 'doors')), count(storey.windows.length, t('fenêtre', 'window'), t('fenêtres', 'windows'))];
    panel.append(el('small', 'floor-count', summary.join(' · ')));
  }
  const siteBody = p?.siteBody === undefined ? undefined : doc().isolated?.bodies[p.siteBody];
  if (siteBody) panel.append(el('small', '', (uses[siteBody.role] ?? siteBody.role) + ' · ' + siteBody.form));
  const again = button(t('Relancer les plans', 'Reroll all layouts'), () => void redrawRooms(), false, t('Nouveau plan pour tous les niveaux automatiques', 'New plan for every automatic floor'));
  again.disabled = busy || proposing || !doc().levels.some((_, i) => acceptsRoomDraw(doc(), i));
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
    l.fixed ? t('Autoriser un prochain tirage à remplacer les pièces et ouvertures modifiées.', 'Allow a future draw to replace edited rooms and openings.') : t('Protéger ce plan des prochains tirages.', 'Protect this layout from future draws.'),
  );
  lock.disabled = !l.fixed && (busy || !l.parts.length || !plan);
  const roll = button(t('Refaire cet étage', 'Redraw this floor'), () => void redrawRooms(current().level), false, t('Redistribuer les pièces de ce niveau et conserver les escaliers et les autres étages.', 'Redraw rooms on this floor while keeping stairs and the other floors.'));
  roll.disabled = busy || proposing || !!pilotPanel?.loading || !acceptsRoomDraw(doc(), current().level);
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
        const profiles = el('div', 'roof-profiles');
        profiles.setAttribute('role', 'group');
        profiles.setAttribute('aria-label', t('Profils de toiture', 'Roof profiles'));
        profiles.append(...profileButtons(mixed ? undefined : ref.roof, roof => changeRoof({ roof })));
        panel.append(
          select<Roof | 'mixed'>(t('Toiture', 'Roof'), mixed ? { mixed: t('Profils différents', 'Mixed profiles'), ...roofs } : roofs, mixed ? 'mixed' : ref.roof, roof => {
            if (roof !== 'mixed') changeRoof({ roof });
          }),
          profiles,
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
        ...(p ? [select<string>(t('Couverture de la sélection', 'Selected roof finish'), { ...coverChoices, auto: t('Hériter du niveau', 'Inherit floor finish') }, p.coverMaterial ?? 'auto', value => changeRoof({ coverMaterial: value === 'auto' ? undefined : value }))] : []),
        select<string>(t('Couverture du niveau', 'Floor roof finish'), coverChoices, l.coverMaterial ?? 'auto', value => {
          cut = false;
          update((_, l) => {
            l.coverMaterial = value === 'auto' ? undefined : value;
            for (const part of l.parts) delete part.coverMaterial;
          });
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
    if (pilotEnabled && current().pilot?.engine === 'pilot' && current().level === ground()) {
      const labels = { workshop: t('Atelier', 'Workshop'), privy: t('Latrines', 'Latrines'), store: t('Réserve', 'Storage'), kitchen: t('Cuisine', 'Kitchen'), stable: t('Écurie', 'Stable'), chamber: t('Chambre', 'Bedroom') };
      if (annexTool) {
        panel.append(
          select<AnnexUse>(t('Prochaine dépendance', 'Next outbuilding'), labels, annexUse, v => {
            annexUse = v;
            renderPanel();
          }),
          el('small', '', annexUse === 'privy' ? t('Tracez 2 × 2 m sur un espace libre du RDC.', 'Draw 2 × 2 m on open ground.') : t('Tracez un rectangle séparé. La porte donnera sur un espace accessible.', 'Draw a separate rectangle. Its door will face accessible ground.')),
        );
      }
      const room = p && singleAnnex(l, p);
      if (p && room && detached(p, footprint(l).land)) {
        panel.append(
          select<AnnexUse>(t('Usage de cette dépendance', 'Outbuilding use'), labels, room.kind as AnnexUse, value =>
            update((_, level) => {
              const part = level.parts.find(q => q.id === p.id)!;
              const target = singleAnnex(level, part)!;
              if (target.kind === value) return;
              const storey = (level.fixed ?? level.layout)!;
              if (!['workshop', 'kitchen', 'stable', 'store'].includes(value) && storey.stairs.some(f => insideRing(target.outline, f.foot) || insideRing(target.outline, f.head)))
                throw Error(t('Déplacez d’abord l’escalier de cette dépendance.', 'Move the stairs out of this outbuilding first.'));
              target.kind = part.annexUse = value;
              delete target.purpose;
              const index = storey.rooms.indexOf(target);
              if (!level.fixed) limitNewWindows(storey, level, index, index + 1);
            }),
          ),
        );
      }
    }
    if (doc().levels.length === 1 && !l.parts.length) emptySite();
    panel.append(number(t('Hauteur (m)', 'Height (m)'), l.height, 2.2, 15, 0.1, v => update((_, l) => (l.height = v))));
    panel.append(grid);
  }
  if (layout) {
    if (tool === 'pickRoom') {
      roomFinder();
      showRoom();
    }
    if (selectedRoom === undefined) panel.append(heading(commands[tool][0]));
    if (tool === 'drawWall' || tool === 'split') panel.append(grid);
    if (tool === 'room' && plan)
      panel.append(
        select(t('Pièce', 'Room'), functionsOf(plan), options.purpose ?? options.room, v => {
          const use = roomUse(v);
          options.room = use.kind;
          options.purpose = use.purpose;
        }),
      );
    if (tool === 'furniture') panel.append(select(t('Objet', 'Object'), fittings, options.furniture, v => (options.furniture = v)));
    if (tool === 'door' || tool === 'window')
      panel.append(
        number(t('Largeur (m)', 'Width (m)'), options.width, 0.4, 4, 0.1, v => {
          options.width = v;
          if (pilotEnabled && tool === 'door') refresh();
        }),
      );
    if (tool === 'door' && pilotEnabled && plan?.storeys[current().level]?.pilotAccess) {
      panel.append(el('p', 'threshold-key', t('Le trait vert montre la porte à poser. En rouge, le seuil est bloqué.', 'Green previews the door. Red marks a blocked threshold.')));
    }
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
    if (p && !below()) {
      const quick = row(
        ...[1, 2, 3].map(n => {
          const b = button('+' + n + (n === 1 ? t(' étage', ' floor') : t(' étages', ' floors')), () => ascend('selected', n), false, t('Monter uniquement ce corps', 'Raise just this wing'));
          b.disabled = busy || current().level + n >= LEVEL_LIMIT;
          return b;
        }),
      );
      quick.classList.add('rise');
      panel.append(
        quick,
        select<'inherit' | 'none' | 'auto' | 'more'>(t('Fenêtres du bloc', 'Block windows'), { inherit: t('Selon le niveau', 'Inherit floor'), auto: t('Automatiques', 'Automatic'), more: t('Plus nombreuses', 'More'), none: t('Aucune', 'None') }, p.windows ?? 'inherit', value =>
          update((_, level) => {
            const block = level.parts.find(part => part.id === p.id);
            if (!block) return;
            if (value === 'inherit') delete block.windows;
            else block.windows = value;
          }),
        ),
      );
    }
    if (p && current().level === 0 && l.parts.length > 1) panel.append(button(t('Cave sous cette aile', 'Cellar under this wing'), () => excavate(p.id)));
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
          button(t('Cadrer ici', 'Focus here'), () => board.fit(p.outer)),
        ),
        duplicateControls(p.id),
      );
    }
    panel.append(number(t('Surélévation hors étage (m)', 'Extra wall height (m)'), ref.extra ?? 0, 0, 60, 0.1, extra => changeRoof({ extra })));
  }
  if (!roofMode && l.parts.length) {
    panel.append(heading(t('Plan du niveau', 'Floor layout')), row(roll, lock));
    if (pilotEnabled && layout && storey?.rooms.length && storey.wall !== 0 && plan) {
      // Only populate empty rooms. A floor-wide action must never discard
      // objects the user has already placed or moved.
      const emptyRooms = storey.rooms.flatMap((r, i) => (r.furnishingSeed !== undefined || storey.furniture?.some(f => inRoom(storey, i, f)) ? [] : [i]));
      const fill = button(
        t('Meubler les pièces vides', 'Furnish empty rooms'),
        () => {
          const notes: string[] = [];
          update((d, l, s) => {
            const copy = structuredClone(storey);
            notes.push(...furnishRooms(copy, emptyRooms, (d.seed + l.seed + s.level) >>> 0, d.role, plan!.recipe));
            if ((copy.furniture?.length ?? 0) <= (storey.furniture?.length ?? 0)) throw Error(t('Aucun meuble adapté à l’espace libre.', 'No fittings match the available space.'));
            l.fixed = undecorate(l, copy);
          }, notes);
        },
        false,
        t('Meuble ce niveau et protège le plan. Les pièces déjà meublées sont conservées.', 'Furnishes this floor and locks its layout. Existing furnished rooms are preserved.'),
      );
      fill.disabled = busy || proposing || !emptyRooms.length;
      panel.append(fill);
    }
    if (l.fixed) panel.append(el('small', '', t('Plan protégé des relances.', 'Layout protected from rerolls.')));
    if (!below()) panel.append(select(t('Fenêtres du niveau', 'Floor windows'), { auto: t('Automatiques', 'Automatic'), more: t('Plus nombreuses', 'More'), none: t('Aucune', 'None') }, l.windows, v => update((_, l) => (l.windows = v))));
    if (!pilotEnabled && hasProgramme(doc().role, doc().variant)) {
      const draw = button(t('Redistribuer les fonctions', 'Reassign room uses'), () => redistribute(), false, t('Conserver les cloisons et les niveaux protégés.', 'Keep partitions and locked floors.'));
      draw.disabled = again.disabled || busy || !plan || doc().levels.some(l => !l.fixed && !l.layout);
      panel.append(
        select<'realistic' | 'fantasy'>(t('Programme', 'Programme'), { realistic: t('Réaliste', 'Realistic'), fantasy: t('Fantastique', 'Fantasy') }, doc().setting ?? 'realistic', v => redistribute(v)),
        draw,
      );
    }
    if (!pilotEnabled) panel.append(again);
    showMaterials(l);
  }
  if (!roofMode && doc().levels.length > 1) panel.append(button(t('Supprimer le niveau', 'Delete floor'), deleteLevel));
  panel.prepend(warning);
  if (pilotEnabled) joinInspector(scope);
  panel.scrollTop = scroll;
}
// Changes confined to the plan must not rebuild the exterior or invalidate its shadow map.
function refreshBoard() {
  upperButton.setAttribute('aria-pressed', String(ghostAbove));
  labelButton.setAttribute('aria-pressed', String(labels));
  board.update({
    design: doc(),
    plot: plotOf(current()),
    level: current().level,
    selected: pilotEnabled && layout ? undefined : current().selected,
    selectedRoom,
    selectedItem,
    ghostAbove,
    roofMode,
    roofSelection,
    plan,
    tool,
    snap,
    labels,
    access: showAccess,
    french: fr,
    journey: inspectedJourney,
    blockedAddition: pendingJoin?.report.added,
    freeThreshold: pendingJoin?.advice.hint,
    doorWidth: options.width,
    changedDoors: lastJoin?.level === current().level && !showAccess && !roofMode ? lastJoin.doors : undefined,
  });
}
function refresh() {
  if (document.activeElement !== name) name.value = doc().name;
  generator.refresh(proposing || busy);
  generator.toggle.setAttribute('aria-expanded', String(generator.bar.classList.contains('expanded')));
  compose.disabled = proposing || busy;
  transfer.disabled = applying || proposing || busy || !plan || !doc().levels[ground()].parts.length;
  meta.textContent = [workshopLabels[doc().role] ?? uses[doc().role] ?? doc().role, cultures[doc().culture] ?? doc().culture, doc().levels.length + t(' niv.', ' levels'), Math.round(doc().levels.reduce((sum, l) => sum + l.parts.reduce((n, p) => n + area(p), 0), 0)) + ' m²'].join(
    '   ·   ',
  );
  if (pilotEnabled && doc().lot) meta.textContent += t(' · Richesse ', ' · Wealth ') + Math.round(doc().lot!.wealth * 100) + ' %';
  if (unifiedDraw) meta.textContent += (doc().massingSeed !== undefined ? t(' · Bâtiment ', ' · Building ') + doc().massingSeed : '') + t(' · Plan ', ' · Layout ') + doc().seed;
  if (unifiedDraw && plan && (/caravanserai|funduq|dharamshala|castle|kasbah/.test(doc().role) || plan.storeys.some(s => s.rooms.some(r => ['chamber', 'privy', 'dormitory'].includes(r.kind))))) {
    const toilets = plan.storeys.flatMap((s, i) => (s.rooms.some(r => r.kind === 'privy') ? [title(i)] : []));
    meta.textContent += toilets.length ? ' · WC ' + toilets.join(', ') : t(' · Latrines manquantes', ' · Missing privy');
  }
  if (boundary) {
    const label = boundary.neighbours ? t(' · Sous-parcelle disponible ', ' · Available sublot ') : t(' · Parcelle MU ', ' · Map plot ');
    meta.textContent += label + Math.round(cells(boundary).reduce((sum, cell) => sum + area(cell), 0)) + ' m²';
  }
  meta.title = meta.textContent;
  undo.disabled = !journal.undoable && !pendingJoin && !joining && !proposing;
  redo.disabled = !journal.redoable;
  exterior.setAttribute('aria-pressed', String(!layout && !roofMode));
  interior.setAttribute('aria-pressed', String(layout));
  roofTab.setAttribute('aria-pressed', String(roofMode));
  upperButton.hidden = !doc().levels[current().level + 1];
  for (const b of volumeTools) {
    b.disabled = b.dataset.action === 'entrance' && current().level !== ground();
    b.setAttribute('aria-pressed', String(!layout && !roofMode && b.dataset.action === tool));
  }
  for (const b of interiorTools) {
    b.disabled = b.dataset.action === 'window' && below();
    b.setAttribute('aria-pressed', String(layout && b.dataset.action === tool));
  }
  volumeTools[0].setAttribute('aria-label', layout ? t('Sélection de volume', 'Select volume') : commands.select[0]);
  interiorTools[0].setAttribute('aria-label', layout ? commands.pickRoom[0] : t('Sélection de pièce', 'Select room'));
  annex.hidden = current().pilot?.engine !== 'pilot';
  annex.setAttribute('aria-pressed', String(annexTool));
  for (const b of booleanTools) b.setAttribute('aria-pressed', String(!annexTool && !layout && !roofMode && b.dataset.operation === operation));
  repeat.disabled = below() || doc().levels.length >= LEVEL_LIMIT || busy || proposing;
  roofTool.setAttribute('aria-pressed', String(roofMode));
  help.textContent = roofMode ? t('Sélectionnez les surfaces à couvrir sur le plan.', 'Select surfaces to cover on the plan.') : commands[tool][1];
  floors.replaceChildren(...doc().levels.map((l, i) => button(title(i) + (l.fixed ? ' ◆' : ''), () => go(i), i === current().level)), ...floorActions());
  const active = floors.querySelector<HTMLButtonElement>('[aria-pressed=true]');
  if (active && (active.offsetLeft < floors.scrollLeft || active.offsetLeft + active.offsetWidth > floors.scrollLeft + floors.clientWidth)) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  renderPanel();
  accessButton.setAttribute('aria-pressed', String(showAccess));
  cutButton.textContent = cut ? t('Voir le toit', 'Show roof') : t('Coupe', 'Cutaway');
  cutButton.setAttribute('aria-pressed', String(cut));
  const focusedRoom = pilotEnabled && layout && selectedRoom !== undefined ? plan?.storeys[current().level]?.rooms[selectedRoom] : undefined;
  const selectedVolume = pilotEnabled && layout ? undefined : chosen();
  info.textContent = (focusedRoom?.area ?? (selectedVolume ? area(selectedVolume) : floor().parts.reduce((s, p) => s + area(p), 0))).toFixed(1) + ' m²';
  progress.textContent = proposing ? t('Création du bâtiment…', 'Generating building…') : busy ? t('Calcul du plan…', 'Planning…') : '';
  refreshBoard();
  const empty = !doc().levels.some(l => l.parts.length);
  volume.style.visibility = empty || !plan ? 'hidden' : '';
  if (empty && !proposing) progress.textContent = t('Tracez votre première forme sur le plan.', 'Draw your first shape on the plan.');
  detailControl.hidden = !pilotEnabled || empty;
  detailMenu.value = detail;
  const showMU = !detailControl.hidden && !cut && detail !== 'editing';
  stateControl.hidden = detailControl.hidden;
  stateMenu.disabled = busy || proposing || !!pendingJoin;
  stateMenu.value = doc().condition ?? 'maintained';
  const highDetail = detail === 'ultra' && !detailControl.hidden;
  if (plan && !empty)
    safely(() => {
      try {
        scene?.update(doc(), plan!, cut ? current().level : -1, selectedRoom, showMU, highDetail, roofModeForView());
      } catch (error) {
        if (!showMU) throw error;
        detail = 'editing';
        detailMenu.value = detail;
        scene?.update(doc(), plan!, -1, selectedRoom, false);
        tell(t('Vue MU indisponible. Volumes éditables affichés. ', 'MU view unavailable. Showing editable volumes. ') + String(error));
      }
    });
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
  } else if (key === 'escape') {
    cancelPreview();
    setTool(layout ? 'pickRoom' : 'select');
  } else if (key === 'delete') remove();
});
window.addEventListener('pagehide', e => {
  if (!e.persisted) {
    planRevision++;
    cancelPreview();
    board.destroy();
    scene?.destroy();
  }
});
if (pilotEnabled) {
  layout = cut = !unifiedDraw;
  tool = layout ? 'pickRoom' : 'select';
  const leavePilot = () => {
    const url = new URL(location.href);
    url.searchParams.delete('plans');
    location.assign(url);
  };
  void import('./pilotPanel')
    .then(({ createPilotPanel }) => {
      pilotPanel = createPilotPanel({
        root,
        drawBar: unifiedDraw ? generator.bar : undefined,
        revision: () => revision,
        floor: () => current().level,
        active: () => ({ selection: current().pilot, edited: current().pilotEdited, design: doc() }),
        build: async draw => prepareCatalogue(await generator.build(undefined, undefined, draw)),
        leave: leavePilot,
        open(design, selection, initial) {
          const d = validateDesign(design);
          if (d.levels.some(l => l.parts.length && !l.layout && !l.fixed)) throw Error(t('Le résultat ne contient pas tous les plans.', 'The result is missing one or more floor layouts.'));
          const sameCase = current().pilot?.id === selection.id && current().design.massingSeed === d.massingSeed && current().design.levels.length === d.levels.length && d.levels.every((l, i) => l.id === doc().levels[i].id);
          const index = sameCase ? Math.min(current().level, d.levels.length - 1) : (d.basements ?? 0);
          const next = snapshot(d, index);
          if (sameCase) {
            next.shift = current().shift;
            requireFit(d, plotOf(next));
          } else placeReplacement(next);
          if (sameCase && d.levels[index].parts.some(p => p.id === current().selected)) next.selected = current().selected;
          next.pilot = selection;
          if (initial) {
            journal.cancelReplacement();
            journal.now = next;
            savedDesign = d;
          } else journal.commit(next);
          layout = cut = !(unifiedDraw && initial);
          roofMode = false;
          roofSelection = [];
          selectedRoom = selectedItem = undefined;
          tool = layout ? 'pickRoom' : 'select';
          annexTool = false;
          operation = 'add';
          generator.sync();
          panel.scrollTop = 0;
          changed(!sameCase);
        },
      });
      if (!pilotDraft && revision === 1) pilotPanel.start();
    })
    .catch(error => {
      deck.insertBefore(button(t('Retour à l’atelier', 'Return to workshop'), leavePilot), tabs);
      tell(error);
    })
    .finally(() => (pilotStarting = false));
}
changed(true);

if (new URLSearchParams(location.search).get('test') === '1') {
  Object.assign(window, {
    __v2Test: {
      async settled({ timeout = 30000 } = {}) {
        const start = performance.now();
        do {
          if (performance.now() - start > timeout) throw Error('Workshop did not settle');
          await new Promise(requestAnimationFrame);
        } while (busy || proposing || pilotStarting || pilotPanel?.loading);
        await new Promise(requestAnimationFrame);
        if (!plan) throw Error(warning.textContent ?? 'No plan');
      },
      async atelierProbe(role: string, variant = 'auto', interiors = false, draw?: number) {
        const d = await generator.build(role, variant, draw);
        if (interiors) {
          const result = await propose(d);
          result.plan.storeys.forEach((s, i) => (d.levels[i].layout = s));
          validateDesign(d);
          return {
            recipe: result.plan.recipe,
            access: accessGraph(result.plan.storeys, d.basements).map(nodes => {
              const { disconnected, indirect, privateStairs } = accessIssues(nodes);
              return { disconnected: disconnected.length, indirect: indirect.length, privateStairs: privateStairs.length, passages: nodes.filter(n => n.room.kind === 'passage').length };
            }),
            rooms: result.plan.storeys.map(s => s.rooms.length),
            warnings: result.warnings,
            note: d.generationNote,
            uses: result.plan.storeys.flatMap(s => s.rooms.map(r => r.purpose ?? r.kind)),
            furniture: result.plan.storeys.flatMap(s => s.furniture?.map(f => f.kind) ?? []),
            parts: d.levels.map(l => l.parts.length),
          };
        }
        return { levels: d.levels.length, parts: d.levels[0]?.parts.length, note: d.generationNote };
      },
      atelier: () => structuredClone({ design: doc(), plan, warning: warning.textContent, scene: !!scene, selected: current().selected, selectedRoom, selectedItem, roofSelection, ghostAbove, cut, detail, ultra: detail === 'ultra', active: current().level }),
    },
  });
}
