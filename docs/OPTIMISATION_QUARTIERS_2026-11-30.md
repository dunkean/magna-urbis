# Génération des quartiers après réutilisation du terrain, du cadastre et des tracés

Sur les dix villes, le temps cumulé de `quarters` descend de **59,08 à 45,34 s**, soit **23,3 %** de mieux que le moteur précédent. Les cycles CPU du processus passent de **502,85 à 387,03 milliards** (−23,0 %). Les cinq requêtes ensemble passent de **66,57 à 52,70 s** (−20,8 %). Par rapport aux 64,15 s de quartiers de la référence initiale de la même série, le gain cumulé atteint **29,3 %**. [Mesure de la première campagne](PROFILAGE_QUARTIERS_2026-11-30.md)

Sur la médiane des dix villes, la part de `quarters` dans le temps total passe de 86,10 % à 83,72 %. **L’objectif de 10 % reste éloigné.** À coût inchangé des autres requêtes (7,37 s cumulées), une part cumulée de 10 % demanderait de descendre à 0,82 s sur la matrice.

## Temps, cycles et mémoire

Le tableau compare le moteur Windows natif `0ad37b12` à `2cfbf5cd`. Le pic correspond à la mémoire maximale du processus atteinte au retour de la requête des quartiers. Les cycles couvrent tous ses threads.

| Ville | Quartiers avant (s) | Après (s) | Gain de temps | Cycles avant → après (milliards) | Pic mémoire au retour de quarters, avant → après (Mio) |
|---|---:|---:|---:|---:|---:|
| Village organique, 600 | 0,478 | 0,628 | -31,4 % | 2,5 → 2,5 | 95 → 99 |
| Mongol, 800 | 1,491 | 1,478 | 0,9 % | 5,2 → 4,8 | 88 → 91 |
| Grille américaine, 20 000 | 1,810 | 1,441 | 20,4 % | 11,6 → 10,4 | 128 → 139 |
| Romain, rivière, 15 000 | 4,866 | 3,876 | 20,3 % | 41,4 → 35,5 | 172 → 184 |
| Romain, côte, 15 000 | 15,403 | 10,201 | 33,8 % | 138,4 → 88,5 | 615 → 636 |
| Halfling, versant, 10 000 | 8,870 | 6,811 | 23,2 % | 65,5 → 54,3 | 189 → 218 |
| Persan, encaissé, 20 000 | 12,462 | 8,626 | 30,8 % | 99,5 → 73,0 | 177 → 195 |
| Hanse, estuaire, 15 000 | 2,387 | 2,182 | 8,6 % | 18,5 → 14,6 | 149 → 148 |
| Organique, site intérieur, 10 000 | 2,500 | 2,363 | 5,5 % | 21,6 → 18,8 | 141 → 146 |
| Organique, 100 000 | 8,812 | 7,730 | 12,3 % | 98,7 → 84,6 | 396 → 424 |

| Requête | Avant, dix villes (s) | Après (s) | Gain de temps |
|---|---:|---:|---:|
| raster | 1,215 | 1,128 | 7,2 % |
| quarters | 59,080 | 45,337 | 23,3 % |
| parcels | 2,978 | 2,815 | 5,5 % |
| programme | 1,106 | 1,002 | 9,4 % |
| buildingSites | 2,193 | 2,422 | -10,4 % |
| **Total** | **66,571** | **52,702** | **20,8 %** |

Le village de 600 habitants est le seul recul mural de la matrice pour les quartiers (+150 ms, cycles quasi stables). La requête `buildingSites` prend 229 ms de plus au total sur les dix villes. Ces deux écarts figurent dans le total.

## D’où viennent les gains

- **Fondations et réservations.** La recherche évite le balayage d’une fondation quand la surface de l’îlot disqualifie déjà le service. Sur un terrain où les bornes de variation garantissent la monotonie, seuls les échantillons extrêmes de la même grille sont nécessaires. Pour les grands balayages booléens, plusieurs workers peuvent chercher une pose en parallèle. Sur la côte, les 16 appels instrumentés aux réservations passent de **2,800 à 0,261 s** au premier lot, puis **0,331 s** sur le lot des remparts et du cache inter-dessins (`46f10765`). Ce sont les différences entre les marqueurs cumulatifs `programme.districts` et `programme.reservations` à l’intérieur de chaque appel.
- **Croissance.** Les essais successifs partagent les faits physiques de chaque cellule, les approches de traversée et les données d’interpolation B-spline. Deux dessins d’une même ville peuvent aussi réutiliser un treillis et une expansion aux entrées identiques. Un changement de seuil de logement entraîne un nouveau bilan sur les cellules sélectionnées. La sonde côtière de ce lot compte trois réutilisations de fenêtre et sept réutilisations d’expansion. Un changement d’objectif de crue intervient directement dans la clé, car il peut changer la sélection.
- **Cadastre.** La préparation du programme et la découpe réutilisent les contacts de rue dans leur ordre d’origine. La recherche d’un rectangle admissible peut s’arrêter au premier témoin pour une question d’existence. Quand la géométrie gagnante est publiée, elle conserve l’ordre de préférence historique. La recherche écarte des positions trop éloignées de tout contact. Les essais de densité recalculent les réservations car la densité change la taille cible des équipements.
- **Remparts.** L’ajustement des portes recalculait la même intersection rue–courtine pour chaque porte. Un tracé conserve désormais sa liste ordonnée d’intersections jusqu’à ce qu’une intervention déplace cette rue ou sa jonction. Les deux passages sur un fossé partagent aussi leurs sondages. Sur la ville de 100 000 habitants, les quartiers passent de 8,81 s à 8,00 s au premier lot, puis à 7,24 s après l’ajout conjoint de la réutilisation des tracés et des sondages de fortification. Le dernier écart mesure les deux changements ensemble. Sur des passages instrumentés distincts, les cinq étapes de fortification ci-dessous gagnent 1,096 s.

| Étape de fortification, ville de 100 000 | Avant (ms) | Après (ms) |
|---|---:|---:|
| Application des contraintes (`enforce`) | 301 | 124 |
| Stabilisation (`settle.1`) | 359 | 162 |
| Synchronisation des portes (`sync_gates`) | 411 | 155 |
| Suppression des portes inutilisées (`drop_dead_gates`) | 376 | 149 |
| Ajustement des extrémités (`tidy_wall_ends`) | 338 | 99 |
| **Somme des intervalles** | **1 785** | **689** |

Fable 5.2 xhigh a identifié les refus tardifs des fondations et le travail répété entre dessins. Les agents Sol ont implémenté ces pistes, vérifié les dépendances de densité et remonté le coût des intersections des remparts dans le profil Callgrind. Aucun changement de graine, de résolution de terrain ni de pas de recherche géométrique.

## Contrôles hors des dix villes

| Cas | Quartiers avant | Après | Gain |
|---|---:|---:|---:|
| Port organique, 2 500 | 1,889 s | 1,589 s | 15,9 % |
| Médina | 3,900 s | 3,636 s | 6,8 % |
| Versant byzantin, 10 000 | 4,438 s | 3,902 s | 12,1 % |

Une autre session a annoncé un rendu 4090 pendant la fin des trois contrôles supplémentaires. Leurs temps muraux sont indicatifs. La matrice principale des dix villes était déjà terminée.

## Parité et portée des mesures

Les **50 produits des dix villes** et les **15 produits des trois contrôles** ont la même empreinte de contenu que la référence. Les **20 produits des quatre villes rejouées sur le candidat intermédiaire** ont été vérifiés de la même façon. Pour chaque étape, le comparateur vérifie le manifeste et les octets de la requête, relit la réponse archivée, conserve l’ordre des listes, trie les clés JSON et retire le temps du diagnostic. Dans les références de session, il garde le digest de contenu. Le reste du JSON et la charge binaire entrent dans le SHA-256.

Les villes sont rejouées séquentiellement sur les mêmes 12 cœurs physiques, avec le même raster et les mêmes requêtes pour une ville donnée. Chaque ville démarre un processus privé. Chaque temps du tableau vient d’un seul passage sans instrumentation. La référence archivée du moteur précédent vient de la même matinée. Les sondes détaillées sont lues dans des passages séparés. Neuf scénarios partagent un raster régional, avec des sites et des contraintes différents. La parité mesurée couvre les produits du moteur natif Windows. Aucune comparaison de pixels de rendu ni de temps GPU dans ces résultats.

## Ce qui coûte encore

- Sur la côte romaine, la réservation des sources dans le dernier dessin prend **2,25 s** sur la référence, **1,99 s** au premier lot et **2,52 s** sur `46f10765`. Cette étape reste un poste majeur. Vingt chemins calculés sont refusés parce que leur couloir intersecte une réserve d’enceinte. Pour ces vingt refus, les deux extrémités se trouvent à l’extérieur de la réserve rencontrée. Tester seulement les extrémités ne permettrait d’en éliminer aucun.
- Sur le grand cas organique, les quartiers coûtent encore **7,73 s**. Les quartiers persans et halflings encaissés restent à **8,63 s** et **6,81 s**. Les caches gardent davantage de données en mémoire pendant les essais. Le surcoût au retour des quartiers atteint **28,8 Mio** sur `q-halfling-10000-flank`.
- Les caches reproduisent les résultats uniquement pour des entrées équivalentes. Une modification qui change réellement les réservations, le chemin ou les cellules sélectionnées exige un nouveau calcul. L’effet d’un changement individuel à l’intérieur d’un lot ne peut pas être déduit du seul chrono global.

## Tests

Les 13 tests de géométrie passent. Sur `46f10765`, la suite urbaine a produit 877 succès, 25 cas ignorés et quatre échecs. Deux nouveaux tests utilisaient des identifiants de culture absents du catalogue. Une fois les fixtures corrigées sur `b86f6aa7`, ils passent tous les deux. Les deux échecs restants existaient sur la référence : famille portuaire absente pour Copper Bastide et catalogue de 116 cultures pour 115 attendues. Un test distinct vérifie aussi le remplacement du champ B-spline dans le moteur de terrain. Les seules différences Rust entre `b86f6aa7` et `46f10765` sont les trois littéraux de culture des fixtures.

Fable a relu les clés des caches de croissance, leur rattachement au terrain et les bornes du balayage de fondation. L’ancien mode `round6` pouvait sortir de la zone certifiée pour un côté de cour inférieur à 2 m au pas de 1 m. Les 49 profils de cour concernés du catalogue commencent à 10 m. Le moteur final `2cfbf5cd` revient à la recherche exhaustive pour ces petites dimensions. La comparaison avec le calcul de référence couvre aussi une cour synthétique large de 1,25 m, dans les modes normal et `round6`. Les dix tests ciblés passent sur ce dernier code, ainsi que le test séparé en mode `round6` et la compilation WASM. Les 65 produits du moteur final ont été rejoués. Le moteur précédant cette précaution avait obtenu 43,55 s sur les mêmes dix villes, contre 45,34 s au dernier passage. Ces deux passages illustrent la variation du chronométrage sur des cas qui ne déclenchent pas ce repli.

Le moteur procédural a été intégré sur `main` dans `f6e896ab`, après la suppression des pages de bench. Entre ce commit et le candidat mesuré `2cfbf5cd`, les sources exécutables de `core`, ses dépendances Rust, ses données de génération et la crate WASM sont identiques. Le service natif intégré diffère sur les anciennes routes de session de construction de maisons. Les chronos et les 65 produits concernent l’exécutable archivé de `2cfbf5cd`. Le manifeste local `provenance.json` conserve les révisions.

Les références locales complètes se trouvent dans `web/out/profilage-native-10/structure-1130/`. Les fichiers `qualified/comparison-final.json` et `qualified-heldout/comparison-heldout-final.json` contiennent les durées, cycles, pics et digests par requête. Les moteurs successifs et leurs symboles se trouvent sous `df1cb718/`, `46f10765/` et `2cfbf5cd/`. Les sondes comparées sont regroupées dans `probes.json`. Les réponses instrumentées ont également été comparées aux produits de référence. L’avis initial et la relecture de Fable sont dans `fable.md` et `fable-review.md`.
