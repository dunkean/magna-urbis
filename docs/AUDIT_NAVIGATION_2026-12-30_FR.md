# Navigation dans le pilote local du 30 décembre 2026

Le principal problème observé est une pause isolée lorsque le moteur prépare de nouvelles textures pendant le mouvement. Une moyenne proche de 60 images/s peut la masquer. Le pilote réduit les attentes dans les deux parcours à longue portée. Les résultats restent variables en ville et au premier changement de vue.

## Comparaison des deux pilotes locaux

Chrome, ANGLE D3D11, RTX 3090, une page à la fois. Carte de 4 km, graine `noel-b`, vallée tempérée, ville de 5 200 habitants, Satellite, été, détail maximal et arbres Billboard. Chaque ligne correspond à un seul passage de 120 changements de caméra, après stabilisation et capture. L’angle pivote de part et d’autre de la direction initiale et le zoom varie de 34 % en orbite. En Marche, la caméra pivote de 1,5 radian de chaque côté du pont. La vue de ville suit la sortie de Marche.

Les chiffres donnent l’intervalle entre deux rappels d’animation du navigateur en millisecondes. Le 95e centile indique la valeur sous laquelle se trouvent 95 % des intervalles. Plus bas est préférable.

| Vue | Fenêtre | Portée des arbres | 95e centile avant → après | Plus long intervalle avant → après |
|---|---:|---:|---:|---:|
| Forêt | 1 920 × 1 080 | 600 m | 19,3 → 18,9 | 23,7 → 21,1 |
| Marche | 1 920 × 1 080 | 600 m | 24,0 → 22,2 | 252,3 → 360,0 |
| Ville | 1 920 × 1 080 | 600 m | 25,6 → 23,5 | 93,5 → 72,9 |
| Forêt | 2 560 × 1 440 | 5 km | 19,8 → 19,5 | 764,0 → 32,0 |
| Marche | 2 560 × 1 440 | 5 km | 20,1 → 19,5 | 129,4 → 27,2 |
| Ville | 2 560 × 1 440 | 5 km | 30,0 → 35,6 | 69,6 → 73,5 |

La comparaison porte sur les pilotes locaux Q et S, avant la dernière retouche du feuillage des haies et du bord des nuages. Elle ne permet pas de mesurer une régression par rapport à la production, d’isoler l’effet de la résolution de celui de la portée, ni de prédire les performances des cartes de 40 km. Le profilage du navigateur et les captures peuvent perturber les premières images. La vérification à 40 km concerne la couverture géométrique de l’horizon uniquement.

## Deux sources de blocage observées

1. **Allocation du sol.** Lors de l’ajout d’une page de terrain, le navigateur attendait le GPU pour relire la limite de filtrage anisotrope. Une première correction a déplacé l’attente vers la vérification des surfaces de travail du sol. Le moteur mémorise désormais la limite jusqu’à la perte du contexte WebGL. Quand le budget est dépassé, il laisse 1,5 seconde aux surfaces actives récemment utilisées avant de les libérer. Une baisse du budget, un manque de place explicite ou un échec de création gardent leur traitement immédiat. Les nouvelles surfaces sont toujours vérifiées. Le compromis est une libération moins rapide des textures temporaires en cours de navigation.
2. **Textures des maisons.** La préparation des toits lit les pixels dessinés pour appliquer le grain avant le transfert à WebGL. Le canevas demande maintenant un accès adapté aux lectures CPU. Dans le profil de Marche en 1080p, le temps cumulé attribué à `getImageData` passe d’environ 254 à 15 ms. Le pic de 360 ms subsiste dans l’intervalle du navigateur. Le profil ne permet pas de l’attribuer au calcul des toitures.

## À surveiller

En ville à 1 440p, le 95e centile dépasse deux intervalles d’un écran à 60 Hz. La transition Marche → orbite et le chargement du bâti restent les premiers cas à examiner. En forêt, le temps GPU moyen des arbres en mouvement reste inférieur à 3 ms dans le passage à 5 km. Ces mesures ne justifient pas de réduire globalement leur densité.
