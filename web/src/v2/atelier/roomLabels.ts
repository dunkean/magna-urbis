import { indoorSanitation } from './habitat';
import { translate } from '../i18n';
import { roomName } from '../interiors/rooms';
import type { InteriorPlan, PlanRoom } from '../interiors/contract';

export const specialRooms: Record<string, [string, string]> = {
  vestibule: ['Vestibule', 'Vestibule'],
  burial: ['Chambre funéraire', 'Burial chamber'],
  classroom: ['Salle de classe', 'Classroom'],
  library: ['Bibliothèque', 'Library'],
  refectory: ['Réfectoire', 'Refectory'],
  sanctuary: ['Sanctuaire', 'Sanctuary'],
  nave: ['Nef', 'Nave'],
  sacristy: ['Sacristie', 'Sacristy'],
  armoury: ['Armurerie', 'Armoury'],
  guardroom: ['Salle des gardes', 'Guard room'],
  throne: ['Salle du trône', 'Throne room'],
  common: ['Salle commune', 'Common room'],
  study: ['Salle d’étude', 'Study room'],
  office: ['Bureau', 'Office'],
  infirmary: ['Infirmerie', 'Infirmary'],
  archive: ['Archives', 'Archives'],
  pantry: ['Garde-manger', 'Pantry'],
  wineCellar: ['Cave à vin', 'Wine cellar'],
  laboratory: ['Laboratoire', 'Laboratory'],
  bath: ['Salle de bains', 'Bathing room'],
  prayer: ['Salle de prière', 'Prayer hall'],
  reception: ['Accueil', 'Reception'],
  guestLounge: ['Salon des voyageurs', 'Guest lounge'],
  openWorkshop: ['Atelier et comptoir', 'Workshop and counter'],
  openBrewery: ['Brasserie et comptoir', 'Brewhouse and counter'],
  scriptorium: ['Scriptorium', 'Scriptorium'],
  dispensary: ['Apothicairerie', 'Dispensary'],
  council: ['Salle du conseil', 'Council chamber'],
  grimoire: ['Bibliothèque de grimoires', 'Grimoire library'],
  potions: ['Laboratoire de potions', 'Potion laboratory'],
  runes: ['Atelier de gravure runique', 'Runecarving workshop'],
  scrying: ['Bassin de vision', 'Scrying pool'],
  relics: ['Chambre des reliques enchantées', 'Enchanted reliquary'],
  reagents: ['Réserve de réactifs magiques', 'Arcane reagent store'],
  wards: ['Arsenal de protections magiques', 'Ward armoury'],
  divination: ['Cabinet de divination', 'Divination chamber'],
  talismans: ['Comptoir des talismans', 'Talisman counter'],
};
export function roomLabel(plan: InteriorPlan, room: PlanRoom, french: boolean) {
  if (room.kind === 'privy' && indoorSanitation(plan.culture ?? '')) return 'WC';
  return (room.purpose && Object.hasOwn(specialRooms, room.purpose) && specialRooms[room.purpose][french ? 0 : 1]) || translate(roomName(plan, room.kind), french ? 'fr' : 'en');
}
