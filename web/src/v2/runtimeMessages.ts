/**
 * Display-only translations of messages emitted by the existing generation cores.
 * Match complete messages or explicit message templates: world names, request IDs,
 * recipes, URLs and numeric payloads are never translated by word replacement.
 * Unknown backend diagnostics stay verbatim so their scientific evidence is retained.
 */
import type { Language } from './languages';
import { localeMessages } from './localeMessages';
import { neuralDownloadMessages } from './neuralDownloadMessages';
import { engineRuntimeAliases, engineRuntimeEntries, engineRuntimeTemplates } from './engineRuntimeMessages';
export type RuntimeLanguage = Language;

const entries: readonly (readonly [string, string])[] = [
  ...engineRuntimeEntries,
  ['Rust · composition urbaine…', 'Rust · urban composition…'],
  ['Envoi du terrain au moteur urbain…', 'Sending the terrain to the urban engine…'],
  ...neuralDownloadMessages.map(([en, fr]) => [fr, en] as const),
  ["Créez d’abord le relief.", "Create the terrain first."],
  ["Chargement du moteur Rust/WASM (threads)…", "Loading the Rust/WASM engine (threads)…"],
  ["Presqu’île indisponible dans le neuronal navigateur : île unique.", "Peninsula unavailable in the browser neural engine: single island."],
  ["La recette décomposée couvre les reliefs régionaux ; les formes finies et les cavernes gardent leur générateur normal.", "The decomposed recipe covers regional reliefs; finite shapes and caverns keep their normal generator."],
  ["Procédural Phasor : choisir un relief de plaine, collines, vallée, canyon ou montagnes.", "Procedural Phasor: choose a plains, hills, valley, canyon or mountains relief."],
  ["Rust natif · pipeline procédural…", "Native Rust · procedural pipeline…"],
  ["Rust CPU/WASM · pipeline procédural…", "Rust CPU/WASM · procedural pipeline…"],
  ["Pipeline procédural Rust natif · étapes partagées avec la génération globale.", "Native Rust procedural pipeline · stages shared with global generation."],
  ["Pipeline procédural Rust WASM · étapes partagées avec la génération globale.", "WASM Rust procedural pipeline · stages shared with global generation."],
  ["Zones → conditionnement régional et relief local neuronal, puis opération mer.", "Zones → regional conditioning and local neural relief, then sea operation."],
  ["GPU · relief compact, érosion régionale et Phasor…", "GPU · compact relief, regional erosion and Phasor…"],
  ["CPU · érosion régionale et Phasor…", "CPU · regional erosion and Phasor…"],
  ["Outreterre · creusement des cavernes et des tunnels…", "Underdark · carving caverns and tunnels…"],
  ["Langue de l’interface", "Interface language"],
  ["Chargement HD…", "HD loading…"],
  ["Render indisponible : WebGL2 n’a pas pu démarrer. Choisissez un style cartographique.", "Render unavailable: WebGL2 could not start. Choose a cartographic style."],
  ["Votre carte graphique manque de ressources pour la vue satellite ; passage à une vue plus légère.", "Your graphics card ran out of resources for the satellite view; switched to a lighter view."],
  ["Votre carte graphique n’a pas pu conserver la vue satellite ; passage à la carte parchemin.", "Your graphics card could not keep the satellite view; switched to the parchment map."],
  ["Fermer l’aperçu", "Close preview"],
  ["Heightmap chargée. Créez le relief pour l’utiliser.", "Heightmap loaded. Create the relief to use it."],
  ["Nouvelle variation", "Reroll house"],
  ["Retour à la ville", "Back to city"],
  ["Style des maisons de cette parcelle", "House style for this parcel"],
  ["Position enregistrée. Relancez les implantations.", "Position saved. Run placement to apply it."],
  ["Import : code de génération", "Import: generation code"],
  ["Restauration : dernière recette", "Restore: latest recipe"],
  ["Les champs affichent les valeurs actuelles. Les étapes précédentes et les autres lieux sont conservés.", "The fields show the current values. Previous stages and other settlements are retained."],
  ["Rétablir les réglages par défaut", "Restore default settings"],
  ["Les coordonnées de shape sont en mètres.", "The shape coordinates are in metres."],
  ["Configuration de Python et des modèles :", "Python and model configuration:"],
  ["Ville de pente : des parcelles plus petites et des maisons plus hautes, dans les limites de la culture, ont été essayées avant l’extension sur les versants.", "Slope town: smaller plots and taller houses within the culture's limits were tried before extending onto the slopes."],
  ["Ville de pente : des terrasses suivant les courbes de niveau, sur fondations en gradins, étendent l’habitat sur les versants que la ville avait laissés de côté.", "Slope town: contour terraces with stepped foundations extend housing onto the flanks the town had left aside."],
  ["Ville de pente : des parcelles en terrasses bordent les deux côtés des routes existantes sur les versants.", "Slope town: terraced plots line both sides of the existing roads on the flanks."],
  ["Déficit de logements en pente : les terrasses utilisables et la densité maximale de la culture ne permettent pas de loger tous les ménages demandés.", "Slope town housing shortfall: usable terraces and the culture's maximum density cannot accommodate all requested households."],
  ['Stockage des modèles neuronaux indisponible ; les poids devront être téléchargés à nouveau.', 'Neural model storage unavailable; weights will need to be downloaded again.'],
  ['Chargement du moteur Rust/WASM…','Loading the Rust/WASM engine…'],
  ['Chargement du module de génération du terrain…','Loading the terrain generation module…'],
  ['Compilation du moteur Rust/WASM…','Compiling the Rust/WASM engine…'],
  ['Moteur Rust/WASM prêt','Rust/WASM engine ready'],
  ['Rust/WASM threads interrompu : reprise sur le moteur mono-thread…','Rust/WASM threads stopped: continuing on the single-thread engine…'],
  ['Réutilisation du moteur Rust/WASM chargé','Reusing the loaded Rust/WASM engine'],
  ['Connexion au périphérique WebGPU…','Connecting to the WebGPU device…'],
  ['La préparation WebGPU ne répond pas. Réessayez sur CPU ou en mode Automatique.','WebGPU preparation is not responding. Retry on CPU or in Automatic mode.'],
  ['WebGPU logiciel détecté · sélection du CPU pour le procédural','Software WebGPU detected · selecting CPU for procedural generation'],
  ['Détection des capacités CPU et WebGPU…','Detecting CPU and WebGPU capabilities…'],
  ['Rust natif · génération du relief et érosion…','Native Rust · generating terrain and erosion…'],
  ['Service Rust local · calcul du champ physique 1024 × 1024','Local Rust service · calculating the 1024 × 1024 physical field'],
  ['Rust/WASM · champ physique 1024 × 1024','Rust/WASM · 1024 × 1024 physical field'],
  ['Préparation des altitudes de la heightmap…','Preparing the imported heightmap elevations…'],
  ['CPU · érosion de la heightmap importée…','CPU · eroding the imported heightmap…'],
  ['CPU · relief et érosion des zones peintes…','CPU · generating and eroding painted terrain zones…'],
  ['CPU · érosion à partir des bruits GPU…','CPU · eroding the GPU-generated noise…'],
  ['CPU · génération du relief et érosion…','CPU · generating terrain and erosion…'],
  ['CPU · génération des cavernes…','CPU · generating caverns…'],
  ['Rust/WASM · calcul de la surface procédurale','Rust/WASM · calculating the procedural surface'],
  ['Réutilisation du relief déjà calculé','Reusing the previously generated terrain'],
  ['Découpe des côtes et des îles…','Shaping coastlines and islands…'],
  ['Application des lits fluviaux et des altitudes finales…','Applying riverbeds and final elevations…'],
  ['Conservation du champ physique et du réseau d’eau…','Retaining the physical field and water network…'],
  ['Préparation des shaders d’échantillonnage WebGPU…','Preparing WebGPU terrain sampling shaders…'],
  ['GPU · compilation des shaders de bruit…','GPU · compiling noise shaders…'],
  ['GPU · calcul des bruits du relief…','GPU · generating terrain noise…'],
  ['GPU · lecture des bruits calculés…','GPU · reading the generated noise…'],
  ['GPU · préparation des shaders d’érosion…','GPU · preparing erosion shaders…'],
  ['GPU · préparation des buffers d’érosion…','GPU · preparing erosion buffers…'],
  ['GPU · calcul de l’érosion côtière…','GPU · calculating coastal erosion…'],
  ['GPU · calcul du relief et de l’érosion…','GPU · calculating terrain and erosion…'],
  ['GPU · lecture et validation des altitudes…','GPU · reading and validating elevations…'],
  ['CPU · préparation du relief environnant…','CPU · preparing surrounding terrain…'],
  ['Préparation de la carte, des côtes et du réseau hydrographique…','Preparing the map, coastlines and water network…'],
  ['L’adresse de base des modèles neuronaux doit être transmise au worker.', 'The neural model base URL must be passed to the worker.'],
  ['Le modèle neuronal doit d’abord fournir une heightmap. Aucun calcul procédural ne remplace silencieusement le modèle.', 'The neural model must provide a heightmap first. Procedural generation never silently replaces the model.'],
  ['Recherche du relief et de l’hydrologie conservés…', 'Looking for retained terrain and hydrology…'],
  ['Relief et hydrologie réutilisés', 'Terrain and hydrology reused'],
  ['Calcul du relief, du drainage, des rivières et des lacs…', 'Computing terrain, drainage, rivers and lakes…'],
  ['GPU indisponible : reprise du relief procédural sur CPU…', 'GPU unavailable: restarting procedural terrain on the CPU…'],
  ['Le moteur TypeScript fonctionne sur CPU. Choisissez Rust pour utiliser le GPU.', 'The TypeScript engine runs on the CPU. Choose Rust to use the GPU.'],
  ['Enregistrement du relief et de l’hydrologie…', 'Saving terrain and hydrology…'],
  ['Classification du biome et du couvert naturel…', 'Classifying the biome and natural cover…'],
  ['Topographie prête', 'Topography ready'],
  ['Recherche des sites habitables…', 'Finding suitable settlement sites…'],
  ['Tracé des axes régionaux…', 'Routing regional connections…'],
  ['Implantation de la hiérarchie des lieux…', 'Placing the settlement hierarchy…'],
  ['Connexion des lieux par le réseau routier…', 'Connecting settlements with the road network…'],
  ['Implantations et routes prêtes', 'Settlement sites and roads ready'],
  ['Implantez d’abord les lieux et les routes.', 'Place the settlement sites and roads first.'],
  ['Les étapes urbaines indépendantes requièrent le moteur Rust. Le moteur classique génère le plan complet.', 'Independent urban stages require the Rust engine. The classic engine generates the complete plan.'],
  ['Mise à jour des terres cultivées et des noms…', 'Updating cultivated land and names…'],
  ['Lieux générés', 'Settlements generated'],
  ['Plan → quartiers → rues → îlots → parcelles → bâtiments…', 'Plan → quarters → streets → blocks → parcels → buildings…'],
  ['Aucune carte à traiter.', 'No map to process.'],
  ['Choisissez un lieu.', 'Choose a settlement.'],
  ['Action inconnue.', 'Unknown action.'],
  ['Graine V2 invalide.', 'Invalid V2 seed.'],
  ['Paramètres de génération invalides.', 'Invalid generation settings.'],
  ['Graine invalide.', 'Invalid seed.'],
  ['Culture invalide.', 'Invalid culture.'],
  ['Culture inconnue.', 'Unknown culture.'],
  ['Heightmap invalide.', 'Invalid heightmap.'],
  ['Les dimensions de la heightmap ne correspondent pas aux pixels.', 'The heightmap dimensions do not match its pixel data.'],
  ['Projet V2 invalide.', 'Invalid V2 project.'],
  ['Le nombre de lieux doit être entier.', 'The settlement count must be an integer.'],
  ['Paramètres locaux invalides.', 'Invalid local settings.'],
  ['Clé de lieu invalide.', 'Invalid settlement key.'],
  ['Configuration du moteur invalide.', 'Invalid engine configuration.'],
  ['Configuration du moteur incomplète.', 'Incomplete engine configuration.'],
  ['Apparence de la carte invalide.', 'Invalid map appearance.'],
  ['Moteur urbain invalide.', 'Invalid urban engine.'],
  ['Contrôles urbains locaux invalides.', 'Invalid local urban controls.'],
  ['Contrôles des maisons invalides.', 'Invalid house controls.'],
  ['Structure du projet trop complexe.', 'The project structure is too complex.'],
  ['Paramètre numérique non fini.', 'A numeric setting is not finite.'],
  ['Champ de projet interdit.', 'Disallowed project field.'],
  ['Tableau numérique du projet invalide.', 'Invalid numeric array in the project.'],
  ['Carte du projet invalide.', 'Invalid project map.'],
  ['Graine de carte invalide.', 'Invalid map seed.'],
  ['Grille d’altitude absente.', 'Missing elevation grid.'],
  ['Dimensions de grille invalides.', 'Invalid grid dimensions.'],
  ['Drainage de la carte invalide.', 'Invalid map drainage.'],
  ['Couches d’eau absentes.', 'Missing water layers.'],
  ['Masque d’eau invalide.', 'Invalid water mask.'],
  ['Projet trop volumineux (256 Mio maximum).', 'The project is too large (256 MiB maximum).'],
  ['Projet trop volumineux (maximum 200 Mio).', 'The project is too large (200 MiB maximum).'],
  ['Format de projet V2 inconnu.', 'Unknown V2 project format.'],
  ['Historique de modifications invalide.', 'Invalid edit history.'],
  ['Le moteur local doit utiliser une adresse HTTP loopback (127.0.0.1 ou localhost).', 'The local engine must use a loopback HTTP address (127.0.0.1 or localhost).'],
  ['Vérification du périphérique WebGPU…', 'Checking the WebGPU device…'],
  ['WebGPU disponible · CPU toujours disponible', 'WebGPU available · CPU also available'],
  ['Calcul CPU disponible · WebGPU indisponible', 'CPU computation available · WebGPU unavailable'],
  ['Connexion au moteur Rust local…', 'Connecting to the local Rust engine…'],
  ['Service Rust Magna Urbis non reconnu', 'Unrecognized Magna Urbis Rust service'],
  ['Moteur Rust natif connecté', 'Native Rust engine connected'],
  ['Moteur Rust local indisponible · le CPU navigateur reste disponible', 'Local Rust engine unavailable · browser CPU computation remains available'],
  ['Vérification du service neuronal Python…', 'Checking the Python neural service…'],
  ['Service neuronal Python/CUDA non reconnu', 'Unrecognized Python/CUDA neural service'],
  ['Python/CUDA connecté · modèles chargés à la demande', 'Python/CUDA connected · models load on demand'],
  ['Neuronal Python/CUDA indisponible', 'Python/CUDA neural generation unavailable'],
  ['Calcul neuronal Python/CUDA…', 'Computing neural terrain with Python/CUDA…'],
  ['WebGPU indisponible. Choisissez CPU ou Automatique.', 'WebGPU unavailable. Choose CPU or Automatic.'],
  ['WebGPU indisponible · repli CPU', 'WebGPU unavailable · falling back to CPU'],
  ['GPU indisponible', 'GPU unavailable'],
  ['WebGPU indisponible', 'WebGPU unavailable'],
  ['Les moteurs neuronaux actuels nécessitent WebGPU ou Python/CUDA. Le relief procédural fonctionne sur CPU.', 'The current neural engines require WebGPU or Python/CUDA. Procedural terrain runs on the CPU.'],
  ['Étendue invalide pour le moteur Rust.', 'Invalid extent for the Rust engine.'],
  ['Résolution moteur invalide (64–1024).', 'Invalid engine resolution (64–1024).'],
  ['Résolution moteur invalide (64–2048).', 'Invalid engine resolution (64–2048).'],
  ['Étendue moteur Rust invalide (500–100000 m).', 'Invalid Rust engine extent (500–100000 m).'],
  ['Les moteurs neuronaux actuels nécessitent WebGPU ou un service GPU local. Le relief procédural fonctionne sur CPU.', 'The current neural engines require WebGPU or a local GPU service. Procedural terrain runs on the CPU.'],
  ['Conditionnement du relief avant drainage…', 'Conditioning the terrain before drainage…'],
  ['Hydrologie vectorielle · bilan hydrique, lacs et cours d’eau…', 'Vector hydrology · water budget, lakes and streams…'],
  ['Hydrologie Rust · préparation du drainage…', 'Rust hydrology · preparing drainage…'],
  ['Hydrologie Rust · rivières, lacs et érosion…', 'Rust hydrology · rivers, lakes and erosion…'],
  ['Routage des routes entre les sites conservés…', 'Routing roads between retained sites…'],
  ['Rust · placement des villes, puis des villages autour…', 'Rust · placing the towns, then the villages around them…'],
  ['Rust · évaluation des sites d’implantation régionaux…', 'Rust · evaluating regional settlement sites…'],
  ['Rust · routes entre les villes, puis vers les villages…', 'Rust · roads between the towns, then to the villages…'],
  ['Rust · projection des routes régionales et des franchissements…', 'Rust · projecting regional routes and crossings…'],
  ['Implantations et routes régionales prêtes', 'Regional settlements and roads ready'],
  ['Chargement des poids…', 'Loading model weights…'],
  ['Prêt', 'Ready'],
  ['Le moteur classique TypeScript prend en charge 600–40000 m. Choisissez Rust pour 500–100000 m.', 'The classic TypeScript engine supports 600–40,000 m. Select the Rust engine for 500–100,000 m.'],
  ['Le calcul CPU contredit les réglages GPU explicites du relief. Choisissez Automatique/GPU ou réinitialisez ces réglages.', 'CPU execution conflicts with explicit GPU terrain controls. Choose automatic/GPU or reset those controls.'],
  ['Le calcul GPU contredit l’échantillonnage CPU WASM explicite. Choisissez Automatique/CPU ou réinitialisez ce réglage.', 'GPU execution conflicts with explicit WASM CPU sampling. Choose automatic/CPU or reset the sampling control.'],
  ['La génération GPU du relief demande un échantillonnage GPU. Choisissez GPU FP32 ou réinitialisez le calcul de génération.', 'GPU terrain generation requires GPU sampling. Select GPU FP32 or reset generation compute.'],
  ['La génération native demande le moteur Rust local.', 'Native generation requires the local Rust backend.'],
  ['Cette famille de relief n’est pas disponible avec la génération neuronale.', 'This relief family is unavailable with neural generation.'],
  ['Le choix des checkpoints est disponible avec Python/CUDA. Le navigateur et le moteur neuronal Rust natif utilisent leur profil de modèles installé.', 'Checkpoint selection is available with Python/CUDA. Browser and native Rust neural generation use their installed model profile.'],
  ['Le moteur Rust n’a pas renvoyé le relief et le réseau hydrologique conservés.', 'The Rust adapter did not return the retained terrain and water network.'],
  ['Une vue complète et finie du terrain est nécessaire.', 'An entire finite terrain overview is required.'],
  ['Une position manuelle demande les coordonnées X et Y.', 'A manual place position needs both X and Y.'],
  ['Une position manuelle doit être à l’intérieur de la carte.', 'A manual place position must be inside the map.'],
  ['Adresse des modèles neuronaux absente.', 'Missing neural model URL.'],
  ['Vérification du runtime neuronal et des modèles disponibles…', 'Checking the neural runtime and available models…'],
  ['Initialisation du modèle neuronal…', 'Initializing the neural model…'],
  ['Initialisation du moteur Rust natif…', 'Initializing the native Rust engine…'],
  ['Initialisation du moteur Rust WASM…', 'Initializing the Rust WASM engine…'],
  ['Sortie moteur incomplète ou invalide.', 'The engine output is incomplete or invalid.'],
  ['Le moteur urbain Rust requiert une grille carrée.', 'The Rust urban engine requires a square grid.'],
  ['Le plan personnalisé TypeScript ne peut pas être traduit fidèlement vers Rust. Utilisez les paramètres Rust layout.phaseOverrides, ou le moteur urbain TypeScript.', 'The custom TypeScript plan cannot be faithfully translated to Rust. Use the Rust layout.phaseOverrides settings, or the TypeScript urban engine.'],
  ['Le mélange continu TypeScript ne correspond pas aux phases ou secteurs Rust. Choisissez phases ou secteurs.', 'The continuous TypeScript blend does not correspond to Rust phases or sectors. Choose phases or sectors.'],
  ['Le moteur maisons a changé de version. Régénérez les maisons du lieu avant une modification individuelle.', 'The house engine version has changed. Regenerate the settlement’s houses before editing an individual house.'],
  ['Le moteur Rust a renvoyé un plan urbain vide.', 'The Rust engine returned an empty urban plan.'],
  ['Sélectionnez le moteur urbain Rust pour ses étapes indépendantes.', 'Select the Rust urban engine to use its independent stages.'],
  ['Étape urbaine inconnue.', 'Unknown urban stage.'],
  ['Chargement du moteur urbain Rust natif…', 'Loading the native Rust urban engine…'],
  ['Chargement du moteur urbain Rust/WASM…', 'Loading the Rust/WASM urban engine…'],
  ['Rust · emprise, phases, quartiers, rues et îlots…', 'Rust · footprint, phases, quarters, streets and blocks…'],
  ['Rust · plan urbain réutilisé', 'Rust · urban plan reused'],
  ['Rust · découpage des parcelles et accès cadastraux…', 'Rust · parcel subdivision and cadastral access…'],
  ['Rust · fonctions, besoins, capacités et affectation des parcelles…', 'Rust · functions, demands, capacities and parcel allocation…'],
  ['Rust · domaines constructibles, accès et contraintes des maisons…', 'Rust · buildable domains, access and house constraints…'],
  ['Chargement du moteur Rust des maisons…', 'Loading the Rust house engine…'],
  ['Rust · plans sources des maisons avant les modifications individuelles…', 'Rust · baseline house plans before individual edits…'],
  ['Rust · maisons conservées réutilisées', 'Rust · retained houses reused'],
  ['Rust · maisons prêt', 'Rust · houses ready'],
  ['Rust · programme prêt', 'Rust · programme ready'],
  ['Rust · parcelles prêt', 'Rust · parcels ready'],
  ['Rust · plan prêt', 'Rust · plan ready'],
  ['Ce fichier contient une recette, sans territoire conservé à importer.', 'This file contains a recipe without a retained territory to import.'],
  ['Territoire importé sans recalcul du relief ni de l’hydrologie. Recette des peuplements conservée ; implantations, routes, villes et modifications géométriques à reconstruire.', 'Territory imported without recalculating terrain or hydrology. The settlement recipe is retained; rebuild sites, roads, towns and geometry edits.'],
  ['Type de composition inconnu.', 'Unknown composition type.'],
  ['Créez ou ouvrez d’abord le territoire qui recevra cette recette.', 'Create or open the territory that will receive this recipe first.'],
  ['Le moteur de génération a été interrompu.', 'The generation engine was interrupted.'],
  ['Le rendu de la carte a été interrompu.', 'Map rendering was interrupted.'],
  ['Un calcul est déjà en cours.', 'A computation is already running.'],
  ['Calcul annulé. La carte précédente est conservée.', 'Computation cancelled. The previous map is retained.'],
  ['Le rendu de la carte a dépassé 60 secondes.', 'Map rendering took longer than 60 seconds.'],
  ['Réglages de bâtiment invalides.', 'Invalid building settings.'],
  ['Nombre d’étages : 1 à 100.', 'Number of storeys: 1 to 100.'],
  ['Hauteur : 0,5 à 1 000 mètres.', 'Height: 0.5 to 1,000 metres.'],
  ['Forme de toit inconnue.', 'Unknown roof shape.'],
  ['Texte de bâtiment invalide.', 'Invalid building text.'],
  ['Emprise de bâtiment invalide.', 'Invalid building footprint.'],
  ['IndexedDB indisponible', 'IndexedDB unavailable'],
  ['Le cache est utilisé par un ancien onglet.', 'The cache is in use by an older tab.'],
  ['Écriture du cache interrompue.', 'Cache writing was interrupted.'],
  ['Région d’échantillonnage invalide.', 'Invalid sampling region.'],
  ['Sortie GPU non finie.', 'The GPU output contains non-finite values.'],
  ['Relief · Rust natif', 'Terrain · native Rust'],
  ['Relief et côtes calculés par le service Rust natif ; surface conservée pour le rendu GPU et l’eau.', 'Terrain and coasts computed by the native Rust service; the surface is retained for GPU rendering and water.'],
  ['Heightmap éditée → érosion Rust, sans nouvelle génération.', 'Edited heightmap → Rust erosion, without generating new terrain.'],
  ['Heightmap éditée conservée, sans génération ni érosion.', 'Edited heightmap retained, without generation or erosion.'],
  ['Masques de zones → soulèvement, bruits, crêtes et érosion Rust.', 'Zone masks → uplift, noise, ridges and Rust erosion.'],
  ['Neuronal WASM · transfert des poids vers le GPU', 'Neural WASM · transferring weights to the GPU'],
  ['Neuronal WASM · calcul coarse → base → decoder', 'Neural WASM · computing coarse → base → decoder'],
  ['Neuronal Python · calcul PyTorch/CUDA', 'Neural Python · computing with PyTorch/CUDA'],
  ['Python/CUDA pret ; poids charges au premier calcul', 'Python/CUDA ready; weights load on the first computation'],
  ['Python : chargement des modeles PyTorch sur CUDA', 'Python: loading PyTorch models on CUDA'],
  ['Python : Coarse2 -> flow résiduel 8k -> décodeur', 'Python: Coarse2 -> 8k residual flow -> decoder'],
  ['Python : coarse -> base -> decoder sur CUDA', 'Python: coarse -> base -> decoder on CUDA'],
  ['Python/CUDA pret ; GPU libere', 'Python/CUDA ready; GPU released'],
  ['Python/CUDA pret', 'Python/CUDA ready'],
  ['Moteur Rust local inaccessible.', 'The local Rust engine is unreachable.'],
  ['Moteur Rust local ancien : reconstruisez le moteur local puis rechargez la page pour activer les villes et les maisons.', 'The local Rust engine is outdated: rebuild it and reload the page to enable towns and houses.'],
  ['Actualisez le moteur Rust local : cette demande contient des poses natives précalculées que cet ancien moteur ne sait pas vérifier.', 'Update the local Rust engine: this request contains precomputed native poses that the outdated engine cannot verify.'],
  ['Actualisez le moteur Rust local pour activer les plans architecturaux compacts et leur catalogue.', 'Update the local Rust engine to enable compact architectural plans and their catalogue.'],
  ['Actualisez le moteur Rust local pour choisir une culture architecturale indépendante.', 'Update the local Rust engine to choose an independent architectural culture.'],
  ['Actualisez le moteur Rust local pour mélanger les styles de maisons.', 'Update the local Rust engine to mix house styles.'],
  ['Actualisez le moteur Rust local pour adapter les bâtiments à leurs parcelles.', 'Update the local Rust engine to fit buildings to their parcels.'],
  ['Ce moteur Rust doit être actualisé pour réutiliser les paramètres du modèle de bâtiment.', 'Update this Rust engine to reuse building template settings.'],
  ['Moteur natif inaccessible pour les assemblages.', 'The native engine is unreachable for assemblies.'],
  ['Les poses natives précalculées nécessitent la route de plans architecturaux.', 'Precomputed native poses require the architectural plans route.'],
  ['Module maisons ancien : reconstruisez-le puis rechargez pour réutiliser un modèle de bâtiment.', 'The house module is outdated: rebuild it and reload to reuse a building template.'],
  ['Module maisons ancien : reconstruisez-le puis rechargez pour vérifier les poses natives précalculées.', 'The house module is outdated: rebuild it and reload to verify precomputed native poses.'],
  ['Module d’architecture ancien. Reconstruisez le module maisons puis rechargez.', 'The architecture module is outdated. Rebuild the house module and reload.'],
  ['Moteur local inaccessible pour qualifier la génération architecturale.', 'The local engine is unreachable for checking architectural generation capabilities.'],
  ['Statut natif invalide ; aucune génération de remplacement.', 'Invalid native status; no replacement generation was performed.'],
  ['Catalogue de capacités du module maisons invalide.', 'Invalid house module capability catalogue.'],
  ['Réponse terrain locale incomplète.', 'Incomplete local terrain response.'],
  ['En-tête terrain local invalide.', 'Invalid local terrain header.'],
  ['Raster terrain local incomplet.', 'Incomplete local terrain raster.'],
  ['Le sampler natif requiert le profil local.', 'The native sampler requires the local profile.'],
  ['Surface native 1024² absente.', 'Missing native 1024² surface.'],
  ['Le service Python ouvert précède les masques de zones. Relancez npm run neural:python, puis régénérez.', 'The running Python service predates zone masks. Restart npm run neural:python, then regenerate.'],
  ['Le moteur natif nécessite le profil Local et son service Rust.', 'The native engine requires the Local profile and its Rust service.'],
  ['Les ressources neuronales nécessitent HTTP ou HTTPS. Ouvrez l’atelier depuis son serveur local.', 'Neural runtime assets require HTTP or HTTPS. Open the workshop through its local server.'],
  ['Le neuronal WASM nécessite WebGPU sur HTTPS ou localhost.', 'Neuronal WASM requires WebGPU on HTTPS or localhost.'],
  ['Modèles neuronaux absents : lancez npm run wasm:neural.', 'Neural models missing: run npm run wasm:neural.'],
  ['Adresse du runtime neuronal navigateur absente.', 'Neural browser runtime URL missing.'],
  ['Surface neuronale WASM invalide.', 'Invalid WASM neural surface.'],
  ['Adresse du runtime de conditionnement neuronal absente.', 'Neural conditioning runtime URL missing.'],
  ['Service neuronal : surface incomplète ou invalide', 'Neural service: incomplete or invalid surface'],
  ['Service neuronal obsolète : relancez « npm run neural:serve » pour appliquer le croquis modifié.', 'Outdated neural service: restart “npm run neural:serve” to apply the edited sketch.'],
  ['Limites SVG de l’export invalides', 'Invalid SVG export bounds'],
  ['Dimensions PNG invalides', 'invalid PNG dimensions'],
  ['Contexte Canvas PNG indisponible', 'no PNG canvas context'],
  ['Le worker PNG s’est arrêté pendant la préparation des pixels', 'PNG worker stopped while preparing pixels'],
  ['Délai d’encodage PNG dépassé', 'PNG encoding timed out'],
  ['Échec du worker PNG', 'PNG worker failed'],
  ['Échec de l’encodage PNG', 'PNG encoding failed'],
  ['Impossible de décoder l’image SVG', 'could not decode the SVG image'],
  ['Échec de lecture', 'read failed'],
  ['Le fichier n’est pas une image', 'not an image'],
  ['Image vide', 'empty image'],
  ['Canvas indisponible', 'no canvas'],
  ['Étages hors plage de cette recette', 'Floors outside this recipe’s allowed range'],
  ['Aucun accès libre de la maison à la façade déclarée.', 'No unobstructed planning connection from building to declared frontage.'],
  ['Créez d’abord le territoire.', 'Create the territory first.'],
  ['Préparation du calcul…', 'Preparing computation…'],
  ['Dessin de la carte…', 'Drawing the map…'],
  ['Préparation de la scène et dessin dans le worker de rendu…', 'Preparing the scene and drawing in the render worker…'],
  ['Réglages modifiés · prêts à générer', 'Settings changed · ready to generate'],
  ['Tout le parcours, en un clic', 'The complete workflow, in one click'],
  ['Nouveaux réglages à générer', 'New settings to generate'],
  ['Topographie · relief & milieux naturels', 'Topography · terrain & natural environments'],
  ['Du territoire à ses habitants', 'From the land to its inhabitants'],
  ['La région avant les villes', 'The region before towns'],
  ['Sélectionnez un lieu pour le construire ou affiner ses paramètres. Activez l’inspection et zoomez pour choisir une maison.', 'Select a settlement to build it or refine its settings. Enable inspection and zoom in to choose a house.'],
  ['Le paysage est prêt. Passez aux peuplements pour implanter les lieux et tracer leurs routes.', 'The landscape is ready. Continue to Settlements to place sites and route their roads.'],
  ['Maison modifiée et conservée dans le projet.', 'House edited and retained in the project.'],
  ['Dernière modification annulée.', 'Last edit undone.'],
  ['Attente annulée. La carte précédente est conservée ; le service local peut terminer son calcul en arrière-plan.', 'Waiting cancelled. The previous map is retained; the local service may finish its computation in the background.'],
  ['Aucune géométrie à cet endroit. Construisez d’abord cette étape.', 'No geometry at this location. Build this stage first.'],
  ['Sélectionnez un lieu ou une maison. Zoomez pour accéder aux bâtiments.', 'Select a settlement or a house. Zoom in to access buildings.'],
  ['Recette appliquée. Lancez la génération souhaitée.', 'Recipe applied. Start the generation you need.'],
  ['Lecture & préparation du projet…', 'Reading and preparing the project…'],
  ['Recette chargée. Créez la région pour la reconstruire.', 'Recipe loaded. Create the region to rebuild it.'],
  ['Heightmap prête. Ajustez les altitudes puis créez la topographie.', 'Heightmap ready. Adjust elevations, then create the topography.'],
  ['Préparation des couches de la carte…', 'Preparing map layers…'],
  ['Export téléchargé.', 'Export downloaded.'],
  ['Détection des moteurs…', 'Detecting engines…'],
  ['Aucun avertissement de génération.', 'No generation warnings.'],
  ['Les valeurs absentes héritent de la recette du lieu. Le placement natif détermine son orientation depuis les accès de la parcelle.', 'Missing values inherit from the settlement recipe. Native placement determines orientation from parcel access.'],
  ['Les poids du modèle sont chargés lors de la première génération. Leur disponibilité est vérifiée par le moteur.', 'Model weights load during the first generation. The engine checks their availability.'],
  ['Le service Rust local calcule le relief ; le résultat exact revient dans la carte.', 'The local Rust service computes terrain; its exact result is returned to the map.'],
  ['Relief Rust sur CPU/WASM ou GPU WebGPU dans le navigateur.', 'Rust terrain on CPU/WASM or WebGPU in the browser.'],
  ['Le moteur classique travaille sur CPU dans un worker.', 'The classic engine runs on the CPU in a worker.'],
  ['Ouvrez le site via http://127.0.0.1:5174/v2.html : les ressources neuronales nécessitent HTTP ou HTTPS.', 'Open the site through http://127.0.0.1:5174/v2.html: neural runtime assets require HTTP or HTTPS.'],
  ['L’entrée du parent natif dépasse les budgets de transport prévus ; l’appel complet est refusé.', 'Native parent input exceeds scoped transport budgets; complete call refused.'],
  ['L’entrée de l’assemblage natif dépasse 32 Mio.', 'Native assembly input exceeds 32 MiB.'],
  ['L’entrée de la session parent native dépasse les limites de transport ; l’appel complet est refusé.', 'Native parent session input exceeds transport limits; complete call refused.'],
  ['Réponse de session parent native vide.', 'Empty native parent session response.'],
  ['La sortie de la session parent native dépasse 64 Mio.', 'Native parent session output exceeds64MiB.'],
  ['L’export de session parent native est indisponible.', 'Native parent session export is unavailable.'],
  ['Fin inattendue du JSON', 'Unexpected end of JSON input'],
  ['Impossible de contacter le service', 'Failed to fetch'],
  ['Échec du chargement', 'Load failed'],
  ['Erreur réseau lors du chargement de la ressource.', 'NetworkError when attempting to fetch resource.'],
  ['L’opération a été annulée.', 'The operation was aborted.'],
  ['L’opération a été interrompue faute de réponse.', 'The operation was aborted due to timeout'],
  ['Délai d’attente dépassé', 'signal timed out'],
  ['Villes voisines : l’enceinte n’est pas élevée, son tracé traverserait les terres d’une ville voisine.', 'Neighbouring towns: the enclosure is not raised, its circuit would cross the land of a neighbouring town.'],
];

const frenchToEnglish = new Map<string, string>(entries);
const englishToFrench = new Map<string, string>(entries.map(([fr, en]) => [en, fr]));

/** `fixed` holds the text before the first slot, after the last one and the longest between two: most messages are told apart by them, so a pattern is built for the first message that has them all. */
type Template = { source: string; target: string; fixed: { head: string; tail: string; middle: string }; compiled?: { pattern: RegExp; keys: string[] } };
const numericSlots = new Set(['count', 'index', 'done', 'total', 'quarters', 'parcels', 'buildings', 'placed', 'built', 'population', 'extent', 'seconds', 'size', 'min', 'max', 'factor', 'status']);
const numberPattern = '[-+]?\\p{Nd}[\\p{Nd} \\u00a0\\u202f.,\\u066b\\u066c]*(?:[eE][-+]?\\d+)?';
export function fixedText(source: string): Template['fixed'] {
  const parts = source.split(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/), between = parts.slice(1, -1);
  return { head: parts[0], tail: parts.length > 1 ? parts[parts.length - 1] : '', middle: between.reduce((a, b) => (b.length > a.length ? b : a), '') };
}
export const mayMatch = (fixed: Template['fixed'], message: string): boolean => message.startsWith(fixed.head) && message.endsWith(fixed.tail) && message.includes(fixed.middle);
const template = (source: string, target: string): Template => ({ source, target, fixed: fixedText(source) });
function matchTemplate(template: Template, message: string): Record<string, string> | null {
  if (!mayMatch(template.fixed, message)) return null;
  const { pattern, keys } = (template.compiled ??= compileTemplate(template.source)), match = pattern.exec(message);
  return match && Object.fromEntries(keys.map((key, index) => [key, match[index + 1]]));
}
function compileTemplate(source: string): { pattern: RegExp; keys: string[] } {
  const keys: string[] = [];
  const token = /\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g;
  let start = 0, pattern = '';
  for (const match of source.matchAll(token)) {
    pattern += escapeRegex(source.slice(start, match.index));
    const capture = numericSlots.has(match[1]) ? numberPattern : match[1] === 'request' ? '(?:main/)?layout-[A-Za-z0-9:/_.-]+' : '[\\s\\S]*?';
    pattern += `(${capture})`; keys.push(match[1]); start = match.index! + match[0].length;
  }
  pattern += escapeRegex(source.slice(start));
  return { pattern: new RegExp('^' + pattern + '$', 'u'), keys };
}
function escapeRegex(value: string): string { return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** Only the named message slots below are variable. Their contents are retained verbatim. */
const templatePairs: readonly (readonly [string, string])[] = [
  ["Service Rust local · calcul du champ physique {size} × {total}", "Local Rust service · computing the {size} × {total} physical field"],
  ["Rust/WASM · champ physique {size} × {total}", "Rust/WASM · {size} × {total} physical field"],
  ["Rust/WASM · source physique {size}² à {spacing} m", "Rust/WASM · {size}² physical source at {spacing} m"],
  ["Source {size}² : le coût fixe du GPU dépasse le calcul CPU estimé.", "Source {size}²: the fixed GPU cost exceeds the estimated CPU compute."],
  ["{reason} Génération Rust CPU à {spacing} m…", "{reason} Rust CPU generation at {spacing} m…"],
  ["Génération GPU limitée à {max}² cellules ; pas demandé {spacing} m ({size}²). Choisissez CPU ou natif.", "GPU generation is limited to {max}² cells; requested spacing {spacing} m ({size}²). Choose CPU or native."],
  ["{version} · préréglage compact · grille {size}² · {climate} · Phasor actif.", "{version} · compact preset · {size}² grid · {climate} · Phasor enabled."],
  ["{version} · préréglage compact · grille {size}² · {climate} · Phasor désactivé.", "{version} · compact preset · {size}² grid · {climate} · Phasor disabled."],
  ["{version} · Rust CPU + Phasor scalaire · {climate} ; topographie indépendante du GPU.", "{version} · Rust CPU + scalar Phasor · {climate}; GPU-independent topography."],
  ["Rust natif · échantillonnage du relief {size} × {total}…", "Native Rust · sampling the terrain {size} × {total}…"],
  ["Terminé en {seconds} s · relief {backend}", "Finished in {seconds} s · relief {backend}"],
  ["{count} demande(s) de construction refusée(s) par le moteur : consultez le rapport du lieu.", "{count} construction request(s) refused by the engine: see the settlement report."],
  ["{count} construction(s) refusée(s). Le rapport de chaque lieu explique les contraintes.", "{count} construction(s) refused. Each settlement report explains the constraints."],
  ["Échec : {message}", "Failed: {message}"],
  ["Bâtiments isolés · {count}", "Isolated buildings · {count}"],
  ['Population cible non atteinte : {achieved}/{target} habitants.', 'Population target not reached: {achieved}/{target} inhabitants.'],
  ['Villes voisines : l’enceinte n’est pas élevée, son tracé traverserait les terres de {name}.', 'Neighbouring towns: the enclosure is not raised, its circuit would cross the land of {name}.'],
  ['Villes voisines : il ne reste aucune terre libre à côté de {name} ; la ville est annoncée vide.', 'Neighbouring towns: no free land is left beside {name}; the town is announced empty.'],
  ['Villes voisines : les terres de {name} limitent cette ville ; {done} ménages logés sur {total}.', 'Neighbouring towns: the land of {name} limits this town; {done} of {total} households housed.'],
  ['Moteur Rust/WASM · {done} / {total} Mio reçus','Rust/WASM engine · {done} / {total} MiB received'],
  ['Moteur Rust/WASM · {done} Mio reçus','Rust/WASM engine · {done} MiB received'],
  ['Chargement du moteur Rust/WASM impossible : HTTP {status}.','Rust/WASM engine download failed: HTTP {status}.'],
  ['GPU · shaders d’érosion prêts {done}/{total}','GPU · erosion shaders ready {done}/{total}'],
  ['GPU · encodage de {done} cycles de relief et {total} passes d’érosion…','GPU · encoding {done} terrain cycles and {total} erosion passes…'],
  ['GPU · échantillonnage du relief {size} × {total}…','GPU · sampling the terrain {size} × {total}…'],
  ['CPU · échantillonnage du relief {size} × {total}…','CPU · sampling the terrain {size} × {total}…'],
  ['Lieu inconnu : {id}', 'Unknown settlement: {id}'],
  ['Le moteur Rust n’a pas renvoyé {field}.', 'The Rust engine did not return {field}.'],
  ['{name} : plan, rues, parcelles et bâtiments…', '{name}: plan, streets, parcels and buildings…'],
  ['Lieu {done}/{total} ({name})', 'Settlement {done}/{total} ({name})'],
  ['Rust · composition urbaine… ({name})', 'Rust · urban composition… ({name})'],
  ['Lieux prêts : {done}/{total}', 'Settlements ready: {done}/{total}'],
  ['Rust · maisons sources {done}/{total}…', 'Rust · baseline houses {done}/{total}…'],
  ['Rust · maisons {done}/{total}…', 'Rust · houses {done}/{total}…'],
  ['Relief terminé · {backend} · hydrologie et biomes ensuite', 'Terrain complete · {backend} · hydrology and biomes next'],
  ['Relief et eau terminés · {backend} · biomes ensuite', 'Terrain and water complete · {backend} · biomes next'],
  ['Neuronal WASM · {model} · {size} Mo', 'Neural WASM · {model} · {size} MB'],
  ['Python : dernier calcul en echec : {reason}', 'Python: the last computation failed: {reason}'],
  ['Le calcul GPU demandé a échoué : {reason}. Choisissez CPU ou Automatique.', 'The requested GPU computation failed: {reason}. Choose CPU or Automatic.'],
  ['La génération GPU demandée a échoué : {reason}. Choisissez CPU ou Automatique.', 'The requested GPU generation failed: {reason}. Choose CPU or Automatic.'],
  ['Runtime neuronal non préparé ou inaccessible. Depuis web/, lancez npm run prepare:v2 -- --neural (checkout ../infinite_map complet requis), puis reconstruisez la distribution. {reason}', 'The neural runtime is not prepared or is unreachable. From web/, run npm run prepare:v2 -- --neural (a complete ../infinite_map checkout is required), then rebuild the distribution. {reason}'],
  ['Recette des peuplements importée sur le territoire actuel. Implantations, routes et villes à reconstruire ; {count} modification(s) géométrique(s) non fusionnée(s).', 'Settlement recipe imported onto the current territory. Rebuild sites, roads and towns; {count} geometry edit(s) were not merged.'],
  ['{field} : valeur inconnue.', '{field}: unknown value.'],
  ['{field} : nombre attendu entre {min} et {max}.', '{field}: expected a number between {min} and {max}.'],
  ['{field} : booléen attendu.', '{field}: expected a boolean.'],
  ['Paramètre manquant : {field}', 'Missing setting: {field}'],
  ['Grille {field} incompatible.', 'Incompatible {field} grid.'],
  ['Grille {field} non finie.', 'The {field} grid contains non-finite values.'],
  ['Champ {field} incompatible.', 'Incompatible {field} field.'],
  ['Érosion GPU non convergée ({count} cellules/étapes, budget ×{factor}).', 'GPU erosion did not converge ({count} cells/steps, budget ×{factor}).'],
  ['Impossible de télécharger les poids {name} : HTTP {status}', 'Cannot download {name} weights: HTTP {status}'],
  ['Modèle {name} invalide : échec du contrôle d’intégrité.', 'Invalid {name} model: integrity check failed.'],
  ['Runtime neuronal indisponible : lancez npm run wasm:neural. {reason}', 'Neural runtime unavailable: run npm run wasm:neural. {reason}'],
  ['Service neuronal inaccessible ({server}) : lancez « npm run {command} » depuis web/', 'Neural service unreachable ({server}): run “npm run {command}” from web/'],
  ['Service neuronal : {reason}', 'Neural service: {reason}'],
  ['Moteur ancien : capabilities {capabilities} requises ; aucun appel d’assemblage effectué.', 'Outdated engine: capabilities {capabilities} required; no assembly call was performed.'],
  ['Module maisons ancien : {capabilities} requis ; aucun appel d’assemblage effectué.', 'Outdated house module: {capabilities} required; no assembly call was performed.'],
  ['Contrat natif incohérent : {capability} attendu ; aucune lecture/assemblage effectué.', 'Inconsistent native contract: expected {capability}; no reading or assembly was performed.'],
  ['{extent} km de côté · selon les peuplements demandés', '{extent} km per side · adapted to the requested settlements'],
  ['{extent} km de côté · fenêtre native du modèle', '{extent} km per side · native model window'],
  ['{extent} km de côté · étendue imposée', '{extent} km per side · fixed extent'],
  ['Début : {action} · graine {seed}', 'Started: {action} · seed {seed}'],
  ['Carte prête · {seconds} s', 'Map ready · {seconds} s'],
  ['Terminé en {seconds} s · relief {terrain} · villes {urban}', 'Completed in {seconds} s · terrain {terrain} · towns {urban}'],
  ['Terminé en {seconds} s · relief {terrain}', 'Completed in {seconds} s · terrain {terrain}'],
  ['Échec : {reason}', 'Failed: {reason}'],
  ['{count} modification(s) ne correspondent plus à leur bâtiment d’origine.', '{count} edit(s) no longer match their original building.'],
  ['{count} demande(s) de construction refusée(s) par le moteur : consultez le rapport du lieu.', '{count} building request(s) refused by the engine: see the settlement report.'],
  ['{count} construction(s) refusée(s). Le rapport de chaque lieu explique les contraintes.', '{count} building(s) refused. Each settlement report explains the constraints.'],
  ['{placed} lieux implantés · {built} construits', '{placed} settlements placed · {built} built'],
  ['{count} cours d’eau', '{count} watercourses'],
  ['{count} peuplements', '{count} settlements'],
  ['{population} hab. · {archetype}', '{population} people · {archetype}'],
  ['{population} habitants · {archetype}', '{population} inhabitants · {archetype}'],
  ['Territoire › {name}', 'Territory › {name}'],
  ['Hériter · {culture}', 'Inherit · {culture}'],
  ['{quarters} quartiers · {parcels} parcelles · {buildings} bâtiments', '{quarters} quarters · {parcels} parcels · {buildings} buildings'],
  ['Rapport du moteur · {count} refus', 'Engine report · {count} refusals'],
  ['Étape : {stage} · {backend}. {count} demande(s) de maison recalculée(s) au dernier passage.', 'Stage: {stage} · {backend}. {count} house request(s) recomputed in the last run.'],
  ['Identifiant : {id}. Réglez la recette, les matériaux, le toit, les étages, les pièces ou la variation. Les étapes du terrain et du cadastre sont conservées.', 'Identifier: {id}. Adjust the recipe, materials, roof, storeys, rooms or variation. Terrain and cadastral stages are retained.'],
  ['Identifiant du moteur : {id}', 'Engine identifier: {id}'],
  ['Maison {index}', 'House {index}'],
  ['Maison {request}', 'House {request}'],
  ['Quartier {index}', 'Quarter {index}'],
  ['Parcelle {index}', 'Parcel {index}'],
  ['Import {scope} : {name}', 'Import {scope}: {name}'],
  ['Export : {format}', 'Export: {format}'],
  ['Export PNG : {phase}', 'PNG export: {phase}'],
  ['Heightmap 16 bits : noir {min} m, blanc {max} m. Projet JSON pour conserver FP32.', '16-bit heightmap: black {min} m, white {max} m. Use a JSON project to retain FP32.'],
  ['Terminé en {seconds} s · relief {backend} · villes {urban}', 'Finished in {seconds} s · relief {backend} · cities {urban}'],
  ['{kind} · {count} bâtiments · {residents} habitants', '{kind} · {count} buildings · {residents} inhabitants'],
  ...engineRuntimeTemplates,
];
// A headline may already be in the selected language while its nested engine
// error is not (for example an English “Failed:” around a French Rust error).
const toEnglish = [...templatePairs.map(([fr, en]) => template(fr, en)), ...templatePairs.map(([, en]) => template(en, en))];
const toFrench = [...templatePairs.map(([fr, en]) => template(en, fr)), ...templatePairs.map(([fr]) => template(fr, fr))];
const localizedTemplates = new Map<string, Template[]>();
/** The templates of a language, prepared when it is first shown. */
function templatesOf(language: Exclude<RuntimeLanguage, 'en' | 'fr'>): Template[] {
  let known = localizedTemplates.get(language);
  if (!known) {
    const dictionary = localeMessages[language];
    localizedTemplates.set(language, (known = templatePairs.flatMap(([fr, en]) => [template(fr, dictionary[en] ?? en), template(en, dictionary[en] ?? en)])));
  }
  return known;
}

// These are validation labels, not values or object keys in a generation recipe.
const fieldLabels = new Map<string, string>([
  ['routes', 'roads'], ['type de site', 'site type'], ['parcours', 'workflow'],
  ['châteaux', 'castles'], ['lacs', 'lakes'], ['taille', 'size'], ['étalement', 'sprawl'],
  ['niveau marin', 'sea level'], ['amplitude heightmap', 'heightmap amplitude'],
  ['niveau marin heightmap', 'heightmap sea level'], ['largeur heightmap', 'heightmap width'],
  ['hauteur heightmap', 'heightmap height'], ['étendue', 'extent'], ['nombre de lieux', 'settlement count'],
  ['génération', 'generation'], ['calcul', 'computation'], ['moteur', 'engine'], ['source de relief', 'terrain source'],
  ['résolution moteur', 'engine resolution'], ['érosion moteur', 'engine erosion'], ['style de carte', 'map style'],
  ['moteur urbain', 'urban engine'], ['étape urbaine', 'urban stage'], ['étape urbaine locale', 'local urban stage'],
  ['taille de carte', 'map size'], ['largeur de grille', 'grid width'], ['hauteur de grille', 'grid height'],
  ['coordonnée x', 'x coordinate'], ['coordonnée y', 'y coordinate'],
  ['résolution height', 'height resolution'], ['résolution slope', 'slope resolution'], ['résolution flow', 'flow resolution'],
]);
const frenchFieldLabels = new Map([...fieldLabels].map(([fr, en]) => [en, fr]));

function translateLine(message: string, language: RuntimeLanguage): string {
  message = engineRuntimeAliases.get(message) ?? message;
  // The local service and WASM can be updated independently of the interface.
  const roads = /^(\d+) settlements unreachable — no road access$/.exec(message);
  if (roads) message = roads[1] === '1' ? '1 settlement is unreachable by road' : `${roads[1]} settlements are unreachable by road`;
  // Only machine-readable envelopes: arbitrary names followed by a colon are not wrappers.
  const envelope = /^(\[[a-z_][a-z0-9_-]*\]\s+|[a-z_][a-z0-9_]*: )([\s\S]+)$/u.exec(message);
  if (envelope) {
    const translated = translateLine(envelope[2], language);
    if (translated !== envelope[2]) return envelope[1] + translated;
  }
  if (language !== 'en' && language !== 'fr') {
    const dictionary = localeMessages[language];
    const english = frenchToEnglish.get(message) ?? message;
    if (dictionary[english]) return dictionary[english];
    const error = /^(Error|TypeError|RangeError|AbortError|DOMException):\s+([\s\S]+)$/u.exec(message);
    if (error) return `${error[1]}: ${translateLine(error[2], language)}`;
    const cached = /^([\s\S]+) · (memory|disk|miss)$/u.exec(message);
    if(cached)return `${translateLine(cached[1],language)} · ${cached[2]}`;
    for (const template of templatesOf(language)) {
      const values = matchTemplate(template, message);
      if (!values) continue;
      for (const key of ['reason', 'message', 'error', 'why', 'prefix', 'rest', 'detail', 'e']) if (values[key]) values[key] = translateLine(values[key], language);
      if (values.field) values.field = dictionary[fieldLabels.get(values.field) ?? values.field] ?? fieldLabels.get(values.field) ?? values.field;
      return template.target.replace(/\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (_placeholder, key: string) => values[key]);
    }
    return translateLine(message, 'en');
  }
  const dictionary = language === 'en' ? frenchToEnglish : englishToFrench;
  const exact = dictionary.get(message);
  if (exact !== undefined) return exact;
  // Error objects are often converted to String() by file and renderer boundaries.
  const error = /^(Error|TypeError|RangeError|AbortError|DOMException):\s+([\s\S]+)$/u.exec(message);
  if (error) return `${error[1]}: ${translateLine(error[2], language)}`;
  const cached = /^([\s\S]+) · (memory|disk|miss)$/u.exec(message);
  if (cached) {
    const headline = translateLine(cached[1], language);
    if (headline !== cached[1]) return `${headline} · ${cached[2]}`;
  }
  for (const template of language === 'en' ? toEnglish : toFrench) {
    const values = matchTemplate(template, message);
    if (!values) continue;
    if (values.field) values.field = (language === 'en' ? fieldLabels : frenchFieldLabels).get(values.field) ?? values.field;
    for (const key of ['reason', 'message', 'error', 'why', 'prefix', 'rest', 'detail', 'e']) if (values[key]) values[key] = translateLine(values[key], language);
    // French elision before a name that starts with a vowel or an h (taken as mute): « les terres d’Aubeville ».
    return template.target.replace(/(\bde )?\{([a-zA-Z_][a-zA-Z0-9_]*)\}/g, (_placeholder, de: string | undefined, key: string) =>
      de && language === 'fr' && /^[aeiouyhàâäéèêëîïôöùûüÿæœ]/iu.test(values[key]) ? `d’${values[key]}` : (de ?? '') + values[key]);
  }
  return message;
}

/** The lines translated of late: a panel built again asks for the same ones, and each is held against every template. */
const lately = new Map<string, string>();
const LATELY_KEPT = 4000;
/** The table of a language has just come. */
export const forgetRuntimeMessages = (): void => lately.clear();

/** Translate presentation text only. Keep the original message in stored evidence and snapshots. */
export function translateRuntimeMessage(message: string, language: RuntimeLanguage = 'en'): string {
  if (!message) return message;
  const key = `${language}:${message}`,
    known = lately.get(key);
  if (known !== undefined) return known;
  const translated = translateLines(message, language);
  if (lately.size >= LATELY_KEPT) lately.clear();
  lately.set(key, translated);
  return translated;
}
function translateLines(message: string, language: RuntimeLanguage): string {
  // Preserve stack traces and source line endings while translating each known headline.
  return message.split(/(\r?\n)/u).map(line => /^(?:\r?\n)$/u.test(line) ? line : translateLine(line, language)).join('');
}

/** Label unknown scientific diagnostics explicitly instead of inventing a translation. */
export function runtimeDiagnosticLabel(language: RuntimeLanguage = 'en'): string {
  const source = 'Engine diagnostic (source text)';
  return language === 'fr' ? 'Diagnostic du moteur (texte source)' : language === 'en' ? source : localeMessages[language][source] ?? source;
}

/** Exposed for catalogue validation; no execution state or map data enters the dictionaries. */
export const RUNTIME_MESSAGE_COUNT = entries.length;

/** Read-only list of the English runtime sources (exact messages and templates), for coverage checks. */
export function runtimeEnglishSources(): string[] { return [...entries.map(([, en]) => en), ...templatePairs.map(([, en]) => en)]; }

/** Complete bilingual declarations for static engine/bridge coverage (slots remain symbolic). */
export function runtimeMessagePairs(): readonly (readonly [string, string])[] {
  return [...entries, ...templatePairs, ...[...engineRuntimeAliases].map(([raw, clean]) => [raw, frenchToEnglish.get(clean) ?? clean] as const)];
}
