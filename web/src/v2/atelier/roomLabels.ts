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
  laboratory: ['Laboratoire', 'Laboratory'],
  bath: ['Salle de bains', 'Bathing room'],
  prayer: ['Salle de prière', 'Prayer hall'],
  reception: ['Accueil', 'Reception'],
};
export function roomLabel(plan: InteriorPlan, room: PlanRoom, french: boolean) {
  return (room.purpose && Object.hasOwn(specialRooms, room.purpose) && specialRooms[room.purpose][french ? 0 : 1]) || translate(roomName(plan, room.kind), french ? 'fr' : 'en');
}
