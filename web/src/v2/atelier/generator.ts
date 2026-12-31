import { familyOf, isSite } from '../interiors/families';
import { visibleRoles, workshopEssentials } from './roleGroups';
import { volumePicker } from './compareVolumes';
import { nextExterior } from './exteriorDraw';
import { readDesign } from './document';
import { collection, copyKey, instantiate, localModels, removeModel } from './modelLibrary';
import { cultureRoles } from '../urbanEditOptions';
import { button, el, number, row, select } from './controls';
import { t, uses, cultures, fr, workshopLabels as labels } from './catalogue';
import { catalogueExterior, prepareCatalogue } from './catalogueDraw';
import { cityRole, variantsFor, recommendedLot } from './variants';
import type { Design, Shape } from './types';
import { bbox } from '../../gen/core/geom';
import { fitOrigin } from './plotLimit';
import { createCompositionDialog } from './createDialog';

const favourites = ['defence.castle.european', 'defence.fort', 'worship.cathedral', 'worship.parish', 'worship.monastery', 'worship.mosque.friday', 'worship.temple.major', 'elite.palace', 'civic.amphitheatre', 'dwelling.courtyard', 'commerce.inn', 'defence.tower'];
const titleOf = (role: string) => labels[role] ?? uses[role] ?? role;
const normalized = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const choices = [...new Set([...favourites, ...Object.keys(uses)])];
const complex = [...new Set([...favourites, ...choices.filter(k => /^(defence|worship|elite|civic|housing|funerary|commerce|storage|craft|dwelling)\./.test(k))])];
function footprint(d: Design) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const pts = d.levels.flatMap(l => l.parts.flatMap(p => p.outer));
  const xs = pts.map(p => p.x),
    ys = pts.map(p => p.y);
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y,
    margin = Math.max(w, h) * 0.07;
  svg.setAttribute('viewBox', [x - margin, y - margin, w + 2 * margin, h + 2 * margin].join(' '));
  svg.setAttribute('aria-hidden', 'true');
  d.levels.forEach((l, i) => {
    for (const p of l.parts) {
      const path = document.createElementNS(svg.namespaceURI, 'path');
      path.setAttribute('d', [p.outer, ...p.holes].map(ring => 'M' + ring.map(p => p.x + ',' + p.y).join('L') + 'Z').join(' '));
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      path.setAttribute('fill-rule', 'evenodd');
      path.setAttribute('fill', 'hsl(165 24% ' + (73 - (35 * (i + 1)) / d.levels.length) + '%)');
      svg.append(path);
    }
  });
  return svg;
}

export function createGenerator(doc: () => Design, load: (build: (signal: AbortSignal) => Promise<Design>, replaceEdited?: boolean) => Promise<boolean>, apply: (role: string, culture: string, wealth: number) => void, pilot = false, unified = false, plot?: Shape) {
  const bar = el('div', 'generator'),
    toggle = button(t('Générateur', 'Generator'), () => bar.classList.toggle('expanded'));
  toggle.className = 'generator-toggle';
  if (unified) bar.classList.add('expanded', 'building-draw');
  let manualSeed = false;
  let role = '',
    culture = '',
    variant = 'auto',
    seed = 1,
    width = 24,
    depth = 18,
    wealth = 0.55,
    autoLot = true,
    locked = false,
    revision = 0;
  const settings = el('details', 'lot'),
    summary = el('summary'),
    lotFields = el('div', 'lot-fields');
  settings.append(summary, lotFields);
  document.addEventListener('pointerdown', e => {
    if (!settings.contains(e.target as Node)) settings.open = false;
  });
  let expandedUses = false;
  const roleField = select<string>(t('Fonction', 'Use'), {}, doc().role, v => {
    if (v !== '@more') return pick(v);
    expandedUses = !expandedUses;
    fillRoles();
    const field = roleField.querySelector('select')!;
    if (field.showPicker && navigator.userActivation?.isActive) {
      try {
        field.showPicker();
      } catch {
        field.focus();
      }
    }
  });
  const styleField = select<string>(unified ? t('Culture', 'Culture') : t('Architecture', 'Architecture'), cultures, doc().culture, v => {
    culture = v;
    pick(role);
  });
  const preset = select<string>(t('Variante', 'Variant'), {}, 'auto', setVariant);
  const generate = button(unified ? t('Nouveau bâtiment', 'New building') : t('Générer le bâtiment', 'Generate building'), () => void commit());
  generate.className = 'primary build-model';
  if (unified) generate.title = t('Remplacer les volumes, les toits et les pièces. Ctrl+Z pour annuler.', 'Replace volumes, roofs and rooms. Undo with Ctrl+Z.');
  const applyButton = button(
    unified ? t('Appliquer aux volumes actuels', 'Apply to current volumes') : t('Garder les volumes', 'Keep volumes'),
    () => {
      apply(role, culture, wealth);
      if (!unified) bar.classList.remove('expanded');
      refresh();
    },
    false,
    t('Appliquer la fonction et le style au dessin actuel. Les pièces protégées restent en place.', 'Apply use and style to the current footprint. Locked rooms stay in place.'),
  );
  if (unified) applyButton.className = 'apply-current';
  const browse = button(t('Modèles', 'Models'), openBrowser);
  browse.className = 'browse';
  const hint = el('div', 'draft-message');
  const conflict = el('div', 'warning');
  conflict.setAttribute('role', 'status');
  bar.append(browse, roleField, styleField, preset, settings, applyButton, generate, hint, conflict);
  const picker = unified ? volumePicker() : undefined;
  const compare = button(
    t('5 silhouettes', '5 shapes'),
    () => {
      settings.open = false;
      const form = variant === 'mu.city' ? cityRole(role, culture) : undefined;
      const source = form ? (form === role ? t(' · Parcelle MU', ' · MU plot') : ' · MU ≈ ' + titleOf(form)) : '';
      picker?.open({ title: titleOf(role) + source + ' · ' + (cultures[culture] ?? culture) + ' · ' + width + ' × ' + depth + ' m', build: n => build(role, variant, n), choose: candidate => load(() => Promise.resolve(candidate), unified) });
    },
    false,
    t('Comparer cinq bâtiments avant de choisir', 'Compare five buildings before choosing'),
  );
  compare.className = 'compare-volumes';
  if (picker) bar.insertBefore(compare, generate);
  function describeLot() {
    summary.textContent = width + ' × ' + depth + ' m' + (pilot ? t(' · Richesse ', ' · Wealth ') + Math.round(100 * wealth) + ' %' : '');
  }
  function lotSize() {
    if (autoLot) [width, depth] = recommendedLot(role, culture, variant);
    describeLot();
    lotFields.replaceChildren(
      row(
        number(t('Largeur (m)', 'Width (m)'), width, 4, 200, 1, n => {
          autoLot = false;
          width = n;
          describeLot();
        }),
        number(t('Profondeur (m)', 'Depth (m)'), depth, 4, 200, 1, n => {
          autoLot = false;
          depth = n;
          describeLot();
        }),
      ),
      number(t('Richesse (%)', 'Wealth (%)'), Math.round(wealth * 100), 0, 100, 5, n => {
        wealth = n / 100;
        describeLot();
        refresh();
      }),
      number(unified ? t('Graine du prochain bâtiment', 'Next building seed') : t('Graine suivante', 'Next seed'), seed, 1, 4294967295, 1, n => {
        seed = Math.floor(n);
        manualSeed = true;
      }),
      button(t('Taille conseillée', 'Recommended size'), () => {
        autoLot = true;
        lotSize();
      }),
    );
  }
  function setVariant(id: string) {
    const options = variantsFor(role, culture);
    const models = localModels(localStorage, culture).filter(m => m.role === role);
    if (pilot && models.length) options.push({ id: 'collection', fr: 'Collection · tirage', en: 'Collection · draw' }, { id: 'mixed', fr: 'Procédural + collection', en: 'Procedural + collection' });
    for (const m of models) options.push({ id: m.id, fr: 'Mes modèles · ' + m.name, en: 'My models · ' + m.name });
    variant = options.some(v => v.id === id) ? id : 'auto';
    const node = preset.querySelector('select')!;
    node.replaceChildren(...options.map(v => new Option(fr ? v.fr : v.en, v.id)));
    node.value = variant;
    node.title = variant === 'mu.city' ? t('Générateur MU de parcelle libre. Utilise la graine affichée.', 'MU free plot. Uses the displayed seed.') : (node.selectedOptions[0]?.textContent ?? '');
    lotSize();
    refresh();
  }
  function pick(id: string) {
    if (id !== role) autoLot = true;
    role = id;
    fillRoles();
    setVariant('auto');
  }
  function fillRoles() {
    const node = roleField.querySelector('select')!;
    const local = new Set(cultureRoles(culture));
    const group = (label: string, keys: string[]) => {
      const g = el('optgroup');
      g.label = label;
      g.append(...keys.map(k => new Option(titleOf(k), k)));
      return g;
    };
    const ordered = (expandedUses ? visibleRoles : workshopEssentials)([...new Set([...choices, role])], local, role).sort((a, b) => titleOf(a).localeCompare(titleOf(b), fr ? 'fr' : 'en'));
    const all = expandedUses ? t('Revenir aux fonctions principales', 'Back to main uses') : t('Toutes les fonctions…', 'All uses…');
    node.replaceChildren(
      new Option(all, '@more'),
      group(
        t('Dans cette culture', 'In this culture'),
        ordered.filter(k => local.has(k) && !isSite(familyOf(k))),
      ),
      group(
        t('Autres fonctions', 'Other uses'),
        ordered.filter(k => !local.has(k) && !isSite(familyOf(k))),
      ),
      group(
        t('Terrains et installations', 'Grounds and installations'),
        ordered.filter(k => isSite(familyOf(k))),
      ),
    );
    node.value = role;
  }
  function sync() {
    conflict.replaceChildren();
    const d = doc();
    role = d.role;
    culture = d.culture;
    manualSeed = false;
    const last = unified ? (d.massingSeed ?? d.seed) : d.seed;
    seed = last >= 4294967295 ? 1 : last + 1;
    autoLot = !d.lot?.manual;
    if (d.lot) ({ width, depth, wealth } = d.lot);
    else wealth = 0.55;
    const node = styleField.querySelector('select')!;
    if (!Array.from(node.options).some(o => o.value === culture)) node.add(new Option(culture, culture));
    node.value = culture;
    // Display the actual imported plot until the next culture / model change.
    const followCulture = autoLot;
    if (d.lot) autoLot = false;
    pick(role);
    setVariant(d.variant ?? 'auto');
    autoLot = followCulture;
  }
  function refresh(disabled = locked) {
    locked = disabled;
    const pending = role !== doc().role || culture !== doc().culture || (pilot && wealth !== (doc().lot?.wealth ?? 0.55));
    applyButton.hidden = !pending;
    bar.classList.toggle('pending', pending);
    hint.textContent = pending ? t('En cours · ', 'Editing · ') + titleOf(doc().role) + ' / ' + (cultures[doc().culture] ?? doc().culture) : '';
    for (const node of Array.from(bar.querySelectorAll('button, select, input'))) (node as HTMLButtonElement).disabled = disabled;
    if (unified) {
      compare.hidden = variant.startsWith(copyKey) || variant === 'collection';
      const rooms = bar.querySelector<HTMLButtonElement>('.draw-rooms');
      if (rooms) rooms.disabled = disabled || pending || !doc().levels.some(l => l.parts.length);
      generate.textContent = variant.startsWith(copyKey) ? t('Charger le modèle', 'Load model') : t('Nouveau bâtiment', 'New building');
    }
    composition.refresh(disabled);
  }
  async function build(id = role, kind = variant, draw = seed) {
    if (kind.startsWith(copyKey)) return instantiate(localStorage, kind, id, culture, draw);
    const [w, h] = autoLot || id !== role ? recommendedLot(id, culture, kind) : [width, depth];
    const pool = pilot && (kind === 'collection' || kind === 'mixed');
    if (pool) {
      const model = collection(localStorage, culture)(id, { width: w, depth: h, wealth }, draw, kind === 'mixed');
      if (model) return model;
      if (kind === 'collection') throw Error(t('Aucun modèle compatible avec cette parcelle. Agrandissez-la ou choisissez le tirage mixte.', 'No model fits this plot. Increase its size or choose a mixed draw.'));
    }
    const input = { ...doc(), role: id, culture, seed: draw - 1, programmeSeed: undefined, variant: kind, lot: { width: w, depth: h, wealth }, generationNote: undefined };
    delete input.authored;
    delete input.isolated;
    delete input.basements;
    delete input.city;
    delete input.condition;
    const generate = () => catalogueExterior(input, pool ? 'auto' : kind, pilot, titleOf);
    let result: Design | undefined;
    if (plot) {
      const box = bbox(plot.outer);
      for (const fraction of [1, 0.84, 0.68, 0.52, 0.4]) {
        input.lot.width = Math.min(w, box.maxX - box.minX) * fraction;
        input.lot.depth = Math.min(h, box.maxY - box.minY) * fraction;
        if (Math.min(input.lot.width, input.lot.depth) < 4) break;
        const candidate = await generate();
        if (fitOrigin(candidate, plot)) {
          result = candidate;
          break;
        }
      }
      if (!result) throw Error(t('Ce modèle ne tient pas sur la parcelle de la carte.', 'This model does not fit the map plot.'));
    } else result = await generate();
    if (!autoLot && id === role && result.lot) result.lot.manual = true;
    if (pool) result.variant = kind;
    return result;
  }
  async function drawBuilding(signal: AbortSignal) {
    const before = doc();
    const sameSettings = before.role === role && before.culture === culture && (before.variant ?? 'auto') === variant && (!before.lot || (before.lot.width === width && before.lot.depth === depth && before.lot.wealth === wealth));
    if (!unified || manualSeed || variant.startsWith(copyKey) || variant === 'mixed' || variant === 'collection') return build();
    const different = await nextExterior(sameSettings ? before : undefined, seed, n => build(role, variant, n), prepareCatalogue, signal);
    if (different) return different;
    throw Error(t('Même silhouette sur huit essais. Changez de variante ou de taille de parcelle.', 'Same silhouette after eight tries. Change the variant or lot size.'));
  }
  async function commit(preview?: Design) {
    if (locked) return;
    settings.open = false;
    dialog.classList.add('loading');
    try {
      if (await load(signal => (preview ? Promise.resolve(preview) : drawBuilding(signal)), unified)) {
        if (dialog.open) dialog.close();
        if (!unified) bar.classList.remove('expanded');
      }
    } finally {
      dialog.classList.remove('loading');
    }
  }
  const dialog = el('dialog', 'models');
  const search = el('input'),
    list = el('div', 'model-list'),
    variants = el('div', 'variant-gallery'),
    name = el('h2'),
    description = el('small');
  search.type = 'search';
  search.placeholder = t('Chercher une fonction…', 'Search uses…');
  search.setAttribute('aria-label', search.placeholder);
  const resultMessage = el('div', 'warning');
  const top = row(
    el('h2', '', t('Modèles de bâtiments', 'Building models')),
    button(t('Fermer', 'Close'), () => dialog.close()),
  );
  const side = el('div', 'catalogue'),
    body = el('div', 'previews');
  const featured = button(t('Sélection architecturale', 'Featured buildings'), () => {
    search.value = '';
    menu('');
    void show('');
  });
  const studies = button(t('Études historiques', 'Historical studies'), () => {
    search.value = '';
    menu('#');
    void show('#');
  });
  const mine = button(t('Mes modèles', 'My models'), () => {
    search.value = '';
    menu('@');
    void show('@');
  });
  side.append(search, featured, ...(pilot ? [studies] : []), mine, list);
  body.append(name, description, resultMessage, variants);
  dialog.append(top, side, body);
  dialog.onclose = () => {
    if (dialog.open) return;
    revision++;
    // Buttons capture the full candidate designs, including their layouts.
    variants.replaceChildren();
    resultMessage.replaceChildren();
  };
  function menu(active: string) {
    featured.setAttribute('aria-pressed', String(active === ''));
    studies.setAttribute('aria-pressed', String(active === '#'));
    mine.setAttribute('aria-pressed', String(active === '@'));
    const query = normalized(search.value);
    const matches = query ? choices.filter(k => normalized(titleOf(k) + ' ' + k).includes(query)) : visibleRoles(choices, new Set(cultureRoles(culture)), active);
    list.replaceChildren(
      ...matches.map(id =>
        button(
          query ? titleOf(id) + ' · ' + id : titleOf(id),
          () => {
            menu(id);
            void show(id);
          },
          active === id,
          titleOf(id) + ' · ' + id,
        ),
      ),
    );
    if (!matches.length) list.append(el('small', '', t('Aucun résultat', 'No match')));
  }
  async function show(id: string) {
    const ticket = ++revision;
    body.scrollTop = 0;
    resultMessage.textContent = '';
    if (pilot && id === '#') {
      name.textContent = studies.textContent;
      description.textContent = t('Esquisses éditables. Utilisez Bibliothèque pour intégrer une copie aux tirages de votre culture.', 'Editable sketches. Use Library to add a copy to your culture’s draws.');
      variants.replaceChildren();
      const files = import.meta.glob('./studies/*.mub.json', { query: '?raw', import: 'default' });
      for (const loadFile of Object.values(files)) {
        let design: Design;
        try {
          const text = (await loadFile()) as string;
          if (ticket !== revision || !dialog.open) return;
          design = readDesign(text);
        } catch (error) {
          if (ticket !== revision || !dialog.open) return;
          resultMessage.textContent = String(error);
          continue;
        }
        const card = el('div', 'model-option');
        const b = button(design.name, () => void commit(structuredClone(design)));
        b.prepend(footprint(design));
        b.append(el('small', '', titleOf(design.role)));
        card.append(b);
        variants.append(card);
      }
      return;
    }
    name.textContent = id === '@' ? mine.textContent : id ? titleOf(id) : featured.textContent;
    description.textContent = (cultures[culture] ?? culture) + ' · ' + t('Choisis une variante pour la charger.', 'Choose a variant to load it.');
    variants.replaceChildren();
    const own = localModels(localStorage, culture).filter(m => m.role === id || id === '@');
    if (id === '@' && !own.length) description.textContent = t('Dans Bibliothèque, ajoute le bâtiment actuel à cette culture ou à toutes les cultures.', 'Use Library to add your current building to this culture or all cultures.');
    const cards: { role: string; id: string; label: string; custom?: string; scope?: string }[] = own.map(m => ({ role: m.role, id: m.id, label: m.name, custom: m.name, scope: m.scope }));
    if (id && id !== '@') cards.push(...variantsFor(id, culture).map(v => ({ role: id, id: v.id, label: fr ? v.fr : v.en })));
    if (!id) cards.push(...visibleRoles(complex, new Set(cultureRoles(culture))).map(role => ({ role, id: 'auto', label: titleOf(role) })));
    async function batch(offset: number) {
      for (const choice of cards.slice(offset, offset + 12)) {
        if (ticket !== revision || !dialog.open) return;
        const label = choice.label;
        const card = el('div', 'model-option');
        const b = button(label, () => {});
        b.disabled = true;
        b.dataset.role = choice.role;
        b.dataset.variant = choice.id;
        card.append(b);
        variants.append(card);
        try {
          const result = await build(choice.role, choice.id);
          if (ticket !== revision || !dialog.open) return;
          b.prepend(footprint(result));
          b.append(el('small', '', result.levels.length + (result.levels.length === 1 ? t(' niveau', ' level') : t(' niveaux', ' levels'))));
          b.disabled = false;
          b.onclick = () => void commit(result);
          b.title = result.generationNote || label;
          if (choice.custom) {
            b.append(el('small', '', choice.scope === 'all' ? t('Toutes cultures', 'Every culture') : (cultures[culture] ?? culture)));
            card.append(
              button(t('Retirer des modèles', 'Unlist model'), () => {
                removeModel(localStorage, choice.custom!);
                setVariant(variant);
                void show(id);
              }),
            );
          } else if (!id)
            card.append(
              button(t('Variantes', 'Variants'), () => {
                menu(choice.role);
                void show(choice.role);
              }),
            );
        } catch (error) {
          b.append(el('small', '', String(error)));
        }
        await new Promise(requestAnimationFrame);
      }
      if (cards.length > offset + 12 && revision === ticket) {
        const more = button(t('Afficher la suite', 'Show more'), () => {
          more.remove();
          void batch(offset + 12);
        });
        more.className = 'more';
        variants.append(more);
      }
    }
    await batch(0);
  }
  search.oninput = () => menu('');
  function openBrowser() {
    search.value = '';
    menu('');
    dialog.showModal();
    search.focus();
    void show('');
  }
  const composition = createCompositionDialog(
    () => ({ role, culture, variant, width, depth, wealth, seed, autoLot, setting: doc().setting ?? 'realistic' }),
    doc,
    async design => {
      const accepted = await load(() => Promise.resolve(design));
      if (accepted && !unified) bar.classList.remove('expanded');
      return accepted;
    },
    titleOf,
    choices,
    favourites,
  );
  sync();
  return {
    bar,
    dialog: composition.dialog,
    models: dialog,
    picker: picker?.dialog,
    open: composition.open,
    get active() {
      return composition.dialog.open || dialog.open || !!picker?.dialog.open;
    },
    toggle,
    sync,
    refresh,
    build,
    relist: () => setVariant(variant),
    error: (message: string) => {
      if (picker?.dialog.open) {
        picker.message.textContent = message;
        return;
      }
      if (composition.dialog.open) return composition.error(message);
      resultMessage.textContent = message;
      body.scrollTop = 0;
    },
    conflict(message: string, replace: () => Promise<boolean>) {
      const target = picker?.dialog.open ? picker.message : composition.dialog.open ? (composition.dialog.querySelector<HTMLElement>('.create-error') ?? conflict) : dialog.open ? resultMessage : conflict;
      const abandon = button(t('Remplacer par ce candidat', 'Replace with this candidate'), async () => {
        abandon.disabled = true;
        if (await replace()) {
          if (picker?.dialog.open) picker.dialog.close();
          if (composition.dialog.open) composition.dialog.close();
          if (dialog.open) dialog.close();
        } else abandon.disabled = false;
      });
      target.replaceChildren(el('span', '', message), abandon);
    },
  };
}
