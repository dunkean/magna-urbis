import modern from '../../../../rust/crates/core/src/urban/forms/styles_modern.json';

export const indoorSanitation = (culture:string) => Object.hasOwn(modern.cultures,culture);

/** Atelier design preferences. They weight related typologies, never exclude
 * a use selected by the author. All dimensions remain in plot metres. */
export function habitat(culture: string, wealth: number) {
  const court = /^(medina|persian|ottoman|oasis-caravan|ksar-oasis|sahel|roman-core|chinese|korean|indian-temple|native-pueblo|mesopotamian|egyptian-planned|swahili-stone-town|levantine-tell|yoruba)$/.test(culture);
  const row = /^(bastide|hanseatic|venetian-lagoon|japanese-jokamachi|dwarven|duergar-hold|gnomish)$/.test(culture);
  const communal = /^(barbarian(-.*)?|norse-ringfort|native-iroquoian|kraal|orcish|celtic-oppidum)$/.test(culture);
  const dry = /^(medina|persian|oasis-caravan|ksar-oasis|sahel|native-pueblo|mesopotamian|egyptian-planned|levantine-tell|nubian-fortified)$/.test(culture);
  return { indoorSanitation:indoorSanitation(culture), court, row, communal, dry, wealth: Math.max(0, Math.min(1, wealth)) };
}
export type Habitat = ReturnType<typeof habitat>;
