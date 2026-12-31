import { bbox } from '../../gen/core/geom';
import { fr, t, cultures } from './catalogue';
import { composeLevels, nextDraw, previewMetrics, PROPOSALS } from './composition';
import { button, el, field, select } from './controls';
import { example } from './document';
import { LEVEL_LIMIT, validateDesign } from './geometry';
import { townDesign } from './massing';
import { copyKey, instantiate, localModels } from './modelLibrary';
import type { Design } from './types';
import { recommendedLot, variantsFor } from './variants';
import './create.css';

interface Selection {
  role: string;
  culture: string;
  variant: string;
  width: number;
  depth: number;
  wealth: number;
  seed: number;
  autoLot: boolean;
  setting: NonNullable<Design['setting']>;
}

const svgNS = 'http://www.w3.org/2000/svg';
const favoritesKey = 'mu-atelier:favorite-roles';
const locale = fr ? 'fr' : 'en';
const decimals = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat(locale, { maximumFractionDigits: 0 });
const searchKey = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

function silhouettes(designs: Design[]) {
  // A single frame keeps actual lot dimensions and scale comparable.
  const lots = designs.flatMap(d =>
    d.lot
      ? [
          { x: -d.lot.width / 2, y: -d.lot.depth / 2 },
          { x: d.lot.width / 2, y: d.lot.depth / 2 },
        ]
      : [],
  );
  const bounds = designs.flatMap(d => d.levels.slice(d.basements ?? 0).flatMap(l => l.parts.map(p => bbox(p.outer))));
  const minX = Math.min(-1, ...lots.map(p => p.x), ...bounds.map(b => b.minX));
  const minY = Math.min(-1, ...lots.map(p => p.y), ...bounds.map(b => b.minY));
  const maxX = Math.max(1, ...lots.map(p => p.x), ...bounds.map(b => b.maxX));
  const maxY = Math.max(1, ...lots.map(p => p.y), ...bounds.map(b => b.maxY));
  const margin = Math.max(maxX - minX, maxY - minY) * 0.075;

  return (d: Design) => {
    const svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('viewBox', [minX - margin, minY - margin, maxX - minX + 2 * margin, maxY - minY + 2 * margin].join(' '));
    svg.setAttribute('aria-hidden', 'true');
    const floors = d.levels.slice(d.basements ?? 0);
    if (d.lot) {
      const lot = document.createElementNS(svgNS, 'rect');
      lot.setAttribute('x', String(-d.lot.width / 2));
      lot.setAttribute('y', String(-d.lot.depth / 2));
      lot.setAttribute('width', String(d.lot.width));
      lot.setAttribute('height', String(d.lot.depth));
      lot.setAttribute('vector-effect', 'non-scaling-stroke');
      lot.classList.add('create-parcel');
      svg.append(lot);
    }
    const outlines = new Map<string, number>();
    floors.forEach((l, i) => {
      for (const p of l.parts) {
        const path = [p.outer, ...p.holes].map(ring => 'M' + ring.map(pt => pt.x + ',' + pt.y).join('L') + 'Z').join(' ');
        outlines.delete(path);
        outlines.set(path, i);
      }
    });
    for (const [outline, i] of outlines) {
      const path = document.createElementNS(svgNS, 'path');
      path.setAttribute('d', outline);
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      path.setAttribute('fill-rule', 'evenodd');
      path.setAttribute('fill', 'hsl(165 24% ' + (70 - (30 * i) / floors.length) + '%)');
      path.classList.add('create-mass');
      svg.append(path);
    }
    if (d.entrance) {
      const marker = document.createElementNS(svgNS, 'circle');
      marker.setAttribute('cx', String(d.entrance.x));
      marker.setAttribute('cy', String(d.entrance.y));
      marker.setAttribute('r', String(margin / 4));
      marker.classList.add('create-entry');
      svg.append(marker);
    }
    return svg;
  };
}

export function createCompositionDialog(selection: () => Selection, current: () => Design, choose: (design: Design) => Promise<boolean>, titleOf: (role: string) => string, roles: string[], favorites: string[]) {
  const title = el('h2', '', t('Composer un bâtiment', 'Design a building'));
  title.id = 'atelier-composition-title';
  const dialog = el('dialog', 'atelier-create');
  dialog.setAttribute('aria-labelledby', title.id);
  const favoriteRoles = new Set(favorites);
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? 'null');
    if (Array.isArray(saved)) {
      favoriteRoles.clear();
      for (const entry of saved) if (typeof entry === 'string') favoriteRoles.add(entry);
    }
  } catch {
    // The standard favorites still work if storage is unavailable.
  }
  let criteria = selection();
  let sourceKey = '';
  let floorCount = 0;
  let caveCount = 0;
  let scale = criteria.autoLot ? 'recommended' : 'custom';
  let ticket = 0;
  let scheduled = 0;
  let busy = false;
  let applying = false;
  let queued = false;
  let pending = false;
  let firstMatch: string | undefined;
  const close = button(t('Fermer', 'Close'), () => dialog.close());
  close.className = 'create-close';
  const blank = button(t('Feuille vierge', 'Blank sheet'), () => {
    void accept({ ...example(fr, true), role: criteria.role, culture: criteria.culture, setting: criteria.setting });
  });
  const actions = el('div', 'create-head-actions');
  actions.append(blank, close);
  const head = el('header', 'create-head');
  head.append(title, actions);

  const sidebar = el('div', 'create-side');
  const controls = el('fieldset', 'create-controls');
  const roleSearch = el('input');
  roleSearch.type = 'search';
  roleSearch.placeholder = t('Rechercher une fonction…', 'Search uses…');
  roleSearch.setAttribute('aria-label', roleSearch.placeholder);
  const roleMenu = el('select');
  const roleLabel = field(t('Fonction', 'Use'), roleMenu);
  const star = button('☆', toggleFavorite);
  star.className = 'create-star';
  const roleBar = el('div', 'create-role');
  roleBar.append(roleLabel, star);
  const roleFamily = el('div', 'create-roles');
  roleFamily.append(roleSearch, roleBar);
  const cultureField = select(t('Culture', 'Culture'), cultures, criteria.culture, value => {
    criteria.culture = value;
    updateVariants();
    updateParcel();
    schedule();
  });
  const cultureMenu = cultureField.querySelector('select')!;
  const variantMenu = el('select');
  const variantField = field(t('Variante', 'Variant'), variantMenu);
  const dimensions = el('fieldset', 'create-dimensions');
  const sizeTitle = el('legend', '', t('Parcelle', 'Lot'));
  const scaleField = select(t('Échelle', 'Scale'), { small: t('Compacte', 'Compact'), recommended: t('Conseillée', 'Recommended'), large: t('Étendue', 'Spacious'), custom: t('Sur mesure', 'Custom') }, scale, value => {
    scale = value;
    updateParcel();
    schedule();
  });
  const scaleMenu = scaleField.querySelector('select')!;
  const width = numeric(t('Largeur (m)', 'Width (m)'), 4, 200, value => {
    criteria.width = value;
    scale = 'custom';
    scaleMenu.value = scale;
    schedule();
  });
  const depth = numeric(t('Profondeur (m)', 'Depth (m)'), 4, 200, value => {
    criteria.depth = value;
    scale = 'custom';
    scaleMenu.value = scale;
    schedule();
  });
  dimensions.append(sizeTitle, scaleField, pair(width.field, depth.field));
  const wealth = numeric(t('Richesse (%)', 'Wealth (%)'), 0, 100, value => {
    criteria.wealth = value / 100;
    schedule();
  });
  const floors = numeric(t('Niveaux hors sol', 'Above-ground levels'), 0, LEVEL_LIMIT, value => {
    floorCount = value;
    caveCount = Math.min(caveCount, LEVEL_LIMIT - Math.max(1, floorCount));
    updateCounts();
    schedule();
  });
  const caves = numeric(t('Caves', 'Basements'), 0, LEVEL_LIMIT - 1, value => {
    caveCount = value;
    updateCounts();
    schedule();
  });
  const automatic = el('small', 'create-auto', t('0 laisse le générateur choisir les niveaux.', 'Set levels to 0 for automatic sizing.'));
  const universe = select(t('Univers', 'Setting'), { realistic: t('Réaliste', 'Realistic'), fantasy: t('Fantastique', 'Fantasy') }, criteria.setting, value => {
    criteria.setting = value;
    schedule();
  });
  const universeMenu = universe.querySelector('select')!;

  controls.append(roleFamily, cultureField, variantField, dimensions, wealth.field, pair(floors.field, caves.field), automatic, universe);
  sidebar.append(controls);
  const body = el('section', 'create-board');
  const boardTitle = el('h3');
  const recast = button(t('Nouveau tirage', 'Draw again'), () => {
    for (let i = 0; i < PROPOSALS; i++) criteria.seed = nextDraw(criteria.seed);
    schedule(0);
  });
  recast.className = 'create-recast';
  const boardHead = el('div', 'create-board-head');
  boardHead.append(boardTitle, recast);
  const boardHint = el('p', 'create-board-hint');
  const protectedNote = el(
    'p',
    'create-protected',
    t('Les modifications sont conservées si le candidat peut les accueillir. En cas de conflit, vous pourrez choisir explicitement de remplacer le bâtiment.', 'Compatible candidates keep your edits. If there is a conflict, you can explicitly choose to replace the building.'),
  );
  const status = el('p', 'create-status');
  status.setAttribute('role', 'status');
  const alert = el('p', 'create-error');
  alert.setAttribute('role', 'alert');
  const cards = el('div', 'create-cards');
  body.append(boardHead, boardHint, protectedNote, status, alert, cards);
  dialog.append(head, sidebar, body);

  const isModel = () => criteria.variant.startsWith(copyKey);
  function pair(a: HTMLElement, b: HTMLElement) {
    const node = el('div', 'create-pair');
    node.append(a, b);
    return node;
  }
  function numeric(label: string, min: number, max: number, change: (value: number) => void) {
    const input = el('input');
    let accepted = min;
    Object.assign(input, { type: 'number', min, max, step: 1, value: min });
    const set = (value: number) => {
      accepted = value;
      input.value = String(value);
    };
    input.onchange = () => {
      const value = input.valueAsNumber;
      if (!Number.isInteger(value) || value < Number(input.min) || value > Number(input.max)) return set(accepted);
      set(value);
      change(value);
    };
    return { input, field: field(label, input), set };
  }
  function updateCounts() {
    floors.input.max = String(LEVEL_LIMIT - caveCount);
    caves.input.max = String(LEVEL_LIMIT - Math.max(1, floorCount));
    floors.set(floorCount);
    caves.set(caveCount);
  }
  function updateParcel() {
    if (scale !== 'custom') {
      const factor = scale === 'small' ? 0.75 : scale === 'large' ? 1.35 : 1;
      [criteria.width, criteria.depth] = recommendedLot(criteria.role, criteria.culture, criteria.variant).map(n => Math.min(200, Math.round(n * factor)));
    }
    width.set(criteria.width);
    depth.set(criteria.depth);
    scaleMenu.value = scale;
  }
  function updateRoles() {
    const query = searchKey(roleSearch.value);
    const allRoles = [...new Set([criteria.role, ...roles])];
    const matches = allRoles.filter(id => searchKey(titleOf(id) + ' ' + id).includes(query)).sort((a, b) => titleOf(a).localeCompare(titleOf(b), locale));
    firstMatch = matches[0];
    const grouped = (name: string, set: (id: string) => boolean) => {
      const group = el('optgroup');
      group.label = name;
      for (const id of matches.filter(set)) group.append(new Option(titleOf(id), id));
      if (group.children.length) roleMenu.append(group);
    };
    roleMenu.replaceChildren();
    if (!matches.includes(criteria.role)) roleMenu.add(new Option(titleOf(criteria.role), criteria.role));
    grouped(t('Favoris', 'Favorites'), id => favoriteRoles.has(id));
    grouped(t('Toutes les fonctions', 'All uses'), id => !favoriteRoles.has(id));
    if (!matches.length) {
      const item = new Option(t('Aucun résultat', 'No results'), '');
      item.disabled = true;
      roleMenu.add(item);
    }
    roleMenu.value = criteria.role;
    const favorite = favoriteRoles.has(criteria.role);
    star.textContent = favorite ? '★' : '☆';
    star.setAttribute('aria-pressed', String(favorite));
    star.title = favorite ? t('Retirer des favoris', 'Remove from favorites') : t('Ajouter aux favoris', 'Add to favorites');
    star.setAttribute('aria-label', star.title);
  }
  function toggleFavorite() {
    if (favoriteRoles.has(criteria.role)) favoriteRoles.delete(criteria.role);
    else favoriteRoles.add(criteria.role);
    try {
      localStorage.setItem(favoritesKey, JSON.stringify([...favoriteRoles]));
    } catch {
      // Keep favorites available for the current editing session.
    }
    updateRoles();
  }
  function updateVariants() {
    const variants = variantsFor(criteria.role, criteria.culture).map(v => new Option(fr ? v.fr : v.en, v.id));
    const models = localModels(localStorage, criteria.culture).filter(m => m.role === criteria.role);
    variantMenu.replaceChildren(...variants);
    if (models.length) {
      const group = el('optgroup');
      group.label = t('Mes modèles', 'My models');
      group.append(...models.map(m => new Option(m.name, m.id)));
      variantMenu.append(group);
    }
    if (![...variants.map(v => v.value), ...models.map(m => m.id)].includes(criteria.variant)) criteria.variant = 'auto';
    variantMenu.value = criteria.variant;
  }
  function updateControls() {
    controls.disabled = busy || applying;
    const exact = isModel();
    dimensions.disabled = exact;
    for (const input of [wealth.input, floors.input, caves.input, universeMenu]) input.disabled = exact;
    automatic.hidden = exact;
    blank.disabled = busy || applying;
    close.disabled = applying;
    recast.hidden = exact;
    recast.disabled = busy || applying;
    for (const card of Array.from(cards.querySelectorAll<HTMLButtonElement>('button[data-proposal]'))) card.disabled = busy || applying;
    protectedNote.hidden = !current().authored && !current().levels.some(l => l.fixed || l.authored);
  }
  function schedule(delay = 100) {
    ticket++;
    window.clearTimeout(scheduled);
    pending = true;
    boardTitle.textContent = isModel() ? t('Modèle enregistré', 'Saved model') : t('Propositions', 'Proposals');
    boardHint.textContent = isModel()
      ? t('Le modèle conserve son dessin, ses niveaux et ses plans.', 'The model keeps its footprint, levels and layouts.')
      : t('Comparez les emprises à la même échelle et choisissez un dessin.', 'Compare footprints at the same scale and select a design.');
    status.textContent = t('Préparation des dessins…', 'Drawing previews…');
    alert.textContent = '';
    cards.replaceChildren();
    cards.setAttribute('aria-busy', 'true');
    updateControls();
    scheduled = window.setTimeout(() => {
      scheduled = 0;
      void draw();
    }, delay);
  }
  function selectRole(role: string) {
    if (criteria.role !== role) criteria.variant = 'auto';
    criteria.role = role;
    roleSearch.value = '';
    updateRoles();
    updateVariants();
    updateParcel();
    schedule();
  }
  roleSearch.oninput = updateRoles;
  roleSearch.onkeydown = e => {
    if (e.key !== 'Enter' || !roleSearch.value || !firstMatch) return;
    e.preventDefault();
    selectRole(firstMatch);
    roleMenu.focus();
  };
  roleMenu.onchange = () => selectRole(roleMenu.value);
  variantMenu.onchange = () => {
    criteria.variant = variantMenu.value;
    updateParcel();
    schedule();
  };
  dialog.addEventListener('cancel', e => {
    if (applying) e.preventDefault();
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    ticket++;
    window.clearTimeout(scheduled);
    scheduled = 0;
    pending = false;
  });

  async function draw() {
    // Never start a second batch while a previous WASM request is in flight.
    if (queued || !dialog.open || !pending) return;
    queued = true;
    pending = false;
    const revision = ticket;
    const latest = () => revision === ticket && dialog.open;
    const input = { ...criteria };
    const exact = input.variant.startsWith(copyKey);
    const floorsWanted = floorCount;
    const cavesWanted = caveCount;
    const count = exact ? 1 : PROPOSALS;
    const results: ({ design: Design; metrics: ReturnType<typeof previewMetrics> } | { error: string })[] = [];
    const alternatives: typeof results = [];
    const seen = new Set<string>();
    let seed = input.seed;
    try {
      // Keep the requested seed first. Prefer different arrangements of
      // wings, courts and setbacks before showing dimensional variations.
      const attempts = exact || floorsWanted + cavesWanted > 12 ? count : count * 2;
      for (let i = 0; i < attempts && results.length < count; i++) {
        if (i === count) seed = (input.seed ^ 0x5b70ad51) >>> 0 || 1;
        await new Promise(requestAnimationFrame);
        if (!latest()) return;
        try {
          const design = exact ? instantiate(localStorage, input.variant, input.role, input.culture, seed) : await build(input, seed, floorsWanted, cavesWanted);
          if (!latest()) return;
          const metrics = previewMetrics(design);
          (seen.has(metrics.structure) ? alternatives : results).push({ design, metrics });
          seen.add(metrics.structure);
        } catch (error) {
          alternatives.push({ error: String(error) });
        }
        seed = nextDraw(seed);
      }
      if (!latest()) return;
      alternatives.sort((a, b) => Number('error' in a) - Number('error' in b));
      results.push(...alternatives.slice(0, count - results.length));
      const frame = silhouettes(results.flatMap(result => ('design' in result ? [result.design] : [])));
      cards.classList.toggle('create-single', exact);
      results.forEach((result, i) => {
        if ('error' in result) {
          const unavailable = el('div', 'create-unavailable', t('Dessin indisponible', 'Preview unavailable'));
          unavailable.title = result.error;
          cards.append(unavailable);
          return;
        }
        const { design, metrics } = result;
        const label = exact
          ? design.name
          : i + 1 + ' · ' + (metrics.wings === 1 ? t('Corps unique', 'Single block') : metrics.wings + t(' corps', ' wings')) + (metrics.courts ? ' · ' + metrics.courts + (metrics.courts === 1 ? t(' cour', ' courtyard') : t(' cours', ' courtyards')) : '');
        const card = button('', () => void accept(design));
        card.className = 'create-card';
        card.dataset.proposal = String(i + 1);
        card.title = design.generationNote ?? label;
        const drawing = el('div', 'create-drawing');
        drawing.append(frame(design));
        const meta = el('div', 'create-meta');
        meta.append(
          el('strong', '', label),
          el('span', '', decimals.format(metrics.height) + t(' m aux murs', ' m wall height')),
          el('span', '', metrics.floors + (metrics.floors === 1 ? t(' niveau', ' level') : t(' niveaux', ' levels'))),
          el('span', '', integer.format(metrics.area) + t(' m² au sol', ' m² footprint')),
        );
        if (metrics.caves) meta.append(el('span', '', metrics.caves + (metrics.caves === 1 ? t(' cave', ' basement') : t(' caves', ' basements'))));
        card.append(drawing, meta);
        cards.append(card);
      });
      const first = results[0];
      if (first && 'error' in first && results.every(result => 'error' in result)) error(first.error);
      status.textContent = '';
      cards.setAttribute('aria-busy', 'false');
      updateControls();
    } finally {
      queued = false;
      if (pending && !scheduled) void draw();
    }
  }
  async function build(input: Selection, draw: number, floors: number, caves: number) {
    const { role, culture, variant, width, depth, wealth, setting } = input;
    const d: Design = { ...example(fr, true), role, culture, variant, setting, seed: draw - 1 };
    const massing = await townDesign(d, width, depth, variant, wealth, { varyOpenSite: true });
    return validateDesign({ ...composeLevels(massing, floors, caves), name: titleOf(massing.role) + ' · ' + draw });
  }
  async function accept(design: Design) {
    if (busy || applying) return;
    applying = true;
    alert.textContent = '';
    status.textContent = t('Préparation du bâtiment…', 'Preparing the building…');
    updateControls();
    try {
      if (await choose(structuredClone(design))) {
        sourceKey = JSON.stringify(selection());
        dialog.close();
      }
    } catch (e) {
      error(String(e));
    } finally {
      applying = false;
      status.textContent = '';
      updateControls();
    }
  }
  function open() {
    if (dialog.open || busy) return;
    const source = selection();
    const key = JSON.stringify(source);
    if (sourceKey !== key) {
      sourceKey = key;
      criteria = source;
      floorCount = 0;
      caveCount = 0;
      scale = criteria.autoLot ? 'recommended' : 'custom';
      if (!Array.from(cultureMenu.options).some(o => o.value === criteria.culture)) cultureMenu.add(new Option(criteria.culture, criteria.culture));
      cultureMenu.value = criteria.culture;
      wealth.set(Math.round(criteria.wealth * 100));
      universeMenu.value = criteria.setting;
      updateCounts();
    }
    roleSearch.value = '';
    updateRoles();
    updateVariants();
    updateParcel();
    dialog.showModal();
    schedule(0);
    roleSearch.focus();
  }
  function error(message: string) {
    alert.textContent = message;
  }
  return {
    dialog,
    open,
    error,
    refresh: (disabled: boolean) => {
      busy = disabled;
      updateControls();
    },
  };
}
