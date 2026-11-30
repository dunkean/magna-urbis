# Où passent les secondes des quartiers sur les terrains indépendants ?

**Bilan des quatre passes.** 44,810 → 22,625 s sur les dix terrains indépendants. [Tableaux complets depuis le moteur initial](GAINS_GENERATION_VILLES_2026-11-30.md)

Moteur initial `1ffe1d80`, moteur précédent `03872a15`, moteur mesuré `6bbfc6c3`. Les dix villes sur dix reliefs distincts sont passées de **44,810 à 26,823 s** au total. Le gain médian par ville depuis l’initial est de **26,5 %**.

| Ville | Initial (s) | Précédent (s) | Nouveau (s) | Gain depuis l’initial | Gain sur cette passe (s) |
|---|---:|---:|---:|---:|---:|
| isles-500 | 1,069 | 1,006 | 0,791 | 26,0 % | 0,215 |
| mountains-500 | 0,829 | 0,715 | 0,532 | 35,8 % | 0,183 |
| steppe-1500 | 2,296 | 2,071 | 1,801 | 21,5 % | 0,269 |
| river-2500 | 1,857 | 1,691 | 1,333 | 28,2 % | 0,358 |
| plateau-5000 | 1,595 | 1,348 | 1,164 | 27,0 % | 0,183 |
| sea-valley-10000 | 2,329 | 2,042 | 1,745 | 25,1 % | 0,297 |
| caldera-15000 | 3,198 | 2,539 | 2,276 | 28,8 % | 0,264 |
| estuary-15000 | 3,689 | 3,349 | 3,112 | 15,6 % | 0,237 |
| plain-20000 | 4,438 | 3,509 | 3,693 | 16,8 % | -0,184 |
| valley-100000 | 23,511 | 19,425 | 10,376 | 55,9 % | 9,049 |
| **Dix villes** | **44,810** | **37,695** | **26,823** | **40,1 %** | **10,872** |

## Temps et cycles par étape

| Étape | Initial (s) | Précédent (s) | Nouveau (s) | Milliards de cycles, précédent → nouveau |
|---|---:|---:|---:|---:|
| raster | 2,386 | 2,581 | 0,540 | 11,53 → 1,51 |
| quarters | 37,489 | 30,499 | 21,602 | 212,03 → 171,52 |
| parcels | 2,399 | 2,107 | 2,210 | 26,18 → 24,44 |
| programme | 0,868 | 0,744 | 0,793 | 3,18 → 2,98 |
| buildingSites | 1,667 | 1,764 | 1,678 | 29,48 → 30,56 |

## Décomposition de la requête quartiers

Ces passages instrumentés activent les sondes et les piles sur des processeurs distincts du créneau de qualification. On lit uniquement la première requête urbaine. Les temps de demandes de pont sont les durées des appels successifs. Le temps de dessin peut contenir ces appels. Les sondes de cadastre et d’aperçu sont elles aussi imbriquées. Les tableaux de qualification ci-dessus proviennent du moteur sans sondes.

| Ville et moteur | Demandes de pont par appel (ms) | Dessin (ms) | Taille des rues (ms) | Îlots examinés → déclassés par passe | Cadastre des passes de taille (ms) | Aperçus de finition (ms) |
|---|---:|---:|---:|---|---:|---:|
| valley-100000 | 9 + 10096 + 42 | 13063 | 2199 | 1856 → 90, 1766 → 3, 1763 → 0, 1763 → 0 | 690 + 390 + 163 + 161 | 425 |
| estuary-15000 | 257 + 1396 + 5 | 2101 | 221 | 147 → 17, 130 → 0, 130 → 0 | 84 + 43 + 16 | 62 |
| plain-20000 | 132 + 7 + 9 | 957 | 459 | 406 → 22, 384 → 0 | 171 + 131 | 111 |
| valley-100000 (6bbfc6c3) | 4 + 313 + 25 | 3289 | 2279 | 1856 → 90, 1766 → 3, 1763 → 0, 1763 → 0 | 693 + 392 + 161 + 155 | 464 |

Sur le passage instrumenté du moteur précédent sur la métropole, **348 des 545 échantillons CPU actifs** passent par la recherche de route et 353 par le traitement des ponts. La fenêtre d’échantillonnage dure 14 s. Le nouveau test d’impossibilité a rendu 1048 décisions de rejet dans la même requête sur le candidat.

## Modifications et parité

Les tuiles dont tous les pas possibles sont immergés peuvent séparer deux rives. Le moteur conserve les zones ambiguës et vérifie toujours l’éventuel segment direct avant de rejeter une recherche. Sur le treillis ordinaire, les deux frontières de recherche se rejoignent ou la plus petite composante s’épuise. Les pentes calculées dans chaque direction sont conservées séparément. Les demandes indépendantes de pont sont préparées en parallèle et leurs résultats appliqués dans l’ordre d’origine. Les aperçus des parcelles lisent directement les données du programme. Les emprises de rues réutilisent leur géométrie durant la taille.

Chaque ville a été générée une fois par moteur, dans un processus neuf, séquentiellement sur les mêmes douze cœurs. Le terrain et les routes régionales sont fixés. Les cinq sorties natives sont comparées par empreinte après normalisation du temps et des identifiants éphémères. La synthèse du terrain, les maisons détaillées et le rendu sont hors mesure.

Les 50 produits des terrains indépendants concordent. Les 50 produits de la série historique et les 15 des villes de contrôle concordent également. La série historique passe de 44,682 à 43,565 s sur cette passe. Les trois villes de contrôle passent de 9,844 à 8,421 s.

Sur la série indépendante, la cible −50 % correspond à **22,405 s**. Il reste **4,418 s** à gagner. 1/10 villes atteignent ce seuil individuellement.

[Manifestes, empreintes, sondes et mesures par ville](profilage-ponts-6bbfc6c3.json) · [Atlas et implantation des dix villes](PROFILAGE_TERRAINS_INDEPENDANTS_2026-11-30.md)

## Ce que les deux passes ont apporté

| Moteur | Total sur les dix terrains (s) | Dont quartiers (s) | Chargement du terrain (s) | Cycles du processus (milliards) |
|---|---:|---:|---:|---:|
| Initial | 44,810 | 37,489 | 2,386 | 381,20 |
| Publié avant cette passe | 37,695 | 30,499 | 2,581 | 282,40 |
| Premier pilote ponts | 32,705 | 24,686 | 3,375 | 310,48 |
| Version retenue | 26,823 | 21,602 | 0,540 | 231,01 |

Le pilote a ramené la principale demande de pont de **10 096 à 323 ms** sur la métropole. Les neuf autres cas ont pris plus de temps que sur le moteur précédent. La seconde passe réserve les index coûteux de contenance aux contours de terrain consultés à répétition, conserve le parcours simple pour les routes qui partagent leur départ et réutilise les segments de mur voisins quand le tracé des rues doit être vérifié plusieurs fois. Le moteur retenu accélère **9/10 villes** par rapport à la version précédemment publiée. [Mesures et sondes du premier pilote](profilage-ponts-2674441b.json)

Le chargement urbain prépare désormais les champs de placement et de routage régionaux à leur première utilisation. Avec les routes figées du corpus, ce travail est évité. Pour une scène qui demande aussi de générer les routes, il est reporté à cette étape. Sur les cinq implantations avec demande régionale archivée, les réseaux produits au premier appel et au suivant correspondent intégralement à la référence après retrait du chronomètre.

Sur la série historique à relief commun, les étapes natives passent de 71,783 à **43,565 s** depuis le moteur initial. Cette série et les dix terrains indépendants ont des distributions de coûts différentes. Chaque chiffre provient d’une seule mesure froide par exécutable et ville. Les deux passes changent plusieurs fonctions ensemble. La comparaison instrumentée localise les secondes du traitement des ponts sans isoler l’effet individuel de chacune des autres modifications.

## Échantillons CPU et vérifications

Les piles ont été prélevées sur les threads actifs au début de la requête quartiers. La durée demandée est de 14 s pour la métropole et de 2 s pour les trois autres villes. Sur la métropole, la fin de la fenêtre couvre aussi les étapes suivantes. Ces échantillons décrivent le travail CPU visible pendant la fenêtre.

| Ville | Échantillons actifs | Dans l’allocation et la libération du tas Windows, temps propre |
|---|---:|---:|
| valley-100000 | 614 | 81 (13,2 %) |
| estuary-15000 | 86 | 4 (4,7 %) |
| plain-20000 | 114 | 17 (14,9 %) |
| steppe-1500 | 88 | 15 (17,0 %) |

Le premier pilote a passé 909 tests urbains. Deux échecs étaient également présents sur le moteur précédent, dans le catalogue portuaire et le catalogue des profils. Sur le moteur retenu, les 16 tests de géométrie et les 204 tests ciblés de placement, routage, géographie, fortification et taille passent (5 ignorés). La vérification WASM passe. La parité porte sur les produits du moteur, hors comparaison de pixels.

## Allocateur du service natif Windows

Un dernier essai `d33749d7` change uniquement l’allocateur Rust du service Windows (mimalloc 0.1.52). Les dix entrées de référence et leurs temps restent ceux des passages précédents. Chaque cas retenu pour l’essai démarre dans un processus neuf. Le pic mémoire est le maximum de la mémoire résidente du processus relevé jusqu’à la fin des cinq étapes.

| Ville | Avant (s) | Avec mimalloc (s) | Quartiers (s) | Cycles (milliards) | Pic mémoire (Mio) |
|---|---:|---:|---:|---:|---:|
| isles-500 | 0,791 | 0,732 | 0,495 → 0,500 | 3,39 → 3,13 | 104 → 146 |
| mountains-500 | 0,532 | 0,560 | 0,468 → 0,505 | 2,29 → 2,32 | 103 → 139 |
| steppe-1500 | 1,801 | 1,668 | 1,542 → 1,435 | 7,18 → 6,56 | 92 → 129 |
| river-2500 | 1,333 | 1,246 | 1,139 → 1,077 | 10,69 → 9,77 | 119 → 180 |
| plateau-5000 | 1,164 | 1,101 | 0,994 → 0,991 | 8,62 → 9,26 | 124 → 178 |
| sea-valley-10000 | 1,745 | 1,889 | 1,366 → 1,548 | 13,59 → 12,96 | 163 → 257 |
| caldera-15000 | 2,276 | 2,112 | 1,955 → 1,779 | 23,14 → 19,89 | 207 → 257 |
| estuary-15000 | 3,112 | 2,770 | 2,756 → 2,497 | 16,75 → 14,94 | 134 → 208 |
| plain-20000 | 3,693 | 2,798 | 2,617 → 2,245 | 30,31 → 26,72 | 527 → 702 |
| valley-100000 | 10,376 | 8,469 | 8,270 → 6,738 | 115,04 → 95,08 | 694 → 762 |

Sur les dix terrains, le cumul passe de 26,823 à **23,345 s**. Depuis les 44,810 s du moteur initial, le gain global atteint **47,9 %**. La médiane des gains ville par ville est de 32,0 %. Les 50 produits de la série indépendante, les 50 de la série historique et les 15 des villes de contrôle concordent.

Le service Windows retient cet allocateur. [Mesures détaillées](profilage-allocateur-d33749d7.json)
