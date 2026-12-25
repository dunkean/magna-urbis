import { registerMessages } from '../i18n';

const copy = <T extends Record<string, readonly [string, string]>>(texts: T): { readonly [K in keyof T]: string } => {
  registerMessages(Object.fromEntries(Object.values(texts).map(([en, fr]) => [en, { en, fr }])));
  return Object.fromEntries(Object.entries(texts).map(([key, [en]]) => [key, en])) as { [K in keyof T]: string };
};
export const M = copy({
  open: ['Floor plans', 'Plans intérieurs'],
  openHelp: ['Take the roof off: the rooms of each storey, in 3D and in plan.', 'Enlever le toit : les pièces de chaque étage, en 3D et en plan.'],
  turn: ['Drag to turn, right-drag to move, scroll to zoom.', 'Glissez pour tourner, clic droit pour déplacer, molette pour zoomer.'],
  plan: ['Plan of the storey, front door at the bottom.', 'Plan de l’étage, porte d’entrée en bas.'],
  roof: ['With its roof', 'Avec le toit'],
  names: ['Room names', 'Noms des pièces'],
  squares: ['Squares', 'Quadrillage'],
  another: ['Another layout', 'Autre plan'],
  anotherHelp: ['Same walls, other rooms. The choice is kept in the project.', 'Mêmes murs, autres pièces. Le choix est gardé dans le projet.'],
  picture: ['Save the picture', 'Enregistrer l’image'],
  table: ['For a virtual tabletop', 'Pour une table virtuelle'],
  tableHelp: ['A .dd2vtt file of this storey, with its walls and doors.', 'Un fichier .dd2vtt de cet étage, avec ses murs et ses portes.'],
  battle: ['Battlemap of the street', 'Battlemap de la rue'],
  unplanned: ['No rooms yet for this kind of building: houses, shops, workshops, farms and inns have them.', 'Pas encore de pièces pour ce type de bâtiment : maisons, boutiques, ateliers, fermes et auberges en ont.'],
  roofless: ['Roofs off: the rooms of the houses', 'Sans les toits : les pièces des maisons'],
  roofs: ['Roofs off', 'Sans les toits'],
  opening: ['Taking the roofs off: {done} / {all}…', 'Ouverture des toits : {done} / {all}…'],
  drawing: ['Drawing the rooms…', 'Tracé des pièces…'],
  none: ['No rooms could be drawn inside these walls.', 'Aucune pièce n’a pu être tracée entre ces murs.'],
  tight: ['These walls are awkward: a room may be cramped or badly served. Try another layout.', 'Ces murs sont difficiles : une pièce peut être étroite ou mal desservie. Essayez un autre plan.'],
  no3d: ['The 3D view is unavailable here; the plan remains.', 'La vue 3D est indisponible ici ; le plan reste.'],
  unsaved: ['The picture could not be saved.', 'L’image n’a pas pu être enregistrée.'],
});
