import type { StudioEffect } from '../../render/visualEffects';
import { registerMessages } from '../i18n';

/** What the studio lighting options say: each with what it does and what it costs. */
const messages: Record<string, { en: string; fr: string }> = {};
const copy = (en: string, fr: string): string => {
  messages[en] = { en, fr };
  return en;
};
export const STUDIO_HEADING = copy('High-quality lighting (3D view)', 'Éclairage de haute qualité (vue 3D)'),
  STUDIO_PHONE = copy('These options are heavy for a phone.', 'Ces options sont lourdes pour un téléphone.'),
  STUDIO_REFUSED = copy('High-quality lighting does not work on this device. It has been switched off.', 'L’éclairage de haute qualité ne fonctionne pas sur cet appareil. Il a été désactivé.');
export const studioTexts: Record<StudioEffect, { label: string; help: string }> = {
  studioSun: {
    label: copy('Bright sun on houses', 'Plein soleil sur les maisons'),
    help: copy('Brighter walls and roofs, at every distance, and less haze over the far streets.', 'Des murs et des toits plus lumineux, à toutes les distances, et moins de brume sur les rues lointaines.'),
  },
};
registerMessages(messages);
