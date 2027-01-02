/** How worn a house is: one value from 0 (just built) to 1 (about to fall). It comes from the house itself, its draw, the means of its household and who still lives there, so it is the same at every visit and two
 * neighbours differ. The colour table of the town carries it to the shader (buildingsMesh.ts `slotLooks`), which ages each material in its own way (world/houseWearShader.ts). */
import { buildingPaintHash, houseKey } from './buildingPalette';
import { electricTown } from './cityNight';
import { houseRecord } from './houseTypes';

export const WEAR_DEGREES = ['new', 'kept', 'worn', 'shabby', 'derelict'] as const;
export type WearDegree = (typeof WEAR_DEGREES)[number];
/** What a town or a page asks for: its houses as their lives left them, or around one degree. */
export type HouseWearChoice = 'auto' | WearDegree;
export const isHouseWear = (value: unknown): value is HouseWearChoice => value === 'auto' || WEAR_DEGREES.includes(value as WearDegree);
/** Middle of each degree. */
const MIDDLE: Readonly<Record<WearDegree, number>> = { new: 0.06, kept: 0.28, worn: 0.5, shabby: 0.72, derelict: 0.93 };
const DEGREE = 0.22;
/** From here on nobody repairs: what hangs, leans and is boarded up. */
export const SHABBY = 0.62,
  DERELICT = 0.84;

/** Towns that build with what they find. */
const SALVAGE = new Set(['post-apocalyptic-ruins', 'orcish', 'goblin-warren', 'informal-urban-expansion', 'lizardfolk-swamp']);
/** Peoples who keep their houses as a matter of pride. */
const TIDY = new Set(['halfling', 'dwarven', 'elven', 'gnomish', 'solarpunk', 'eco-city', 'corporate-arcology', 'futuristic-space-colony', 'american-suburbia', 'garden-city', 'japanese-contemporary', 'japanese-jokamachi', 'european-contemporary']);
const HARSH = new Set(['cyberpunk', 'dystopian-brutalism', 'dieselpunk', 'industrial-victorian', 'post-socialist-european', 'soviet-socialist', 'latin-american-hillside']);
const KEPT_ROLE = /^(worship|religious|civic|monument|palace|elite|defen[cs]e|castle|church|temple)(\.|$)/;
const ROUGH_ROLE = /^(storage|craft|rural|dwelling\.farm)/;

interface Aged {
  id: string;
  culture?: { culture: string } | null;
  historicalCondition?: string;
}
/** What the town says of its houses: the degree somebody chose, whether for this very house, and how much a town that loses its people lets go (0 to 1). */
export interface WearSetting {
  wear?: HouseWearChoice;
  ownWear?: boolean;
  strain?: number;
}
/** What is seen of a building's life. */
export function houseWear(building: Aged, { wear: choice = 'auto', ownWear = false, strain = 0 }: WearSetting = {}): number {
  const programme = (building as { programme?: { role?: string; landmark?: boolean; wealth?: number; state?: string | null } }).programme,
    culture = building.culture?.culture ?? '',
    role = programme?.role ?? '',
    draw = buildingPaintHash('wear|' + houseKey(building)),
    // Two draws make the middle common and the ends rare.
    spread = ((draw & 1023) + ((draw >>> 10) & 1023)) / 1023 - 1,
    kept = !!programme?.landmark || KEPT_ROLE.test(role),
    record = houseRecord(building)?.record,
    quarter = programme?.wealth ?? 0.5,
    means = record?.means ?? quarter;
  let wear = 0.4 - 0.42 * (means - 0.5) + 0.2 * spread;
  if (SALVAGE.has(culture)) wear += 0.2;
  else if (HARSH.has(culture)) wear += 0.08;
  else if (TIDY.has(culture)) wear -= 0.1;
  if (ROUGH_ROLE.test(role)) wear += 0.06;
  // What the town keeps up stands one degree better than the houses round it. A master's house is old and kept: somebody pays for it.
  // One house in a street was just built or done up.
  if (kept && choice === 'auto') wear = Math.max(0.12, wear - DEGREE);
  else if (means > 0.78) wear = 0.27 + 0.3 * (wear - 0.27);
  else if ((draw >>> 20) % 17 === 0 && means > 0.35) wear = 0.05 + 0.1 * Math.abs(spread);
  if (choice !== 'auto') wear = MIDDLE[choice] + 0.35 * (wear - (SALVAGE.has(culture) ? 0.6 : 0.4)) * (choice === 'new' || choice === 'derelict' ? 0.5 : 1) - (kept && !ownWear && choice !== 'new' ? DEGREE : 0);
  else wear += strain * (kept ? 0.1 : 0.2);
  const condition = building.historicalCondition ?? programme?.state;
  if (condition === 'underoccupied' || condition === 'declining') wear = Math.max(wear + 0.12, 0.5);
  else if (condition === 'vacant' || condition === 'abandoned') wear = Math.max(wear, 0.8 + 0.1 * Math.abs(spread));
  return Math.max(0, Math.min(1, wear));
}

/** What shows where the render of a wall has fallen, or the metal of a roof that rusts. The shader draws them in this order. */
export const UNDER = ['brick', 'rubble', 'lath', 'earth', 'concrete'] as const;
const BRICK = new Set(
  'italian-comune venetian-lagoon hanseatic flemish-cloth-town rynek-town roman-core byzantine-greek persian mesopotamian haussmannian belle-epoque industrial-victorian garden-city art-deco-metropolis latin-american-hillside informal-urban-expansion south-asian-metropolis newar chinese-megacity post-socialist-european north-african-contemporary middle-eastern-contemporary sub-saharan-african-metropolis european-contemporary bagan indus-planned'.split(
    ' ',
  ),
);
const LATH = new Set('european-organic bastide halfling gnomish wizard-city japanese-jokamachi chinese korean vietnamese-citadel elven stilt-town barbarian-celtic celtic-oppidum barbarian-norse norse-ringfort'.split(' '));
const EARTH = new Set('sahel hausa-kano ksar-oasis native-pueblo nubian-fortified egyptian-planned latin-american-grid aztec medina hadhrami-tower sogdian ethiopian-highland tibetan-monastery himalayan-terraces great-zimbabwe mississippian'.split(' '));
export function underRender(culture: string): number {
  const under = BRICK.has(culture) ? 'brick' : LATH.has(culture) ? 'lath' : EARTH.has(culture) ? 'earth' : electricTown(culture) ? 'concrete' : 'rubble';
  return UNDER.indexOf(under);
}

/** In the place of what lies under the render: the house shows the mean tone of its age alone, without marks (Low). */
export const PLAIN_WEAR = UNDER.length;

/** Steps of the value in the colour table: 0 is a building without an age. */
export const WEAR_STEPS = 31;
/** What one building adds to the fourth channel of its colours (slotLooks), over the snow, the face code and the edges. */
export const WEAR_CODE = 32768;
export const wearCode = (wear: number, under: number): number => WEAR_CODE * (1 + Math.round(wear * (WEAR_STEPS - 1)) + (WEAR_STEPS + 1) * under);
