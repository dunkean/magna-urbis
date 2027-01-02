/** Everything that computes: edits checked before they enter the journal, room plans, additions awaiting a decision, and replacements of the whole building. */
import { readLevelNote } from '../levelNotes';
import type { PlanStorey } from '../../interiors/contract';
import { funeraryPlan } from '../../interiors/funerary';
import { displayRoutes } from '../accessGraph';
import { prepareCatalogue } from '../catalogueDraw';
import { firstOpenings } from '../citySource';
import { t } from '../catalogue';
import { markDrawEdits } from '../drawEdits';
import { validateDesign } from '../geometry';
import { explainBlocked } from '../joinAccess';
import { reviewJoin, type JoinReview } from '../joinReview';
import { fits, footprint } from '../planFootprint';
import { planInput } from '../planInput';
import { prepareLayouts, type CutReview } from '../preserve';
import type { Design, InteriorPlan, Level } from '../types';
import { board } from './boardView';
import { generator, drawPanel } from './drawBar';
import { roofMembers } from './edits';
import { showView } from './header';
import { lift } from './modelView';
import { panel, root, tell, warning } from './page';
import { refresh } from './refresh';
import { current, doc, floor, ground, journal, persistDraft, placeReplacement, plotOf, requireFit, snapshot, title, type WorkshopSnapshot } from './session';
import { state } from './state';

/** What the displayed plan was computed from, and what it reported. */
let planned: { input: string; warnings: string[] } | undefined;

export function cancelPreview() {
  state.pendingJoin = undefined;
  journal.cancelReplacement();
  if (state.joining || drawPanel.loading) {
    state.revision++;
    if (state.joining) state.joining = state.busy = false;
    drawPanel.sync();
  }
}
export function beginReplacement(draw = false) {
  cancelPreview();
  const signal = journal.beginReplacement();
  if (draw) {
    state.proposing = true;
    signal.addEventListener(
      'abort',
      () => {
        state.proposing = false;
      },
      { once: true },
    );
  }
  refresh();
  return signal;
}

/** The first building of an empty workshop opens untouched, with nothing to undo or to lose. */
export async function openFirst() {
  const signal = beginReplacement(true);
  try {
    const design = await prepareCatalogue(structuredClone(await generator.draw(signal)));
    if (signal.aborted) return;
    journal.cancelReplacement();
    journal.now = snapshot(design);
    state.savedDesign = design;
    generator.sync();
    changed(true);
  } catch (e) {
    if (signal.aborted) return;
    journal.cancelReplacement();
    refresh();
    tell(e);
  }
}

/** Replace the building by a drawn or chosen one. The previous building stays onscreen
 * until the complete replacement, including its editable layouts, is ready. */
export async function suggest(build: (signal: AbortSignal) => Promise<Design>): Promise<boolean> {
  if (state.proposing || state.busy) return false;
  const fromModels = generator.models.open;
  const signal = beginReplacement(true);
  const stale = () => signal.aborted || (fromModels && !generator.models.open);
  try {
    const candidate = await build(signal);
    if (stale()) return false;
    const result = await prepareCatalogue(structuredClone(candidate));
    if (stale()) return false;
    replace(result, true);
    return true;
  } catch (e) {
    if (stale()) return false;
    if (generator.active) generator.error(String(e));
    else tell(e);
    return false;
  } finally {
    if (!signal.aborted) {
      state.proposing = false;
      refresh();
    }
  }
}
// Store only the underlying MU layout. Thickness and unfinished partitions
// belong to the level and are shared by both renderers.
export function undecorate(l: Level, s: PlanStorey): PlanStorey {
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
export function update(fn: (d: Design, l: Level, s: WorkshopSnapshot) => void, messages: string[] = []): boolean {
  try {
    const next = structuredClone(current());
    fn(next.design, next.design.levels[next.level], next);
    next.design = validateDesign(next.design);
    requireFit(next.design, plotOf(next));
    markDrawEdits(doc(), next.design);
    const cuts = new Map<number, CutReview>();
    const notes = prepareLayouts(doc(), next.design, cuts);
    if (JSON.stringify(next.design) === JSON.stringify(doc())) return true;
    const cut = cuts.get(next.level);
    if (next.design.levels[next.level].extend || cut) {
      if (!state.plan || state.busy) {
        tell(t('Calcul en cours. Attendez la fin du calcul avant d’ajouter une surface.', 'Planning in progress. Wait before adding another surface.'));
        return false;
      }
      void previewJoin(next, state.plan, [...messages, ...notes], cut);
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
  const index = next.level;
  const added = next.design.levels[index].extend ?? [];
  const ticket = ++state.revision;
  state.pendingJoin = state.lastJoin = undefined;
  state.joining = state.busy = true;
  drawPanel.sync();
  refresh();
  try {
    const { planAdditions } = await import('../planDraw');
    if (state.revision !== ticket || current().level !== index) return;
    const result = await planAdditions(next.design);
    if (state.revision !== ticket || current().level !== index) return;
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
      if (ticket !== state.revision) return;
      const correction = !!state.pendingJoin;
      journal.commit(next);
      if (correction) {
        state.layout = state.cut = state.showAccess = true;
        state.roofMode = false;
        state.tool = 'pickRoom';
        state.selectedRoom = report.target;
        state.selectedItem = undefined;
      }
      panel.scrollTop = 0;
      changed(false, [...notes, ...result.warnings], report);
    };
    if (report.blocked.length || report.missingFront || report.affectedLevel !== undefined) {
      state.pendingJoin = { report, keep, advice: explainBlocked(previous, result.plan, report) };
      panel.scrollTop = 0;
    } else keep();
  } catch (e) {
    if (ticket === state.revision) tell(e);
  } finally {
    if (ticket === state.revision) {
      state.joining = state.busy = false;
      refresh();
    }
  }
}
function planMessages(messages: string[]) {
  const grouped = new Map<string, string[]>();
  for (const note of new Set(messages)) {
    const { level, message } = readLevelNote(note);
    if (!grouped.has(message)) grouped.set(message, []);
    if (level !== undefined) grouped.get(message)!.push(title(level + ground()));
  }
  return Array.from(grouped, ([msg, levels]) => {
    if (!levels.length) return msg;
    return levels.join(', ') + ' — ' + msg;
  }).join(' ');
}
export function changed(fit = false, notes: string[] = [], report?: JoinReview) {
  state.revision++;
  const ticket = ++state.planRevision;
  state.joining = false;
  state.pendingJoin = undefined;
  state.lastJoin = report;
  state.routeStart = '';
  board.cancel();
  if (doc().generationNote) notes = [doc().generationNote!, ...notes];
  state.roofSelection = state.roofSelection.filter(id => floor().parts.some(p => p.id === id));
  persistDraft();
  // A new name, finish or roof keeps the accepted plan, and the 3D view with it.
  if (state.plan && planned?.input === planInput(doc())) {
    state.busy = false;
    warning.textContent = planMessages([...notes, ...planned.warnings]);
    drawPanel.sync();
    refresh();
    if (fit) board.fit();
    return;
  }
  lift.hidden = true;
  state.plan = planned = undefined;
  warning.textContent = planMessages(notes);
  state.busy = true;
  drawPanel.sync();
  refresh();
  if (fit) board.fit();
  void journal
    .compute(d => import('../planDraw').then(m => m.planAdditions(d)))
    .then(value => {
      if (ticket !== state.planRevision || !value) return;
      value.plan.storeys.forEach((storey, i) => {
        const l = doc().levels[i];
        if (!l.fixed) l.layout = storey;
        else if (l.extend) l.fixed = storey;
        delete l.extend;
      });
      state.plan = displayPlan(value.plan);
      firstOpenings(doc(), state.plan);
      planned = { input: planInput(doc()), warnings: value.warnings };
      if (value.walk?.length) displayRoutes(state.plan, ground(), value.walk);
      persistDraft();
      state.busy = false;
      warning.textContent = planMessages([...notes, ...value.warnings]);
      refresh();
      if (fit) state.scene?.reset();
    })
    .catch(e => {
      if (ticket !== state.planRevision) return;
      state.busy = false;
      warning.textContent = String(e);
      refresh();
    });
}
export function travel(back: boolean) {
  if (state.pendingJoin || state.joining || state.proposing || drawPanel.loading) {
    cancelPreview();
    refresh();
    return;
  }
  if (journal.travel(back)) {
    generator.sync();
    state.selectedRoom = state.selectedItem = state.inspectedJourney = state.pickStart = state.projectRoom = undefined;
    state.roofSelection = state.roofMode && current().selected ? roofMembers([current().selected!]) : [];
    changed();
  }
}

export function replace(d: Design, exterior = false) {
  // The replacement owns its own floors. A matching storey number is
  // not a reference to the same floor, especially across a cellar change.
  const next = snapshot(d);
  placeReplacement(next);
  journal.commit(next);
  if (exterior && root.dataset.view === 'plan') showView('both');
  state.layout = !exterior && d.levels.some(l => l.parts.length);
  state.roofMode = false;
  state.roofSelection = [];
  state.selectedRoom = undefined;
  state.tool = state.layout ? 'pickRoom' : 'select';
  state.annexTool = false;
  state.operation = 'add';
  state.cut = state.layout;
  state.selectedItem = state.inspectedJourney = state.pickStart = state.projectRoom = undefined;
  generator.sync();
  panel.scrollTop = 0;
  changed(true);
}
