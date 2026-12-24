/** Reads the length written beside an old scale bar: "20 miles", "1,5 km", "3 lieues", "500 toises". */
const UNITS: readonly (readonly [metres: number, names: string])[] = [
  [1000, 'km kms kilometre kilometres kilometer kilometers kilometro kilometros quilometro quilometros chilometro chilometri kilometr kilometry kilometrow км километр километра километров キロ キロメートル 公里 千米 킬로미터 كم كيلومتر'],
  [1, 'm metre metres meter meters metro metros metri metr metry metrow м метр метра метров メートル 米 미터 متر م'],
  [1609.344, 'mi mile miles mille milles milla millas milha milhas meile meilen miglio miglia mila mile mil миля мили миль マイル 英里 마일 ميل اميال'],
  [1852, 'nmi nautical'],
  [4828.032, 'league leagues legua leguas lega leghe liga ligas'],
  // The common league of the French maps, 25 to a degree.
  [4445, 'lieue lieues'],
  [0.3048, 'ft foot feet pied pieds pie pies pe pes fuss piede piedi stopa stopy stop фут фута футов フィート 英尺 피트 قدم'],
  [0.9144, 'yd yard yards verge verges yarda yardas jarda jardas'],
  [1.949036, 'toise toises toesa toesas tesa tese'],
  [1066.8, 'verst versts verste verstes wiorsta wiorsty wiorst верста версты верст'],
  [201.168, 'furlong furlongs'],
  [20.1168, 'chain chains'],
  [5.0292, 'rod rods perch perches pole poles'],
];
const METRES = new Map(UNITS.flatMap(([metres, names]) => names.split(' ').map(name => [name, metres] as const)));

function number(text: string): number {
  let digits = text.replace(/\s/g, '');
  const comma = digits.lastIndexOf(','),
    dot = digits.lastIndexOf('.');
  // The last of the two signs is the decimal one; a lone comma before three digits separates thousands.
  if (comma > dot && !(dot < 0 && /^\d{1,3}(?:,\d{3})+$/.test(digits))) digits = digits.replace(/\./g, '').replace(',', '.');
  else digits = digits.replace(/,/g, '');
  return Number(digits);
}
/** Metres, or nothing when the text is not a length with its unit. */
export function parseDistance(text: string): number | undefined {
  const plain = text
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .normalize('NFC')
      .toLowerCase()
      .replace(/ß/g, 'ss')
      .replace(/[٠-٩]/g, digit => String(digit.charCodeAt(0) - 0x660))
      .replace(/[０-９]/g, digit => String(digit.charCodeAt(0) - 0xff10))
      .trim(),
    match = /^(\d[\d\s.,]*?)(?:\s*(\d)\s*\/\s*(\d+))?\s*([^\d\s.,/]+)/.exec(plain);
  if (!match) return undefined;
  const [, whole, over, under, unit] = match,
    metres = METRES.get(unit);
  if (!metres) return undefined;
  const value = number(whole) + (over ? Number(over) / Number(under) : 0);
  return Number.isFinite(value) && value > 0 ? value * metres : undefined;
}
