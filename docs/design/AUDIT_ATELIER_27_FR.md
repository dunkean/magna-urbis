# Audit des bâtiments et de l’atelier · 30 décembre 2026

Référence de génération `87b153b0d`. Vérifications locales avant assemblage avec les autres évolutions de la V2. Les mesures portent sur le pilote des bâtiments. Aucun changement de végétation.

## Tirage et édition

Le coût le plus évitable venait de la modification d’une seule maison après un tirage de ville. Chaque voisin recevait à nouveau le même tirage. Le pilote conserve maintenant le tirage initial et la dernière variante par bâtiment source et par parcelle. Une nouvelle graine, le niveau de richesse, les choix de matériaux ou un nouveau découpage réévaluent les éléments concernés. Le cache repose sur les identités des instantanés natifs immuables. Modifier leurs objets en place invaliderait cette hypothèse.

Le moteur calcule le centre secondaire d’une parcelle après échec des trois premiers essais. Les parcelles convexes sans trou admettent un contrôle direct par demi-plans. Les contacts et les parcelles complexes gardent le calcul polygonal. Les recherches d’îlot ou de quartier sont limitées aux portées utilisées et réutilisées sur les mêmes géométries.

Le calcul des plans réutilise les emprises et le graphe déjà vérifiés. Les raccords ouverts se cherchent dans leur zone et les contrôles d’escalier écartent les emprises disjointes. Un escalier proposé à partir du niveau supérieur ne doit pas créer un départ dans une chambre conservée. Les avis de circulation sont actualisés après un nouveau parcours.

Le journal annule les propositions et imports devenus caducs. Les planches détachent les gestionnaires de tâches terminées, libèrent les vues à la fermeture et ne mesurent la position des vignettes en attente qu’à la disponibilité d’un worker. La clé distingue aussi le terrain et sa configuration.

## Mesures CPU

Depuis `web`, après préparation des modules WASM du pilote, exécuter `node scripts/atelier_pilot_catalogue.mjs --performance`. Pour inclure la ville, fournir en argument supplémentaire un instantané JSON natif contenant les sites, découpages et parcelles. Le fichier local de cette passe est `out/atelier/scene25.json`. Les binaires et la scène volumineuse ne sont pas suivis dans Git.

Même WASM, quatre processeurs logiques, trois échauffements par fonction, cinq graines répétées trois fois, aucune proposition rejetée sur 45. La scène européenne de 923 bâtiments inclut 59 substitutions atelier au premier tirage. Cinq reconstructions à froid du cache de placement, cinq tirages globaux, vingt éditions individuelles. Contrôle du changement de graine de la cible et de toutes les emprises voisines hors chronométrage. La copie de la scène, le calcul du terrain, la projection finale et le rendu ne sont pas inclus.

| Opération | Médiane avant → après (ms) | P95 avant → après (ms) |
| --- | ---: | ---: |
| Maison, enveloppe | 0,64 → 0,53 | 1,04 → 0,95 |
| Maison, plan | 21,99 → 17,13 | 111,38 → 114,32 |
| Caravansérail, enveloppe | 0,58 → 0,58 | 0,83 → 1,17 |
| Caravansérail, plan | 54,94 → 47,17 | 97,72 → 87,41 |
| Château, enveloppe | 1,06 → 0,98 | 1,57 → 2,29 |
| Château, plan | 198,29 → 168,49 | 396,02 → 345,38 |
| Ville, première substitution | 804,81 → 746,47 | 1 008,41 → 900,35 |
| Ville, nouveau tirage | 248,34 → 218,33 | 279,80 → 298,23 |
| Ville, édition après tirage | 268,31 → 12,90 | 309,79 → 29,39 |

La machine exécutait aussi des compilations. Les petits écarts et les P95 sur cinq ou quinze observations sont fragiles. Une première série a donné 197,57 → 8,88 ms pour l’édition individuelle. Le gain de cette opération se reproduit. Les tirages complets de grands intérieurs restent trop coûteux pour une génération systématique de toute la carte. Garder leur calcul à la demande. Les 59 substitutions reflètent le budget du pilote et les contraintes de parcelle.

## Rendu

Comparaison instrumentée sur la RTX 3090, un onglet Chrome à la fois, profil vierge, caravansérail initial, 1 540 × 940, 3D puis Ultra. Référence visuelle issue du pilote compilé sur le port 5323, version auditée sur 5324. Les compteurs WebGL2 couvrent le chargement et 26 déplacements de souris en rotation.

- 16 couches réservées au lieu de 128 pour sept dessins. En RGBA8 avec neuf niveaux, le stockage théorique de cet atlas passe de 42,67 à 5,33 Mio. La consommation totale de la carte graphique dépend des autres textures et tampons.
- 63 transferts au chargement sur les deux versions, aucun transfert supplémentaire en rotation. Les 52 appels de dessin pendant la rotation restent identiques. Les recherches de paramètres du shader pendant cette rotation passent de 390 à zéro.
- Retour vers Extra MU vérifié sur la version auditée. Deux suppressions de textures, aucune recharge de l’atlas. Le programme Ultra de la ville reçoit la hauteur des tuiles et des rondins.
- Les couches conservent leurs identifiants. Le passage de 16 à 32 est couvert par un test de contenu et de comptabilité GPU. Il reste un coût de recopie aux seuils de 16, 32 et 64. Aucun gain de fréquence d’images ne se déduit des seuls compteurs.

## Contrôles de régression

Vitest a validé 329 tests dans 44 fichiers puis 14 tests dans les deux fichiers retouchés, dont deux cas supplémentaires. Les tests ciblent notamment les tirages avec et sans cache, les contours concaves ou inversés, les annulations d’import et de calcul, les chambres et escaliers, le renouvellement des alertes, la libération des workers et la restauration de textures. Le build et les essais du pilote commun relèvent de la passe d’intégration.
