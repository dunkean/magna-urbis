# Génération des quartiers après optimisation

La campagne suivante ramène les quartiers à 45,34 s sur les mêmes dix villes. [Mesures et parité du candidat suivant](OPTIMISATION_QUARTIERS_2026-11-30.md)


30 novembre 2026. Sur les dix scénarios du profilage natif, la génération des quartiers passe de **64,15 à 59,08 s** au total (**−7,9 %**). Le processus consomme **577,66 → 502,85 milliards de cycles** sur cette étape (**−13,0 %**). Le temps cumulé des cinq requêtes passe de **71,78 à 66,57 s** (**−7,3 %**).

Les quatre cas lourds gagnent ensemble **4,67 s** sur les **5,07 s** économisées dans les quartiers. Le romain côtier gagne **2,02 s** à lui seul. La part médiane de `quarters` passe de **86,7 % à 86,1 %**. Le temps absolu diminue, mais cette étape reste de loin le principal coût de génération.

## Mesures

Les deux colonnes de temps comparent les binaires Windows release sur les captures identiques. Douze cœurs, un seul scénario à la fois, moteur privé neuf pour chaque ville, aucun rendu, aucune sonde durant les mesures murales. Le raster existant est chargé avant les quatre opérations urbaines. Le temps total couvre le chargement du raster jusqu’aux sites de bâtiments. Les images et les maisons détaillées sortent du périmètre.

| Ville | Quartiers avant (s) | Après (s) | Gain de temps | Cycles avant → après (milliards) | Pic mémoire au retour de quarters, avant → après (Mio) |
|---|---:|---:|---:|---:|---:|
| Village organique, 600 | 0,487 | 0,478 | 2,0 % | 2,5 → 2,5 | 95 → 95 |
| Mongol, 800 | 1,534 | 1,491 | 2,8 % | 5,4 → 5,2 | 89 → 88 |
| Grille américaine, 20 000 | 1,615 | 1,810 | -12,1 % | 12,3 → 11,6 | 139 → 128 |
| Romain, rivière, 15 000 | 5,012 | 4,866 | 2,9 % | 46,1 → 41,4 | 173 → 172 |
| Romain, côte, 15 000 | 17,422 | 15,403 | 11,6 % | 177,3 → 138,4 | 630 → 615 |
| Halfling, versant, 10 000 | 9,750 | 8,870 | 9,0 % | 73,6 → 65,5 | 194 → 189 |
| Persan, encaissé, 20 000 | 13,682 | 12,462 | 8,9 % | 107,4 → 99,5 | 183 → 177 |
| Hanse, estuaire, 15 000 | 2,554 | 2,387 | 6,5 % | 20,2 → 18,5 | 149 → 149 |
| Organique, site intérieur, 10 000 | 2,731 | 2,500 | 8,5 % | 24,4 → 21,6 | 143 → 141 |
| Organique, 100 000 | 9,363 | 8,812 | 5,9 % | 108,4 → 98,7 | 397 → 396 |

| Requête | Avant, dix villes (s) | Après (s) | Gain de temps |
|---|---:|---:|---:|
| raster | 1,336 | 1,215 | 9,1 % |
| quarters | 64,151 | 59,080 | 7,9 % |
| parcels | 2,998 | 2,978 | 0,7 % |
| programme | 1,107 | 1,106 | 0,1 % |
| buildingSites | 2,191 | 2,193 | -0,1 % |
| **Total** | **71,783** | **66,571** | **7,3 %** |

La grille américaine est le seul recul mural du passage principal (+195 ms), avec 5,8 % de cycles en moins. Un contrôle ciblé A/B/B/A donne 1,646 → 1,541 s puis 1,575 → 1,553 s pour les deux paires référence/candidat. La régression murale ne se reproduit dans aucune des deux. La valeur initiale reste dans la matrice et dans son total.

## Identité des résultats et conditions de mesure

Les dix villes conservent **50/50 produits** sur les cinq étapes `raster`, `quarters`, `parcels`, `programme` et `buildingSites`. Trois cas supplémentaires, un port organique de 2 500 habitants, une médina et un versant byzantin, conservent **15/15 produits**. Sur ces cas, les quartiers passent respectivement de 2,067 à 1,889 s, de 4,011 à 3,900 s et de 4,529 à 4,438 s.

Pour chaque étape, le contrôle vérifie les empreintes de l’entrée et du contenu retourné. Le JSON est normalisé pour l’ordre des clés, la durée et les parties volatiles des identifiants de session. L’ordre des listes est conservé et le flux binaire utile est comparé octet pour octet. Le moteur commun du bureau et de WASM a aussi subi une vérification de compilation pour `wasm32-unknown-unknown`. Les égalités de produits mesurées ici concernent le natif Windows.

Le moteur de référence archivé correspond à `1ffe1d80`. Ses sources Rust sont identiques à celles du parent des modifications `9aeb8619`. Les dix captures, la procédure et l’affinité CPU sont celles de la première campagne. Le même exécutable avait obtenu 67,84 s le 28 novembre et 64,15 s dans la référence de cette comparaison. La différence entre ces deux chronos de référence illustre la variation d’une journée à l’autre. Les trois premières références ont été reprises hors de la fin d’un autre créneau de mesure. Chaque durée de ville dans le tableau vient d’un passage propre. Les cycles sont ceux du processus Windows, tous ses threads compris. Le pic mémoire est le maximum du processus atteint au retour des quartiers.

Les dix scénarios diffèrent par le site, les réseaux, la culture et la population. Neuf partagent le même raster régional de 6 km et le dixième utilise une autre échelle. La matrice renseigne bien les chemins empruntés par ces villes. Elle ne représente pas dix champs de relief indépendants.

## Résultat de la seconde passe sur le routeur

Le premier lot, mesuré sur `86a4466c` et intégré sous `c0ae7ad1` avec des sources Rust identiques, ramenait les quartiers à 60,36 s. Le second lot, mesuré sur `0ad37b12`, utilise un tas indexé à quatre enfants dans les planificateurs de source à usage unique d’au moins 65 536 cellules. Une amélioration du coût d’un état met sa priorité à jour sur place. Un état déjà extrait peut être réinséré. L’index remploie la place normalement réservée au numéro de recherche dans chaque état.

Sur deux exécutions propres consécutives de la côte, candidat final puis premier lot, le changement de file seul fait passer les quartiers de **16,463 à 15,439 s** (−6,2 %), les cycles de **153,74 à 137,65 milliards** (−10,5 %) et le pic de **628 à 616 Mio**. Dans les passages avec sondes, la réservation de sources la plus chère passe de **3,389 à 2,252 s**. Pour chacune des seize grandes recherches, le nombre d’extractions utiles est conservé. Ensemble elles passent de **44 150 779 à 26 821 040 extractions**. Les **17 329 739** entrées périmées autrefois extraites disparaissent. Les 20 décisions de rejet et les 4 décisions d’admission sont identiques.

## Ce qui a changé dans le moteur

- **Îlots profonds.** Pour qu’un point soit le centre retenu, sa distance à chacune des arêtes doit dépasser le meilleur rayon déjà trouvé. Une seule arête suffit à l’éliminer. Le point voisin commence par tester la dernière arête qui a permis une élimination. Le calcul de la moyenne utilise toujours tous les points.
- **Anneaux et emprises des parcelles.** Quand la tolérance de simplification vaut zéro, le déterminant suffit dans le domaine où les normes restent finies. Pour les emprises complexes, un index par bande horizontale du polygone regroupe les arêtes susceptibles de couper le rayon horizontal. Le moteur exige toujours un centre dans l’anneau extérieur et en dehors de chacun des trous.
- **Rentrants et quais.** La recherche des rentrants arrête le calcul de profondeur au premier témoin suffisant, conserve les directions déjà calculées et ne mesure la longueur de la chaîne qu’après les rejets. Les quais réutilisent les milieux et les portées des segments de rue.
- **Terrain et eau.** Lorsque les seize hauteurs de contrôle du terrain restent toutes à moins du quart de la valeur absolue de la hauteur calculée, une borne sur la dérivée garantit que la perturbation de rive est nulle. Le calcul complet tranche les cas limites. La recherche d’eau utilise une table à accès direct sur les grilles assez denses et conserve l’ordre des polygones de chaque case. Sur le halfling, la recherche de terre effectuait déjà seulement 1,06 test par appel.
- **Cadastre.** La préparation ajuste directement la morphologie qu’elle possède. Sur le cas à 100 000 habitants, Callgrind attribuait 652 millions d’instructions au clone supprimé sur 10 602 appels. Les plages originales sont lues avant mutation et les allocations globales conservent leur ordre.
- **Pentes des routes.** Un test d’admissibilité peut s’arrêter dès qu’un segment dépasse son seuil. Pour une recherche de source à usage unique, le moteur peut aussi marquer cette arête infranchissable au seul seuil utilisé. Le grade exact reste disponible pour les chemins admissibles et les planificateurs qui essaient plusieurs seuils.

Les gains du lot sont mesurés ensemble. Les compteurs et les preuves par fonction expliquent le travail supprimé. Ils ne permettent pas d’attribuer une fraction précise du gain mural à chaque modification.

## Pourquoi la côte reste chère

Sur le candidat du premier lot, la passe Windows instrumentée de la côte romaine enregistre **47 634 138 extractions de file**, dont **18 323 215 périmées**, dans 278 recherches qui ont atteint la boucle A*. Les seize plus grosses réunissent **44 150 779 extractions**, dont **17 329 739 périmées**. La réservation des sources lance 24 essais dans les différents plans. Les 24 trouvent un chemin, puis le contrôle du couloir en rejette 20 pour intersection avec une emprise. Cette observation recoupe le profil Callgrind indépendant. Les réponses finales de la ville contiennent un chemin pour la source qui échouait lors d’un essai intermédiaire.

Changer le poids de l’heuristique A* ou router directement autour des réserves peut sélectionner un autre chemin et un autre site. La première direction depuis laquelle une arête est visitée fixe également le grade que réutilisent ses deux directions. Les optimisations de la file conservent l’ordre des extractions utiles, les parents et les grades.

## Limites des gains et suite

- **Terrasses.** Sur la côte, deux compositions comparées dans les traces prenaient 876 et 871 ms. Leur géométrie intermédiaire et leurs avertissements se ressemblent, mais le seuil de densification lu avant le tracé diffère. Le troisième calcul d’empreinte coûtait 632 ms. Pour estimer ce qui est réellement réutilisable, il faut comparer les entrées *effectives* de la croissance après le calcul de capacité, ainsi que les centres mutés en sortie. Le cache existant récupère déjà la continuation de certains tracés.
- **Fondations et programme.** Deux préparations du persan consacraient environ 444 et 411 ms aux réservations sur des réseaux d’îlots différents. Les 855 ms cumulées sont un plafond brut. La prochaine sonde doit identifier, par paire d’essais, les appels de fondation qui portent exactement sur la même forme, la même assise, le même angle, le même seuil et la même fenêtre de terrain.
- **Sources.** Pour éviter l’essai complet d’une route qui finira rejetée, enregistrer dans le plan intermédiaire la réserve rencontrée, l’aire de recouvrement et la distance aux deux extrémités. Le seuil géométrique de 0,05 m² et le comportement de repli des overlays interviennent dans la décision. Une décision anticipée doit reproduire ce prédicat.

## Validation technique

Le premier lot passe les 13 tests de géométrie et 861 tests urbains. Les deux échecs de catalogue déjà documentés sur la référence portent sur la famille portuaire de `copper-bastide` et le nombre de profils culturels (116 pour 115 attendus). Vingt-cinq tests urbains sont ignorés. La vérification de compilation WASM monothread passe. Après le seul changement du tas, les 12 tests ciblés du routeur passent, y compris les égalités de priorité, la réinsertion et la comparaison bit à bit du chemin et des grades. La vérification WASM du candidat final passe également.

Les fichiers de mesure se trouvent dans le workspace sous `web/out/profilage-native-10/implementation-1130/`. Le fichier `final/comparison-reference-corrected.json` associe à chaque étape les durées, les cycles, le pic mémoire et le digest de contenu. `heldout-final/comparison-heldout-before.json` couvre les trois villes supplémentaires. `heap-comparison.json` détaille les seize recherches. Les exécutables release, symboles, empreintes SHA-256 et journaux de build sont archivés sous `86a4466c/` et `0ad37b12/`. Les cartes et captures d’écran ne font pas partie de cette campagne.
