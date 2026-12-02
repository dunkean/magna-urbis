/**
 * The toolbar's Quality control: one place for how much the map draws, in 2D and 3D. Quality (Auto, Full, Light) picks
 * the flat Light display or the style's full one, the box buildings and the modelled trees; Detail is the building
 * detail level (low … extra) that Full draws, Light always drawing low. Both are choices of this browser
 * (render/displayQuality.ts), never of the map's style. Auto is Full unless the page's performance level chooses Light.
 */
import { DISPLAY_QUALITIES, getBuildingDetailPreference, getDisplayQuality, getDisplayQualityPreference, onDisplayQualityChange, setBuildingDetailPreference, setDisplayQualityPreference, type DisplayQuality } from '../../render/displayQuality';
import { ROOF_MODES, type RoofMode } from '../../render/roofMode';
import { bindTree, registerMessages, translate } from '../i18n';

const messages: Record<string, { en: string; fr: string }> = {};
const copy = (en: string, fr: string): string => {
  messages[en] = { en, fr };
  return en;
};
const QUALITY_LABELS: Record<DisplayQuality, string> = { auto: copy('Auto', 'Auto'), full: copy('Full', 'Complète'), light: copy('Light', 'Légère') };
const DETAIL_LABELS: Record<RoofMode, string> = { minimal: copy('Low', 'Faible'), flat: copy('Medium', 'Moyen'), v2: copy('High', 'Élevé'), crafted: copy('Extra', 'Maximal') };
const T = {
  quality: copy('Quality', 'Qualité'),
  detail: copy('Detail', 'Détail'),
  autoFull: copy('Auto (full)', 'Auto (complète)'),
  autoLight: copy('Auto (light)', 'Auto (légère)'),
  qualityHelp: copy(
    'Full draws the style in full. Light is a flat display: plain ground and fills, simple roads, box buildings and no modelled trees. Auto is Full unless this device’s performance level chooses Light. Exports always use Full.',
    'Complète dessine le style en entier. Légère est un affichage simplifié : fond et aplats unis, routes simples, bâtiments en blocs et sans arbres modélisés. Auto vaut Complète sauf si le niveau de performance de l’appareil choisit Légère. Les exports sont toujours en qualité complète.',
  ),
  detailHelp: copy(
    'Building detail at Full quality. Low: flat-topped blocks. Medium: roof slopes and shading on plain surfaces. High: 3D shading. Extra: regional entrances, roof details and materials, visible up close in 3D. Light quality always draws low.',
    'Détail des bâtiments en qualité complète. Faible : volumes à toit plat. Moyen : pentes et ombrage sur des surfaces unies. Élevé : ombrage 3D. Maximal : entrées, détails de toiture et matériaux propres à chaque culture, visibles de près en 3D. La qualité légère dessine toujours en faible.',
  ),
  detailLight: copy('Light quality draws low detail.', 'La qualité légère dessine un détail faible.'),
};

export function mountQualityControl(onChange: () => void): { element: HTMLElement; sync(): void } {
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
  function sync(): void {
    const light = getDisplayQuality() === 'light',
      autoLabel = light ? T.autoLight : T.autoFull;
    quality.value = getDisplayQualityPreference();
    auto.dataset.i18n = autoLabel;
    auto.text = translate(autoLabel);
    detail.value = light ? 'minimal' : getBuildingDetailPreference();
    detail.disabled = light;
    if (light) {
      detail.dataset.i18nTitle = T.detailLight;
      detail.title = translate(T.detailLight);
    } else {
      delete detail.dataset.i18nTitle;
      detail.removeAttribute('title');
    }
  }
  quality.onchange = () => {
    setDisplayQualityPreference(quality.value as DisplayQuality);
    sync();
    onChange();
  };
  detail.onchange = () => {
    setBuildingDetailPreference(detail.value as RoofMode);
    onChange();
  };
  // The performance level (Settings › Performance, or a phone's own level) moves Auto.
  onDisplayQualityChange(sync);
  sync();
  return { element, sync };
}
