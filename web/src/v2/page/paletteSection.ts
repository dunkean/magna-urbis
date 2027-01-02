/**
 * "Colours" of the selected town, quarter, block, lot or house: the palette it shows (its own, or that of the place
 * that holds it), and the swatches, name and removal of the palettes the user made (buildingPalettes.ts).
 * Mounted in the page's inspectors and, in the new interface, on the card itself.
 */
import type { PageActions, PageState } from './contract';
import { editHistoryOf } from './editHistory';
import { onLanguageChange, registerMessages, translate } from '../i18n';
import french from '../localePalettesFr.json';
import { townUrban } from '../edits';
import { nativeCityRecords } from '../nativeProducts';
import { buildingTint } from '../../render/buildingPalette';
import { hex6 } from '../../render/city3d/materials';
import { buildingVolumeId } from './worldPicking';
import {
  assignPalette,
  assignWear,
  assignedPalette,
  assignedWear,
  blockPaletteId,
  CULTURE_COLOURS,
  findPalette,
  inheritedPalette,
  inheritedWear,
  PALETTE_NAME_LENGTH,
  PRESET_PALETTES,
  quarterPaletteId,
  removePalette,
  ROOF_MATERIALS,
  savePalette,
  WALL_MATERIALS,
  type BuildingPalette,
  type PaletteSettings,
  type PaletteSwatch,
  type PaletteTarget,
} from '../buildingPalettes';
import { isHouseWear, WEAR_DEGREES, type HouseWearChoice } from '../../render/houseWear';
import { WEAR_TEXT } from './wearTexts';
import '../paletteSection.css';

registerMessages(Object.fromEntries(Object.entries(french).map(([en, fr]) => [en, { en, fr }])));

type Side = 'roofs' | 'walls';
const SIDES: readonly { side: Side; title: string; materials: readonly string[]; first: string; names: Record<string, string> }[] = [
  {
    side: 'roofs',
    title: 'Roofs',
    materials: ROOF_MATERIALS,
    first: 'tile',
    names: {
      tile: 'Clay tiles',
      slate: 'Slates',
      thatch: 'Thatch',
      reed: 'Reed thatch',
      palm: 'Palm leaves',
      bamboo: 'Bamboo',
      shingle: 'Wood shingles',
      bark: 'Bark',
      turf: 'Turf',
      hide: 'Hides',
      felt: 'Felt',
      earth: 'Raw earth',
      plaster: 'Lime plaster',
      stone: 'Stone slabs',
      metal: 'Metal sheets',
      lead: 'Lead sheets',
      zinc: 'Zinc sheets',
      bitumen: 'Bitumen',
      glass: 'Glass panes',
    },
  },
  {
    side: 'walls',
    title: 'House walls',
    materials: WALL_MATERIALS,
    first: 'plaster',
    names: {
      timber: 'Timber boards',
      brick: 'Bricks',
      stone: 'Rubble stone',
      earth: 'Raw earth',
      plaster: 'Lime plaster',
      bamboo: 'Bamboo',
      wattle: 'Wattle and daub',
      hide: 'Hides',
      coral: 'Coral stone',
      concrete: 'Concrete',
      glass: 'Glass panes',
      steel: 'Steel plates',
      ashlar: 'Cut limestone',
    },
  },
];
const LEVEL_OF = { settlement: 'town', quarter: 'quarters', block: 'blocks', parcel: 'parcels', building: 'buildings' } as const;
export type PaletteKind = keyof typeof LEVEL_OF;

/** The place a palette is applied to, from what is selected: `index` as the page counts quarters, blocks, lots and houses. */
export function paletteTarget(state: PageState, town: string, kind: PaletteKind, index = 0): PaletteTarget | undefined {
  const layout = nativeCityRecords(state.world)?.[town]?.layouts[0],
    urban = state.world && townUrban(state.world, town),
    level = LEVEL_OF[kind];
  if (!layout) return undefined;
  if (level === 'town') return { town, level };
  const id = kind === 'quarter' ? quarterPaletteId(layout, index) : kind === 'block' ? blockPaletteId(layout, index) : kind === 'parcel' ? urban?.parcels[index]?.nativeId : urban?.buildings[index] && buildingVolumeId(urban.buildings[index]);
  return id === undefined ? undefined : { town, level, id };
}

const colourOf = (side: Side, { material, color }: PaletteSwatch): string => color ?? `#${hex6(buildingTint('', side === 'walls' ? (material ?? '') : '', side === 'roofs' ? (material ?? '') : '', 0.5)[side === 'roofs' ? 'roof' : 'wall'])}`;
const withName = (text: string, name: string): string => translate(text).replace('{name}', () => name);
const nameOf = (palette: BuildingPalette): string => (palette.id.startsWith('preset:') ? translate(palette.name) : palette.name);
function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = translate(text);
  return node;
}
function button(text: string, run: () => void, title = ''): HTMLButtonElement {
  const node = element('button', 'small quiet', text);
  node.type = 'button';
  if (title) node.title = node.ariaLabel = translate(title);
  node.onclick = run;
  return node;
}
function named<T extends HTMLElement>(node: T, label: string): T {
  node.ariaLabel = translate(label);
  node.title = node.ariaLabel;
  return node;
}

export function mountPaletteSection(host: HTMLElement, state: PageState, actions: PageActions, target: PaletteTarget | undefined): { sync(): void; dispose(): void } {
  if (!target) return { sync() {}, dispose() {} };
  const root = element('section', 'palette-section'),
    history = editHistoryOf(state);
  root.dataset.paletteLevel = target.level;
  host.append(root);
  let drawn: PaletteSettings | undefined | null = null,
    open = false;

  /** One undo step, and the houses concerned painted again: no run of the town. */
  function change(next: (settings: PaletteSettings | undefined) => PaletteSettings, name = 'House colours'): void {
    if (state.busy) {
      actions.toast('Wait for the current operation to finish.');
      drawn = null;
      return draw();
    }
    const apply = (): void => {
      state.settings.palettes = next(state.settings.palettes);
    };
    if (history) history.note(name, apply);
    else {
      apply();
      actions.touchRecipe();
    }
    actions.scheduleAppearance(true);
    draw();
  }
  /** Changes the palette shown. A ready-made one stays as it is: the change makes the user's own from it, applied here. */
  function edit(shown: BuildingPalette | undefined, changes: Partial<BuildingPalette>, copy = false): void {
    change(settings => {
      if (shown && !copy && settings?.library.some(palette => palette.id === shown.id)) return savePalette(settings, { ...shown, ...changes });
      const taken = new Set(settings?.library.map(palette => palette.id));
      let number = taken.size + 1;
      while (taken.has(`own:${number}`)) number++;
      const made: BuildingPalette = { roofs: [], walls: [], ...shown, name: (shown ? withName('{name} (mine)', nameOf(shown)) : translate('My palette')).slice(0, PALETTE_NAME_LENGTH), ...changes, id: `own:${number}` };
      return assignPalette(savePalette(settings, made), target!, made.id);
    });
  }

  function swatchRow(shown: BuildingPalette, { side, materials, names }: (typeof SIDES)[number], index: number): HTMLElement {
    const swatch = shown[side][index],
      row = element('div', 'palette-row'),
      replace = (next?: PaletteSwatch): void => edit(shown, { [side]: shown[side].flatMap((each, i) => (i === index ? (next ?? []) : each)) });
    const material = named(element('select'), 'Material'),
      colour = named(element('input'), 'Colour of the swatch'),
      share = named(element('input'), 'Share of the houses');
    material.append(new Option(translate('Unchanged material'), ''), ...materials.map(id => new Option(translate(names[id]), id)));
    material.value = swatch.material ?? '';
    // The colour chosen for tiles says nothing of slates: another material starts from its own.
    material.onchange = () => replace({ ...swatch, material: material.value || undefined, color: material.value ? undefined : colourOf(side, swatch) });
    colour.type = 'color';
    colour.value = colourOf(side, swatch);
    colour.onchange = () => replace({ ...swatch, color: colour.value });
    share.type = 'number';
    share.min = '1';
    share.max = '99';
    share.value = String(swatch.share ?? 1);
    share.onchange = () => replace({ ...swatch, share: Math.max(1, Math.min(99, Math.round(share.valueAsNumber) || 1)) });
    row.append(
      colour,
      material,
      share,
      button('×', () => replace(), 'Remove this colour'),
    );
    return row;
  }
  function editor(shown: BuildingPalette | undefined): HTMLElement {
    const details = element('details', 'palette-editor'),
      own = shown && state.settings.palettes?.library.includes(shown);
    details.open = open;
    details.ontoggle = () => (open = details.open);
    details.append(element('summary', '', 'Change these colours'));
    if (own) details.append(element('p', 'hint', 'Every place that uses this palette follows.'));
    for (const each of SIDES) {
      const { side, title, first } = each,
        add = button('Add a colour', () => edit(shown, { [side]: [...(shown?.[side] ?? []), { material: first, color: colourOf(side, { material: first }) }] }));
      details.append(element('h5', '', title), ...(shown?.[side] ?? []).map((_, i) => swatchRow(shown!, each, i)));
      if (!shown?.[side].length) details.append(element('p', 'hint', 'As the culture makes them.'));
      details.append(add);
    }
    if (shown) {
      const name = named(element('input'), 'Name of the palette'),
        bar = element('div', 'palette-name'),
        written = (): string => name.value.trim() || nameOf(shown);
      name.type = 'text';
      name.maxLength = PALETTE_NAME_LENGTH;
      name.value = nameOf(shown);
      bar.append(
        name,
        button('Save as a new palette', () => edit(shown, { name: written() }, true)),
      );
      if (own)
        bar.append(
          button('Rename', () => edit(shown, { name: written() })),
          button('Delete the palette', () => change(settings => removePalette(settings, shown.id))),
        );
      details.append(bar);
    }
    return details;
  }
  function wear(settings: PaletteSettings | undefined): HTMLElement {
    const list = named(element('select'), WEAR_TEXT.title),
      alone = target!.level === 'town' || target!.level === 'sites',
      name = (choice: HouseWearChoice): string => translate(WEAR_TEXT[choice]);
    list.title = translate(WEAR_TEXT.help);
    // A town has nothing around it to follow.
    if (!alone) list.append(new Option(withName(WEAR_TEXT.around, name(inheritedWear(state.world, settings, target!))), ''));
    list.append(...(['auto', ...WEAR_DEGREES] as const).map(choice => new Option(name(choice), choice)));
    list.value = assignedWear(settings, target!) ?? (alone ? 'auto' : '');
    list.onchange = () => change(current => assignWear(current, target!, isHouseWear(list.value) && !(alone && list.value === 'auto') ? list.value : undefined), WEAR_TEXT.title);
    return list;
  }
  function draw(): void {
    const settings = state.settings.palettes;
    if (drawn === settings) return;
    drawn = settings;
    const own = assignedPalette(settings, target!),
      inherited = inheritedPalette(state.world, settings, target!),
      chosen = findPalette(settings, own),
      shown = own === CULTURE_COLOURS ? undefined : (chosen ?? inherited),
      picker = named(element('select'), 'House palette'),
      group = (label: string, palettes: readonly BuildingPalette[]): HTMLOptGroupElement => {
        const list = document.createElement('optgroup');
        list.label = translate(label);
        list.append(...palettes.map(palette => new Option(nameOf(palette), palette.id)));
        return list;
      };
    if (target!.level !== 'town' && target!.level !== 'sites') picker.append(new Option(withName('As around it: {name}', inherited ? nameOf(inherited) : translate('Colours of the culture')), ''), new Option(translate('Colours of the culture'), CULTURE_COLOURS));
    else picker.append(new Option(translate('Colours of the culture'), ''));
    if (settings?.library.length) picker.append(group('My palettes', settings.library));
    picker.append(group('Ready-made palettes', PRESET_PALETTES));
    picker.value = chosen || own === CULTURE_COLOURS ? own! : '';
    picker.onchange = () => change(current => assignPalette(current, target!, picker.value || undefined));
    const chips = element('div', 'palette-chips');
    for (const { side, title } of SIDES)
      for (const swatch of shown?.[side] ?? []) {
        const chip = element('i', `palette-chip palette-chip-${side}`);
        chip.style.background = colourOf(side, swatch);
        chip.style.flexGrow = String(swatch.share ?? 1);
        chip.title = translate(title);
        chips.append(chip);
      }
    chips.hidden = !chips.childElementCount;
    root.replaceChildren(element('h4', '', 'Roof and wall colours'), picker, chips, editor(shown), element('h4', '', WEAR_TEXT.title), wear(settings));
  }
  draw();
  const off = [
    history?.onChange(draw),
    onLanguageChange(() => {
      drawn = null;
      draw();
    }),
  ];
  return {
    sync: draw,
    dispose() {
      off.forEach(stop => stop?.());
      root.remove();
    },
  };
}
