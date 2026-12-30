import modern from '../../../../rust/crates/core/src/urban/forms/styles_modern.json';
import type { PlanStorey } from './types';

export const indoorSanitation = (culture:string) => Object.hasOwn(modern.cultures,culture);

// In a living tree the street entrance may be only a staircase through
// the trunk. Shared latrines can serve the inhabited crown directly,
// without turning them into modern WCs or ruling out a yard privy.
export const upperSanitation = (culture: string) => indoorSanitation(culture) || culture === 'elven';

// Native templates (notably the caravanserai) may include sanitary bays
// upstairs. Keep every partition and doorway, reusing only newly drawn
// bays as cupboards before assigning uses and fitting the rooms.
export function reuseUpperServices(s: PlanStorey, keep = 0) {
  const changed: number[] = [];
  for (let j = keep; j < s.rooms.length; j++) {
    const r = s.rooms[j];
    if (r.kind !== 'privy') continue;
    r.kind = 'closet';
    delete r.purpose;
    changed.push(j);
  }
  return changed;
}

/** Atelier design preferences. They weight related typologies, never exclude
 * a use selected by the author. All dimensions remain in plot metres. */
export function habitat(culture: string, wealth: number) {
  const court = /^(medina|persian|ottoman|oasis-caravan|ksar-oasis|sahel|roman-core|chinese|korean|indian-temple|native-pueblo|mesopotamian|egyptian-planned|swahili-stone-town|levantine-tell|yoruba)$/.test(culture);
  const row = /^(bastide|hanseatic|venetian-lagoon|japanese-jokamachi|dwarven|duergar-hold|gnomish)$/.test(culture);
  const communal = /^(barbarian(-.*)?|norse-ringfort|native-iroquoian|kraal|orcish|celtic-oppidum)$/.test(culture);
  const dry = /^(medina|persian|oasis-caravan|ksar-oasis|sahel|native-pueblo|mesopotamian|egyptian-planned|levantine-tell|nubian-fortified)$/.test(culture);
  return { indoorSanitation: indoorSanitation(culture), upperSanitation: upperSanitation(culture),
    court, row, communal, dry, wealth: Math.max(0, Math.min(1, wealth)) };
}
export type Habitat = ReturnType<typeof habitat>;
