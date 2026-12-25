/** The rooms of a floor plan: their names, and the look of their floors. */
import { registerMessages } from '../i18n';
import type { InteriorPlan, RoomUse } from './contract';

/** On the plan, on a battlemap, and what one walks on in an old European house (floors.ts has the other cultures). */
export const ROOM_LOOK: Record<RoomUse, readonly [string, string, 'boards' | 'stones' | 'earth']> = {
  hall: ['#e6be80', '#a58a68', 'stones'],
  parlour: ['#e0b096', '#a9774a', 'boards'],
  passage: ['#ded6c2', '#9c9282', 'stones'],
  kitchen: ['#ccbeb8', '#97908a', 'stones'],
  buttery: ['#bab0c4', '#958f8c', 'stones'],
  store: ['#c4b89e', '#8f8470', 'stones'],
  shop: ['#ecb278', '#a77b50', 'boards'],
  workshop: ['#d2aa8c', '#8f7a60', 'earth'],
  host: ['#dec4ce', '#a8744c', 'boards'],
  stable: ['#c8c48c', '#94814f', 'earth'],
  tack: ['#bab48c', '#8b7c58', 'earth'],
  gateway: ['#d6cebe', '#928c80', 'stones'],
  brewhouse: ['#c8b092', '#928a80', 'stones'],
  privy: ['#96bec0', '#8a9290', 'stones'],
  landing: ['#e6dcc4', '#ab8558', 'boards'],
  gallery: ['#e6dcc4', '#ab8558', 'boards'],
  chamber: ['#ecd4aa', '#ad8050', 'boards'],
  dormitory: ['#e4cc9e', '#a67c50', 'boards'],
  closet: ['#c8d0bc', '#a17a50', 'boards'],
  servants: ['#e0ccb4', '#9d774e', 'boards'],
  lumber: ['#ccbe9e', '#8f6f49', 'boards'],
  loft: ['#ccbe9e', '#8f6f49', 'boards'],
};
const NAMES: Record<RoomUse, readonly [string, string]> = {
  hall: ['Hall', 'Salle'],
  parlour: ['Parlour', 'Petit salon'],
  passage: ['Hallway', 'Couloir'],
  kitchen: ['Kitchen', 'Cuisine'],
  buttery: ['Buttery', 'Office'],
  store: ['Storeroom', 'Réserve'],
  shop: ['Shop', 'Boutique'],
  workshop: ['Workshop', 'Atelier'],
  host: ['Master’s room', 'Chambre du maître'],
  stable: ['Stable', 'Écurie'],
  tack: ['Tack room', 'Sellerie'],
  gateway: ['Carriageway', 'Passage cocher'],
  brewhouse: ['Brewhouse', 'Brasserie'],
  privy: ['Privy', 'Latrines'],
  landing: ['Landing', 'Palier'],
  gallery: ['Corridor', 'Galerie'],
  chamber: ['Bedroom', 'Chambre'],
  dormitory: ['Dormitory', 'Dortoir'],
  closet: ['Closet', 'Débarras'],
  servants: ['Servants', 'Valets'],
  lumber: ['Attic', 'Grenier'],
  loft: ['Attic', 'Grenier'],
};
/** What a room is called in one kind of building only. */
const OWN: Partial<Record<InteriorPlan['recipe'], Partial<Record<RoomUse, readonly [string, string]>>>> = {
  inn: { hall: ['Common room', 'Salle commune'], host: ['Innkeeper’s room', 'Chambre de l’aubergiste'], closet: ['Linen room', 'Lingerie'] },
  tavern: { hall: ['Common room', 'Salle commune'], host: ['Innkeeper’s room', 'Chambre de l’aubergiste'], closet: ['Linen room', 'Lingerie'] },
  shop: { servants: ['Apprentices', 'Apprentis'] },
  craft: { servants: ['Apprentices', 'Apprentis'] },
  mansion: { hall: ['Great hall', 'Grande salle'], closet: ['Study', 'Cabinet d’étude'] },
  farm: { buttery: ['Dairy', 'Laiterie'], stable: ['Byre', 'Étable'] },
  public: { hall: ['Great hall', 'Grande salle'], parlour: ['Meeting room', 'Salle de réunion'], chamber: ['Office', 'Bureau'], store: ['Archives', 'Archives'] },
  worship: { hall: ['Sanctuary', 'Sanctuaire'] },
  lodging: { hall: ['Common room', 'Salle commune'], chamber: ['Guest room', 'Chambre d’hôte'] },
  baths: { hall: ['Changing room', 'Vestiaire'], kitchen: ['Hot room', 'Salle chaude'], buttery: ['Cold room', 'Salle froide'], parlour: ['Rest room', 'Salle de repos'] },
  fort: { hall: ['Guard room', 'Salle des gardes'], store: ['Armoury', 'Armurerie'], closet: ['Study', 'Cabinet d’étude'] },
  watch: { hall: ['Guard room', 'Salle des gardes'] },
  palace: { hall: ['Great hall', 'Grande salle'], closet: ['Study', 'Cabinet d’étude'], host: ['State room', 'Salon d’apparat'] },
  arena: { hall: ['Arena', 'Arène'] },
  market: { shop: ['Stalls', 'Étals'] },
};
registerMessages(Object.fromEntries([...Object.values(NAMES), ...Object.values(OWN).flatMap(own => Object.values(own))].map(([en, fr]) => [en, { en, fr }])));
/** In English: the page translates it. */
export const roomName = (plan: InteriorPlan, kind: RoomUse): string => (OWN[plan.recipe]?.[kind] ?? NAMES[kind])[0];

const FLOORS = ['Ground floor', 'First floor', 'Second floor', 'Third floor', 'Fourth floor'];
registerMessages({
  'Ground floor': { en: 'Ground floor', fr: 'Rez-de-chaussée' },
  'First floor': { en: 'First floor', fr: 'Premier étage' },
  'Second floor': { en: 'Second floor', fr: 'Deuxième étage' },
  'Third floor': { en: 'Third floor', fr: 'Troisième étage' },
  'Fourth floor': { en: 'Fourth floor', fr: 'Quatrième étage' },
  'Under the roof': { en: 'Under the roof', fr: 'Sous le toit' },
});
export const storeyName = (plan: InteriorPlan, index: number): string => (plan.attic && index === plan.storeys.length - 1 ? 'Under the roof' : (FLOORS[index] ?? FLOORS[FLOORS.length - 1]));
