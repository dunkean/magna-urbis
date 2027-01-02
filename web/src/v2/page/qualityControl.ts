import { effectsControl } from './effectsControl';
import './effectsControl.css';
/**
 * The toolbar's Quality control: one place for how much the map draws, in 2D and 3D. Quality (Auto, Full, Light) picks
 * the flat Light display or the style's full one, the box buildings and the modelled trees; Detail is the scene
 * detail level (low … extra) that Full draws, Light always drawing low. Both are choices of this browser
 * (render/displayQuality.ts), never of the map's style: a change redraws the map (main.ts) without touching the project.
 * Auto follows the device's performance level (Settings › Performance); an explicit Full or Light stays across levels.
 */
import { DISPLAY_QUALITIES, getBuildingDetailPreference, getDisplayQuality, getDisplayQualityPolicy, getDisplayQualityPreference, onDisplayQualityChange, setBuildingDetailPreference, setDisplayQualityPreference, type DisplayQuality } from '../../render/displayQuality';
import { ROOF_MODES, type RoofMode } from '../../render/roofMode';
import { bindTree, registerMessages, translate } from '../i18n';

const messages: Record<string, { en: string; fr: string }> = {};
const copy = (en: string, fr: string): string => {
  messages[en] = { en, fr };
  return en;
};
const QUALITY_LABELS: Record<DisplayQuality, string> = { auto: copy('Auto', 'Auto'), full: copy('Full', 'Complète'), light: copy('Light', 'Légère') };
export const DETAIL_LABELS: Record<RoofMode, string> = { minimal: copy('Low', 'Faible'), flat: copy('Medium', 'Moyen'), v2: copy('High', 'Élevé'), crafted: 'Extra', ultra: 'Ultra' };
const T = {
  quality: copy('Quality', 'Qualité'),
  detail: copy('Level of detail', 'Niveau de détail'),
  autoFull: copy('Auto (full on this device)', 'Auto (complète sur cet appareil)'),
  autoLight: copy('Auto (light on this device)', 'Auto (légère sur cet appareil)'),
  qualityHelp: copy(
    'Full draws the style in full. Light is a lighter display: each style drops its costliest detail (Satellite its baked tree crowns, Parchment its washes, keeping its engraved woods), with simple roads, box buildings and no modelled trees. Auto follows this device’s performance level, set in Settings › Performance; it can change as the device measures its speed. Exports always use Full.',
    'Complète dessine le style en entier. Légère est un affichage allégé : chaque style abandonne son détail le plus coûteux (Satellite les houppiers précalculés, Parchemin ses lavis, en gardant ses bois gravés), avec des routes simples, des bâtiments en blocs et sans arbres modélisés. Auto suit le niveau de performance de l’appareil, réglé dans Réglages › Performance ; il peut changer quand l’appareil mesure sa vitesse. Les exports sont toujours en qualité complète.',
  ),
  detailHelp: copy(
    'Low shows flat blocks, Medium adds sloping roofs and High adds 3D shading. Extra adds regional entrances, roofs and materials for navigation. Ultra adds close-up relief, shadows and lighting. In Satellite, enable 3D trees for grass, seasonal cereals, small stones and finer foliage. View depth and tree distance control the range of ground detail. Light quality always uses Low.',
    'Faible affiche des blocs, Moyen ajoute les pentes des toits et Élevé les ombres 3D. Extra enrichit les entrées, toitures et matériaux pendant la navigation. Ultra ajoute du relief, des ombres et un éclairage plus fin de près. En vue Satellite, activez les arbres 3D pour voir les herbes, les céréales de saison, les petites pierres et les feuillages détaillés. La profondeur de vue et la distance des arbres règlent la portée des détails au sol. La qualité légère impose le niveau Faible.',
  ),
  detailLight: copy('Light quality draws low detail.', 'La qualité légère dessine un détail faible.'),
};

export const DETAIL_HELP = T.detailHelp;

export function mountQualityControl(): { element: HTMLElement; sync(): void } {
  registerMessages(messages);
  const element = document.createElement('div');
  element.className = 'quality-control';
  element.setAttribute('role', 'group');
  element.setAttribute('aria-label', T.quality);
  const field = (id: string, label: string, help: string, options: readonly [string, string][]) => {
    const wrap = document.createElement('label');
    wrap.className = 'quality-field';
    wrap.htmlFor = id;
    wrap.title = help;
    const caption = document.createElement('span');
    caption.textContent = label;
    const select = document.createElement('select');
    select.id = id;
    select.setAttribute('aria-label', label);
    for (const [value, text] of options) {
      select.append(new Option(text, value));
    }
    wrap.append(caption, select);
    element.append(wrap);
    return select;
  };
  const quality = field(
    'display-quality',
    T.quality,
    T.qualityHelp,
    DISPLAY_QUALITIES.map(q => [q, QUALITY_LABELS[q]]),
  );
  const detail = field(
    'building-detail',
    T.detail,
    T.detailHelp,
    ROOF_MODES.map(mode => [mode, DETAIL_LABELS[mode]]),
  );
  const auto = quality.querySelector<HTMLOptionElement>('option[value="auto"]')!;
  bindTree(element);
  const effects = effectsControl(element);
  function sync(): void {
    const light = getDisplayQuality() === 'light',
      // What choosing Auto gives, whatever is chosen now.
      autoLabel = getDisplayQualityPolicy() === 'light' ? T.autoLight : T.autoFull;
    quality.value = getDisplayQualityPreference();
    auto.dataset.i18n = autoLabel;
    auto.text = translate(autoLabel);
    detail.value = light ? 'minimal' : getBuildingDetailPreference();
    detail.disabled = light;
    effects(detail.value as RoofMode, light);
    if (light) {
      detail.dataset.i18nTitle = T.detailLight;
      detail.title = translate(T.detailLight);
    } else {
      delete detail.dataset.i18nTitle;
      detail.removeAttribute('title');
    }
  }
  quality.onchange = () => {
    // Both notify displayQuality listeners: this control's sync, and one map redraw when the effective value changes.
    setDisplayQualityPreference(quality.value as DisplayQuality);
  };
  detail.onchange = () => setBuildingDetailPreference(detail.value as RoofMode);
  // The performance level (Settings › Performance, or a phone's own level) moves Auto.
  onDisplayQualityChange(sync);
  sync();
  return { element, sync };
}
