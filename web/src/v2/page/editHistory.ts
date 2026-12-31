/**
 * Transactions and the common undo/redo of committed map edits (backlog E09 and E12).
 *
 * `installEditHistory` (called by `createPageActions`, once every owner module has built its operations) wraps the
 * stable operations that commit a project change: `generate`, `applyDirectMapEdit`, `redrawNames` and `loadProject`.
 * Each wrapped call is one transaction:
 * - its draft stays out of the autosave until it completes (`holdAutosave`): a page closed meanwhile stores the last
 *   committed recipe, not the half-applied one;
 * - a local edit that fails, is refused or is cancelled gives back the committed settings and modifications (and map,
 *   when the run had already replaced it), so no residual change survives a reopening;
 * - a completed one becomes one undo entry holding settings, seeds, names, modifications, map and selected place.
 * Changes made outside those operations are caught on the next `v2-recipe-change`: a replaced map becomes an entry
 * ("Map change"); a recipe change alone joins the committed state without an entry of its own;
 * - a choice made for a town, a lot or a house belongs to the run that draws it: undoing that run, or its refusal, takes
 * the choice back with it (`drawn`), else the next edit of the town would bring it back, or be refused for it.
 *
 * `mountEditHistory` adds the Undo/Redo buttons and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z, Ctrl/Cmd+Y. The keys yield to a
 * focused text control (it undoes its text), an open dialog, and any editor that handled them first (road, river,
 * outline and wall sessions keep their own history and mark the event handled).
 */
import { onPageLeft } from '../pageLeft';
import type { PageActions, PageState } from './contract';
import type { World } from '../../gen/types';
import type { V2Settings } from '../contracts';
import { EditHistory, cloneRecipe, historyShortcut, ownsTextUndo, townChoices, withTownChoices, type HistoryStep, type TownChoices } from '../editHistory';
import { nativeCityRecords } from '../nativeProducts';
import { holdAutosave } from '../autosave';
import { persistedSettings } from './machineDefault';
import { onLanguageChange, registerMessages, translate } from '../i18n';
import { $ } from './dom';
import { shapeToolsOf } from './shapeTools';

registerMessages({
  Undo: { en: 'Undo', fr: 'Annuler' },
  Redo: { en: 'Redo', fr: 'Rétablir' },
  'Nothing to undo': { en: 'Nothing to undo', fr: 'Rien à annuler' },
  'Nothing to redo': { en: 'Nothing to redo', fr: 'Rien à rétablir' },
  'Undone:': { en: 'Undone:', fr: 'Annulé :' },
  'Redone:': { en: 'Redone:', fr: 'Rétabli :' },
  'Wait for the current operation to finish.': { en: 'Wait for the current operation to finish.', fr: 'Attendez la fin de l’opération en cours.' },
  'Finish or cancel the current tool first.': { en: 'Finish or cancel the current tool first.', fr: 'Terminez ou annulez d’abord l’outil en cours.' },
  'The edit did not complete. The previous state is kept.': { en: 'The edit did not complete. The previous state is kept.', fr: 'La modification n’a pas abouti. L’état précédent est conservé.' },
  'The previous state could not be restored.': { en: 'The previous state could not be restored.', fr: 'L’état précédent n’a pas pu être rétabli.' },
  'Edit a building': { en: 'Edit a building', fr: 'Modifier un bâtiment' },
  'Settlement edit': { en: 'Settlement edit', fr: 'Modification de lieu' },
  'Settlements rebuilt': { en: 'Settlements rebuilt', fr: 'Lieux reconstruits' },
  'Map edit': { en: 'Map edit', fr: 'Modification de la carte' },
  Names: { en: 'Names', fr: 'Noms' },
  'Map change': { en: 'Map change', fr: 'Changement de la carte' },
});

/** One committed project state. Maps are shared by reference (see editHistory.ts); recipe parts are private copies. */
export interface ProjectSnapshot {
  settings: V2Settings;
  mods: unknown[];
  world: World | undefined;
  pristine: World | undefined;
  smallPlaceRecipe: string | undefined;
  selectedTown: string;
  /** The town choices the towns of the map were drawn with. */
  drawn: TownChoices;
}

export interface EditHistoryControl {
  undo(): Promise<boolean>;
  redo(): Promise<boolean>;
  canUndo(): boolean;
  canRedo(): boolean;
  undoLabel(): string | undefined;
  redoLabel(): string | undefined;
  /** True while a wrapped operation runs or a step is being restored. */
  pending(): boolean;
  onChange(listener: () => void): () => void;
  /** For the test hook. */
  depth(): { undo: number; redo: number };
  /** One page edit (building edits) as a transaction: held out of the autosave, one undo entry when `run` resolves,
   * the committed recipe and map restored when it throws (the error is rethrown). */
  edit<R>(label: string, run: () => Promise<R>, ok?: (result: R) => boolean): Promise<R>;
  /** A change of the notes, of the tracing paper or of the building palettes: one undo entry, which gives back these alone, without a run. */
  note(label: string, change: () => void, coalesce?: string): void;
}

const HISTORY_LIMIT = 20;
/** The editors whose open draft a global undo must not pull the map from under. */
const editorHasDraft = (state: PageState): boolean => {
  const editors: { pending?(): boolean; active?(): boolean }[] = [state.riverEditor, state.wallShapeEditor];
  return editors.some(editor => editor.pending?.()) || !!(state.contourEditor as { active?(): boolean }).active?.();
};

const controls = new WeakMap<PageState, EditHistoryControl>();
export function editHistoryOf(state: PageState): EditHistoryControl | undefined {
  return controls.get(state);
}

/** Rerouting the entrances and drawing the town are one edit. If either
 * generation is refused, restore both the recipe and the original roads. */
export function redrawTownPlan(state: PageState, run: () => Promise<boolean>): Promise<boolean> {
  const history = editHistoryOf(state);
  return history ? history.edit('Settlement edit', run, done => done) : run();
}

export function installEditHistory(state: PageState, actions: PageActions): EditHistoryControl {
  const history = new EditHistory<ProjectSnapshot>(HISTORY_LIMIT);
  const listeners = new Set<() => void>();
  let depth = 0,
    restoring = false,
    absorbTimer: ReturnType<typeof setTimeout> | undefined;
  const notify = () => listeners.forEach(listener => listener());

  /** The committed map: a stage preview shows another map over it. */
  const committedWorld = () => (state.previewBase ?? state).world;
  const committedPristine = () => state.previewBase?.pristine ?? (state.previewBase ? state.previewBase.world : state.pristine);

  const townsOf = (world: World | undefined) => nativeCityRecords(world);
  function snapshot(): ProjectSnapshot {
    const head = history.head,
      drawn = head && townsOf(head.world) === townsOf(committedWorld()) ? head.drawn : cloneRecipe(townChoices(state.settings));
    return { drawn, settings: cloneRecipe(state.settings), mods: cloneRecipe(state.mods), world: committedWorld(), pristine: committedPristine(), smallPlaceRecipe: state.smallPlaceRecipe, selectedTown: state.selectedTown };
  }
  const mapChanged = (head: ProjectSnapshot) => head.world !== committedWorld() || head.pristine !== committedPristine();

  /** What a forced autosave stores while a transaction holds it: the committed state, never the draft. */
  function committedRecipe() {
    const head = history.head;
    return head && { settings: persistedSettings(head.settings), mods: head.mods, world: head.pristine ?? head.world };
  }

  /** Fold the changes made outside the wrapped operations into the history (see the module comment). */
  function absorb(): void {
    absorbTimer = undefined;
    if (depth > 0 || restoring) return;
    if (state.busy) {
      // An unwrapped run (a road edit rebuilding its towns) owns the state: look again once it has ended.
      absorbTimer = setTimeout(absorb, 250);
      return;
    }
    const head = history.head;
    if (!head) history.reset(snapshot());
    else if (mapChanged(head)) history.commit(snapshot(), 'Map change');
    else history.replaceHead(snapshot());
    notify();
  }
  function scheduleAbsorb(): void {
    if (depth > 0 || restoring || absorbTimer !== undefined) return;
    // Next task: a caller that changes the recipe and then starts its operation in the same task keeps the
    // pre-change state as the operation's "before".
    absorbTimer = setTimeout(absorb, 0);
  }
  function cancelAbsorb(): void {
    clearTimeout(absorbTimer);
    absorbTimer = undefined;
  }
  window.addEventListener('v2-recipe-change', scheduleAbsorb);
  // A background village build completes the committed map without being an edit.
  window.addEventListener('v2-place-built', () => {
    const head = history.head;
    if (head && depth === 0 && !restoring && !state.previewBase) history.replaceHead({ ...head, world: state.world, pristine: state.pristine });
  });

  interface TransactionOptions<R> {
    ok?(result: R): boolean;
    /** Give back the committed state when the operation does not complete. */
    rollback?: boolean;
    /** Keep the draft out of the autosave until the end. */
    hold?: boolean;
    /** Successive operations of this kind merge into one entry (typing a name). */
    coalesce?: string;
    /** A project-level run: the earlier states no longer apply. */
    reset?: boolean;
  }

  async function transaction<R>(label: string, run: () => Promise<R>, options: TransactionOptions<R> = {}): Promise<R> {
    if (restoring || depth > 0) {
      // Nested in another operation (or in a restore): the outer one commits.
      depth++;
      try {
        return await run();
      } finally {
        depth--;
      }
    }
    cancelAbsorb();
    if (!history.head) history.reset(snapshot());
    depth++;
    const release = options.hold ? holdAutosave(committedRecipe) : undefined;
    let ok = false;
    try {
      const result = await run();
      ok = options.ok ? options.ok(result) : true;
      return result;
    } finally {
      depth--;
      try {
        if (ok) settle(label, options);
        else if (options.rollback) await rollback();
      } catch (error) {
        console.error('Edit history:', error);
      } finally {
        release?.();
        notify();
      }
    }
  }

  function settle(label: string, options: TransactionOptions<unknown>): void {
    const head = history.head;
    if (options.reset || !head) history.reset(snapshot());
    else if (!mapChanged(head)) history.replaceHead(snapshot());
    // The undo of the road and river editors shows a map of the history again: no new operation.
    else if (!history.retrace(({ world }) => !!world && world === committedWorld(), retraced)) history.commit(snapshot(), label, options.coalesce);
  }
  function retraced(found: ProjectSnapshot): ProjectSnapshot {
    state.pristine = found.pristine;
    return snapshot();
  }

  /** A failed, refused or cancelled edit: the committed recipe comes back; the map too when the run had replaced it. */
  async function rollback(): Promise<void> {
    const head = history.head;
    if (!head) return;
    if (mapChanged(head)) {
      await restoreGuarded(head);
      return;
    }
    const settings = cloneRecipe(state.cancelled ? head.settings : withTownChoices(head.settings, head.drawn));
    state.settings = { ...settings, tracing: state.settings.tracing };
    state.mods = cloneRecipe(head.mods);
    restoring = true;
    try {
      await actions.syncControls();
      actions.touchRecipe();
      state.inspectorForms.forEach(form => form.sync());
    } finally {
      restoring = false;
    }
  }

  async function restoreGuarded(target: ProjectSnapshot): Promise<void> {
    restoring = true;
    try {
      await restore(target);
    } finally {
      restoring = false;
    }
  }

  const noteLabels = new Set<string>();
  function noteChange(label: string, change: () => void, coalesce?: string): void {
    const recorded = !!history.head && depth === 0 && !restoring && !state.busy;
    if (recorded) {
      cancelAbsorb();
      absorb();
    }
    change();
    if (recorded) {
      noteLabels.add(label);
      history.commit(snapshot(), label, coalesce);
    }
    actions.touchRecipe();
    notify();
  }
  /** The map stays as it is, with whatever else has changed since. */
  function restoreNotes({ pins, tracing, palettes }: V2Settings): void {
    for (const [key, value] of [
      ['pins', pins],
      ['tracing', tracing],
      ['palettes', palettes],
    ] as const)
      if (value) Object.assign(state.settings, { [key]: cloneRecipe(value) });
      else delete state.settings[key];
    history.replaceHead(snapshot());
    actions.touchRecipe();
    actions.scheduleAppearance(true);
    notify();
  }

  /** Puts a committed state back on the page, as a project load does but without re-deriving names or edits. */
  async function restore(target: ProjectSnapshot): Promise<void> {
    await state.smallPlaces?.stop();
    const current = state.world;
    let world = target.world,
      pristine = target.pristine;
    // Water caches follow the map's water revision: a restored older map must not reuse the newer map's water.
    if (world && current && world.terrain !== current.terrain) {
      const revision = Math.max(Number(world.stats['v2.waterEditRevision'] ?? 0), Number(current.stats['v2.waterEditRevision'] ?? 0)) + 1;
      const bump = (map: World): World => ({ ...map, stats: { ...map.stats, 'v2.waterEditRevision': revision } });
      const bumped = bump(world);
      pristine = pristine === world ? bumped : pristine && bump(pristine);
      world = bumped;
      if (history.head === target) history.replaceHead({ ...target, world, pristine });
    }
    state.previewBase = undefined;
    state.labelBaseline = undefined;
    // The tracing paper is no edit of the map: it stays through an undo.
    const settings = cloneRecipe(townsOf(world) === townsOf(current) ? target.settings : withTownChoices(target.settings, target.drawn));
    state.settings = { ...settings, tracing: state.settings.tracing };
    state.mods = cloneRecipe(target.mods);
    state.pristine = pristine;
    state.world = world;
    state.smallPlaceRecipe = target.smallPlaceRecipe;
    state.selectedTown = target.selectedTown;
    state.client.invalidateRetained(pristine ?? world);
    actions.touchRecipe();
    await actions.syncControls();
    if (world) {
      await state.client.show(world, true);
      state.canvas.hidden = false;
      $('#empty-map').hidden = true;
    } else {
      await state.client.clear();
      state.canvas.hidden = true;
      $('#empty-map').hidden = false;
    }
    actions.updateWorld();
  }

  async function move(redo: boolean): Promise<boolean> {
    if (depth > 0 || restoring || state.busy) {
      actions.toast('Wait for the current operation to finish.');
      return false;
    }
    // Roads edited but not finished: their own steps, then those of the page before and after them.
    if (await state.roadEditor.history(redo)) return true;
    if (!redo && shapeToolsOf(state)?.undoWaiting()) return true;
    if (editorHasDraft(state)) {
      actions.toast('Finish or cancel the current tool first.');
      return false;
    }
    // Changes not yet folded in (an unrecorded edit, a recipe change) join the history first: redo brings them back.
    cancelAbsorb();
    absorb();
    const step: HistoryStep<ProjectSnapshot> | undefined = redo ? history.redo() : history.undo();
    if (!step) {
      actions.toast(redo ? 'Nothing to redo' : 'Nothing to undo');
      return false;
    }
    if (noteLabels.has(step.label)) {
      restoreNotes(step.target.settings);
      actions.toast(`${translate(redo ? 'Redone:' : 'Undone:')} ${translate(step.label)}`);
      return true;
    }
    for (const editor of [state.roadEditor, state.riverEditor, state.wallShapeEditor] as { active?(): boolean; stop?(): void }[]) if (editor.active?.()) editor.stop?.();
    restoring = true;
    actions.setBusy(true, false, true);
    let done = false;
    try {
      await restore(step.target);
      done = true;
    } catch (error) {
      console.error('Edit history restore failed:', error);
      history.revert(step);
      // Best effort: put the state the page had before the step back.
      try {
        if (history.head) await restore(history.head);
      } catch (again) {
        console.error('Edit history: previous state restore failed:', again);
      }
      actions.toast('The previous state could not be restored.', true);
    } finally {
      restoring = false;
      actions.setBusy(false);
      notify();
    }
    if (done) actions.toast(`${translate(redo ? 'Redone:' : 'Undone:')} ${translate(step.label)}`);
    return done;
  }

  // The wrapped operations. Every owner module calls them through `actions` at call time, so the wrappers apply to
  // every caller (inspectors, editors, the stage chain, the test hook).
  const generate = actions.generate;
  actions.generate = (action, key, townStage, terrainStage, keys, cityOutput, keepCustom = false, local = false) => {
    const call = () => generate(action, key, townStage, terrainStage, keys, cityOutput, keepCustom, local);
    // Refused at once by generate itself; a preview stage shows a map over the committed one without changing it.
    if (state.busy || (terrainStage && terrainStage !== 'cover-climate')) return call();
    const edit = !!local || (action === 'town' && !!key);
    const towns = action === 'town' || action === 'towns';
    const label = edit ? (townStage === 'buildings' ? 'Edit a building' : 'Settlement edit') : action === 'roads' ? 'Roads' : 'Settlements rebuilt';
    // A new relief starts another map; places and roads made again are an edit of the map they were on.
    const fresh = action === 'all' || action === 'terrain' || (!towns && action !== 'roads' && !committedWorld()?.settlements?.length && !history.canUndo());
    return transaction(label, call, { ok: done => done, rollback: edit, hold: edit, reset: fresh });
  };
  const applyDirectMapEdit = actions.applyDirectMapEdit;
  actions.applyDirectMapEdit = (next, label = 'Map edit') => transaction(label, () => applyDirectMapEdit(next), { hold: true, rollback: true });
  const redrawNames = actions.redrawNames;
  actions.redrawNames = mode => (state.busy ? redrawNames(mode) : transaction('Names', () => redrawNames(mode), { hold: true, coalesce: 'names' }));
  const loadProject = actions.loadProject;
  actions.loadProject = async (project, rebuilds) => {
    cancelAbsorb();
    depth++;
    try {
      await loadProject(project, rebuilds);
    } finally {
      depth--;
      // Another project: the states of the previous one never come back, even after a half-failed load.
      history.reset(snapshot());
      notify();
    }
  };

  const control: EditHistoryControl = {
    undo: () => move(false),
    redo: () => move(true),
    canUndo: () => history.canUndo(),
    canRedo: () => history.canRedo(),
    undoLabel: () => history.undoLabel(),
    redoLabel: () => history.redoLabel(),
    pending: () => depth > 0 || restoring,
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    depth: () => history.depth,
    edit: (label, run, ok) => transaction(label, run, { hold: true, rollback: true, ok }),
    note: noteChange,
  };
  controls.set(state, control);
  return control;
}

/** Undo/Redo buttons at the head of the project actions, and the keyboard shortcuts. */
export function mountEditHistory(state: PageState): void {
  const control = editHistoryOf(state);
  if (!control) return;
  const anchor = document.getElementById('import-open');
  const group = document.createElement('span');
  group.className = 'edit-history';
  group.setAttribute('role', 'group');
  const button = (id: string, glyph: string, keys: string) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.id = id;
    element.className = 'edit-history-button';
    element.textContent = glyph;
    element.setAttribute('aria-keyshortcuts', keys);
    group.append(element);
    return element;
  };
  const undo = button('history-undo', '↶', 'Control+Z Meta+Z'),
    redo = button('history-redo', '↷', 'Control+Shift+Z Meta+Shift+Z Control+Y');
  if (anchor) anchor.before(group);
  else document.querySelector('.project-actions')?.prepend(group);
  undo.onclick = () => void control.undo();
  redo.onclick = () => void control.redo();

  const sync = () => {
    const undoLabel = control.undoLabel(),
      redoLabel = control.redoLabel();
    const undoText = undoLabel ? `${translate('Undo')}: ${translate(undoLabel)}` : translate('Nothing to undo'),
      redoText = redoLabel ? `${translate('Redo')}: ${translate(redoLabel)}` : translate('Nothing to redo');
    undo.disabled = !undoLabel;
    redo.disabled = !redoLabel;
    undo.title = undoText;
    redo.title = redoText;
    undo.setAttribute('aria-label', undoText);
    redo.setAttribute('aria-label', redoText);
  };
  sync();
  const unlisten = control.onChange(sync),
    unlistenLanguage = onLanguageChange(sync);

  // The editors add their window key listener when a tool starts, after this one, and skip events already marked
  // handled: the page neither marks the key nor acts until the dispatch has ended, then acts only if no editor took it.
  /** The text field being typed in. A field that only has the focus (an editor puts it there) keeps no undo from the map. */
  let typed: EventTarget | null = null;
  const typing = (event: Event) => (typed = event.type === 'input' ? event.target : null);
  for (const type of ['input', 'change', 'focusin'] as const) window.addEventListener(type, typing, true);
  const onKey = (event: KeyboardEvent) => {
    const command = historyShortcut(event);
    if (!command || event.defaultPrevented || event.repeat) return;
    if ([event.target, document.activeElement].some(field => field === typed && ownsTextUndo(field))) return;
    if (document.querySelector('dialog:modal')) return;
    setTimeout(() => {
      if (event.defaultPrevented) return;
      void (command === 'redo' ? control.redo() : control.undo());
    }, 0);
  };
  window.addEventListener('keydown', onKey);
  onPageLeft(() => {
    unlisten();
    unlistenLanguage();
    window.removeEventListener('keydown', onKey);
    for (const type of ['input', 'change', 'focusin'] as const) window.removeEventListener(type, typing, true);
  });
}
