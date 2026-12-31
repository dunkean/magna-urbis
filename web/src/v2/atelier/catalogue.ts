import { WALLS, COVERS } from '../../render/city3d/materials';
import { FLOOR_LOOKS } from '../interiors/floors';
import groups from '../../../../rust/crates/interiors/src/families.json';
import services from '../../../../rust/crates/core/src/urban/services.json';
import { urbanRoleChoices } from '../urbanRoleNames';
import { urbanCultureNames } from '../urbanLabelNames';
import { getLanguage, translate } from '../i18n';
import { ROOM_LOOK, roomName } from '../interiors/rooms';
import type { InteriorPlan } from './types';
import type { RoomUse } from '../interiors/contract';

export const fr = getLanguage() === 'fr';
export const t = (french: string, english: string) => (fr ? french : english);
export type Choices = Record<string, string>;
const human = (id: string) => id.replace(/[._-]/g, ' ').replace(/^./, c => c.toUpperCase());
const sort = (pairs: [string, string][]) => Object.fromEntries(pairs.sort((a, b) => a[1].localeCompare(b[1], getLanguage()))) as Choices;
const names = new Map(urbanRoleChoices().map(c => [c.value, translate(c.label)]));
const roles = new Set([
  ...names.keys(),
  ...Object.values(groups.buildings).flat(),
  ...Object.values(groups.sites).flat(),
  ...[...Object.values(services.families).flat(), ...Object.values(services.cultureServices).flat(), ...services.harbour, ...services.rural, ...Object.values(services.isolated)].map(s => s.role),
]);
export const workshopLabels: Record<string, string> = { 'defence.castle.european': t('Château européen', 'European castle'), 'defence.fort': t('Fort', 'Fort'), 'worship.parish': t('Église paroissiale', 'Parish church'), 'worship.cathedral': t('Cathédrale', 'Cathedral') };
// Keep the raw identifiers for saves and MU imports. The sheet includes
// outdoor plots and installations alongside the inhabited buildings.
const siteLabels: Record<string, [string, string]> = {
  'open.cemetery': ['Cimetière communal', 'Community cemetery'],
  'funerary.mausoleum': ['Mausolée monumental', 'Monumental mausoleum'],
  'open.common': ['Pré communal', 'Village green'],
  common: ['Terrain communal', 'Common land'],
  open: ['Terrain libre', 'Open ground'],
  open_space: ['Espace public ouvert', 'Public open space'],
  'open.fallow': ['Terrain en friche', 'Fallow land'],
  'open.garden': ['Jardin public', 'Public garden'],
  garden: ['Jardin cultivé', 'Kitchen garden'],
  orchard: ['Verger', 'Orchard'],
  chinampa: ['Chinampa · cultures sur canaux', 'Chinampa · canal beds'],
  irrigated_terrace: ['Terrasses irriguées', 'Irrigated terraces'],
  cemetery: ['Cimetière', 'Cemetery'],
  'lore.necropolis': ['Nécropole ancienne', 'Ancient necropolis'],
  charcoal: ['Aire de charbonnage', 'Charcoal burning ground'],
  charcoal_clamp: ['Meule à charbon de bois', 'Charcoal clamp'],
  'rural.charcoal': ['Charbonnière forestière', 'Woodland charcoal burners'],
  boat_gristmill: ['Moulin-bateau', 'Floating grain mill'],
  water_gristmill: ['Moulin à eau', 'Watermill'],
  tidal_gristmill: ['Moulin à marée', 'Tide mill'],
  animal_gristmill: ['Moulin à manège', 'Animal mill'],
  wind_gristmill: ['Moulin à vent', 'Windmill'],
  hand_grinding_house: ['Meunerie manuelle', 'Hand grinding house'],
  'rural.watermill': ['Moulin à eau rural', 'Rural watermill'],
  'rural.watermill.fulling': ['Moulin à foulon', 'Fulling mill'],
  'rural.watermill.hammer': ['Martinet hydraulique', 'Water-powered hammer mill'],
  'rural.watermill.paper': ['Moulin à papier', 'Paper mill'],
  'rural.watermill.tide': ['Moulin marémoteur', 'Tide mill'],
  'rural.windmill': ['Moulin à vent rural', 'Rural windmill'],
  mill: ['Moulin', 'Mill'],
  'funerary.mausoleum.ruin': ['Ruines de mausolée', 'Ruined mausoleum'],
  mausoleum: ['Mausolée', 'Mausoleum'],
  'worship.mortuary-temple.ruin': ['Ruines de temple funéraire', 'Ruined mortuary temple'],
  furnish: ['Décor monumental', 'Monumental ornament'],
  abandoned: ['Site abandonné', 'Abandoned site'],
  public_latrine: ['Latrines publiques', 'Public toilets'],
  monastic_dormitory: ['Dortoir monastique', 'Monastic dormitory'],
};
export const uses = sort([...roles].map(id => [id, siteLabels[id]?.[fr ? 0 : 1] ?? names.get(id) ?? human(id)]));
export const cultures = sort([...new Set([...Object.keys(urbanCultureNames), ...Object.keys(services.cultures), ...Object.keys(services.cultureServices)])].map(id => [id, urbanCultureNames[id]?.[fr ? 1 : 0] ?? human(id)]));
export const rooms = (plan: InteriorPlan) => sort(Object.keys(ROOM_LOOK).map(id => [id, translate(roomName(plan, id as RoomUse))]));
export const roofs = {
  auto: t('Selon le style', 'From style'),
  gable: t('Deux pans', 'Gable'),
  hip: t('Croupe', 'Hip'),
  cone: t('Conique', 'Cone'),
  pyramid: t('Pavillon', 'Pyramid'),
  shed: t('Appentis', 'Shed'),
  dome: t('Dôme', 'Dome'),
  barrel: t('Berceau', 'Barrel'),
  ring: t('Annulaire', 'Ring'),
  tent: t('Tente', 'Tent'),
  flat: t('Terrasse', 'Flat'),
  none: t('Sans toiture', 'No roof'),
};
export const fittings = {
  table: 'Table',
  bed: t('Lit', 'Bed'),
  bench: t('Banc', 'Bench'),
  shelf: t('Étagère', 'Shelf'),
  chest: t('Coffre', 'Chest'),
  desk: t('Bureau', 'Desk'),
  stool: t('Tabouret', 'Stool'),
  counter: t('Comptoir', 'Counter'),
  barrel: t('Tonneau', 'Barrel'),
  rug: t('Tapis', 'Rug'),
  pillar: t('Pilier', 'Pillar'),
  altar: t('Autel', 'Altar'),
  crates: t('Caisses', 'Crates'),
  workbench: t('Établi', 'Workbench'),
  statue: 'Statue',
  throne: t('Trône', 'Throne'),
  fire: t('Foyer', 'Fire'),
  pulpit: t('Chaire', 'Pulpit'),
  font: t('Fonts baptismaux', 'Font'),
  bell: t('Cloche', 'Bell'),
  rack: t('Râtelier', 'Rack'),
  stall: t('Stalle', 'Stall'),
  trough: t('Auge', 'Trough'),
  hay: t('Foin', 'Hay'),
  logs: t('Bûches', 'Logs'),
  furnace: t('Four', 'Furnace'),
  pump: t('Pompe', 'Pump'),
  millstone: t('Meule', 'Millstone'),
  grave: t('Tombe', 'Grave'),
  pool: t('Bassin', 'Pool'),
};

const frenchNames: Choices = {
  boards: 'Parquet',
  stones: 'Dalles',
  earth: 'Terre',
  tiles: 'Carrelage',
  mats: 'Tatamis',
  plates: 'Plaques',
  smooth: 'Lisse',
  woven: 'Tapis',
  timber: 'Colombage',
  wood: 'Bois',
  brick: 'Brique',
  stone: 'Pierre',
  plaster: 'Enduit',
  bamboo: 'Bambou',
  wattle: 'Torchis',
  hide: 'Peau',
  coral: 'Corail',
  concrete: 'Béton',
  glass: 'Verre',
  steel: 'Acier',
  ashlar: 'Pierre de taille',
  tile: 'Tuile',
  slate: 'Ardoise',
  thatch: 'Chaume',
  reed: 'Roseaux',
  palm: 'Palmes',
  shingle: 'Bardeaux',
  bark: 'Écorce',
  turf: 'Gazon',
  felt: 'Feutre',
  snow: 'Neige',
  metal: 'Métal',
  lead: 'Plomb',
  fungal: 'Champignon',
  ruin: 'Ruines',
  zinc: 'Zinc',
  bitumen: 'Bitume',
};
const finishes = (keys: readonly string[]) => ({ auto: t('Selon le style', 'From style'), ...sort(keys.map(k => [k, fr ? (frenchNames[k] ?? human(k)) : human(k)])) });
export const wallChoices = finishes(Object.keys(WALLS)),
  coverChoices = finishes(Object.keys(COVERS)),
  floorChoices = finishes(FLOOR_LOOKS);
