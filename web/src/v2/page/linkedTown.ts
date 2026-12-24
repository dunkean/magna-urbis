/**
 * A town opened from an Azgaar link: the link reopens the version edited in this browser, and the edits made here are
 * saved for the next time. Storage: ../linkedTowns.ts.
 */
import type { World } from '../../gen/types';
import type { V2Settings } from '../contracts';
import type { PageActions, PageState } from './contract';
import { seedRoot } from '../../../../rust/bridge/generationSeed';
import { chooseAction, confirmAction } from '../actionDialog';
import { autosaveHeld } from '../autosave';
import { cityEmbedHints } from '../cityEmbedInput';
import { numberLocale, translate } from '../i18n';
import { deleteLinkedTown, linkedTowns, obviousTown, saveLinkedTown, townRecipe, type LinkedTown } from '../linkedTowns';
import { projectWorld } from '../project';
import { openProjectPayload } from '../projectBinary';
import { editHistoryOf } from './editHistory';
import { projectJob, writeProject } from './projectWorkers';

type Project = { settings: V2Settings; mods: unknown[]; world?: World };
const SAVE_DELAY_MS = 1500;

/** The linked town on the page, with the recipe and the map it was loaded or last saved with. */
let current: { town: Omit<LinkedTown, 'savedAt' | 'project'>; root: string; recipe: string; world?: World; saved: boolean } | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let saving: Promise<void> | undefined;
let listening = false;

/** An edit not saved yet. The villages built in the background change the map without being one. */
function unsaved(state: PageState): boolean {
  if (!current) return false;
  const recipe = townRecipe(state.settings, state.mods);
  if (recipe === current.recipe && projectWorld(state) === current.world) return false;
  return current.saved || recipe !== current.recipe || !!editHistoryOf(state)?.canUndo();
}

async function save(state: PageState, actions: PageActions): Promise<void> {
  clearTimeout(timer);
  await saving;
  if (!current || !unsaved(state)) return;
  const opened = current,
    { settings, mods } = state,
    world = projectWorld(state),
    first = !opened.saved,
    before = { recipe: opened.recipe, world: opened.world, saved: opened.saved };
  Object.assign(opened, { recipe: townRecipe(settings, mods), world, saved: true });
  saving = writeProject('binary', { settings, world, mods })
    .then(async project => {
      await saveLinkedTown({ ...opened.town, savedAt: Date.now(), project });
      if (first) actions.toast('Your edits are kept in this browser: Azgaar’s link opens the town with them.');
    })
    .catch(error => {
      Object.assign(opened, before);
      console.error('Linked town:', error);
      actions.toast('This town could not be saved in the browser. Use Save map to keep your edits.', true);
    })
    .finally(() => (saving = undefined));
  await saving;
}

function listen(state: PageState, actions: PageActions): void {
  if (listening) return;
  listening = true;
  const later = () => {
    clearTimeout(timer);
    // Another map took the page (a new landscape): it is not this town any more.
    if (current && seedRoot(state.settings.options.seed) !== current.root) current = undefined;
    if (!current) return;
    timer = setTimeout(() => {
      if (state.busy || autosaveHeld()) later();
      else void save(state, actions);
    }, SAVE_DELAY_MS);
  };
  window.addEventListener('v2-recipe-change', later);
  editHistoryOf(state)?.onChange(later);
  // Going back to Azgaar's tab: its next click may come before the delay.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && !state.busy && !autosaveHeld()) void save(state, actions);
  });
}

/** Another project replaces the town: store its last edits, then stop following it. */
export async function leaveLinkedTown(state: PageState, actions: PageActions): Promise<void> {
  if (!current) return;
  if (!autosaveHeld()) await save(state, actions);
  clearTimeout(timer);
  current = undefined;
}

const date = (town: LinkedTown): string => new Intl.DateTimeFormat(numberLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(town.savedAt);

/** The version to open; undefined: the town as Azgaar's data makes it. */
async function choose(towns: readonly LinkedTown[], source: string): Promise<LinkedTown | undefined> {
  const { value } = await chooseAction({
    id: 'linked-town-dialog',
    title: 'Saved versions of this town',
    message: towns.some(town => town.source === source) ? 'Your edited versions stay saved, whichever one you open.' : 'Azgaar’s data for this town has changed since you edited it. Your edited versions stay saved, whichever one you open.',
    cancelValue: towns[0].id,
    choices: [
      { value: 'delete', label: 'Delete the edited versions', danger: true },
      { value: 'original', label: 'Make it from Azgaar’s data' },
      ...towns.map((town, index) => ({ value: town.id, label: translate('Edited {date}').replace('{date}', date(town)), primary: !index })),
    ],
  });
  if (value !== 'delete') return towns.find(town => town.id === value);
  if (!(await confirmAction('Delete every edited version of this town? This cannot be undone.', { id: 'linked-town-delete', confirmLabel: 'Delete the edited versions', danger: true }))) return choose(towns, source);
  await Promise.all(towns.map(town => deleteLinkedTown(town.id)));
  return undefined;
}

/** Opens a link's town: its edited version, or the one `generate` makes of the link's data. */
export async function openLinkedTown(state: PageState, actions: PageActions, source: string, generate: () => Promise<Project>): Promise<void> {
  const { seed } = cityEmbedHints(source);
  const open = async (town: LinkedTown | undefined): Promise<void> => {
    actions.setBusy(true);
    try {
      let project: Project | undefined;
      if (town)
        try {
          project = await openProjectPayload(await projectJob<Blob>({ action: 'unpack', buffer: await town.project.arrayBuffer() }));
        } catch (error) {
          console.error('Linked town:', error);
          actions.toast('The edited version could not be opened. It stays saved.', true);
        }
      const reopened = project && town;
      await actions.loadProject(project ?? (await generate()));
      current = { town: { id: reopened?.id ?? crypto.randomUUID(), seed, source }, root: seedRoot(state.settings.options.seed), recipe: townRecipe(state.settings, state.mods), world: projectWorld(state), saved: false };
      listen(state, actions);
      if (!reopened) return;
      if (reopened.source !== source) await saveLinkedTown({ ...reopened, source });
      actions.toast(translate('The town is open as you edited it, {date}.').replace('{date}', date(reopened)), false, {
        label: 'Choose another version',
        run: () => {
          if (!state.busy) void versions(true).catch(error => actions.toast(String(error), true));
        },
      });
    } finally {
      actions.setBusy(false);
    }
  };
  const versions = async (ask: boolean): Promise<void> => {
    const towns = await linkedTowns(seed);
    const obvious = ask ? undefined : obviousTown(towns, source);
    await open(obvious ?? (towns.length ? await choose(towns, source) : undefined));
  };
  await versions(false);
}
