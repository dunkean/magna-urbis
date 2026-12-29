import './sheets.css';
import { fr, t, uses as roleNames, workshopLabels, cultures } from './catalogue';
import { el, button, field } from './controls';
import { saveFile } from '../battlemap/dom';
import { cultureRoles } from '../urbanEditOptions';
import { familyOf } from '../interiors/families';
import { recommendedLot } from './variants';
import { createScene } from './scene';
import { example } from './document';
import { catalogueExterior, prepareCatalogue, pilotDraftKey } from './catalogueDraw';
import { round, sheetSeeds, cellKey, sheetRoles, reviewStore, type Decision, type Verdict } from './sheetReview';
import type { Design, InteriorPlan } from './types';

const url = new URL(location.href),
  params = url.searchParams;
const root = el('main', 'mu-sheets'),
  controls = el('header'),
  line = el('nav'),
  grid = el('div', 'review-grid');
const title = t('Planches de bâtiments', 'Building sheets');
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
const uses = { ...roleNames, ...workshopLabels };
const ordered = [...new Set(['commerce.caravanserai', 'commerce.inn', 'defence.castle.european', 'dwelling', 'civic.academy', 'worship.cathedral', ...Object.keys(uses)])].filter(r => Object.hasOwn(uses, r));
const culture = menu(cultures, params.get('culture') || 'european-organic');
const wealth = menu(Object.fromEntries(Array.from({ length: 21 }, (_, i) => [String(i * 5), i * 5 + ' %'])), params.get('wealth') || '55');
const scope = menu({ all: t('Toutes les fonctions', 'All uses'), local: t('Usages locaux', 'Local uses'), todo: t('À vérifier', 'Pending'), fix: t('À corriger', 'To fix') }, params.get('scope') || 'all');
const query = el('input');
query.type = 'search';
query.value = params.get('q') ?? '';
query.placeholder = t('Fonction ou identifiant…', 'Use or ID…');
const view = menu({ outside: t('Extérieurs', 'Exteriors'), cut: t('Coupe du RDC', 'Ground cutaway') }, params.get('view') ?? 'outside');
const stats = el('span', 'statistics'),
  info = el('span', 'summary'),
  error = el('div', 'sheet-error'),
  pageLabel = el('span');
const db = reviewStore();
const fault = (e: unknown) => (error.textContent = String(e));
const dump = button(t('Exporter les avis', 'Export reviews'), async () => {
  try {
    const reviews = await db.read();
    saveFile(new Blob([JSON.stringify({ round, seeds: sheetSeeds, reviews }, null, 2)], { type: 'application/json' }), 'magna-urbis-' + round + '.json');
  } catch (e) {
    fault(e);
  }
});
dump.title = t('Tous les avis enregistrés dans ce navigateur, toutes cultures et richesses confondues', 'All reviews in this browser across all cultures and wealth settings');
const pageSize = 3;
let page = Math.max(0, Number.parseInt(params.get('page') || '1', 10) - 1 || 0);
const previous = button(
  '‹',
  () => {
    page--;
    refresh();
  },
  false,
  t('Page précédente', 'Previous page'),
);
const next = button(
  '›',
  () => {
    page++;
    refresh();
  },
  false,
  t('Page suivante', 'Next page'),
);
const print = button(t('Imprimer', 'Print'), () => window.print());
const heading = el('div', 'headline');
heading.append(el('strong', '', 'Magna Urbis'), el('h1', '', title), stats, print, dump);
controls.append(field(t('Culture', 'Culture'), culture), field(t('Richesse', 'Wealth'), wealth), field(t('Afficher', 'Show'), scope), field(t('Rechercher', 'Search'), query), field(t('Vue', 'View'), view));
line.append(info, previous, pageLabel, next);
root.append(heading, controls, line, error, grid);
const scratch = el('canvas', 'scratch');
root.append(scratch);
let scene: ReturnType<typeof createScene> | undefined;
let rendered: (() => void) | undefined;
async function paint(d: Design, canvas: HTMLCanvasElement, cut: boolean) {
  if (!scene) scene = createScene(scratch, () => rendered?.());
  const plan: InteriorPlan = { recipe: familyOf(d.role), culture: d.culture, storeys: d.levels.map(l => l.layout ?? l.fixed ?? { rooms: [], stairs: [], windows: [], doors: [], hearths: [] }), attic: false, fallback: 0, faults: [] };
  const source = scene;
  await new Promise<void>((resolve, reject) => {
    const limit = setTimeout(() => {
      rendered = undefined;
      reject(Error(t('Rendu 3D indisponible', '3D unavailable')));
    }, 15000);
    rendered = () => {
      clearTimeout(limit);
      rendered = undefined;
      try {
        canvas.width = scratch.width;
        canvas.height = scratch.height;
        canvas.getContext('2d')!.drawImage(scratch, 0, 0);
        resolve();
      } catch (e) {
        reject(e);
      }
    };
    try {
      source.update(d, plan, cut ? (d.basements ?? 0) : -1);
      source.reset();
    } catch (e) {
      clearTimeout(limit);
      rendered = undefined;
      reject(e);
    }
  });
}
function edit(d: Design) {
  // Separate tab and session. Never overwrite an editor already in use.
  const tab = window.open('about:blank', '_blank');
  if (!tab) {
    fault(t('Autorisez l’ouverture de l’atelier dans un nouvel onglet.', 'Allow opening the workshop in a new tab.'));
    return;
  }
  try {
    const target = new URL(location.href);
    for (const key of ['planches', 'culture', 'wealth', 'page', 'scope', 'view', 'q', 'compare']) target.searchParams.delete(key);
    tab.sessionStorage.setItem(pilotDraftKey, JSON.stringify({ design: d, pilot: { engine: 'pilot', id: 'catalogue', draw: d.seed } }));
    tab.opener = null;
    tab.location.replace(target.href);
  } catch (e) {
    tab.close();
    fault(e);
  }
}
const values = new Map<string, Decision>();
function count() {
  const entries = [...values.values()],
    ok = entries.filter(d => d.status === 'ok').length,
    fix = entries.filter(d => d.status === 'fix').length;
  stats.textContent = ok + ' ' + t('validés', 'approved') + ' · ' + fix + ' ' + t('à corriger', 'to fix') + ' · ' + (ordered.length * sheetSeeds.length - ok - fix) + ' ' + t('à vérifier', 'pending');
}
const cache = new Map<string, Design>();
let version = 0,
  running = false;
type Job = { render: () => Promise<void> };
let jobs: Job[] = [];
async function run() {
  if (running) return;
  running = true;
  try {
    while (jobs.length) {
      const job = jobs.shift()!;
      await job.render();
    }
  } finally {
    running = false;
    print.disabled = false;
  }
}
function addRow(role: string, revision: number) {
  const c = culture.value,
    w = Number(wealth.value),
    cut = view.value === 'cut';
  const [width, depth] = recommendedLot(role, c, 'auto');
  const label = el('aside'),
    name = el('h2', '', uses[role]);
  const approve: (() => void)[] = [];
  const approveRow = button(t('Valider la ligne', 'Approve row'), () => approve.forEach(f => f()));
  approveRow.disabled = true;
  approveRow.title = t('Valider les cases sans avis. Conserver les refus.', 'Approve pending cells. Keep rejected cases.');
  label.append(name, el('small', '', role), el('span', '', width + ' × ' + depth + ' m'), approveRow);
  grid.append(label);
  let done = 0;
  for (const seed of sheetSeeds) {
    const key = cellKey(role, seed),
      entry = values.get(key);
    let status: Verdict = entry?.status ?? 'todo',
      design: Design | undefined;
    const tile = el('article'),
      canvas = el('canvas'),
      foot = el('footer'),
      note = el('input'),
      warning = el('div', 'message');
    const open = button(
      '',
      () => {
        if (design) edit(design);
      },
      false,
      t('Ouvrir dans l’atelier', 'Open in workshop') + ' · ' + uses[role] + ' · ' + seed,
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
      async render() {
        const id = [c, w, key].join('/');
        try {
          design = cache.get(id);
          if (!design) {
            const input = { ...example(fr, true), culture: c, role, variant: 'auto', seed: seed - 1, lot: { width, depth, wealth: w / 100 } };
            const exterior = await catalogueExterior(input, 'auto', true, id => uses[id] ?? id);
            if (revision !== version) return;
            try {
              design = await prepareCatalogue(exterior);
            } catch (e) {
              // An impossible plan still has an exterior worth reviewing. Do not
              // substitute another seed, or imply this is an editable plan.
              if (revision !== version) return;
              await paint(exterior, canvas, false);
              open.title = t('Extérieur seul, le plan a échoué.', 'Exterior only, floor plan failed.');
              open.setAttribute('aria-label', open.title);
              tile.classList.add('shell-only');
              throw e;
            }
            if (cache.size >= 30) cache.delete(cache.keys().next().value!);
            cache.set(id, design);
          }
          if (revision !== version) return;
          await paint(design, canvas, cut);
          if (revision !== version) return;
          open.disabled = yes.disabled = false;
          if (design.generationNote) warning.textContent = design.generationNote;
          const rooms = design.levels.reduce((n, l) => n + ((l.layout ?? l.fixed)?.rooms.length ?? 0), 0);
          detail.textContent = design.levels.length + t(' niv.', ' fl.') + ' · ' + rooms + t(' pièces', ' rooms');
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

async function refresh() {
  const revision = ++version;
  jobs = [];
  grid.replaceChildren();
  print.disabled = true;
  previous.disabled = next.disabled = true;
  const c = culture.value,
    w = Number(wealth.value);
  const entries = await db.read(c, w).catch(e => {
    fault(e);
    return [];
  });
  if (revision !== version) return;
  values.clear();
  for (const entry of entries) values.set(cellKey(entry.role, entry.seed), entry);
  count();
  const roles = sheetRoles(ordered, uses, new Set(cultureRoles(c)), query.value, scope.value, values);
  const total = Math.ceil(roles.length / pageSize);
  page = Math.max(0, Math.min(page, total - 1));
  pageLabel.textContent = (total ? page + 1 : 0) + ' / ' + total;
  previous.disabled = !page;
  next.disabled = page + 1 >= total;
  info.textContent = roles.length + ' / ' + ordered.length + t(' fonctions', ' uses') + ' · ' + Object.keys(cultures).length + t(' cultures', ' cultures') + ' · ' + t('Clique sur une vue pour l’ouvrir dans l’atelier.', 'Select a view to open it in the workshop.');
  for (const [key, value] of Object.entries({ culture: c, wealth: w, scope: scope.value, q: query.value, page: page + 1, view: view.value })) params.set(key, String(value));
  history.replaceState(null, '', url);
  if (!roles.length) {
    grid.append(el('p', 'no-match', t('Aucune fonction pour ces critères.', 'No matching uses.')));
    return;
  }
  grid.append(el('div', 'corner', cultures[c] + ' · ' + w + ' %'));
  for (const seed of sheetSeeds) grid.append(el('div', 'seed', t('Graine ', 'Seed ') + seed));
  for (const role of roles.slice(page * pageSize, page * pageSize + pageSize)) addRow(role, revision);
  void run();
}
for (const input of [wealth, culture, scope, query, view])
  input.oninput = () => {
    if (input === scope || input === query) page = 0;
    void refresh();
  };
void refresh();
