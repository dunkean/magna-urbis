import type { NameParts, NamePresentation, NameDisplayLanguage } from './types';
import { FANTASY_WORDS } from './urbanWordsFantasy';
import { frenchDe, portugueseDe, spanishDe } from './syntax';
import { conceptText, descriptiveText, nounText, numberedText, roleText } from './meanings';
import { latinReading } from './writing';
import { communityText, isCommunityLocale } from '../../locales';

type FeatureKind = Exclude<NameParts['kind'], 'town' | 'village' | 'building'>;
type WorshipKind = Exclude<NonNullable<NameParts['generic']>, 'tower'>;
type AuthoredLanguage = Exclude<NameDisplayLanguage, 'de' | 'it' | 'pl' | 'ko'>;
const TERMS: Record<AuthoredLanguage, Record<FeatureKind, string>> = {
  fr: {
    quarter: 'Quartier',
    street: 'Rue',
    road: 'Route',
    square: 'Place',
    church: 'Sanctuaire',
    castle: 'Château',
    gate: 'Porte',
    river: 'Fleuve',
    lake: 'Lac',
    sea: 'Mer',
    forest: 'Forêt',
    hill: 'Mont',
    farm: 'Ferme',
    bridge: 'Pont',
    region: 'Région',
    peak: 'Pic',
    island: 'Île',
    cove: 'Anse',
    field: 'Champ',
  },
  en: {
    quarter: 'Quarter',
    street: 'Street',
    road: 'Road',
    square: 'Square',
    church: 'Sanctuary',
    castle: 'Castle',
    gate: 'Gate',
    river: 'River',
    lake: 'Lake',
    sea: 'Sea',
    forest: 'Forest',
    hill: 'Hill',
    farm: 'Farm',
    bridge: 'Bridge',
    region: 'Region',
    peak: 'Peak',
    island: 'Island',
    cove: 'Cove',
    field: 'Field',
  },
  ja: { quarter: '地区', street: '通り', road: '街道', square: '広場', church: '聖所', castle: '城', gate: '門', river: '川', lake: '湖', sea: '海', forest: '森', hill: '山', farm: '農場', bridge: '橋', region: '地方', peak: '峰', island: '島', cove: '入江', field: '畑' },
  ar: {
    quarter: 'حي',
    street: 'شارع',
    road: 'طريق',
    square: 'ساحة',
    church: 'مزار',
    castle: 'قلعة',
    gate: 'بوابة',
    river: 'نهر',
    lake: 'بحيرة',
    sea: 'بحر',
    forest: 'غابة',
    hill: 'جبل',
    farm: 'مزرعة',
    bridge: 'جسر',
    region: 'منطقة',
    peak: 'قمة',
    island: 'جزيرة',
    cove: 'خليج',
    field: 'حقل',
  },
  es: {
    quarter: 'Barrio',
    street: 'Calle',
    road: 'Camino',
    square: 'Plaza',
    church: 'Santuario',
    castle: 'Castillo',
    gate: 'Puerta',
    river: 'Río',
    lake: 'Lago',
    sea: 'Mar',
    forest: 'Bosque',
    hill: 'Monte',
    farm: 'Granja',
    bridge: 'Puente',
    region: 'Región',
    peak: 'Pico',
    island: 'Isla',
    cove: 'Cala',
    field: 'Campo',
  },
  pt: {
    quarter: 'Bairro',
    street: 'Rua',
    road: 'Estrada',
    square: 'Praça',
    church: 'Santuário',
    castle: 'Castelo',
    gate: 'Porta',
    river: 'Rio',
    lake: 'Lago',
    sea: 'Mar',
    forest: 'Floresta',
    hill: 'Monte',
    farm: 'Fazenda',
    bridge: 'Ponte',
    region: 'Região',
    peak: 'Pico',
    island: 'Ilha',
    cove: 'Enseada',
    field: 'Campo',
  },
  zh: { quarter: '区', street: '街', road: '路', square: '广场', church: '圣所', castle: '城堡', gate: '门', river: '河', lake: '湖', sea: '海', forest: '森林', hill: '山', farm: '农场', bridge: '桥', region: '地区', peak: '峰', island: '岛', cove: '湾', field: '田' },
  ru: {
    quarter: 'Квартал',
    street: 'Улица',
    road: 'Дорога',
    square: 'Площадь',
    church: 'Святилище',
    castle: 'Замок',
    gate: 'Ворота',
    river: 'Река',
    lake: 'Озеро',
    sea: 'Море',
    forest: 'Лес',
    hill: 'Холм',
    farm: 'Ферма',
    bridge: 'Мост',
    region: 'Область',
    peak: 'Пик',
    island: 'Остров',
    cove: 'Бухта',
    field: 'Поле',
  },
};

const WORSHIP: Record<AuthoredLanguage, Record<WorshipKind, string>> = {
  fr: { mosque: 'Mosquée', temple: 'Temple', church: 'Église', cathedral: 'Cathédrale', monastery: 'Monastère', shrine: 'Sanctuaire' },
  en: { mosque: 'Mosque', temple: 'Temple', church: 'Church', cathedral: 'Cathedral', monastery: 'Monastery', shrine: 'Shrine' },
  ja: { mosque: 'モスク', temple: '寺院', church: '教会', cathedral: '大聖堂', monastery: '修道院', shrine: '聖所' },
  ar: { mosque: 'مسجد', temple: 'معبد', church: 'كنيسة', cathedral: 'كاتدرائية', monastery: 'دير', shrine: 'مزار' },
  es: { mosque: 'Mezquita', temple: 'Templo', church: 'Iglesia', cathedral: 'Catedral', monastery: 'Monasterio', shrine: 'Santuario' },
  pt: { mosque: 'Mesquita', temple: 'Templo', church: 'Igreja', cathedral: 'Catedral', monastery: 'Mosteiro', shrine: 'Santuário' },
  zh: { mosque: '清真寺', temple: '寺庙', church: '教堂', cathedral: '大教堂', monastery: '修道院', shrine: '圣所' },
  ru: { mosque: 'Мечеть', temple: 'Храм', church: 'Церковь', cathedral: 'Собор', monastery: 'Монастырь', shrine: 'Святилище' },
};

const TOWER: Record<AuthoredLanguage, string> = { en: 'Tower', fr: 'Tour', es: 'Torre', pt: 'Torre', zh: '塔', ar: 'برج', ru: 'Башня', ja: '塔' };

const terrainLanguages: Partial<Record<string, AuthoredLanguage>> = { english: 'en', french: 'fr', japanese: 'ja', chinese: 'zh', arabic: 'ar', russian: 'ru' };

/** Reuse the feature noun when the profile has a corresponding authored display vocabulary. */
export function culturalTerrainName(parts: NameParts): string {
  const language = terrainLanguages[parts.profile ?? ''];
  return language ? presentName({ ...parts, opaque: false }, { language, mode: 'localized' }) : parts.proper;
}

/** Generic noun for a feature: authored tables, or the community locale JSON (English fallback). */
function genericTerm(parts: NameParts, language: NameDisplayLanguage): string {
  if (isCommunityLocale(language)) {
    const [table, key] = parts.generic === 'tower' ? ['tower', 'tower'] : parts.generic ? ['worship', parts.generic] : parts.kind === 'building' ? ['roleRows', 'building'] : ['terms', parts.kind as string];
    return communityText(language, 'names', table, key) ?? genericTerm(parts, 'en');
  }
  return parts.generic === 'tower' ? TOWER[language] : parts.generic ? WORSHIP[language][parts.generic] : parts.kind === 'building' ? roleText('building', language)! : TERMS[language][parts.kind as FeatureKind];
}

/** Translate only a typed generic; the proper name and its canonical cultural form are retained. */
/** Profiles whose labels are already English: "Barley Hill" is not flattened into "Granary Steps". */
const ENGLISH_WORDED = new Set(['english', 'american', 'pueblo', 'australian', ...Object.keys(FANTASY_WORDS)]);
export function presentName(parts: NameParts, presentation: NamePresentation = {}): string {
  // Some geographic hydronyms contain an explicit French generic. Keep the
  // complete corpus spelling in cultural mode, but localize this reviewed
  // standalone prefix in display mode (including retained name-bank entries).
  if (presentation.mode === 'localized' && presentation.language !== 'fr' && parts.kind === 'river' && parts.opaque && parts.sourceMode === 'country') {
    const match = /^(Ruisseau|Rivière|Fleuve)\s+(?:de\s+|d['’])(.+)$/iu.exec(parts.cultural);
    if (match) return presentName({ ...parts, opaque: false, proper: match[2], role: parts.role ?? (match[1].toLowerCase() === 'ruisseau' ? 'water.stream' : 'water.river') }, presentation);
  }
  if (presentation.mode !== 'localized' || parts.opaque || parts.kind === 'town' || parts.kind === 'village') return presentation.script === 'latin' ? (latinReading(parts.cultural) ?? parts.cultural) : parts.cultural;
  const language = presentation.language ?? 'en';
  if (language === 'en' && parts.meaning?.concept !== 'destination' && ENGLISH_WORDED.has(parts.profile ?? '') && ['street', 'quarter', 'square', 'gate', 'church'].includes(parts.kind)) return parts.cultural;
  const description = descriptiveText(parts.meaning, language);
  if (description) return description;
  if (parts.meaning?.viaGate) {
    if (language === 'fr') return `Rue de la Porte ${frenchDe(parts.proper)}`;
    if (language === 'en') return `${parts.proper} Gate Street`;
    const gate = presentName({ ...parts, kind: 'gate', meaning: undefined }, presentation);
    return presentName({ ...parts, proper: gate, kind: 'street', meaning: undefined }, presentation);
  }
  const term = (parts.role ? roleText(parts.role, language) : undefined) ?? (parts.noun ? nounText(parts.noun, language) : undefined) ?? genericTerm(parts, language);
  if (parts.meaning && ['number', 'serial'].includes(parts.meaning.concept)) return numberedText(term, parts.meaning, language);
  const proper = parts.meaning && ['craft', 'direction', 'motif'].includes(parts.meaning.concept) ? conceptText(parts.meaning.qualifier!, language) : presentation.script === 'latin' ? (parts.latin ?? latinReading(parts.proper) ?? parts.proper) : parts.proper;
  if (!proper) return term;
  // Korean place names also attach the generic directly (한강, 광화문광장).
  if (language === 'ja' || language === 'zh' || language === 'ko') return proper + term;
  if (language === 'ar') return `${term} \u2068${proper}\u2069`;
  if (language === 'en') return `${proper} ${term}`;
  // Keep the proper name unchanged: inflecting arbitrary cultural names would be unreliable.
  if (language === 'ru') return `${term} «${proper}»`;
  // German compounds a proper name with a hyphen (Aubeville-Straße); other generics precede the name (Burg Aubeville).
  if (language === 'de') return ['street', 'road', 'square', 'quarter', 'gate', 'bridge', 'farm'].includes(parts.kind) && !parts.generic ? `${proper}-${term}` : `${term} ${proper}`;
  if (language === 'it' && (parts.generic === 'tower' || ['castle', 'forest', 'farm', 'bridge', 'region'].includes(parts.kind))) return `${term} di ${proper}`;
  if ((language === 'es' || language === 'pt') && (parts.generic === 'tower' || ['road', 'street', 'castle', 'gate', 'forest', 'farm', 'bridge', 'square', 'quarter', 'church', 'region'].includes(parts.kind)))
    return `${term} ${language === 'es' ? spanishDe(proper) : portugueseDe(proper)}`;
  if (language === 'fr' && (parts.generic === 'tower' || ['road', 'street', 'castle', 'gate', 'forest', 'farm', 'bridge', 'peak', 'island', 'cove', 'field'].includes(parts.kind) || parts.meaning)) return `${term} ${frenchDe(proper)}`;
  return `${term} ${proper}`;
}
