/**
 * Buildings by what they are for (functions.json, the engine's own registry): each role belongs to one function. `shared`: every
 * culture has its own (a town hall, a yamen, a kallanka). `trade`: the same building everywhere, in the manner of the people.
 * `special`: some cultures have it, the others use the nearest thing. The building gallery and the choices of a building type of the map
 * list the functions; the names of the buildings themselves stay those of urbanRoleNames.ts and cityRoles.ts.
 */
import functionsJson from '../../../rust/crates/core/src/urban/functions.json';
import { roleLabel } from '../render/cityRoles';
import type { Language } from './languages';
import { buildingTypeOf, cultureRoles } from './urbanEditOptions';

export type FunctionKind = 'shared' | 'trade' | 'special';
interface BuildingFunction {
  kind: FunctionKind;
  own: readonly string[];
  near: readonly string[];
}
const FUNCTIONS = functionsJson.functions as unknown as Record<string, BuildingFunction>;
/** In the order of the lists of types. */
export const FUNCTION_KINDS: readonly FunctionKind[] = ['shared', 'trade', 'special'];
/** The names here are in the order of LANGUAGE_ORDER. */
const KIND_NAMES: Record<FunctionKind | 'other', readonly string[]> = {
  shared: [
    'Shared by every culture',
    'Communs à toutes les cultures',
    'Comunes a todas las culturas',
    'Comuns a todas as culturas',
    '各文化共有',
    'مشتركة بين كل الثقافات',
    'Общие для всех культур',
    'すべての文化に共通',
    'Allen Kulturen gemeinsam',
    'Comuni a tutte le culture',
    'Wspólne dla wszystkich kultur',
    '모든 문화에 공통',
  ],
  trade: ['Trades', 'Métiers', 'Oficios', 'Ofícios', '行业', 'الحِرف', 'Ремёсла', '職業', 'Gewerbe', 'Mestieri', 'Rzemiosła', '생업'],
  special: ['Specialities', 'Spécialités', 'Especialidades', 'Especialidades', '特色建筑', 'مبانٍ خاصة', 'Особые постройки', '特色ある建物', 'Besonderheiten', 'Specialità', 'Osobliwości', '특별한 건물'],
  // Squares, gardens and legendary places: no function of the registry.
  other: ['Other places', 'Autres lieux', 'Otros lugares', 'Outros lugares', '其他场所', 'أماكن أخرى', 'Другие места', 'その他の場所', 'Andere Orte', 'Altri luoghi', 'Inne miejsca', '기타 장소'],
};
/** A function with one building of its own has the name of that building. */
const NAMES: Record<string, readonly string[]> = {
  govern: ['Seat of government', 'Siège du pouvoir', 'Sede de gobierno', 'Sede de governo', '官署', 'مقر الحكم', 'Место управления', '政庁', 'Regierungssitz', 'Sede del governo', 'Siedziba władz', '관청'],
  reign: ['Residence of the ruler', 'Résidence du souverain', 'Residencia del soberano', 'Residência do soberano', '君主居所', 'مقر إقامة الحاكم', 'Резиденция правителя', '君主の居館', 'Residenz des Herrschers', 'Residenza del sovrano', 'Rezydencja władcy', '군주의 거처'],
  judge: ['Court of justice', 'Lieu de justice', 'Tribunal de justicia', 'Casa da justiça', '审判之所', 'دار القضاء', 'Дом правосудия', '裁きの場', 'Gerichtsstätte', 'Luogo di giustizia', 'Miejsce sądu', '재판소'],
  confine: ['Place of confinement', 'Lieu de détention', 'Lugar de reclusión', 'Lugar de detenção', '囚禁之所', 'مكان الاحتجاز', 'Место заключения', '牢獄', 'Ort der Haft', 'Luogo di detenzione', 'Miejsce uwięzienia', '감옥'],
  'great-worship': ['Great place of worship', 'Grand lieu de culte', 'Gran lugar de culto', 'Grande lugar de culto', '大型礼拜场所', 'دار العبادة الكبرى', 'Главный храм', '大きな礼拝所', 'Großes Gotteshaus', 'Grande luogo di culto', 'Główna świątynia', '큰 예배당'],
  worship: [
    'Neighbourhood place of worship',
    'Lieu de culte de quartier',
    'Lugar de culto del barrio',
    'Lugar de culto do bairro',
    '街区礼拜场所',
    'دار عبادة الحي',
    'Квартальный храм',
    '町の礼拝所',
    'Gotteshaus des Viertels',
    'Luogo di culto del quartiere',
    'Świątynia dzielnicowa',
    '동네 예배당',
  ],
  retreat: ['Religious community', 'Communauté religieuse', 'Comunidad religiosa', 'Comunidade religiosa', '修行之所', 'دار الزهد', 'Обитель', '修行の場', 'Geistliche Gemeinschaft', 'Comunità religiosa', 'Wspólnota zakonna', '수도처'],
  learn: ['Place of learning', 'Lieu d’étude', 'Lugar de estudio', 'Lugar de estudo', '学习之所', 'دار العلم', 'Место учёбы', '学び舎', 'Ort des Lernens', 'Luogo di studio', 'Miejsce nauki', '배움터'],
  'keep-books': ['House of books', 'Maison des livres', 'Casa de los libros', 'Casa dos livros', '藏书之所', 'دار الكتب', 'Книгохранилище', '書物の館', 'Haus der Bücher', 'Casa dei libri', 'Dom ksiąg', '책의 집'],
  'watch-stars': ['Watching the stars', 'Observation du ciel', 'Observación del cielo', 'Observação do céu', '观星之所', 'رصد النجوم', 'Наблюдение за звёздами', '天体観測', 'Sternenbeobachtung', 'Osservazione del cielo', 'Obserwacja gwiazd', '별 관측'],
  'tell-time': ['Telling the time', 'Mesure du temps', 'Medida del tiempo', 'Medição do tempo', '报时之所', 'إعلان الوقت', 'Отсчёт времени', '時を告げる建物', 'Zeitangabe', 'Misura del tempo', 'Odmierzanie czasu', '시간을 알리는 곳'],
  heal: ['Place of healing', 'Lieu de soins', 'Lugar de curación', 'Lugar de cura', '医疗之所', 'دار الشفاء', 'Место исцеления', '癒やしの場', 'Ort der Heilung', 'Luogo di cura', 'Miejsce leczenia', '치유의 집'],
  bathe: ['Public baths', 'Bains', 'Baños', 'Banhos', '公共浴场', 'الحمامات العامة', 'Бани', '浴場', 'Öffentliche Bäder', 'Bagni', 'Łaźnie', '공중목욕탕'],
  play: ['Games and shows', 'Jeux et spectacles', 'Juegos y espectáculos', 'Jogos e espetáculos', '游艺与演出', 'الألعاب والعروض', 'Игры и зрелища', '競技と見世物', 'Spiele und Schauspiele', 'Giochi e spettacoli', 'Gry i widowiska', '놀이와 공연'],
  trade: ['Covered market', 'Marché couvert', 'Mercado cubierto', 'Mercado coberto', '室内市场', 'السوق المسقوفة', 'Крытый рынок', '屋内市場', 'Markthalle', 'Mercato coperto', 'Hala targowa', '실내 시장'],
  bank: ['Money and exchange', 'Banque et change', 'Banca y cambio', 'Banco e câmbio', '钱庄与交易', 'الصيرفة والتبادل', 'Деньги и обмен', '両替と取引', 'Geld und Wechsel', 'Banca e cambio', 'Pieniądze i wymiana', '금융과 환전'],
  guild: ['House of the guilds', 'Maison des métiers', 'Casa de los gremios', 'Casa dos ofícios', '行会会所', 'دار الطوائف الحرفية', 'Дом гильдий', '組合の館', 'Haus der Zünfte', 'Casa delle arti', 'Dom cechów', '길드 회관'],
  lodge: ['Lodging for travellers', 'Gîte des voyageurs', 'Alojamiento de viajeros', 'Pousada de viajantes', '旅人住宿', 'نُزل المسافرين', 'Приют путников', '旅人の宿', 'Herberge für Reisende', 'Alloggio dei viaggiatori', 'Nocleg dla podróżnych', '나그네 숙소'],
  drink: ['Drinking house', 'Débit de boissons', 'Casa de bebidas', 'Casa de bebidas', '酒肆茶馆', 'دار الشراب', 'Питейный дом', '酒場と茶屋', 'Schankhaus', 'Mescita', 'Dom napitków', '술집과 찻집'],
  store: ['Grain store', 'Réserve de grain', 'Depósito de grano', 'Reserva de grãos', '粮仓', 'مخزن الحبوب', 'Зернохранилище', '穀物倉', 'Getreidespeicher', 'Deposito del grano', 'Skład zboża', '곡물 창고'],
  stock: ['Goods store', 'Entrepôt de marchandises', 'Almacén de mercancías', 'Armazém de mercadorias', '货栈', 'مخزن البضائع', 'Товарный склад', '荷蔵', 'Warenlager', 'Deposito delle merci', 'Skład towarów', '상품 창고'],
  hold: ['Stronghold', 'Place forte', 'Plaza fuerte', 'Praça-forte', '要塞', 'الحصن', 'Твердыня', '砦', 'Feste', 'Roccaforte', 'Twierdza', '요새'],
  garrison: ['Quarters of the soldiers', 'Logis des soldats', 'Cuartel de los soldados', 'Alojamento dos soldados', '驻军之所', 'مقر الجند', 'Расположение солдат', '兵の詰所', 'Soldatenunterkunft', 'Alloggio dei soldati', 'Kwatery żołnierzy', '병사 숙소'],
  honour: ['Monument of honour', 'Monument d’honneur', 'Monumento de honor', 'Monumento de honra', '纪念建筑', 'نصب تذكاري', 'Памятное сооружение', '顕彰の建造物', 'Ehrenmal', 'Monumento d’onore', 'Pomnik chwały', '기념 건축물'],
  toll: ['Customs and tolls', 'Douane et péages', 'Aduana y peajes', 'Alfândega e pedágios', '税关', 'الجمارك والمكوس', 'Таможня и пошлины', '関所', 'Zoll und Maut', 'Dogana e pedaggi', 'Cło i myto', '세관'],
  'noble-house': ['Noble residence', 'Demeure noble', 'Residencia noble', 'Residência nobre', '贵族宅邸', 'دار الأعيان', 'Дом знати', '貴人の屋敷', 'Adelssitz', 'Dimora nobiliare', 'Siedziba szlachecka', '귀족 저택'],
  bury: ['Tomb', 'Tombeau', 'Tumba', 'Túmulo', '陵墓', 'ضريح', 'Усыпальница', '墓所', 'Grabbau', 'Tomba', 'Grobowiec', '무덤'],
  'live-high': ['Collective housing', 'Habitat collectif', 'Vivienda colectiva', 'Habitação coletiva', '集合住宅', 'مساكن جماعية', 'Многоквартирное жильё', '集合住宅', 'Geschosswohnbau', 'Edilizia collettiva', 'Budynek wielorodzinny', '공동 주택'],
  'live-together': [
    'A whole town under one roof',
    'Une ville sous un seul toit',
    'Una ciudad bajo un solo techo',
    'Uma cidade sob um só teto',
    '同一屋檐下的城市',
    'مدينة تحت سقف واحد',
    'Город под одной крышей',
    '一つ屋根の下の町',
    'Eine Stadt unter einem Dach',
    'Una città sotto un solo tetto',
    'Miasto pod jednym dachem',
    '한 지붕 아래의 도시',
  ],
  'write-accounts': ['Offices', 'Bureaux', 'Oficinas', 'Escritórios', '办公楼', 'مكاتب', 'Конторы', '事務所', 'Büros', 'Uffici', 'Biura', '사무소'],
  'give-power': ['Power for the town', 'Énergie de la ville', 'Energía de la ciudad', 'Energia da cidade', '城市动力', 'طاقة المدينة', 'Энергия для города', '町の動力', 'Energie der Stadt', 'Energia della città', 'Energia dla miasta', '도시의 동력'],
  'build-ships': ['Building ships', 'Construction navale', 'Construcción naval', 'Construção naval', '造船', 'بناء السفن', 'Кораблестроение', '造船', 'Schiffbau', 'Costruzione navale', 'Budowa statków', '조선'],
  'fire-pots': ['Pottery', 'Poterie', 'Alfarería', 'Olaria', '陶坊', 'الفخارة', 'Гончарня', '焼き物屋', 'Töpferei', 'Bottega del vasaio', 'Garncarnia', '도기 공방'],
};
const LANGUAGE_ORDER: readonly Language[] = ['en', 'fr', 'es', 'pt', 'zh', 'ar', 'ru', 'ja', 'de', 'it', 'pl', 'ko'];

/** The functions of a kind, in the order of the registry. */
export const functionsOf = (kind: FunctionKind): string[] => Object.keys(FUNCTIONS).filter(name => FUNCTIONS[name].kind === kind);
export const functionKindName = (kind: FunctionKind | 'other', language: Language): string => KIND_NAMES[kind][LANGUAGE_ORDER.indexOf(language)];
export const functionName = (name: string, language: Language): string => NAMES[name]?.[LANGUAGE_ORDER.indexOf(language)] ?? roleLabel(FUNCTIONS[name]?.own[0], language);
/** Its name is that of its only building, or is given in every language (checked by the tests). */
export const functionNamed = (name: string): boolean => (NAMES[name] ? NAMES[name].length === LANGUAGE_ORDER.length : FUNCTIONS[name].own.length === 1);
/** Every building of a function, whoever raises it. */
export const functionRoles = (name: string): readonly string[] => FUNCTIONS[name]?.own ?? [];

const ofRole = new Map(Object.entries(FUNCTIONS).flatMap(([name, { own }]) => own.map(role => [role, name] as const)));
/** What a building is for; undefined for a home or an open place. */
export const functionOf = (role: string): string | undefined => ofRole.get(role);
const isTrade = (role: string): boolean => FUNCTIONS[functionOf(role) ?? '']?.kind === 'trade';

const declared = new Map<string, ReadonlySet<string>>();
const rolesOf = (culture: string): ReadonlySet<string> => {
  let roles = declared.get(culture);
  if (!roles) declared.set(culture, (roles = new Set(cultureRoles(culture))));
  return roles;
};
/** A place, not a building: a souk, a tank. */
export const isPlace = (role: string): boolean => ['market', 'common', 'open_space'].includes(buildingTypeOf('', role).function);
/** The building that serves in `culture` where another people would raise `role`, as the engine answers (functions.rs `equivalent`): `role` itself
 * when it is the culture's own or a trade, else the first building of the same use that it has. Without one, `role` in the manner of its people. */
export function equivalent(role: string, culture: string): string {
  const name = functionOf(role),
    roles = rolesOf(culture);
  if (!name || isTrade(role) || roles.has(role)) return role;
  const { own, near } = FUNCTIONS[name];
  return [...own, ...near].find(other => !isPlace(other) && (roles.has(other) || isTrade(other) || other.startsWith('dwelling.'))) ?? role;
}
/** What a culture has of its own for a function, the usual one first; a trade is everybody's. */
export function ownRoles(culture: string, name: string): string[] {
  const roles = rolesOf(culture),
    { kind, own } = FUNCTIONS[name],
    raised = own.filter(role => roles.has(role));
  return raised.length || kind !== 'trade' ? raised : [own[0]];
}
/** The building a culture answers a function with when it has none of its own: the nearest thing, or the usual building in its manner (`foreign`). */
export function answerTo(culture: string, name: string): { role: string; foreign: boolean } {
  const usual = FUNCTIONS[name].own.find(role => !isPlace(role))!,
    role = equivalent(usual, culture);
  return { role, foreign: role === usual && !isTrade(usual) && !rolesOf(culture).has(usual) };
}
