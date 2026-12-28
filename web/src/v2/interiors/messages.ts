import { registerMessages } from '../i18n';

const copy = <T extends Record<string, readonly [string, string]>>(texts: T): { readonly [K in keyof T]: string } => {
  registerMessages(Object.fromEntries(Object.values(texts).map(([en, fr]) => [en, { en, fr }])));
  return Object.fromEntries(Object.entries(texts).map(([key, [en]]) => [key, en])) as { [K in keyof T]: string };
};
export const M = copy({
  exterior: ['Exterior', 'Extérieur'],
  planTab: ['Plan', 'Plan'],
  editCopy: ['Edit a copy', 'Modifier une copie'],
  popup: ['Open the downloaded copy in the workshop.', 'Ouvrez la copie téléchargée dans l’atelier.'],
  open: ['Floor plans', 'Plans intérieurs'],
  openHelp: ['Take the roof off: the rooms of each storey, in 3D and in plan.', 'Enlever le toit : les pièces de chaque étage, en 3D et en plan.'],
  turn: ['Drag to turn, right-drag to move, scroll to zoom.', 'Glissez pour tourner, clic droit pour déplacer, molette pour zoomer.'],
  plan: ['Plan of the storey, front door at the bottom.', 'Plan de l’étage, porte d’entrée en bas.'],
  previewWait: ['Preview: computing…', 'Aperçu : calcul en cours…'],
  previewReady: ['Preview: not on the map yet', 'Aperçu : pas encore sur la carte'],
  names: ['Room names', 'Noms des pièces'],
  squares: ['Squares', 'Quadrillage'],
  another: ['Another layout', 'Autre plan'],
  anotherHelp: ['Same walls, other rooms. The choice is kept in the project.', 'Mêmes murs, autres pièces. Le choix est gardé dans le projet.'],
  picture: ['Save the picture', 'Enregistrer l’image'],
  table: ['For a virtual tabletop', 'Pour une table virtuelle'],
  tableHelp: ['A .dd2vtt file of this storey, with its walls and doors.', 'Un fichier .dd2vtt de cet étage, avec ses murs et ses portes.'],
  battle: ['Battlemap of the street', 'Battlemap de la rue'],
  roofless: ['Roofs off: the rooms of the houses', 'Sans les toits : les pièces des maisons'],
  roofs: ['Roofs off', 'Sans les toits'],
  roofsHelp: ['Take the roofs off every building in sight, on the map', 'Enlever le toit de tous les bâtiments en vue, sur la carte'],
  roofsDepth: ['How far from the middle of the view the roofs come off', 'Jusqu’où les toits s’enlèvent autour du milieu de la vue'],
  roofsBack: ['Put the roofs back', 'Remettre les toits'],
  nearer: ['Zoom in to see the rooms', 'Zoomez pour voir les pièces'],
  noTown: ['No house on this map yet.', 'Pas encore de maison sur cette carte.'],
  lower: ['One storey down', 'Un étage plus bas'],
  higher: ['One storey up', 'Un étage plus haut'],
  ground: ['Ground floor', 'Rez-de-chaussée'],
  first: ['First floor', 'Premier étage'],
  second: ['Second floor', 'Deuxième étage'],
  third: ['Third floor', 'Troisième étage'],
  opening: ['Taking the roofs off: {done} / {all}…', 'Ouverture des toits : {done} / {all}…'],
  drawing: ['Drawing the rooms…', 'Tracé des pièces…'],
  tight: ['These walls are awkward: a room may be cramped or badly served. Try another layout.', 'Ces murs sont difficiles : une pièce peut être étroite ou mal desservie. Essayez un autre plan.'],
  no3d: ['The 3D view is unavailable here; the plan remains.', 'La vue 3D est indisponible ici ; le plan reste.'],
  unsaved: ['The picture could not be saved.', 'L’image n’a pas pu être enregistrée.'],
});
