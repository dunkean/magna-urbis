import type { Ambience } from '../composition';
import type { RenderColors } from '../customColors';
import { nightBuildingInk } from './styles/parchment-night';

interface AmbienceLook {
  moonlight: boolean;
  caveLamps: boolean;
  buildingInk?: RenderColors;
  illustrationTint?: string;
}

const DAY: AmbienceLook = { moonlight: false, caveLamps: true };
const AMBIENCE: Readonly<Record<Ambience, AmbienceLook>> = { day: DAY, night: { moonlight: true, caveLamps: false, buildingInk: nightBuildingInk, illustrationTint: '#26324f' } };

export const ambienceLook = (ambience?: Ambience): AmbienceLook => (ambience && AMBIENCE[ambience]) || DAY;
