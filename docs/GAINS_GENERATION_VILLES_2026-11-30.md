# Gains de génération sur dix terrains indépendants

Le moteur retenu est `8baf7d1d`. Les cinq étapes natives des dix villes passent de **44,810 à 22,625 s** depuis le moteur initial. Le gain global est de **49,5 %**, dont **15,070 s** gagnées depuis le moteur publié au début de cette campagne. Il reste **0,220 s** à gagner pour diviser le temps par deux, et **11,423 s** pour le diviser par quatre.

| Étape du travail | Révision mesurée | Temps (s) | Dont quartiers (s) | Cycles du processus (milliards) |
|---|---|---:|---:|---:|
| Référence initiale | `1ffe1d80` | 44,810 | 37,489 | 381,20 |
| Publié au départ | `03872a15` | 37,695 | 30,499 | 282,40 |
| Ponts et premiers index | `2674441b` | 32,705 | 24,686 | 310,48 |
| Chargement et index ajustés | `6bbfc6c3` | 26,823 | 21,602 | 231,01 |
| Allocateur Windows | `d33749d7` | 23,345 | 19,315 | 200,63 |
| Découpes, camps et recherches de pente | `8baf7d1d` | 22,625 | 17,784 | 188,64 |

| Ville | Initial (s) | Publié au départ (s) | Retenu (s) | Quartiers retenus (s) | Gain depuis l’initial | Pic résident (Mio) |
|---|---:|---:|---:|---:|---:|---:|
| isles-500 | 1,069 | 1,006 | 0,688 | 0,476 | 35,7 % | 151 |
| mountains-500 | 0,829 | 0,715 | 0,498 | 0,446 | 39,9 % | 132 |
| steppe-1500 | 2,296 | 2,071 | 0,926 | 0,620 | 59,7 % | 138 |
| river-2500 | 1,857 | 1,691 | 1,407 | 1,145 | 24,2 % | 181 |
| plateau-5000 | 1,595 | 1,348 | 1,079 | 0,931 | 32,3 % | 159 |
| sea-valley-10000 | 2,329 | 2,042 | 1,502 | 1,259 | 35,5 % | 253 |
| caldera-15000 | 3,198 | 2,539 | 2,172 | 1,778 | 32,1 % | 250 |
| estuary-15000 | 3,689 | 3,349 | 2,714 | 2,363 | 26,4 % | 204 |
| plain-20000 | 4,438 | 3,509 | 2,939 | 2,188 | 33,8 % | 653 |
| valley-100000 | 23,511 | 19,425 | 8,701 | 6,577 | 63,0 % | 771 |

La médiane des gains individuels est de **34,6 %**. **2/10** villes atteignent −50 % individuellement et **0/10** atteignent −75 %. Le cas le plus lent conserve son poids réel dans le total.

| Étape | Initial (s) | Retenu (s) | Cycles initiaux → retenus (milliards) |
|---|---:|---:|---:|
| raster | 2,386 | 0,426 | 11,53 → 1,21 |
| quarters | 37,489 | 17,784 | 289,46 → 145,51 |
| parcels | 2,399 | 1,832 | 34,95 → 19,17 |
| programme | 0,868 | 0,524 | 4,29 → 2,05 |
| buildingSites | 1,667 | 2,060 | 40,97 → 20,69 |

## Où les secondes sont passées

- **Ponts et terrain régional.** La première passe évite des recherches de pont impossibles. Sur la grande vallée, la demande de pont la plus coûteuse tombe de 10 096 à 323 ms sous sonde. La deuxième passe réserve les index aux requêtes qui les réutilisent. Elle prépare aussi les champs régionaux à leur première demande. Cette économie de chargement dépend des routes déjà fixées dans le corpus.
- **Allocations.** Changer seulement l’allocateur du service Windows économise 3,478 s sur les dix villes, dont 1,907 s dans la grande vallée et 0,894 s dans la plaine. La série historique gagne aussi 5,854 s. L’allocateur augmente le pic résident du processus. Pour la plaine, il passe de 527 à 702 Mio sur l’essai isolé, puis à 653 Mio sur le moteur final. Pour la vallée, ces pics sont de 694, 762 et 771 Mio. Les chiffres de cette campagne portent sur Windows.
- **Camps, découpes et approches de pont.** Le moteur réutilise les buffers des petites découpes et les hauteurs déjà lues aux extrémités des arêtes de routage. Dans le camp, il évite un nettoyage sans effet et des évaluations qui donnent le même plan. Cette passe gagne 0,720 s de plus sur le total et 1,531 s sur les quartiers. À elle seule, la steppe gagne 0,742 s. Quatre villes prennent entre 0,059 et 0,232 s de plus que sur la passe allocateur seul. La série historique gagne encore 0,713 s et les trois villes de contrôle reprennent 0,129 s.

### Ce qui coûte encore

| Sonde sur une même ville | Avant les deux dernières passes | Moteur retenu |
|---|---:|---:|
| Premier nettoyage du camp de steppe | 452 ms | 0 ms à la résolution de la sonde |
| Plus longue demande d’approche de pont dans l’estuaire | 1 302 ms | 1 124 ms |
| Premier nettoyage dans la grande vallée | 2 279 ms | 1 885 ms |
| Finition du nettoyage dans la grande vallée | 946 ms | 975 ms |
| Premier nettoyage dans la plaine | 497 ms | 388 ms |

Ces sondes sont issues de rejeux instrumentés distincts de la mesure principale. Pour chaque ligne, on prend l’appel le plus long de la première requête quartiers. Des étapes sont imbriquées. Les additionner compterait une partie du travail plusieurs fois.

Les quartiers occupent encore **78,6 % du temps cumulé**, malgré une baisse de **52,6 %** de leur durée. Les deux postes à étudier en priorité sont le nettoyage de la grande vallée et les approches de pont encore réalisables dans l’estuaire. Pour les emplacements de bâtiments, les cycles tombent de 40,97 à 20,69 milliards tandis que le temps mural monte de 1,667 à 2,060 s. Sur les deux dernières passes, la grande vallée explique à elle seule 0,446 s de hausse à cette étape. Il faudrait distinguer travail effectif, synchronisation et durée de réponse avant d’attribuer cette différence.

## Contrôles

Les 50 produits des dix terrains indépendants, les 50 de la série historique et les 15 des villes tenues à part correspondent à la référence après normalisation. Sur la série historique à relief partagé, le total passe de **71,783 à 36,998 s** depuis l’initial. Les trois villes de contrôle passent de **9,844 à 7,730 s** depuis le moteur publié avant cette campagne. Les cinq réseaux régionaux recalculés après le changement de chargement sont identiques, au premier appel et à la réutilisation.

Chaque couple ville et moteur a fait un passage séquentiel en processus neuf, sur les mêmes douze cœurs. Le chronomètre couvre le chargement du terrain, les quartiers, les parcelles, le programme et les emplacements des bâtiments. Les routes régionales des villes sont fixées avant la mesure. Quand un consommateur en a besoin, les champs régionaux sont calculés à sa première demande. La synthèse du relief, la fabrication des maisons détaillées et le rendu à l’écran sont hors mesure. La comparaison porte sur les sorties natives. Le passage unique ne donne pas d’intervalle de confiance.

Le moteur final passe les **18 tests de géométrie** et **125 tests ciblés du cœur urbain** (7 ignorés), ainsi que la vérification de compilation WASM. Les tests différentiels couvrent notamment les découpes obliques près des seuils d’arrondi, les chemins de pont dans les deux sens, l’ordre de choix du plan du camp et le premier nettoyage. Les **10 tests du service Windows** passent sur la révision qui introduit l’allocateur. Sur la première passe, la suite urbaine large comptait 909 succès et deux échecs préexistants dans les catalogues portuaire et de profils.

[Mesures structurées](profilage-quatre-passes-2026-11-30.json) · [Détail des ponts, de la taille et du tas Windows](PROFILAGE_PONTS_QUARTIERS_2026-11-30.md) · [Terrains et implantations](PROFILAGE_TERRAINS_INDEPENDANTS_2026-11-30.md)
