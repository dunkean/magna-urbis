/**
 * First statements of the V2 page, run by main.ts before the shell is written: browser advice, a reload when a
 * redeploy replaced the lazy chunks, and the registration of the page's own messages.
 */
import { registerMessages } from '../i18n';
import { DEMOGRAPHIC_CLASSES } from '../../../../rust/bridge/settlementDemography';
import { showBrowserAdvice } from '../../ui/browserAdvice';
import { forgetNewBuild, loadEditScript, openedForNewBuild, pageScriptError, whenIdle } from '../newBuild';
import { projectFileMessages } from '../projectFileMessages';

export function mountPageStartup(): void {
  showBrowserAdvice();

  window.addEventListener('vite:preloadError', event => pageScriptError((event as Event & { payload: Error }).payload));
  whenIdle(() => {
    for (const load of [
      () => import('../urbanRoadRebuild'),
      () => import('../urbanEditScope'),
      () => import('../urbanEditMerge'),
      () => import('../buildingPreview'),
      () => import('../../../../rust/bridge/urbanFreePlot'),
      () => import('../../../../rust/bridge/urbanBuildingSite'),
    ])
      void loadEditScript<unknown>(load, true).catch(() => undefined);
  });
  if (openedForNewBuild()) window.addEventListener('load', () => setTimeout(forgetNewBuild, 60_000));

  for (const cls of DEMOGRAPHIC_CLASSES) registerMessages({ [cls.id]: { en: cls.label, fr: cls.labelFr } });

  registerMessages({ 'Modifier villes, quartiers et bâtiments': { en: 'Edit towns, districts & buildings', fr: 'Modifier villes, quartiers et bâtiments' } });

  registerMessages({
    'These choices wait for a redraw.': { en: 'These choices wait for a redraw.', fr: 'Ces choix attendent d’être redessinés.' },
    'A redraw keeps the seed. The dice draws another plan and other buildings.': { en: 'A redraw keeps the seed. The dice draws another plan and other buildings.', fr: 'Redessiner conserve la graine. Le dé tire un autre plan et d’autres bâtiments.' },
    Block: { en: 'Block', fr: 'Îlot' },
    'Redraw this town': { en: 'Redraw this town', fr: 'Redessiner cette ville' },
    'Redraw this quarter': { en: 'Redraw this quarter', fr: 'Redessiner ce quartier' },
    'Redraw this block': { en: 'Redraw this block', fr: 'Redessiner cet îlot' },
    'Redraw this lot': { en: 'Redraw this lot', fr: 'Redessiner ce lot' },
    'Redraw this building': { en: 'Redraw this building', fr: 'Redessiner ce bâtiment' },
    'Use parent settings': { en: 'Use parent settings', fr: 'Réglages du parent' },
    'Remove local overrides and regenerate using the parent settings.': { en: 'Remove local overrides and regenerate using the parent settings.', fr: 'Retirer les réglages locaux et régénérer avec ceux du parent.' },
    'Redraws this area and everything in it. Display settings stay unchanged.': { en: 'Redraws this area and everything in it. Display settings stay unchanged.', fr: 'Redessine cette zone et tout ce qu’elle contient. Le mode de rendu est conservé.' },
    'Local editing requires the Rust engine.': { en: 'Local editing requires the Rust engine.', fr: 'L’édition locale nécessite le moteur Rust.' },
    House: { en: 'House', fr: 'Maison' },
    'Always show this name': { en: 'Always show this name', fr: 'Toujours afficher ce nom' },
    'Back to city': { en: 'Back to city', fr: 'Retour à la ville' },
    'Another house': { en: 'Another house', fr: 'Une autre maison' },
    'Apply selection': { en: 'Apply selection', fr: 'Appliquer à la sélection' },
    'Choose a style, roof or storeys, then apply.': { en: 'Choose a style, roof or storeys, then apply.', fr: 'Choisissez un style, un toit ou des étages, puis appliquez.' },
    'The edit failed to preserve the existing footprint. Choose a different roof or number of storeys.': {
      en: 'The edit failed to preserve the existing footprint. Choose a different roof or number of storeys.',
      fr: 'La modification a échoué à préserver l’emprise du bâtiment. Choisissez un autre toit ou un autre nombre d’étages.',
    },
    'This model does not fit the parcel. The previous building is retained.': { en: 'This model does not fit the parcel. The previous building is retained.', fr: 'Ce modèle ne tient pas dans la parcelle. Le bâtiment précédent est conservé.' },
    'Replace descendant overrides': { en: 'Replace descendant overrides', fr: 'Remplacer les réglages des descendants' },
    'Local choices take priority unless replaced. Only affected stages are rebuilt.': {
      en: 'Local choices take priority unless replaced. Only affected stages are rebuilt.',
      fr: 'Les choix locaux restent prioritaires, sauf remplacement. Seules les étapes concernées sont recalculées.',
    },
    'House edit refused. The previous buildings have been retained.': { en: 'House edit refused. The previous buildings have been retained.', fr: 'Modification refusée. Les bâtiments précédents sont conservés.' },
  });

  registerMessages({
    'Cartographic maps': { en: 'Cartographic maps', fr: 'Cartes graphiques' },
    'Terrain materials': { en: 'Terrain materials', fr: 'Matériaux du terrain' },
    'Painted fantasy maps': { en: 'Painted fantasy maps', fr: 'Cartes fantasy peintes' },
    Diagnostics: { en: 'Diagnostics', fr: 'Diagnostics' },
    'Fantasy · Encre N&B': { en: 'Fantasy · Black & white ink', fr: 'Fantasy · Encre N&B' },
    'Fantasy · Aquarelle': { en: 'Fantasy · Watercolour', fr: 'Fantasy · Aquarelle' },
    'Elevation · DEM': { en: 'Elevation · DEM', fr: 'Altitude · DEM' },
    'SVG · map / embedded render': { en: 'SVG · map / embedded render', fr: 'SVG · carte / rendu intégré' },
  });

  registerMessages({
    'Render3D · Multiscale': { en: 'Render3D · Multiscale', fr: 'Render3D · Multi-échelle' },
    'Render v2 - Satellite': { en: 'Render v2 - Satellite', fr: 'Render v2 - Satellite' },
    'Render v2 - Substrate': { en: 'Render v2 - Substrate', fr: 'Render v2 - Substrat' },
    'Render v2 - Moisture': { en: 'Render v2 - Moisture', fr: 'Render v2 - Humidité' },
    'Render v2 - Vegetation': { en: 'Render v2 - Vegetation', fr: 'Render v2 - Végétation' },
    'Render v2 - Snow / ice': { en: 'Render v2 - Snow / ice', fr: 'Render v2 - Neige / glace' },
  });

  registerMessages({
    Réglages: { en: 'Settings', fr: 'Réglages' },
    'Réglages, moteurs et activité': { en: 'Settings, engines and activity', fr: 'Réglages, moteurs et activité' },
    'Toute la chaîne': { en: 'Whole chain', fr: 'Toute la chaîne' },
    'Générer toute la chaîne : relief, peuplements et villes': { en: 'Generate the whole chain: relief, settlements and cities', fr: 'Générer toute la chaîne : relief, peuplements et villes' },
    'Implanter et construire': { en: 'Place and build', fr: 'Implanter et construire' },
    'Recette JSON': { en: 'Recipe JSON', fr: 'Recette JSON' },
    'Les lieux': { en: 'Places', fr: 'Les lieux' },
    'Replier la liste': { en: 'Collapse the list', fr: 'Replier la liste' },
    'Créer le relief': { en: 'Create the relief', fr: 'Créer le relief' },
    'Redraw the map': { en: 'Redraw the map', fr: 'Redessiner la carte' },
    'Implanter et relier': { en: 'Place and connect', fr: 'Implanter et relier' },
    'Construire tous les lieux': { en: 'Build every place', fr: 'Construire tous les lieux' },
    Courbes: { en: 'Contours', fr: 'Courbes' },
    Milieux: { en: 'Land cover', fr: 'Milieux' },
    Noms: { en: 'Names', fr: 'Noms' },
    'Adresses des modèles et services': { en: 'Model and service addresses', fr: 'Adresses des modèles et services' },
    'Chaîne de génération': { en: 'Generation chain', fr: 'Chaîne de génération' },
    'Réglages & moteurs': { en: 'Settings & engines', fr: 'Réglages & moteurs' },
  });

  registerMessages({ 'Full generation': { en: 'Full generation', fr: 'Génération complète' } });

  registerMessages({
    'Stage output': { en: 'Stage output', fr: 'Sortie de l’étape' },
    'Elevations from this stage. Later stages remain to be run.': { en: 'Elevations from this stage. Later stages remain to be run.', fr: 'Altitudes de cette étape. Les étapes suivantes restent à exécuter.' },
  });

  registerMessages({
    'Build targeted cities': { en: 'Build targeted cities', fr: 'Construire les villes ciblées' },
    'Select all': { en: 'Select all', fr: 'Tout sélectionner' },
    'Clear selection': { en: 'Clear selection', fr: 'Vider la sélection' },
    '{count} selected': { en: '{count} selected', fr: '{count} sélectionnées' },
    'Select {name} for generation': { en: 'Select {name} for generation', fr: 'Sélectionner {name} pour la génération' },
    'Select at least one city in the list on the right.': { en: 'Select at least one city in the list on the right.', fr: 'Sélectionnez au moins une ville dans la liste à droite.' },
    'Placed · no urban plan': { en: 'Placed · no urban plan', fr: 'Implantée · sans plan urbain' },
    'Stage: roads & quarters': { en: 'Stage: roads & quarters', fr: 'Étape : routes et quartiers' },
    'Stage: parcels': { en: 'Stage: parcels', fr: 'Étape : parcelles' },
    'Stage: programme': { en: 'Stage: programme', fr: 'Étape : programme' },
    'Stage: houses': { en: 'Stage: houses', fr: 'Étape : maisons' },
  });

  registerMessages({
    '{count} inh.': { en: '{count} inh.', fr: '{count} hab.' },
    '{count} inh. (target {target})': { en: '{count} inh. (target {target})', fr: '{count} hab. (cible {target})' },
    'Capacity shortfall: {households} households (≈ {people} inh.) not housed.': { en: 'Capacity shortfall: {households} households (≈ {people} inh.) not housed.', fr: 'Capacité insuffisante : {households} ménages (≈ {people} hab.) non logés.' },
    'Absorbed by {name}': { en: 'Absorbed by {name}', fr: 'Absorbé par {name}' },
  });

  registerMessages(projectFileMessages);
}
