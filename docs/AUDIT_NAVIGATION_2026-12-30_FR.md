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

## Pilote après la 0.3.31

Sur la même carte de 4 km, le navigateur affiche 1 920 × 1 080 pixels et la portée des arbres est de 5 km. Pour chaque vue, on compare un passage de la 0.3.31 et un du pilote optimisé sur la RTX 3090, après rétablissement des billboards de la 0.3.31. Chaque passage comprend 120 changements de caméra, avec une capture avant le mouvement et le profilage du navigateur pendant le mouvement. Les nuages sont activés à partir de la vue orbitale.

| Vue | Arbres à la dernière image | CPU moyen 0.3.31 (ms) | CPU moyen pilote (ms) | Intervalle p95 0.3.31 (ms) | Intervalle p95 pilote (ms) |
|---|---:|---:|---:|---:|---:|
| Lisière | 15 566 | 3,20 | 3,59 | 19,84 | 18,77 |
| Marche au pont | 4 012 | 3,48 | 3,84 | 21,03 | 22,41 |
| Ville | 10 888 | 4,07 | 3,46 | 22,08 | 22,89 |
| Orbite | 122 925 | 6,53 | 5,60 | 21,33 | 19,38 |
| Massif éloigné | 24 589 | 3,31 | 2,78 | 19,88 | 17,86 |

Le temps CPU mesure le travail du moteur par image. L’intervalle entre deux rappels du navigateur dépend aussi du GPU, du navigateur et de l’affichage. Les nombres d’arbres envoyés au GPU à la dernière image sont identiques sur les deux passages. Les niveaux de détail peuvent varier au cours d’un passage.

- En orbite, le temps CPU des arbres passe de 2,71 à 2,14 ms. Leur temps GPU moyen passe de 4,19 à 4,44 ms. En ville, le coût GPU des arbres passe de 0,80 à 1,10 ms. En lisière il reste autour de 2,7 ms.
- Au pont, le plus long intervalle passe de 318 à 43 ms. Des essais précédents avec capture et profilage ont donné des pauses de plus de 300 ms, contre 22 à 47 ms sans ces outils. La cause reste incertaine. Le temps CPU moyen augmente en marche et en lisière.
- La projection des tuiles anticipées est réutilisée tant que les demandes et la cible sont stables. Les shaders évitent les calculs sans contribution sur les parcelles, le sable, les strates, les toits, les haies et les nuages. Ces mesures globales ne quantifient pas le gain isolé de chaque matériau.
- Sur une grille de 512 × 512, les 300 000 hauteurs intérieures et les 300 000 hauteurs avec traitement du littoral sont identiques à celles du code publié, bords compris. Sous Node 24, la médiane de cinq passages sur les 300 000 points sans littoral passe de 37 à 29 ms.
- Les deux maillages proches utilisent 126 et 30 triangles par arbre au lieu de 130 et 34. Les deux plans supprimés étaient écartés dans le shader. Les trois résolutions de la feuille de textures et les vues de dessus des arbres urbains sont identiques à celles de la 0.3.31.

Ces parcours courts ne mesurent ni le chargement à froid d’une carte de 40 km ni les performances sur un autre matériel.

## Nouvelle passe de navigation et de rendu

Sur la même carte de 4 km et les cinq mêmes mouvements de 120 images, la référence est le pilote d0478b08a avec les billboards rétablis. Le second passage correspond à 094dbceba, avant intégration de l’atelier. Les deux utilisent le même générateur local, Chrome, la RTX 3090, Satellite, 1 920 × 1 080 et 5 km de portée. Les mesures portent sur Billboard 3D standard. Chaque couple indique la référence puis le nouveau rendu, en millisecondes.

| Vue | CPU moyen par image | Intervalle p95 | Plus grand intervalle |
|---|---:|---:|---:|
| Lisière | 3,59 → 2,81 | 18,77 → 18,87 | 22 → 21 |
| Marche au pont | 3,84 → 2,86 | 22,41 → 23,46 | 43 → 373 |
| Ville | 3,46 → 3,05 | 22,89 → 31,07 | 93 → 75 |
| Orbite | 5,60 → 5,40 | 19,38 → 19,15 | 29 → 31 |
| Massif éloigné | 2,78 → 2,76 | 17,86 → 19,02 | 84 → 66 |

La dernière image garde le même nombre d’arbres dans chaque vue. La répartition des niveaux de détail varie en marche et dans le massif éloigné. Le profilage et les captures restent actifs dans les deux séries. L’intervalle entre deux images peut donc inclure une attente extérieure à la boucle du moteur. La pause isolée au pont et le p95 en ville restent à surveiller. Un seul passage par version ne permet pas de conclure à un gain de fluidité global.

- La préparation des blocs de berges et d’herbes classe les demandes une fois par vue. Les blocs vides évitent le calcul de projection et de niveau de détail. Les caches bornés de relief sont invalidés sur modification du terrain ou du lit de rivière.
- La forêt réutilise les voisins déjà chargés et reprend les évictions interrompues en revalidant chaque bloc. Le rendu peut regrouper les fondus de sol sur les mêmes pages. Les tuiles de routes demandées restent protégées même quand une image plus fine les recouvre.
- Les projections Ultra emploient les mêmes implantations et le même budget de triangles. La texture de 512 pixels par cellule occupe environ 168 Mio avec les mipmaps. Celle de 256 pixels occupe environ 42 Mio. Les deux partagent les mêmes rameaux, les mêmes ombres internes et la même position de couronne.

## Pilote commun, arbres Ultra de proximité

Le budget des projections ci-dessus concerne les billboards. Le mode Ultra réserve désormais un supplément pour la géométrie à proximité. Les neuf arbres partagent un fichier de 9 313 064 octets, chargé à l’approche du sol. Le choix des 48 sujets au maximum porte sur les racines réellement affichées, dans un rayon de 48 m. Un sujet promu sort de sa plage de billboards. Le plafond théorique de cette passe est de 2 136 960 triangles pour 48 palmiers courts. La couronne garde sa découpe par texture, sauf les folioles géométriques des palmiers. La charpente dénudée réutilise les indices du bois du modèle feuillé.

Lors de la capture estivale en profil web sur la même carte, le passage du pont présente 28 modèles et 721 594 triangles supplémentaires de géométrie complète avant déduction des projections remplacées. Le gros plan dans la forêt atteint 48 modèles et 1 176 140 triangles. La vue du massif, la vue de dessus et l’orbite en présentent zéro. La feuille Ultra de 256 pixels était active après le passage par le mode standard. Ces comptes décrivent la charge de dessin, sans établir un débit d’images.
