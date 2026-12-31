import { culturePavement } from '../../render/roadPavement';
import { CULTURE_COLOURS, PRESET_PALETTES } from '../buildingPalettes';
import { readCultureVariant, VARIANT_FACETS, type CultureVariant } from '../cultureVariant';
import { bindTree, registerMessages, setText } from '../i18n';
import { STYLE_FACET_TEXT } from '../styleMixEditor';
import { urbanCultureChoices } from '../urbanControlSchema';
import { validPavilion } from '../culturePavilion';
import { culturePavilionEditor } from './culturePavilionEditor';

const messages = {
  'Derive a culture': 'Dériver une culture',
  'Base culture': 'Culture de départ',
  'From base culture': 'Selon la culture de départ',
  'Street surface': 'Sol des rues',
  'From street culture': 'Selon la culture des rues',
  'Trodden earth': 'Terre battue',
  Asphalt: 'Asphalte',
  'Street surface · earth': 'Sol des rues · terre',
  'Street surface · asphalt': 'Sol des rues · asphalte',
  'Roof and wall palette': 'Palette des toits et des murs',
  'Keep the current palette': 'Conserver la palette actuelle',
  'Use cultural colours': 'Utiliser les couleurs culturelles',
  'Copy or paste a variant (JSON)': 'Copier ou coller une variante (JSON)',
  'Check the JSON, cultures, palette and pavilion.': 'Vérifiez le JSON, les cultures, la palette et le pavillon.',
  'Local rules and explicit house choices take priority. Rebuilding the streets can move lots.': 'Les règles locales et les choix explicites de maisons restent prioritaires. Reconstruire les rues peut déplacer les parcelles.',
  'Add to pending changes': 'Mettre en attente',
};
registerMessages(Object.fromEntries(Object.entries(messages).map(([en, fr]) => [en, { en, fr }])));

/** Build the culture lists only if opened. Everything here stays a proposal until the user stages it. */
export function cultureVariantEditor(current: HTMLSelectElement, initial: () => CultureVariant, stage: (variant: CultureVariant) => void): HTMLElement {
  const root = document.createElement('details');
  const title = document.createElement('summary');
  setText(title, 'Derive a culture');
  root.append(title);
  current.addEventListener('change', () => {
    root.open = false;
    root.replaceChildren(title);
  });
  root.ontoggle = () => {
    if (!root.open || root.children.length > 1) return;
    const choices = urbanCultureChoices();
    const field = (label: string, input: HTMLElement) => {
      const row = document.createElement('label');
      row.className = 'label';
      const caption = document.createElement('span');
      setText(caption, label);
      row.append(caption, input);
      root.append(row);
    };
    const culture = (label: string, inherit: boolean) => {
      const input = document.createElement('select');
      if (inherit) input.append(new Option('From base culture', ''));
      for (const { value, label } of choices) input.append(new Option(label, value));
      field(label, input);
      return input;
    };
    const base = culture('Base culture', false);
    if (choices.some(c => c.value === current.value)) base.value = current.value;
    const surface = document.createElement('small');
    const material = document.createElement('select');
    material.append(new Option('From street culture', ''), new Option('Trodden earth', 'earth'), new Option('Asphalt', 'asphalt'));
    const facets = VARIANT_FACETS.map(key => {
      const input = culture(STYLE_FACET_TEXT[key].title[0], true);
      if (key === 'streets') {
        field('Street surface', material);
        root.append(surface);
      }
      return { key, input };
    });
    const palette = document.createElement('select');
    palette.append(new Option('Keep the current palette', ''), new Option('Use cultural colours', CULTURE_COLOURS));
    for (const item of PRESET_PALETTES) palette.append(new Option(item.name, item.id));
    field('Roof and wall palette', palette);
    const pavilion = culturePavilionEditor(root, () => update());
    const source = document.createElement('details');
    const summary = document.createElement('summary');
    setText(summary, 'Copy or paste a variant (JSON)');
    const json = document.createElement('textarea');
    json.rows = 7;
    json.spellcheck = false;
    json.setAttribute('aria-label', 'Copy or paste a variant (JSON)');
    source.append(summary, json);
    const error = document.createElement('small');
    error.setAttribute('role', 'alert');
    setText(error, 'Check the JSON, cultures, palette and pavilion.');
    const hint = document.createElement('p');
    hint.className = 'hint';
    setText(hint, 'Local rules and explicit house choices take priority. Rebuilding the streets can move lots.');
    const use = document.createElement('button');
    use.type = 'button';
    use.className = 'small';
    setText(use, 'Add to pending changes');
    root.append(source, error, hint, use);
    const show = (variant: CultureVariant | undefined, fromForm = false) => {
      error.hidden = !!variant;
      use.disabled = !variant;
      if (!variant) return;
      if (!fromForm) pavilion.set(variant.pavilion);
      base.value = variant.base;
      palette.value = variant.palette ?? '';
      for (const { key, input } of facets) input.value = variant[key] ?? '';
      material.value = variant.surface ?? '';
      surface.hidden = !!variant.surface;
      setText(surface, culturePavement(variant.streets ?? variant.base) === 'asphalt' ? 'Street surface · asphalt' : 'Street surface · earth');
    };
    const update = () => {
      const variant: CultureVariant = { base: base.value };
      for (const { key, input } of facets) if (input.value) variant[key] = input.value;
      if (material.value === 'earth' || material.value === 'asphalt') variant.surface = material.value;
      if (palette.value) variant.palette = palette.value;
      const design = pavilion.read();
      if (design) variant.pavilion = design;
      json.value = JSON.stringify(variant, null, 2);
      show(!design || validPavilion(design) ? variant : undefined, true);
    };
    root.querySelectorAll('select').forEach(select => (select.onchange = update));
    json.oninput = () => show(readCultureVariant(json.value));
    use.onclick = () => {
      const variant = readCultureVariant(json.value);
      if (!variant) return;
      stage(variant);
      root.open = false;
    };
    const saved = initial();
    if (choices.some(c => c.value === saved.base)) show(saved);
    update();
    bindTree(root);
  };
  return root;
}
