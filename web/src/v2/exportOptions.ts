import type { ResolvedAppearance } from '../render/appearanceRecipe';
import { registerMessages } from './i18n';

/** Material shaders and painted grounds have no editable SVG equivalent. Map palettes keep vector geometry. */
export function supportsSvgExport(appearance: ResolvedAppearance): boolean {
  return appearance.ground.traits.family === 'map' && appearance.diagnostic === 'none' && !appearance.composition.vegetation.procedural;
}

const retention = {
  complete: 'Keeps the saved map geometry, settings, names and pins, and edits for reopening.',
  preview: 'The stage preview is temporary. A complete project saves the map from before the preview.',
  noMap: 'Create a map to save its geometry. A recipe can already save your settings.',
  recipe: 'Keeps settings and recorded edits, including names and pins. Rebuilding omits map-only changes, such as drawn or deleted rivers, reroutes, and local roads added with a new settlement.',
  seed: 'Keeps the seed alone. Settings, names, pins, and all geometry edits are omitted.',
  heightmap: 'Keeps elevations only. Rivers, roads, cities, names, pins, and other edits are omitted.',
  names: 'Keeps renamed places and label edits, including their anchors. Pins, other settings, and edited map geometry are omitted.',
  visual: 'Visible edits are included according to the export area and layers. Use a complete project to reopen the map with editable geometry, names, pins, and settings.',
  capture: 'Captures visible edits in the current view. Use a complete project to reopen the map with editable geometry, names, pins, and settings.',
  vtt: 'Keeps a map image, grid, and selected barriers. Use a complete project to reopen the map with editable geometry, names, pins, and settings.',
  mesh: 'Keeps selected 3D geometry and optional feature metadata. Use a complete project to reopen the map with editable geometry, names, pins, and settings.',
  share: 'The share code rebuilds the region and cities from supported settings and edits. It omits the exact map, imported and hand-drawn terrain, map-only river or road edits, and label edits that only move or show and hide existing text.',
} as const;

registerMessages({
  [retention.complete]: { en: retention.complete, fr: 'Conserve les géométries, les réglages, les noms, les épingles et les retouches de la carte pour la rouvrir.' },
  [retention.preview]: { en: retention.preview, fr: 'L’aperçu d’étape est temporaire. Le projet complet enregistre la carte qui le précédait.' },
  [retention.noMap]: { en: retention.noMap, fr: 'Créez une carte pour enregistrer sa géométrie. Vous pouvez déjà enregistrer vos réglages dans une recette.' },
  [retention.recipe]: {
    en: retention.recipe,
    fr: 'Conserve les réglages et les retouches enregistrées, dont les noms et les épingles. La reconstruction omet les retouches propres à la carte, comme les rivières dessinées, supprimées ou déviées, et les routes locales ajoutées avec un nouveau lieu.',
  },
  [retention.seed]: { en: retention.seed, fr: 'Conserve uniquement la graine. Les réglages, les noms, les épingles et les retouches de géométrie sont omis.' },
  [retention.heightmap]: { en: retention.heightmap, fr: 'Conserve uniquement les altitudes. Les rivières, les routes, les villes, les noms, les épingles et les autres retouches sont omis.' },
  [retention.names]: { en: retention.names, fr: 'Conserve les lieux renommés et les retouches d’étiquettes, y compris leurs ancres. Les épingles, les autres réglages et les géométries retouchées sont omis.' },
  [retention.visual]: { en: retention.visual, fr: 'Inclut les retouches visibles selon la zone et les calques choisis. Le projet complet permet de rouvrir la carte avec ses géométries, noms, épingles et réglages modifiables.' },
  [retention.capture]: { en: retention.capture, fr: 'Capture les retouches visibles dans la vue actuelle. Le projet complet permet de rouvrir la carte avec ses géométries, noms, épingles et réglages modifiables.' },
  [retention.vtt]: { en: retention.vtt, fr: 'Conserve une image de la carte, une grille et les obstacles choisis. Le projet complet permet de rouvrir la carte avec ses géométries, noms, épingles et réglages modifiables.' },
  [retention.mesh]: { en: retention.mesh, fr: 'Conserve la géométrie 3D choisie et, en option, les métadonnées des objets. Le projet complet permet de rouvrir la carte avec ses géométries, noms, épingles et réglages modifiables.' },
  [retention.share]: {
    en: retention.share,
    fr: 'Le code de partage reconstruit la région et les villes à partir des réglages et retouches pris en charge. Il omet la carte exacte, les reliefs importés ou dessinés, les retouches de rivières ou de routes propres à la carte, ainsi que les retouches d’étiquettes qui ne changent que leur position ou leur visibilité.',
  },
});

export function isCompleteProjectExport(format: string): boolean {
  return format === 'binary' || format === 'project';
}

export function exportRetentionNotice(format: string, hasCommittedMap = false, hasPreview = false): string {
  if (isCompleteProjectExport(format)) return !hasCommittedMap ? retention.noMap : hasPreview ? retention.preview : retention.complete;
  switch (format) {
    case 'recipe':
    case 'seed':
    case 'heightmap':
    case 'names':
    case 'share':
    case 'vtt':
    case 'mesh':
      return retention[format];
    case 'capture2d':
    case 'capture3d':
      return retention.capture;
    default:
      return retention.visual;
  }
}
