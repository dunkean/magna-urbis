import { reserveEditor } from './editorTab';
import { familyOf, isSite } from '../interiors/families';
import { siteInput, isolatedModel, isolatedNames, isolatedSiteDesign, hasBank } from './isolatedSites';
import type { CityPlacementRequest } from '../../ui/urbanSilhouettes';
import { SiteQueue } from './siteQueue';
import './sheets.css';
import { fr, t, uses as roleNames, workshopLabels, cultures } from './catalogue';
import { el, button, field } from './controls';
import { saveFile } from '../battlemap/dom';
import { cultureRoles } from '../urbanEditOptions';
import { painter, sheetDesign } from './sheetPreview';
import { recommendedLot } from './variants';
import { prepareCatalogue, inspectEnvelope, pilotDraftKey } from './catalogueDraw';
import { round, sheetSeeds, cellKey, sheetRoles, reviewStore, type Decision, type Verdict } from './sheetReview';
import type { Design } from './types';

const url = new URL(location.href),
  params = url.searchParams;
const root = el('main', 'mu-sheets'),
  controls = el('header'),
  line = el('nav'),
  grid = el('div', 'review-grid');
const isolated = params.get('isolated') === '1';
const lodging = !isolated && params.get('lodging') === '1';
const title = lodging ? t('Auberges et relais', 'Inns and lodgings') : isolated ? t('Sites isolés de MU', 'MU isolated sites') : t('Planches de bâtiments', 'Building sheets');
document.title = title + ' · Magna Urbis';
document.documentElement.lang = fr ? 'fr' : 'en';
document.querySelector('#app')!.append(root);
document.querySelector('#boot-splash')?.remove();
function menu(options: Record<string, string>, value: string) {
  const node = el('select');
  for (const [id, label] of Object.entries(options)) node.add(new Option(label, id));
  if (Object.hasOwn(options, value)) node.value = value;
  return node;
}
// Paired rows use the same brief. Keep verdicts independent of the
// general catalogue, whose suggested lot size can change by culture.
const pairs = new Map<string, { role: string; variant: string; width: number; depth: number }>();
for (const [role, width, depth] of [
  ['commerce.inn', 26, 30],
  ['commerce.caravanserai', 44, 65],
] as const) {
  for (const variant of ['mu.city', 'auto']) pairs.set(role + '/' + variant, { role, variant, width, depth });
}
const siteNames = isolatedNames(fr);
const urbanNames = { ...roleNames, ...workshopLabels };
const uses = lodging ? Object.fromEntries([...pairs].map(([key, { role }]) => [key, roleNames[role] ?? role])) : isolated ? siteNames : urbanNames;
const ordered =
  isolated || lodging
    ? Object.keys(uses)
    : [
        ...new Set([
          'defence.castle.european',
          'arcane_alchemy_tower',
          'elite.palace',
          'dwelling',
          'cottage',
          'worship.cathedral',
          'worship.temple.major',
          'commerce.caravanserai',
          'commerce.inn',
          'defence.arsenal',
          'civic.bathhouse',
          'commerce.exchange',
          'commerce.market',
          'civic.harbour',
          'craft.shipyard',
          'well',
          'funerary.mausoleum',
          'civic.academy',
          'commerce.skyscraper',
          ...Object.keys(uses),
        ]),
      ].filter(r => Object.hasOwn(uses, r));
const culture = menu(cultures, params.get('culture') || 'european-organic');
const wealth = menu(Object.fromEntries(Array.from({ length: 21 }, (_, i) => [String(i * 5), i * 5 + ' %'])), params.get('wealth') || '55');
const scope = menu(
  {
    all: t('Toutes les fonctions', 'All uses'),
    ...(!lodging && !isolated && { buildings: t('Bâtiments seuls', 'Buildings only'), grounds: t('Terrains et installations', 'Grounds and installations') }),
    local: t('Usages locaux', 'Local uses'),
    removed: t('Lignes retirées', 'Removed rows'),
    todo: t('À vérifier', 'Pending'),
    fix: t('À corriger', 'To fix'),
  },
  params.get('scope') || 'all',
);
const query = el('input');
query.type = 'search';
query.value = params.get('q') ?? '';
query.placeholder = t('Fonction ou identifiant…', 'Use or ID…');
const view = menu({ outside: t('Extérieurs', 'Exteriors'), cut: t('Coupe du RDC', 'Ground cutaway') }, params.get('view') ?? 'outside');
const stats = el('span', 'statistics'),
  info = el('span', 'summary'),
  error = el('div', 'sheet-error');
const db = reviewStore();
const fault = (e: unknown) => (error.textContent = String(e));
// A hidden use is a reversible review filter across all wealth settings
// for this culture. It never removes the generator, comments or decisions.
const removed = new Set<string>();
const hiddenKey = (c: string) => 'mu-workshop-hidden/' + (lodging ? 'lodging/' : isolated ? 'isolated/' : '') + c;
function hiddenUses(c: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(hiddenKey(c)) ?? '[]');
    return Array.isArray(value) ? value.filter(r => ordered.includes(r)) : [];
  } catch {
    return [];
  }
}
const dump = button(t('Exporter les avis', 'Export reviews'), async () => {
  try {
    const reviews = await db.read();
    saveFile(
      new Blob(
        [
          JSON.stringify(
            {
              round,
              seeds: sheetSeeds,
              reviews,
              removed: Object.fromEntries(
                Object.keys(cultures)
                  .map(c => [c, hiddenUses(c)])
                  .filter(([, v]) => v.length),
              ),
            },
            null,
            2,
          ),
        ],
        { type: 'application/json' },
      ),
      'magna-urbis-' + round + '.json',
    );
  } catch (e) {
    fault(e);
  }
});
dump.title = t('Tous les avis enregistrés dans ce navigateur, toutes cultures et richesses confondues', 'All reviews in this browser across all cultures and wealth settings');
const jump = menu({ '': t('Aller à une fonction…', 'Jump to use…') }, '');
jump.className = 'jump';
jump.setAttribute('aria-label', jump.options[0].text);
const print = button(t('Imprimer la sélection', 'Print selection'), () => window.print());
print.title = t('Imprimer les lignes chargées autour de la vue actuelle', 'Print loaded rows near the viewport');
const heading = el('div', 'headline');
const switchSheet = (sites: boolean) =>
  button(
    (sites ? t('Sites isolés', 'Isolated sites') : t('Bâtiments', 'Buildings')) + ' (' + Object.keys(sites ? siteNames : urbanNames).length + ')',
    () => {
      params.set('culture', culture.value);
      params.set('isolated', sites ? '1' : '0');
      params.delete('lodging');
      for (const key of ['role', 'scope', 'view', 'q']) params.delete(key);
      location.assign(url);
    },
    !lodging && sites === isolated,
  );
const compareLodging = button(lodging ? t('Tous les bâtiments', 'All buildings') : t('Comparer les auberges', 'Compare inns'), () => {
  for (const key of ['role', 'scope', 'view', 'q', 'isolated']) params.delete(key);
  if (lodging) params.delete('lodging');
  else params.set('lodging', '1');
  location.assign(url);
});
const tabs = el('div', 'catalogue-tabs');
const urban = switchSheet(false),
  rural = switchSheet(true);
urban.setAttribute('aria-pressed', String(!lodging && !isolated));
rural.setAttribute('aria-pressed', String(isolated));
tabs.append(urban, rural);
if (!lodging) tabs.append(compareLodging);
else tabs.append(el('h1', '', title));
heading.append(el('strong', '', 'Magna Urbis'), tabs, stats, print, dump);
controls.append(field(t('Culture', 'Culture'), culture), field(t('Richesse', 'Wealth'), wealth), field(t('Afficher', 'Show'), scope), field(t('Rechercher', 'Search'), query), field(t('Vue', 'View'), view));
const neighbours = el('div', 'culture-cycle');
function step(by: number) {
  culture.selectedIndex = (culture.selectedIndex + by + culture.length) % culture.length;
  culture.dispatchEvent(new Event('input'));
}
const cycle = (by: number, name: string) => {
  const b = button(by < 0 ? '‹' : '›', () => step(by), false, name);
  b.setAttribute('aria-label', name);
  return b;
};
const cultureField = controls.firstElementChild!;
const cultureLabel = el('div', 'culture-label');
cultureLabel.append(cultureField);
neighbours.append(cycle(-1, t('Culture précédente', 'Previous culture')), cultureLabel, cycle(1, t('Culture suivante', 'Next culture')));
controls.prepend(neighbours);
const scale = menu({ fit: t('5 de front', '5 across'), large: t('3 de front', '3 across'), wide: t('2 de front', '2 across') }, params.get('size') ?? 'fit');
controls.append(field(t('Vignettes', 'Thumbnails'), scale));
function resizeSheet() {
  const top = grid.scrollTop,
    unit = grid.querySelector<HTMLElement>('.sheet-row')?.offsetHeight;
  root.dataset.size = scale.value;
  const row = grid.querySelector<HTMLElement>('.sheet-row');
  if (row && unit) grid.scrollTop = (top * row.offsetHeight) / unit;
  grid.scrollLeft = 0;
  params.set('size', scale.value);
  history.replaceState(null, '', url);
}
scale.onchange = resizeSheet;
resizeSheet();
if (lodging) {
  if (scope.value === 'local') scope.value = 'all';
  scope.querySelector('option[value=local]')?.remove();
}
if (isolated) {
  wealth.replaceChildren(new Option(t('Selon MU', 'From MU'), '-1'));
  view.value = 'outside';
  view.disabled = wealth.disabled = true;
  if (scope.value === 'local') scope.value = 'all';
  scope.querySelector('option[value=local]')?.remove();
}
const moveSeed = (sign: number) => grid.scrollBy({ left: sign * (grid.querySelector<HTMLElement>('.seed')?.offsetWidth ?? 250), behavior: 'instant' });
const back = button('‹', () => moveSeed(-1), false, t('Graine précédente', 'Previous seed'));
const forward = button('›', () => moveSeed(1), false, t('Graine suivante', 'Next seed'));
back.className = forward.className = 'move-seed';
line.append(info, back, forward, jump);
root.append(heading, controls, line, error, grid);
const scratch = el('canvas', 'scratch');
root.append(scratch);
const paint = painter(scratch);
const sites = new SiteQueue(grid);
async function edit(input: Design | (() => Promise<Design>)) {
  const editor = reserveEditor();
  if (!editor) throw Error(t('Autorisez l’ouverture de l’atelier dans un nouvel onglet.', 'Allow opening the workshop in a new tab.'));
  try {
    if (editor.tab.location.href === 'about:blank') editor.tab.document.body.textContent = typeof input === 'function' ? t('Ouverture du site…', 'Opening the site…') : t('Calcul du plan et vérification des accès…', 'Generating rooms and checking access…');
    const design = typeof input === 'function' ? await input() : await prepareCatalogue(input).catch(error => inspectEnvelope(input, error));
    if (!editor.current()) return;
    const target = new URL(location.href);
    for (const key of ['planches', 'isolated', 'lodging', 'role', 'culture', 'wealth', 'page', 'scope', 'view', 'q', 'compare', 'size']) target.searchParams.delete(key);
    editor.load(target, { [pilotDraftKey]: JSON.stringify({ design, pilot: { engine: 'pilot', id: 'catalogue', draw: design.seed } }) });
  } catch (e) {
    editor.fail();
    throw e;
  }
}
const values = new Map<string, Decision>();
function count() {
  const entries = [...values.values()].filter(e => !removed.has(e.role)),
    ok = entries.filter(d => d.status === 'ok').length,
    fix = entries.filter(d => d.status === 'fix').length;
  stats.textContent = ok + ' ' + t('validés', 'approved') + ' · ' + fix + ' ' + t('à corriger', 'to fix') + ' · ' + ((ordered.length - removed.size) * sheetSeeds.length - ok - fix) + ' ' + t('à vérifier', 'pending');
}
const cache = new Map<string, Design>();
let version = 0,
  running = false;
type Job = { host: HTMLElement; render: () => Promise<void> };
let jobs: Job[] = [];
async function run() {
  if (running) return;
  running = true;
  let lastFrame = performance.now();
  try {
    while (jobs.length) {
      const job = jobs.shift()!;
      if (!job.host.isConnected || !job.host.childElementCount) continue;
      if (isolated)
        void job.render().finally(() => {
          if (!sites.busy && !jobs.length) print.disabled = false;
        });
      else await job.render();
      if (performance.now() - lastFrame > 25) {
        await new Promise(requestAnimationFrame);
        lastFrame = performance.now();
      }
    }
  } finally {
    running = false;
    print.disabled = sites.busy;
  }
}
function addRow(grid: HTMLElement, role: string, revision: number) {
  const c = culture.value,
    w = Number(wealth.value),
    cut = view.value === 'cut';
  const pair = lodging ? pairs.get(role) : undefined;
  const [width, depth] = pair ? [pair.width, pair.depth] : isolated ? [0, 0] : recommendedLot(role, c, 'auto');
  const label = el('aside'),
    name = el('h2', '', uses[role]);
  label.dataset.index = grid.dataset.index;
  const approve: (() => void)[] = [];
  const approveRow = button(t('Valider la ligne', 'Approve row'), () => approve.forEach(f => f()));
  approveRow.disabled = true;
  approveRow.title = t('Valider les cases sans avis. Conserver les refus.', 'Approve pending cells. Keep rejected cases.');
  const source = pair ? (pair.variant === 'mu.city' ? t('MU · parcelle libre', 'MU · free plot') : t('Atelier · automatique', 'Workshop · automatic')) : role;
  label.append(name, el('small', '', source), el('span', '', isolated ? (hasBank(role) ? t('Rive et route', 'River and road') : t('Route', 'Road')) : width + ' × ' + depth + ' m'), approveRow);
  const restore = scope.value === 'removed';
  const toggle = button(restore ? t('Rétablir la ligne', 'Restore row') : t('Retirer la ligne', 'Remove row'), () => {
    const next = new Set(hiddenUses(c));
    if (restore) next.delete(role);
    else next.add(role);
    try {
      localStorage.setItem(hiddenKey(c), JSON.stringify([...next]));
    } catch (e) {
      fault(e);
      return;
    }
    const anchor = (grid.nextElementSibling ?? grid.previousElementSibling) as HTMLElement | null;
    const top = grid.parentElement!.scrollTop;
    params.delete('role');
    void refresh().then(() => {
      if (revision + 1 !== version) return;
      root.querySelector('.review-grid')!.scrollTop = top;
      jump.value = anchor?.dataset.role ?? '';
    });
  });
  toggle.className = 'remove-use';
  label.append(toggle);
  grid.append(label);
  let done = 0;
  for (const seed of sheetSeeds) {
    const key = cellKey(role, seed),
      entry = values.get(key);
    let status: Verdict = entry?.status ?? 'todo',
      design: Design | undefined,
      site: CityPlacementRequest[] | undefined;
    const tile = el('article'),
      canvas = el('canvas'),
      foot = el('footer'),
      note = el('input'),
      warning = el('div', 'message');
    const open = button(
      '',
      () => {
        if (isolated) {
          const zoom = el('dialog', 'site-zoom'),
            large = el('canvas');
          const label = uses[role] + ' · ' + seed;
          const status = el('p', 'site-status');
          status.setAttribute('role', 'status');
          const workshop = button(t('Ouvrir dans l’atelier', 'Open in workshop'), async () => {
            if (!site) return;
            workshop.disabled = true;
            status.textContent = '';
            try {
              await edit(() => isolatedSiteDesign(site!, label, role));
            } catch (e) {
              status.textContent = t('Ouverture impossible. ', 'Could not open the site. ') + (e instanceof Error ? e.message : String(e));
            } finally {
              workshop.disabled = false;
            }
          });
          workshop.disabled = !site;
          const actions = el('div', 'site-actions');
          actions.append(
            workshop,
            button(t('Fermer', 'Close'), () => zoom.close()),
          );
          zoom.append(el('h2', '', label), large, actions, status);
          root.append(zoom);
          zoom.onclose = () => zoom.remove();
          zoom.showModal();
          large.width = canvas.width;
          large.height = canvas.height;
          large.getContext('2d')!.drawImage(canvas, 0, 0);
          return;
        }
        if (design)
          void edit(design).catch(e => {
            warning.textContent = e instanceof Error ? e.message : String(e);
            tile.classList.add('failed');
          });
      },
      false,
      (isolated ? t('Agrandir', 'Enlarge') : t('Ouvrir dans l’atelier', 'Open in workshop')) + ' · ' + uses[role] + ' · ' + seed,
    );
    open.className = 'picture';
    open.setAttribute('aria-label', open.title);
    open.disabled = true;
    open.append(canvas, el('span', 'loading', t('Calcul…', 'Drawing…')));
    const yes = button('✓', () => save(status === 'ok' ? 'todo' : 'ok'), false, t('Valider', 'Approve'));
    const no = button('×', () => save(status === 'fix' ? 'todo' : 'fix'), false, t('À corriger', 'Needs work'));
    yes.disabled = no.disabled = true;
    note.disabled = true;
    note.type = 'text';
    note.maxLength = 500;
    note.placeholder = t('Commentaire…', 'Comment…');
    note.value = entry?.comment ?? '';
    note.oninput = () => save(status);
    const detail = el('span');
    foot.append(detail, yes, no);
    tile.dataset.seed = String(seed);
    tile.dataset.role = role;
    tile.append(open, warning, foot, note);
    grid.append(tile);
    function mark() {
      yes.setAttribute('aria-pressed', String(status === 'ok'));
      no.setAttribute('aria-pressed', String(status === 'fix'));
      tile.dataset.status = status;
    }
    function save(s: Verdict) {
      status = s;
      const decision = { culture: c, wealth: w, role, seed, status, comment: note.value, warning: warning.textContent || undefined, at: new Date().toISOString() };
      values.set(key, decision);
      mark();
      count();
      void db.save(decision).catch(fault);
    }
    mark();
    approve.push(() => {
      if (!yes.disabled && status === 'todo') save('ok');
    });
    jobs.push({
      host: tile,
      async render() {
        const id = [c, w, cut, key].join('/');
        try {
          if (isolated) {
            const requests = await sites.request(siteInput(role, c, seed), tile);
            if (revision !== version || !tile.isConnected) return;
            const model = isolatedModel(requests);
            site = requests;
            paint(model, canvas);
            open.disabled = yes.disabled = false;
            detail.textContent = requests.reduce((n, r) => n + (r.preview?.length ?? 0), 0) + t(' corps', ' parts');
            return;
          }
          design = cache.get(id);
          if (!design) {
            const exterior = await sheetDesign(pair?.role ?? role, c, w, seed, pair);
            if (revision !== version || !tile.isConnected) return;
            try {
              design = cut ? await prepareCatalogue(exterior) : exterior;
            } catch (e) {
              if (revision !== version || !tile.isConnected) return;
              paint(exterior, canvas, false);
              if (e instanceof Error && e.name === 'UnsuitableDraw') {
                design = exterior;
                open.disabled = false;
              }
              open.title = t('Plan refusé · ouvrir en brouillon pour corriger les accès', 'Plan failed · open draft to fix access');
              open.setAttribute('aria-label', open.title);
              tile.classList.add('shell-only');
              throw e;
            }
            if (revision !== version || !tile.isConnected) return;
            if (cache.size >= 60) cache.delete(cache.keys().next().value!);
            cache.set(id, design);
          }
          if (revision !== version) return;
          if (!tile.isConnected) return;
          paint(design, canvas, cut);
          if (revision !== version) return;
          open.disabled = yes.disabled = false;
          if (cut && design.generationNote) warning.textContent = design.generationNote;
          const rooms = design.levels.reduce((n, l) => n + ((l.layout ?? l.fixed)?.rooms.length ?? 0), 0);
          detail.textContent = design.levels.length + t(' niv.', ' fl.') + ' · ' + (cut ? rooms + t(' pièces', ' rooms') : design.levels[0].parts.length + t(' corps', ' parts'));
        } catch (e) {
          warning.textContent = e instanceof Error ? e.message : String(e);
          detail.textContent = tile.classList.contains('shell-only') ? t('Plan refusé', 'Plan failed') : t('Échec', 'Failed');
          tile.classList.add('failed');
        } finally {
          open.querySelector('.loading')?.remove();
          no.disabled = note.disabled = false;
          if (++done === sheetSeeds.length) approveRow.disabled = false;
        }
      },
    });
  }
}

let observer: IntersectionObserver | undefined;
const rows = new Map<string, HTMLElement>();
// Editing a comment keeps its off-screen row alive. The observer won't
// report a second exit when focus moves away, so evict it on blur too.
const outside = new WeakSet<HTMLElement>();
function evict(host: HTMLElement) {
  if (!outside.has(host) || host.contains(document.activeElement)) return;
  for (const canvas of Array.from(host.querySelectorAll('canvas'))) canvas.width = 0;
  host.replaceChildren();
}
grid.addEventListener('focusout', event => {
  const host = (event.target as Element).closest<HTMLElement>('.sheet-row');
  if (event.relatedTarget instanceof Node && host?.contains(event.relatedTarget)) return;
  if (host && outside.has(host)) queueMicrotask(() => evict(host));
});
function jumpTo(role: string) {
  const row = rows.get(role);
  if (!row) return;
  grid.scrollTop = row.offsetTop - 36;
  jump.value = role;
  params.set('role', role);
  history.replaceState(null, '', url);
}
jump.onchange = () => jumpTo(jump.value);
async function refresh(keep = false) {
  const left = keep ? grid.scrollLeft : 0;
  const previous = keep ? [...rows.entries()].find(([, v]) => v.offsetTop + v.offsetHeight > grid.scrollTop + 40)?.[0] : undefined;
  const revision = ++version;
  jobs = [];
  sites.clear();
  observer?.disconnect();
  rows.clear();
  grid.replaceChildren();
  print.disabled = true;
  const c = culture.value,
    w = Number(wealth.value);
  const entries = await db.read(c, w).catch(e => {
    if (revision === version) fault(e);
    return [];
  });
  if (revision !== version) return;
  removed.clear();
  for (const id of hiddenUses(c)) removed.add(id);
  const option = scope.querySelector<HTMLOptionElement>('option[value=removed]')!;
  option.text = t('Lignes retirées', 'Removed rows') + ' (' + removed.size + ')';
  values.clear();
  for (const entry of entries) if (Object.hasOwn(uses, entry.role)) values.set(cellKey(entry.role, entry.seed), entry);
  count();
  const roles = sheetRoles(ordered, uses, new Set(cultureRoles(c)), query.value, scope.value, values, removed).filter(r => (scope.value === 'grounds' ? isSite(familyOf(r)) : scope.value !== 'buildings' || !isSite(familyOf(r))));
  info.textContent = lodging
    ? t('Même parcelle, culture, richesse et graine pour chaque paire. Cliquer pour ouvrir le plan.', 'Same lot, culture, wealth and seed in each pair. Click to open the plan.')
    : isolated
      ? roles.length + ' / ' + ordered.length + t(' sites · 5 graines · Volumes MU sur terrain témoin. Cliquer pour agrandir.', ' sites · 5 seeds · MU geometry on test terrain. Click to enlarge.')
      : roles.length +
        ' / ' +
        ordered.length +
        t(' fonctions · 5 graines · ', ' uses · 5 seeds · ') +
        (view.value === 'cut' ? t('Plans calculés et vérifiés à la demande.', 'Plans checked on demand.') : t('Cliquer sur un bâtiment pour ouvrir son plan.', 'Click a building to open its floor plan.'));
  jump.options.length = 1;
  for (const role of roles) jump.add(new Option(uses[role], role));
  for (const [key, value] of Object.entries({ culture: c, wealth: w, scope: scope.value, q: query.value, view: view.value })) params.set(key, String(value));
  params.delete('page');
  history.replaceState(null, '', url);
  if (!roles.length) {
    grid.append(el('p', 'no-match', t('Aucune fonction pour ces critères.', 'No matching uses.')));
    return;
  }
  const keys = el('div', 'seed-head');
  keys.append(el('div', 'corner', cultures[c] + (isolated ? ' · MU' : ' · ' + w + ' %')));
  for (const seed of sheetSeeds) keys.append(el('div', 'seed', t('Graine ', 'Seed ') + seed));
  grid.append(keys);
  observer = new IntersectionObserver(
    events => {
      if (revision !== version) return;
      for (const entry of events) {
        const host = entry.target as HTMLElement;
        if (entry.isIntersecting) {
          outside.delete(host);
          if (!host.childElementCount) addRow(host, host.dataset.role!, revision);
        } else {
          outside.add(host);
          if (host.childElementCount) evict(host);
        }
      }
      jobs = jobs.filter(job => job.host.isConnected);
      sites.pump();
      void run();
    },
    { root: grid, rootMargin: '420px 0px' },
  );
  const fragment = document.createDocumentFragment();
  for (const [i, role] of roles.entries()) {
    const host = el('section', 'sheet-row');
    host.dataset.role = role;
    host.dataset.index = String(i + 1);
    fragment.append(host);
    rows.set(role, host);
    observer.observe(host);
  }
  grid.append(fragment);
  grid.scrollTop = 0;
  jumpTo(previous ?? params.get('role') ?? '');
  grid.scrollLeft = left;
}
for (const input of [wealth, culture, scope, query, view])
  input.oninput = () => {
    const keep = input === wealth || input === culture || input === view;
    if (!keep) params.delete('role');
    void refresh(keep);
  };
window.addEventListener('pagehide', event => {
  if (event.persisted) return;
  version++;
  observer?.disconnect();
  jobs = [];
  sites.dispose();
  paint.dispose();
  cache.clear();
});
if (params.get('test') === '1' && params.get('bake') === '1') {
  void import('./sheetArchive').then(m => m.installArchive(ordered, uses, paint));
} else void refresh();
