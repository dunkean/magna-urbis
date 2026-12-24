/**
 * The style cards at the top of the Advanced style panel (opened by the gear beside the style menu):
 * - My style: the style the map uses, reset to it, save the current look as a named style, export and import styles,
 *   and the saved styles of this browser (also listed in the style menu, savedStyles.ts).
 * - Ground: the named ground parameters of the paper and Painted map grounds (render/ground/paramRegistry.ts), colours
 *   and noise scales, written to `composition.groundParams`: a change re-binds uniforms and re-bakes, never recompiles.
 *   Satellite is a locked view type with only its main options.
 * - Variations: paint the kept relief in another biome, relief shading.
 * - Dataviz: the Satellite data channels; the diagnostic overlays are moved in by workbenchLayout.ts.
 * Every edit goes through writeAppearanceControl, so the menu's star, the project recipe and undo-free resets agree.
 */
import type { V2Settings } from '../contracts';
import type { World } from '../../gen/types';
import { GROUND_PARAMS } from '../../render/ground/paramRegistry';
import type { GroundParam, GroundParamValue } from '../../render/ground/params';
import { styleStack } from '../../render/style/spec';
import { STYLE_SPECS } from '../../render/style';
import { CLIMATE_ZONES } from '../../../../rust/bridge/terrainClimate';
import { appearanceCustomized, applySavedStyle, currentComposition, writeAppearanceControl } from '../renderControls';
import { resolveSettingsAppearance } from '../appearance';
import type { CompositionRecipe } from '../../render/composition';
import { bindTree, getLanguage, registerMessages, translate } from '../i18n';
import { CIRCUMSTANCES, withVersion } from './styleVersions';
import { checkedStyle, deleteStyle, saveStyle, savedStyle, savedStyles, STYLE_FILE_KIND, styleSnapshot, type SavedStyle } from './savedStyles';

const messages: Record<string, { en: string; fr: string }> = {};
const copy = (en: string, fr: string): string => {
  messages[en] = { en, fr };
  return en;
};
const T = {
  style: copy('My style', 'Mon style'),
  basedOn: copy('Style in use', 'Style utilisé'),
  changed: copy('changed (*)', 'modifié (*)'),
  unchanged: copy('as saved', 'tel qu’enregistré'),
  reset: copy('Reset to the style', 'Revenir au style'),
  resetHelp: copy('Drop every change made to this style (the season, time of day and lighting stay).', 'Annule toutes les modifications de ce style (la saison, l’heure et la lumière restent).'),
  name: copy('Style name', 'Nom du style'),
  save: copy('Save as my style', 'Enregistrer comme mon style'),
  saveHelp: copy('Saved styles are listed in the style menu, travel with the project recipe and can be exported.', 'Les styles enregistrés figurent dans le menu des styles, voyagent avec la recette du projet et peuvent être exportés.'),
  export: copy('Export style', 'Exporter le style'),
  import: copy('Import style', 'Importer un style'),
  saved: copy('Saved styles', 'Styles enregistrés'),
  none: copy('No saved style yet.', 'Aucun style enregistré.'),
  versions: copy('Versions of this style', 'Versions de ce style'),
  versionsHelp: copy('Change the look, then keep it for a season, a relief or a biome: maps like that take it by themselves.', 'Changez l’apparence, puis gardez-la pour une saison, un relief ou un biome : les cartes de ce type la prennent d’elles-mêmes.'),
  versionsNeed: copy('Save a style of your own first: it can then have a version for winter, for mountains or for a biome.', 'Enregistrez d’abord un style à vous : il pourra avoir une version pour l’hiver, la montagne ou un biome.'),
  versionFor: copy('Keep this look for', 'Garder cette apparence pour'),
  keep: copy('Keep', 'Garder'),
  main: copy('Main look', 'Apparence principale'),
  seasonGroup: copy('Season', 'Saison'),
  reliefGroup: copy('Relief', 'Relief'),
  biomeGroup: copy('Biome', 'Biome'),
  apply: copy('Apply', 'Appliquer'),
  delete: copy('Delete', 'Supprimer'),
  savedToast: copy('Style saved.', 'Style enregistré.'),
  badFile: copy('This file is not a Magna Urbis style.', 'Ce fichier n’est pas un style Magna Urbis.'),
  badStyle: copy('This style cannot be drawn', 'Ce style ne peut pas être dessiné'),
  sessionOnly: copy('Style kept for this session only: the browser refused to store it.', 'Style conservé pour cette session seulement : le navigateur a refusé de l’enregistrer.'),
  ground: copy('Ground colours and textures', 'Couleurs et textures du fond'),
  groundReset: copy('Reset', 'Réinitialiser'),
  satelliteLocked: copy('Satellite is a locked view type: adjust it with the sections below (vegetation, water, roads, buildings).', 'Satellite est un type de vue verrouillé : réglez-le avec les sections ci-dessous (végétation, eau, routes, bâtiments).'),
  noParams: copy('This ground has no named parameters yet: adjust it with the sections below.', 'Ce fond n’a pas encore de paramètres nommés : réglez-le avec les sections ci-dessous.'),
  variations: copy('Variations', 'Variations'),
  biome: copy('Paint with the biome of', 'Peindre avec le biome'),
  biomeMap: copy('The map’s own', 'Celui de la carte'),
  dataviz: copy('Dataviz', 'Dataviz'),
  channel: copy('Satellite data channel', 'Canal de données satellite'),
  channelNone: copy('None (true colours)', 'Aucun (couleurs réelles)'),
};
const CHANNELS = [
  ['render-v2-substrate', copy('Substrate', 'Substrat')],
  ['render-v2-moisture', copy('Moisture', 'Humidité')],
  ['render-v2-vegetation', copy('Vegetation', 'Végétation')],
  ['render-v2-snow', copy('Snow', 'Neige')],
] as const;
const BIOMES: Record<(typeof CLIMATE_ZONES)[number], string> = {
  temperate: copy('Temperate', 'Tempéré'),
  mediterranean: copy('Mediterranean', 'Méditerranéen'),
  continental: copy('Continental', 'Continental'),
  nordic: copy('Nordic', 'Nordique'),
  alpine: copy('Alpine', 'Alpin'),
  arctic: copy('Arctic', 'Arctique'),
  steppe: copy('Steppe', 'Steppe'),
  desert: copy('Desert', 'Désert'),
  savanna: copy('Savanna', 'Savane'),
  tropical: copy('Tropical', 'Tropical'),
  wetland: copy('Wetland', 'Zone humide'),
};
const CIRCUMSTANCE_LABELS: Record<string, string> = {
  'season:winter': copy('Winter', 'Hiver'),
  'season:spring': copy('Spring', 'Printemps'),
  'season:summer': copy('Summer', 'Été'),
  'season:autumn': copy('Autumn', 'Automne'),
  'relief:plains': copy('Plains', 'Plaines'),
  'relief:hills': copy('Hills', 'Collines'),
  'relief:mountains': copy('Mountains', 'Montagnes'),
  ...Object.fromEntries(CLIMATE_ZONES.map(zone => [`biome:${zone}`, BIOMES[zone]])),
};
const GROUPS: Record<string, string> = {
  paperMarks: copy('Wood marks', 'Marques des bois'),
  paperScallops: copy('Scalloped woods', 'Bois festonnés'),
  paperRock: copy('Cavern rock', 'Roche des cavernes'),
  paintedPigment: copy('Ground pigment', 'Pigment du sol'),
  paintedWash: copy('Water wash', 'Lavis de l’eau'),
  paintedStrokes: copy('Grass strokes', 'Touches d’herbe'),
  paintedRock: copy('Painted rock', 'Roche peinte'),
  paintedStamps: copy('Stamps and hedges', 'Tampons et haies'),
};
/** Member names are code identifiers: their words, in English and French. A scale or salt word leads in French. */
const WORDS: Record<string, string> = {
  autumn: 'automne',
  gold: 'or',
  rust: 'rouille',
  red: 'rouge',
  spring: 'printemps',
  snow: 'neige',
  mosaic: 'mosaïque',
  fine: 'fine',
  broad: 'large',
  coarse: 'grossière',
  fracture: 'fractures',
  seam: 'veines',
  bed: 'lits',
  thick: 'épais',
  thin: 'minces',
  flecks: 'mouchetures',
  mottle: 'marbrure',
  bloom: 'auréoles',
  grain: 'grain',
  pigment: 'pigment',
  fresh: 'eau douce',
  shelf: 'bordure',
  woods: 'bois',
  hedge: 'haies',
  break: 'trouées',
  brush: 'pinceau',
  plant: 'plantes',
};
const LEADS: Record<string, string> = { wavelength: 'Échelle', salt: 'Variante' };
function memberLabel(member: string): string {
  const words = member.split(/(?=[A-Z])/).map(word => word.toLowerCase());
  const english = words.map(word => (word === 'salt' ? 'variant' : word === 'wavelength' ? 'scale (m)' : word)).join(' ');
  const last = words.at(-1)!,
    rest = (LEADS[last] ? words.slice(0, -1) : words).map(word => WORDS[word] ?? word).join(' ');
  const french = LEADS[last] ? `${LEADS[last]}${last === 'wavelength' ? ' (m)' : ''}${rest ? ` · ${rest}` : ''}` : rest;
  return copy(english[0].toUpperCase() + english.slice(1), french[0].toUpperCase() + french.slice(1));
}
// Every member label joins the module's messages at load, before a mount copies them to the language table.
const MEMBER_LABELS = new Map([...GROUND_PARAMS.values()].flatMap(params => Object.keys(params.members).map(member => [member, memberLabel(member)] as const)));
const SALT_MAX = 0xffffffff;
const hex = (rgb: readonly number[]): string =>
  `#${rgb
    .map(c =>
      Math.round(c * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const rgbOf = (value: string): number[] => [1, 3, 5].map(i => Math.round((parseInt(value.slice(i, i + 2), 16) / 255) * 1000) / 1000);
/** Single values only: an anisotropic pair or a per-scale list has no plain control yet. */
const editable = (param: GroundParam): boolean => param.kind === 'rgb' || param.kind === 'salt' || param.kind === 'scalar' || (param.kind === 'metres' && typeof param.value === 'number');

export interface StyleStudioBindings {
  getSettings(): V2Settings;
  getWorld(): World | undefined;
  /** Redraw after a change; the studio already wrote the recipe. */
  appearance(): void;
  toast(message: string, error?: boolean): void;
  /** Whether the Advanced panel is open: a closed panel is synced when it opens. */
  isOpen(): boolean;
}

export function mountStyleStudio(bindings: StyleStudioBindings): { cards: HTMLElement[]; dataviz: HTMLElement; sync(): void } {
  registerMessages(messages);
  const card = (title: string, className: string) => {
    const section = document.createElement('section');
    section.className = `advanced-card style-studio-card ${className}`;
    const heading = document.createElement('h3');
    heading.textContent = title;
    section.append(heading);
    return section;
  };
  const button = (label: string, title?: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'small';
    b.textContent = label;
    if (title) b.title = title;
    return b;
  };
  const write = (path: string, value: unknown): void => {
    writeAppearanceControl(bindings.getSettings(), path, value);
    bindings.appearance();
    sync();
  };
  const composition = (): CompositionRecipe => currentComposition(bindings.getSettings(), bindings.getWorld());
  const failure = (lead: string, error: unknown): string => `${translate(lead)}${error instanceof Error ? ` (${error.message})` : ''}`;

  // My style.
  const mine = card(T.style, 'style-studio-mine');
  const current = document.createElement('p');
  current.className = 'style-studio-current';
  const currentLabel = document.createElement('span'),
    currentName = document.createElement('strong'),
    currentState = document.createElement('span');
  currentLabel.textContent = T.basedOn;
  // The style's name is the user's text: never translated.
  currentName.dataset.l10nKeep = '';
  currentState.dataset.l10nKeep = '';
  current.append(currentLabel, document.createTextNode(' : '), currentName, document.createTextNode(' '), currentState);
  const reset = button(T.reset, T.resetHelp);
  const name = document.createElement('input');
  name.type = 'text';
  name.maxLength = 80;
  name.placeholder = T.name;
  name.setAttribute('aria-label', T.name);
  const save = button(T.save, T.saveHelp);
  const exportButton = button(T.export),
    importButton = button(T.import);
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  file.hidden = true;
  const savedTitle = document.createElement('h4');
  savedTitle.textContent = T.saved;
  const list = document.createElement('ul');
  list.className = 'style-studio-saved';
  const row = (...nodes: HTMLElement[]) => {
    const div = document.createElement('div');
    div.className = 'style-studio-row';
    div.append(...nodes);
    return div;
  };
  const versionsTitle = document.createElement('h4'),
    versionsHelp = document.createElement('p'),
    versionList = document.createElement('ul'),
    circumstance = document.createElement('select'),
    keep = button(T.keep);
  versionsTitle.textContent = T.versions;
  versionsHelp.className = 'hint';
  versionList.className = 'style-studio-saved';
  circumstance.id = 'style-studio-version';
  circumstance.setAttribute('aria-label', T.versionFor);
  for (const [label, kind] of [
    [T.seasonGroup, 'season'],
    [T.reliefGroup, 'relief'],
    [T.biomeGroup, 'biome'],
  ] as const) {
    const group = document.createElement('optgroup');
    group.label = label;
    group.append(...CIRCUMSTANCES.filter(when => when.startsWith(kind)).map(when => new Option(CIRCUMSTANCE_LABELS[when], when)));
    circumstance.append(group);
  }
  const versionRow = row(circumstance, keep);
  mine.append(current, row(reset), row(name, save), row(exportButton, importButton, file), savedTitle, list, versionsTitle, versionsHelp, versionList, versionRow);

  /** Checks a candidate in isolation (validation, then a full resolution on a copy of the project), then publishes it
   * and applies the checked object itself. Nothing active changes when it fails. */
  const publish = (candidate: unknown, settings: V2Settings, version?: string): void => {
    let style: SavedStyle;
    try {
      style = checkedStyle(candidate);
      const trial = { ...settings, appearance: settings.appearance && structuredClone(settings.appearance) };
      applySavedStyle(trial, style, false, version);
      resolveSettingsAppearance(trial, bindings.getWorld(), 'view2d');
    } catch (error) {
      bindings.toast(failure(T.badStyle, error), true);
      return;
    }
    const { durable } = saveStyle(style);
    applySavedStyle(settings, style, true, version);
    bindings.appearance();
    sync();
    bindings.toast(translate(durable ? T.savedToast : T.sessionOnly), !durable);
  };
  // Choosing the style in use again resets it (renderControls.ts choosePreset).
  reset.onclick = () => {
    const settings = bindings.getSettings();
    write('appearance.composition.preset', settings.appearance?.base ? `saved:${settings.appearance.base.name}` : composition().preset);
  };
  save.onclick = () => {
    const settings = bindings.getSettings(),
      styleName = name.value.trim() || settings.appearance?.base?.name || '';
    if (!styleName || !settings.appearance) return name.focus();
    const base = settings.appearance.base,
      look = styleSnapshot(settings.appearance),
      same = styleName === base?.name;
    // Saved again under its name: the version in use takes the new look, the others stay.
    if (same && base.version) publish({ ...base, versions: withVersion(base.versions, base.version, { when: base.version, appearance: look }) }, settings, base.version);
    else publish({ name: styleName, appearance: look, ...(same && base.versions ? { versions: base.versions } : {}) }, settings);
    name.value = '';
  };
  keep.onclick = () => {
    const settings = bindings.getSettings(),
      base = settings.appearance?.base,
      when = circumstance.value;
    if (base) publish({ ...base, versions: withVersion(base.versions, when, { when, appearance: styleSnapshot(settings.appearance!) }) }, settings, when);
  };
  exportButton.onclick = () => {
    const settings = bindings.getSettings();
    if (!settings.appearance) return;
    const style = {
      name: settings.appearance.base?.name ?? translate(STYLE_SPECS[composition().preset].label[0]),
      appearance: settings.appearance.base?.version ? settings.appearance.base.appearance : styleSnapshot(settings.appearance),
      versions: settings.appearance.base?.versions,
    };
    const blob = new Blob([JSON.stringify({ kind: STYLE_FILE_KIND, ...style }, null, 2)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${style.name.replace(/[^\p{L}\p{N}_-]+/gu, '-')}.style.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  importButton.onclick = () => file.click();
  // Only the latest import, into the project it was started from, may land.
  let importTicket = 0;
  file.onchange = async () => {
    const chosen = file.files?.[0],
      ticket = ++importTicket,
      settings = bindings.getSettings();
    file.value = '';
    if (!chosen) return;
    let data: { kind?: unknown; name?: unknown; appearance?: unknown; versions?: unknown } | null;
    try {
      data = JSON.parse(await chosen.text());
    } catch (error) {
      return bindings.toast(failure(T.badFile, error), true);
    }
    if (ticket !== importTicket || settings !== bindings.getSettings()) return;
    if (data?.kind !== STYLE_FILE_KIND) return bindings.toast(translate(T.badFile), true);
    publish({ name: data.name, appearance: data.appearance, versions: data.versions }, settings);
  };

  // Ground parameters.
  const ground = card(T.ground, 'style-studio-ground');
  const groundBody = document.createElement('div');
  ground.append(groundBody);
  let groundKey = '';
  let pending: ReturnType<typeof setTimeout> | undefined;
  const writeParam = (group: string, member: string, value: GroundParamValue | undefined): void => {
    const own = structuredClone(composition().groundParams ?? {}) as Record<string, Record<string, GroundParamValue>>;
    if (value === undefined) delete own[group]?.[member];
    else own[group] = { ...own[group], [member]: value };
    if (own[group] && !Object.keys(own[group]).length) delete own[group];
    writeAppearanceControl(bindings.getSettings(), 'appearance.composition.groundParams', Object.keys(own).length ? own : undefined);
    // A dragged colour or number writes at once and redraws once it rests: uniforms re-bind, nothing recompiles.
    clearTimeout(pending);
    pending = setTimeout(() => {
      bindings.appearance();
      sync();
    }, 120);
  };
  function renderGround(kind: string | undefined, satellite: boolean): void {
    const key = `${kind}|${satellite}`;
    if (key === groundKey) return;
    groundKey = key;
    groundBody.replaceChildren();
    const groups = [...GROUND_PARAMS.values()].filter(params => params.kind === kind);
    if (!groups.length) {
      const note = document.createElement('p');
      note.className = 'hint';
      note.textContent = satellite ? T.satelliteLocked : T.noParams;
      groundBody.append(note);
    }
    for (const params of groups) {
      const block = document.createElement('div');
      block.className = 'style-studio-group';
      block.dataset.group = params.group;
      const head = document.createElement('h4');
      head.textContent = GROUPS[params.group] ?? params.group;
      const clear = button(T.groundReset);
      clear.onclick = () => {
        for (const member of Object.keys(params.members)) writeParam(params.group, member, undefined);
      };
      head.append(clear);
      block.append(head);
      for (const [member, param] of Object.entries(params.members)) {
        if (!editable(param)) continue;
        const label = document.createElement('label');
        label.className = 'style-studio-param';
        const caption = document.createElement('span');
        caption.textContent = MEMBER_LABELS.get(member) ?? member;
        const input = document.createElement('input');
        input.dataset.member = member;
        if (param.kind === 'rgb') input.type = 'color';
        else {
          input.type = 'number';
          const [min, max] = param.kind === 'salt' ? [0, SALT_MAX] : param.range;
          input.min = String(min);
          input.max = String(max);
          input.step = param.kind === 'salt' ? '1' : 'any';
        }
        input.oninput = () => {
          if (param.kind === 'rgb') return writeParam(params.group, member, rgbOf(input.value));
          const value = input.valueAsNumber;
          // The bounds of paramError (render/ground/params.ts): an out-of-range value is never written.
          if (!Number.isFinite(value) || value < Number(input.min) || value > Number(input.max) || (param.kind === 'salt' && !Number.isInteger(value))) return;
          writeParam(params.group, member, value);
        };
        label.append(caption, input);
        block.append(label);
      }
      groundBody.append(block);
    }
    bindTree(groundBody);
  }
  function syncGround(c: CompositionRecipe): void {
    const own = c.groundParams;
    for (const block of Array.from(groundBody.querySelectorAll<HTMLElement>('.style-studio-group'))) {
      const params = GROUND_PARAMS.get(block.dataset.group!)!;
      for (const input of Array.from(block.querySelectorAll<HTMLInputElement>('input[data-member]'))) {
        if (input === document.activeElement) continue;
        const param = params.members[input.dataset.member!],
          value = own?.[params.group]?.[input.dataset.member!] ?? param.value;
        input.value = param.kind === 'rgb' ? hex(value as number[]) : String(value);
        input.classList.toggle('style-studio-changed', own?.[params.group]?.[input.dataset.member!] !== undefined);
      }
    }
  }

  // Variations.
  const variations = card(T.variations, 'style-studio-variations');
  const biome = document.createElement('select');
  biome.id = 'style-studio-biome';
  biome.append(new Option(T.biomeMap, ''), ...CLIMATE_ZONES.map(zone => new Option(BIOMES[zone], zone)));
  const biomeLabel = document.createElement('label');
  biomeLabel.className = 'style-studio-param';
  const biomeCaption = document.createElement('span');
  biomeCaption.textContent = T.biome;
  biomeLabel.append(biomeCaption, biome);
  variations.append(biomeLabel);
  // The display biome is part of the style: written like every style edit (remembered, starred, saved).
  biome.onchange = () => write('appearance.biome', biome.value || undefined);

  // Dataviz.
  const dataviz = card(T.dataviz, 'style-studio-dataviz');
  const channel = document.createElement('select');
  channel.id = 'style-studio-channel';
  channel.append(new Option(T.channelNone, ''), ...CHANNELS.map(([value, label]) => new Option(label, value)));
  const channelLabel = document.createElement('label');
  channelLabel.className = 'style-studio-param';
  const channelCaption = document.createElement('span');
  channelCaption.textContent = T.channel;
  channelLabel.append(channelCaption, channel);
  dataviz.append(channelLabel);
  const isChannel = (variant: string) => CHANNELS.some(([value]) => value === variant);
  // The Satellite variant in use before a channel, given back when the channel is cleared.
  let trueColours = 'render-v2';
  channel.onchange = () => {
    const variant = composition().ground.variant;
    if (!isChannel(variant)) trueColours = variant;
    write('appearance.composition.ground.variant', channel.value || trueColours);
  };

  for (const node of [mine, ground, variations, dataviz]) bindTree(node);

  let savedKey = '',
    versionsKey = '';
  function sync(): void {
    if (!bindings.isOpen()) return;
    const settings = bindings.getSettings(),
      world = bindings.getWorld();
    const resolved = resolveSettingsAppearance(settings, world, 'view2d'),
      c = resolved.composition.recipe,
      base = settings.appearance?.base?.name;
    currentName.textContent = base ?? translate(STYLE_SPECS[c.preset].label[0]);
    currentState.textContent = appearanceCustomized(settings, world) ? translate(T.changed) : '';
    const styles = savedStyles(),
      key = JSON.stringify([styles.map(style => style.name), base, getLanguage()]);
    if (key !== savedKey) {
      savedKey = key;
      list.replaceChildren(
        ...(styles.length
          ? styles.map(style => {
              const item = document.createElement('li'),
                title = document.createElement('span'),
                use = button(T.apply),
                remove = button(T.delete);
              title.textContent = style.name;
              title.dataset.l10nKeep = '';
              if (style.name === base) item.classList.add('style-studio-active');
              use.onclick = () => {
                applySavedStyle(bindings.getSettings(), savedStyle(style.name) ?? style);
                bindings.appearance();
                sync();
              };
              // The library entry goes; a project using it keeps its embedded copy and its look.
              remove.onclick = () => {
                if (!deleteStyle(style.name)) bindings.toast(translate(T.sessionOnly), true);
                bindings.appearance();
                sync();
              };
              item.append(title, use, remove);
              bindTree(item);
              return item;
            })
          : [Object.assign(document.createElement('li'), { className: 'hint', textContent: translate(T.none) })]),
      );
    }
    const own = settings.appearance?.base,
      versionsNow = JSON.stringify([own?.name, own?.version, own?.versions?.map(version => version.when), getLanguage()]);
    versionsHelp.textContent = translate(own ? T.versionsHelp : T.versionsNeed);
    versionRow.hidden = !own;
    if (versionsNow !== versionsKey) {
      versionsKey = versionsNow;
      versionList.replaceChildren(
        ...(own?.versions?.length ? [undefined, ...own.versions] : []).map(version => {
          const item = document.createElement('li'),
            title = document.createElement('span');
          title.textContent = translate(version ? CIRCUMSTANCE_LABELS[version.when] : T.main);
          item.classList.toggle('style-studio-active', version?.when === own!.version);
          item.append(title);
          if (version) {
            const remove = button(T.delete);
            remove.onclick = () => {
              const { version: _version, ...style } = own!;
              publish({ ...style, versions: withVersion(style.versions, version.when) }, bindings.getSettings());
            };
            bindTree(remove);
            item.append(remove);
          }
          return item;
        }),
      );
    }
    const material = styleStack(resolved)?.material.kind;
    renderGround(material === 'paper' || material === 'paintedMap' ? material : undefined, c.ground.look === 'satellite');
    syncGround(c);
    biome.value = settings.appearance?.biome ?? '';
    channelLabel.hidden = c.ground.look !== 'satellite';
    if (!isChannel(c.ground.variant) && c.ground.look === 'satellite') trueColours = c.ground.variant;
    channel.value = isChannel(c.ground.variant) ? c.ground.variant : '';
  }
  return { cards: [mine, ground, variations], dataviz, sync };
}
