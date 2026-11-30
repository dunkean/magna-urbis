# Génération sur dix terrains indépendants à l’échelle native

**Dernière mesure sur les dix terrains à l’échelle.** Le temps cumulé passe de 44,810 à 26,823 s depuis le moteur initial. [Résultats par ville, coût des ponts et sondes des quartiers](PROFILAGE_PONTS_QUARTIERS_2026-11-30.md)

Les dix cartes ont chacune leur graine, leur relief, leur masque d’eau et leurs contours vectoriels propres. Les trois terrains procéduraux et les sept terrains Neural Python proviennent du catalogue de décors de production. Le décodeur et le transport de V2 ont exporté chacun à sa largeur d’origine et à 1 024 × 1 024 cellules. Les fichiers de hauteur, d’eau et de géométrie ont dix empreintes distinctes dans chacune des trois catégories.

![Atlas des dix terrains avec les rayons et les barres d’échelle](images/terrains-independants-2026-11-30.png)

La campagne historique à 71,783 s utilisait dix configurations sur sept emplacements normalisés d’un même raster. Sa ville de 100 000 habitants multipliait les coordonnées horizontales par quatre. Cette nouvelle série constitue une référence distincte. [Mesures de la série historique](AUDIT_QUARTERS_2026-11-30.md)

## Cartes et implantations

Le rayon est celui que V2 projette à partir de la population. Le relief local est l’écart entre les 90ᵉ et 10ᵉ centiles d’altitude sur les cellules sèches du disque. La surface constructible est une mesure de présélection par pente et eau dans le même disque. Le cadastre effectivement bâti dépend ensuite du moteur.

| Terrain | Culture | Habitants | Largeur (km) | m/cellule | Rayon (m) | Relief local (m) | Constructible (ha) |
|---|---|---:|---:|---:|---:|---:|---:|
| isles-500 | japanese-jokamachi | 500 | 4 | 3,91 | 221 | 9,3 | 14,2 |
| mountains-500 | khmer | 500 | 4 | 3,91 | 221 | 28,6 | 15,0 |
| steppe-1500 | mongol-ordu | 1 500 | 4 | 3,91 | 355 | 8,8 | 39,6 |
| river-2500 | european-organic | 2 500 | 4 | 3,91 | 431 | 25,1 | 43,2 |
| plateau-5000 | persian | 5 000 | 4 | 3,91 | 562 | 41,9 | 78,3 |
| sea-valley-10000 | caucasian-highland | 10 000 | 4 | 3,91 | 735 | 10,8 | 151,8 |
| caldera-15000 | roman-core | 15 000 | 4 | 3,91 | 861 | 31,0 | 227,4 |
| estuary-15000 | hanseatic | 15 000 | 4 | 3,91 | 861 | 20,4 | 185,2 |
| plain-20000 | chinese | 20 000 | 16 | 15,62 | 963 | 27,2 | 228,6 |
| valley-100000 | european-organic | 100 000 | 16 | 15,62 | 1 816 | 71,6 | 881,8 |

Le village de l’archipel dispose de 14,1 ha constructibles d’un seul tenant, à 107 m du rivage. Le bourg de 2 500 habitants se trouve à 101 m du fleuve, dont la largeur médiane locale est de 74 m. La ville maritime de 10 000 habitants s’inscrit dans une vallée bordée de deux flancs qui dominent le fond d’au moins 54 m. Pour l’estuaire de 15 000 habitants, le contact direct entre eau fluviale et mer reliée au bord de carte est à 489 m du centre. La métropole de 100 000 habitants a une marge de 2 383 m jusqu’au bord de la carte pour un rayon de 1 816 m. Les sommets des îlots urbains produits sur les dix cartes restent dans le domaine du terrain. La marge effective descend à 26 m pour la métropole et 42 m pour l’estuaire.

Les décors et leurs implantations sont conservés localement dans `web/out/profilage-native-10/terrains-independants-1130/terrains-et-implantations.zip`. Les dix centres, rayons, graines et empreintes figurent également dans le [manifeste de la campagne](terrains-independants-2026-11-30.json).



## Mesures natives

Chaque moteur a exécuté chaque ville une fois, en processus neuf, sur douze cœurs réservés, séquentiellement. Le moteur initial et le pilote littoral ont alterné leur ordre de passage. Le moteur retenu a ensuite parcouru les dix villes dans le même ordre. Les deux comparaisons utilisent le même passage initial. Aucun intervalle de confiance ne peut être estimé sur un passage. Le chronométrage couvre le chargement du raster, les quartiers, les parcelles, le programme et les sites de bâtiments. Le terrain et les routes régionales sont figés avant le chronométrage. Les comparaisons portent sur les produits natifs. La saison et le style de rendu ne sont pas chronométrés.

Les dix villes passent de **44,810 à 37,695 s** entre le moteur initial et le moteur retenu `03872a15`, soit **15,9 % de temps gagné**. Les cycles du processus passent de **381,20 à 282,40 milliards**. Les empreintes de sortie concordent pour **50/50** produits.

| Ville | Initial (s) | Retenu (s) | Gain | Quartiers avant → après (s) | Parcelles / sites produits¹ | Parité |
|---|---:|---:|---:|---:|---:|---:|
| isles-500 | 1,069 | 1,006 | 5,9 % | 0,607 → 0,490 | 166 / 151 | 5/5 |
| mountains-500 | 0,829 | 0,715 | 13,8 % | 0,594 → 0,462 | 175 / 120 | 5/5 |
| steppe-1500 | 2,296 | 2,071 | 9,8 % | 1,683 → 1,535 | 485 / 291 | 5/5 |
| river-2500 | 1,857 | 1,691 | 8,9 % | 1,454 → 1,234 | 970 / 818 | 5/5 |
| plateau-5000 | 1,595 | 1,348 | 15,5 % | 1,272 → 1,023 | 633 / 513 | 5/5 |
| sea-valley-10000 | 2,329 | 2,042 | 12,3 % | 1,704 → 1,453 | 3523 / 2959 | 5/5 |
| caldera-15000 | 3,198 | 2,539 | 20,6 % | 2,583 → 1,996 | 2161 / 1833 | 5/5 |
| estuary-15000 | 3,689 | 3,349 | 9,2 % | 3,173 → 2,830 | 2079 / 1871 | 5/5 |
| plain-20000 | 4,438 | 3,509 | 20,9 % | 3,511 → 2,582 | 4615 / 3799 | 5/5 |
| valley-100000 | 23,511 | 19,425 | 17,4 % | 20,908 → 16,894 | 18454 / 17706 | 5/5 |

¹ Totaux portés par les réponses `programme` et `buildingSiteVisuals` du candidat.

Le gain médian par ville est de **13,0 %**. **0/10** villes atteignent −50 % et **0/10** atteignent −75 %. Le seuil de moitié sur la somme est de 22,405 s.

| Étape | Initial (s) | Retenu (s) | Gain | Cycles en milliards, initial → candidat |
|---|---:|---:|---:|---:|
| raster | 2,386 | 2,581 | -8,2 % | 11,53 → 11,53 |
| quarters | 37,489 | 30,499 | 18,6 % | 289,46 → 212,03 |
| parcels | 2,399 | 2,107 | 12,2 % | 34,95 → 26,18 |
| programme | 0,868 | 0,744 | 14,3 % | 4,29 → 3,18 |
| buildingSites | 1,667 | 1,764 | -5,8 % | 40,97 → 29,48 |

Les cinq centres conservés utilisent les routes enregistrées dans leur décor. Les cinq centres déplacés utilisent des routes recalculées sur leur propre raster avant les mesures. Les routes, la graine de la ville, ses paramètres et les cinq requêtes sont identiques pour chaque paire de moteurs. Les produits binaires sont comparés intégralement et les réponses JSON utilisent la même normalisation que la série historique (temps interne et partie éphémère des identifiants).

SHA-256 du moteur initial `747c379df937ab4f22819d528b85b1d9617bac05614bdc0f3ac80e806bb61949`. SHA-256 du moteur retenu `4d504cace327b23b890b9936036209cdd34ef316c21f6295a3dc72514a9c7400`. Mesures et réponses brutes dans `web/out/profilage-native-10/terrains-independants-1130/runs/03872a15/`.


## Décision sur la dernière optimisation du littoral

| Ville | Moteur initial (s) | Moteur retenu `03872a15` (s) | Pilote littoral `0eaa3790` (s) |
|---|---:|---:|---:|
| isles-500 | 1,069 | 1,006 | 0,992 |
| mountains-500 | 0,829 | 0,715 | 0,741 |
| steppe-1500 | 2,296 | 2,071 | 2,090 |
| river-2500 | 1,857 | 1,691 | 1,571 |
| plateau-5000 | 1,595 | 1,348 | 1,355 |
| sea-valley-10000 | 2,329 | 2,042 | 1,796 |
| caldera-15000 | 3,198 | 2,539 | 2,687 |
| estuary-15000 | 3,689 | 3,349 | 3,380 |
| plain-20000 | 4,438 | 3,509 | 3,355 |
| valley-100000 | 23,511 | 19,425 | 19,550 |
| **Total** | **44,810** | **37,695** | **37,516** |
| **Milliards de cycles de processus** | **381,20** | **282,40** | **303,19** |

Le pilote réutilise les contours entiers du rivage lorsque les grilles coïncident et évite certaines intersections géométriques. Il gagne 179 ms en cumul sur les dix terrains indépendants (0,48 %) avec 7,4 % de cycles supplémentaires. La métropole y prend 124 ms de plus. Sur la série historique, il passe de 44,682 à 44,748 s, et sur les trois villes de contrôle, de 9,844 à 9,273 s. Les produits concordent sur les trois séries. Les 15 tests géométriques, les 169 tests ciblés de composition, fortification et programme ainsi que la vérification WASM passent sur ce pilote. L’effet chronométrique varie selon les cartes et reste faible en cumul. Le moteur retenu en production est `03872a15`.

## Où chercher les secondes restantes

Sur les terrains indépendants, il reste **15,291 s** à retrancher aux 37,695 s pour diviser par deux le temps initial. Les quartiers prennent **30,499 s**. Si les quatre autres étapes gardent leur coût, atteindre la cible demande de retirer **50,1 % du temps actuel des quartiers**. La métropole en vallée concentre **16,894 s** de quartiers à elle seule. Ses 18 454 parcelles et 17 706 emplacements de bâtiments donnent un cas de charge concret pour examiner les répétitions du cadastre, des contrôles d’accès et de l’assemblage final. La plaine chinoise et l’estuaire hanséatique permettent ensuite de vérifier si un gain se retrouve sur des géométries différentes. L’attribution de ces secondes à une boucle précise sur ce nouveau corpus requiert des sondes internes.
