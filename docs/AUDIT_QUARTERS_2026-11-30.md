# Qu’est-ce qui coûte encore cher dans `quarters` ?

**Dernière mesure sur les dix terrains à l’échelle.** Le temps cumulé passe de 44,810 à 26,823 s depuis le moteur initial. [Résultats par ville, coût des ponts et sondes des quartiers](PROFILAGE_PONTS_QUARTIERS_2026-11-30.md)

**Campagne sur dix terrains indépendants à l’échelle native.** Le moteur retenu passe de 44,810 à 37,695 s sur cette série (−15,9 %). Les 50 produits concordent. [Atlas, comparatif des trois moteurs et timings ville par ville](PROFILAGE_TERRAINS_INDEPENDANTS_2026-11-30.md)

## Génération complète, passe du 30 novembre sur les cinq étapes

Le moteur natif `03872a15` génère les dix villes en **44,682 s**, contre **71,783 s** sur le moteur initial `1ffe1d80` et **45,999 s** sur `cd8ccf14`. Le gain cumulé atteint **27,101 s (37,8 %, ×1,61)**. Le gain médian par ville est de **27,1 %**. Seule la ville romaine côtière atteint déjà la moitié du temps initial. Pour atteindre cette moitié en cumul, il reste **8,790 s** à gagner. Pour atteindre le quart du temps initial, il reste **26,736 s**.

Un seul processus neuf par ville, sur les mêmes douze cœurs, avec les requêtes du jeu de référence, sans sonde, depuis le chargement du raster jusqu’aux emplacements de bâtiments. Les 65 couples entrée/sortie des dix villes et des trois villes réservées concordent avec la référence selon la normalisation du protocole (temps interne retiré, identifiants de session normalisés, charge utile conservée). Le terrain amont, les maisons détaillées et le rendu sont hors chronométrage. Chaque durée est une observation unique.

### Dix villes de la campagne principale

| Ville | Initial (s) | Passe précédente (s) | Candidat (s) | Gain depuis l’initial | Gain de cette passe (s) |
|---|---:|---:|---:|---:|---:|
| Village organique, 600 | 0,644 | 0,633 | 0,549 | 14,7 % | 0,084 |
| Mongol, 800 | 1,759 | 1,608 | 1,564 | 11,1 % | 0,044 |
| Grille américaine, 20 000 | 2,375 | 1,639 | 1,541 | 35,1 % | 0,098 |
| Romain, rivière, 15 000 | 5,495 | 3,771 | 3,924 | 28,6 % | -0,153 |
| Romain, côte, 15 000 | 18,433 | 8,385 | 8,318 | 54,9 % | 0,067 |
| Halfling, versant, 10 000 | 10,505 | 6,981 | 6,971 | 33,6 % | 0,010 |
| Persan, vallée encaissée, 20 000 | 14,296 | 8,561 | 8,042 | 43,7 % | 0,518 |
| Hanse, estuaire, 15 000 | 3,085 | 2,473 | 2,322 | 24,7 % | 0,151 |
| Organique, intérieur, 10 000 | 3,169 | 2,576 | 2,502 | 21,0 % | 0,074 |
| Organique, 100 000 | 12,023 | 9,372 | 8,949 | 25,6 % | 0,423 |
| **Cumul** | 71,783 | 45,999 | 44,682 | 37,8 % | 1,317 |

### Où change le temps

| Étape | Initial (s) | Passe précédente (s) | Candidat (s) | Milliards de cycles, précédent → candidat |
|---|---:|---:|---:|---:|
| raster | 1,336 | 1,296 | 0,959 | 3,6 → 3,5 |
| quarters | 64,151 | 39,442 | 38,431 | 352,4 → 332,3 |
| parcels | 2,998 | 2,448 | 2,709 | 36,6 → 30,6 |
| programme | 1,107 | 0,895 | 0,945 | 4,0 → 4,1 |
| buildingSites | 2,191 | 1,917 | 1,638 | 43,4 → 38,7 |

Sur cette passe, les bâtiments gagnent **279 ms (14,5 %)**. Les quartiers gagnent **1,011 s (2,6 %)**. Les parcelles prennent **261 ms** de plus, malgré **5,95 milliards de cycles** économisés. Le programme prend **50 ms** de plus. Le raster varie de **337 ms** et contribue au total mesuré. Sur les cinq étapes, le processus passe de **440,01 à 409,24 milliards de cycles (−7,0 %)**. Ce passage groupé ne permet pas d’attribuer des secondes à chaque modification.

### Trois villes réservées à la validation

| Ville | Initial (s) | Passe précédente (s) | Candidat (s) | Gain depuis l’initial | Gain de cette passe (s) |
|---|---:|---:|---:|---:|---:|
| Village portuaire, 2 500 | 2,420 | 1,793 | 2,113 | 12,7 % | -0,321 |
| Médina | 4,414 | 3,748 | 3,565 | 19,2 % | 0,182 |
| Byzantin, versant, 10 000 | 5,215 | 4,000 | 4,165 | 20,1 % | -0,165 |
| **Cumul** | 12,049 | 9,540 | 9,844 | 18,3 % | -0,304 |

Les trois villes gagnent **18,3 % depuis l’initial**. Cette dernière passe leur coûte **304 ms en cumul (+3,2 %)**, tandis que leurs cycles passent de **88,36 à 79,60 milliards (−9,9 %)**. La hausse du village portuaire se concentre dans les quartiers (+270 ms). Sur le versant byzantin elle se concentre dans les bâtiments (+127 ms). Sur ces deux scénarios, enregistrer moins de cycles de processus ne s’est pas traduit par une latence plus faible.

### Modifications, parité et provenance

- Le cadastre prépare une fois l’îlot et ses projections pour les demi-coupes, filtre les candidats dont le score ne peut plus gagner et reporte la seconde coupe jusqu’à la validation de la première. Les deux côtés gardent leurs emprises propres. La sélection des bâtiments peut s’arrêter dès que la bande proche manque de surface ou que l’aire éloignée a dépassé son seuil.
- Les directions et largeurs de façades sont calculées à la construction de l’index. Le réseau filtre les voisins de pont et de quai avant les calculs exacts. Les recherches d’accès aux sources peuvent partir ensemble lorsque le premier essai nécessite le treillis. Sur la côte romaine, le pic mémoire natif au retour des quartiers passe de 602 à 601 Mio. Le pic du navigateur avec une première tentative coûteuse et acceptée reste à mesurer.
- Chaque flux aléatoire conserve l’état du hachage de son nom. Créer un sous-flux traite seulement son suffixe et conserve la séquence historique. La géographie réutilise l’opérande fixe réduit sur la première tentative du solveur polygonal et reconstruit les opérandes originaux lors des replis.
- Binaire Windows release `03872a154dd9c57ab5cd0b3c2f1c280fde5dbc1c`, SHA-256 `4d504cace327b23b890b9936036209cdd34ef316c21f6295a3dc72514a9c7400`. Les deux comparaisons JSON, rangées sous `web/out/profilage-native-10/fouille-1130/global-03872a15-{full,heldout}/`, contiennent les temps, cycles, pics mémoire et empreintes par étape. Le manifeste du binaire et les résultats des tests se trouvent sous `fouille-1130/03872a15/`.

Les 14 tests de géométrie et les deux tests de parité du générateur aléatoire passent, ainsi que le contrôle de compilation WASM. La suite urbaine compte 906 succès, 25 tests ignorés et deux échecs de catalogue déjà reproduits sur le moteur antérieur (famille portuaire de copper-bastide, 116 profils pour 115 attendus).

## Audit antérieur sur le moteur cd8ccf14

La référence de cette section est le moteur `cd8ccf144cae9163cb73b6364728c9afaa1b0f7a`. Sur les dix villes, la requête prend **39,44 s sur 46,00 s** de génération. Les quatre villes ci-dessous en concentrent **73,3 %**. Un « dessin » est ici un appel à `generate_once`, qui compose les quartiers, trace leurs rues, découpe les îlots et mesure leur capacité. La requête publique `quarters` fait aussi du travail après ce dessin, notamment pour les sources, les murs et les rues menant à des parcelles inoccupées.

### Génération complète au stade cd8ccf14

La cible minimale est de diviser le temps par deux, la cible ambitieuse de le diviser par quatre, à ville identique. Les dix villes passent de **71,783 à 45,999 s**, soit **25,785 s gagnées (−35,9 %, accélération ×1,56)**. Le gain médian calculé ville par ville est de **26,5 %**. Une ville sur dix a atteint −50 %. Les mesures couvrent les cinq requêtes natives depuis le chargement du raster jusqu’aux emplacements des bâtiments, hors rendu et maisons détaillées. Chaque valeur provient d’un passage propre sur douze cœurs. Les empreintes normalisées des cinquante produits concordent entre les deux jeux de mesures.

| Ville | Moteur initial (s) | Moteur actuel (s) | Réduction |
|---|---:|---:|---:|
| Romain, côte, 15 000 | 18,433 | 8,385 | 54,5 % |
| Persan, vallée encaissée, 20 000 | 14,296 | 8,561 | 40,1 % |
| Halfling, versant, 10 000 | 10,505 | 6,981 | 33,5 % |
| Romain, rivière, 15 000 | 5,495 | 3,771 | 31,4 % |
| Grille américaine, 20 000 | 2,375 | 1,639 | 31,0 % |
| Organique, 100 000 | 12,023 | 9,372 | 22,0 % |
| Hanse, estuaire, 15 000 | 3,085 | 2,473 | 19,8 % |
| Organique, site intérieur, 10 000 | 3,169 | 2,576 | 18,7 % |
| Mongol, 800 | 1,759 | 1,608 | 8,6 % |
| Village organique, 600 | 0,644 | 0,633 | 1,6 % |

Pour atteindre **−50 % en cumul**, il reste **10,11 s à gagner** sur les 46,00 s actuelles, soit 22,0 %. Pour **−75 %**, il reste **28,05 s**, soit 61,0 %. Si les quatre autres étapes restent fixes, cela demande de réduire le temps actuel de `quarters` de **25,6 %** et **71,1 %** respectivement. Le suivi par ville permet de voir combien atteignent chaque seuil et d’éviter qu’une forte accélération sur la côte masque un village qui stagne.

Calcul à partir des colonnes `beforeMs` de `implementation-1130/final/comparison-reference-corrected.json` et `afterMs` de `fouille-1130/second/comparison-qualified.json`, appariées par ville et par étape sous `web/out/profilage-native-10/`. [Référence initiale](PROFILAGE_QUARTIERS_2026-11-30.md) · [Mesure actuelle](OPTIMISATION_ROUTAGE_CADASTRE_REMPARTS_2026-11-30.md)

## Où passent les secondes ?

| Ville | Temps public de `quarters` | Détail du passage instrumenté | Conséquence |
|---|---:|---|---|
| Persane, 20 000 hab., vallée encaissée | 7,973 s | Deux dessins de 0,786 et 2,367 s. Dans le second, 871 ms de fortification sur 1 212 ms de composition initiale, dont 324 ms pour les fronts d’eau. | Sur ce dessin, les remparts expliquent 72 % de la composition initiale. Le calcul de capacité synthétique y est déjà chaud. |
| Romaine, 15 000 hab., côte | 7,668 s | La réservation des sources prend 105 puis 1 867 ms. Sur les 16 recherches à file indexée, 26,82 millions d’extractions et 17,45 millions de baisses de priorité. | Les décisions prises avant d’ouvrir une recherche peuvent avoir plus d’effet que le coût d’une opération du tas. |
| Organique, 100 000 hab. | 6,974 s | Un seul dessin de 1,786 s. Ensuite, quatre vérifications cadastrales prennent 527, 468, 177 et 177 ms. La finition suivante prend encore 964 ms, dont 450 ms d’aperçus. | Le travail répété est dans la réévaluation des parcelles et de leurs accès. |
| Halfling, 10 000 hab., versant | 6,285 s | Deux dessins de 1,901 et 2,298 s. Sur trois échantillons d’îlots réels, la coupe prend 192, 196 et 213 ms et l’affectation 6, 7 et 5 ms. | Dans ces échantillons, **601 des 619 ms** vont à la géométrie. |

La colonne publique vient du passage propre final. Les sondes du Persan et du Halfling portent sur ce même moteur. Celles de la côte et des 100 000 habitants portent sur son prédécesseur `0adb9fb2`. Les sondes s’emboîtent, sont arrondies à la milliseconde et s’exécutent avec journalisation. Les sommes de travail des threads peuvent dépasser le temps mural. [Comparaison des deux passes et protocole](OPTIMISATION_ROUTAGE_CADASTRE_REMPARTS_2026-11-30.md)

## Pourquoi le raccourci « supprimer le premier dessin » changerait la ville

Le second dessin reçoit une densité plancher et un rendement calculés à partir de la capacité mesurée sur **les îlots du premier**. Le seuil de relance dépend même de la présence d’un mur au bord de l’eau. À la fin, le moteur choisit le second uniquement si son déficit est strictement plus faible. Une égalité conserve le premier. Sur le Halfling, une fois les champs périphériques traités et la capacité mesurée, il reste environ **9 ms** dans le premier dessin. Reporter seulement ses finitions économiserait au mieux ces millisecondes. [Décision de capacité](../rust/crates/core/src/urban/quarters/capacity.rs#L191) · [Ordre des étapes](../rust/crates/core/src/urban/quarters/pass.rs#L188)

Le journal permet aussi d’isoler les sondes synthétiques sur terrain plat. Le premier dessin en exécute 18 sur le Persan et 9 sur le Halfling. Au second, le compteur vaut zéro sur les deux villes, alors que la composition initiale prend encore **1 212 et 919 ms**. Une table de rendements précalculée bénéficierait au premier dessin à froid. Elle laisserait ces deux temps entiers. Un partage plus ciblé est possible entre deux sondes de pressions différentes si les entrées de la géométrie sont identiques. La pression arrive après la création des rues et des îlots de référence. La fréquence de ces paires reste à établir. [Clé de sonde et construction du quartier de référence](../rust/crates/core/src/urban/footprint/capacity.rs#L551)

## Première modification que je testerais : élaguer la recherche de découpe cadastrale

Dans `parcels::bisect`, une cellule peut essayer **deux axes × six fractions**. Pour chaque combinaison, le moteur cherche une aire par dichotomie, construit les deux moitiés avec le solveur polygonal, puis vérifie accès, largeur et angles avant de comparer le score. Le code minimise ce score et conserve le premier candidat en cas d’égalité. [Boucle et formule du score](../rust/crates/core/src/urban/parcels/bisect.rs#L79)

**Il existe une borne disponible avant toute géométrie.** Le score ajoute un déséquilibre d’aire, la pénalité d’axe (`0` ou `0,35`), l’écart absolu à la fraction tirée et une pénalité de forme. Les termes d’aire et de forme sont positifs ou nuls pour un candidat valide et une aire de cellule finie et positive. La somme « pénalité d’axe + écart de fraction » minore donc le score final. Si elle atteint déjà le meilleur score, le candidat ne peut plus gagner. En particulier, **dès qu’une coupe du premier axe obtient 0,35 ou mieux, les six essais du second axe sont éliminables en bloc**. Le tirage est effectué avant la boucle. On garde les opérations flottantes actuelles sur les candidats restants et le chemin actuel en cas de valeur hors domaine.

Il y a un deuxième arrêt exact pour les essais qui survivent : calculer le premier côté, tester ses pièces dans l’ordre actuel et construire le second seulement si le premier reste admissible. Aujourd’hui les deux intersections sont faites même quand la première moitié est vide ou qu’un de ses lots n’a aucun accès. Le même principe s’applique aux découpes en bandes : après un remplacement qui ramène le nombre de défauts à zéro, aucune direction de remplacement suivante ne peut l’améliorer. [Recherche des directions en bandes](../rust/crates/core/src/urban/parcels/strip_placement.rs#L210)

| Profil Callgrind historique de `quarters` | Appels directs de `bisect` à `half` | Milliards d’instructions dans ces appels |
|---|---:|---:|
| Organique 100 000 | 116 928 | 7,12 |
| Halfling 10 000 | 87 696 | 4,99 |
| Persane 20 000 | 55 704 | 3,47 |
| Dix villes de la campagne Callgrind | **372 000** | **23,11** |

Le corps complet de `bisect`, sous-appels inclus, représentait **27,98 sur 2 010,56 milliards d’instructions (1,39 %)** dans cette campagne Linux antérieure. Le levier est commun à plusieurs villes et sa portée est bornée. Le nombre de candidats effectivement dominés reste inconnu. Le test discriminant consiste à compter les essais rejetés par la borne et par le premier côté sur le candidat actuel, puis à vérifier que la version exhaustive élit exactement les mêmes pièces, dans le même ordre. Les deux campagnes couvrent les mêmes dix villes. Elles utilisent des révisions, des plateformes et des instruments différents.

## Une autre boucle évitable sur les rives

Pour décider si une rue sépare un futur quai de l’eau, `lay_quays` balaie les segments de berge à chaque point interrogé. Il existe déjà un rejet par boîte **à l’intérieur** du balayage. On peut indexer les boîtes englobant les disques d’admissibilité de ces segments une fois par appel, interroger l’index au point, puis conserver le test exact de distance et d’intersection. Prévoir des boîtes arrondies vers l’extérieur et le balayage actuel pour les valeurs hors domaine. Plus loin, la distance minimale de toutes les paires point de quai–segment de port ne sert qu’à décider s’il existe une paire à portée. Un témoin à distance admissible suffit pour arrêter cette boucle. Les entrées finies, les égalités au seuil et le comportement des valeurs atypiques restent à couvrir. [Deux balayages dans la pose des quais](../rust/crates/core/src/urban/macroplan/harbour/quays.rs#L240)

Callgrind attribuait à **toute** la pose des quais 6,65 milliards d’instructions sur le Halfling et 5,95 sur le Persan, bien avant le rejet par boîte actuel. Sur le Halfling final, le deuxième dessin continue d’essayer des quais et le journal rapporte jusqu’à 4 043 rejets pour une seule invocation. Les sondes publient un total de rejets et les motifs de certains rejets. Pour décider si l’index s’amortit, mesurer les segments effectivement visités par point, le temps de construction et le temps total de la pose des quais.

## Deux pistes transversales à instruire

**Préparer les contours fixes de la terre et de l’eau une fois par géographie.** Chaque découpe d’un contour nouveau reconstruit aujourd’hui l’opérande polygonal des terres ou eaux qu’il rencontre, puis exécute l’intersection ou la différence. Les terrains et leurs anneaux restent fixes. On peut conserver leur représentation déjà réduite pour le premier essai exact, en gardant la même emprise combinée, les mêmes opérandes dans le même ordre, la conversion de sortie et tous les replis actuels. Cette économie s’appliquerait dès la première utilisation d’un contour dynamique. Les piles antérieures voient la découpe sèche dans 106/373 échantillons actifs persans et 81/384 halflings. Ces nombres couvrent aussi le solveur. La sonde décisive séparerait préparation, solveur et conversion pour les appels à froid. [Découpe de la géographie](../rust/crates/core/src/urban/geography.rs#L509) · [Opérandes et replis](../rust/crates/geom/src/overlay.rs#L67)

**Distinguer les appels qui veulent un contour de ceux qui veulent une décision.** Par exemple, `parted_by_water` découpe une forme entière pour répondre à une comparaison d’aire mouillée. Le moteur possède déjà `wet_reading`, qui peut certifier de quel côté d’un seuil se situe cette aire. Ici on peut tenter le certificat avec le seuil exact, puis refaire la découpe d’origine en cas d’incertitude. Le compteur à regarder est le coût des découpes évitées moins le coût de *tous* les certificats essayés, y compris ceux qui échouent. À côté, les fronts de rempart utilisent les véritables contours pour placer la muraille. Leurs 324 ms ne sont donc pas un budget attribuable à ce seul prédicat. [Prédicat des remparts](../rust/crates/core/src/urban/fortification/water.rs#L695) · [Certificat géographique](../rust/crates/core/src/urban/geography.rs#L546)

## Ce que la contre-revue avec Fable a changé

Fable 5.2 xhigh a fait un audit du code, puis une seconde lecture avec accès aux journaux côtiers. Nous avons confronté ses propositions aux appels réels.

- **Réduire le contour d’eau à quelques arêtes locales.** Conserver les bornes de la carte conserve l’échelle de l’overlay. Cela ne prouve pas que le raccourci conserve les intersections après arrondi, les trous, le sommet de départ ou le même repli sur une géométrie dégénérée. Nous retenons d’abord la préparation de l’opérande fixe complet. Les 256 entrées du cache de résultats méritent aussi deux compteurs : appels trop gros pour entrer et recomputations après éviction. Un échec de cache peut représenter la première visite, une éviction ou une nouvelle tentative de stocker un résultat trop gros. Les paliers du journal ne donnent ni le nombre de formes distinctes ni le taux de succès final. [Cache des contours](../rust/crates/core/src/urban/geography.rs#L65)
- **Côte romaine : le cache de routes aurait eu zéro succès.** Il y a 24 essais, **24 couples porte–but distincts**, 20 trajets refusés par un obstacle et 4 admis. Les 6 premiers essais aboutissent par segment direct, dont 4 refusés après coup. Dans la seconde réservation, deux autres trajets directs sont admis et les **16 recherches sur treillis** finissent toutes refusées. Les 20 refus ont leurs deux extrémités hors de l’obstacle qui les rejette. Un test d’extrémité ne les élimine donc pas. Un test de séparation sur les cellules de la fenêtre reste insuffisant : le raccord final des lacets peut déporter le chemin, et le vrai prédicat porte sur plus de 0,05 m² de recouvrement entre une pièce du ruban et une réserve individuelle. [Recherche et contrôle du ruban](../rust/crates/core/src/urban/springs.rs#L156) · [Raccord des lacets](../rust/crates/core/src/urban/routing.rs#L1335)
- **Côte romaine : essayer deux groupes au lieu de trois.** Fable propose de laisser le premier essai seul quand le segment direct convient. Quand il exige le treillis, le grouper avec les suivants. Sur la séquence coûteuse, on passerait de **1 + 8 + 7 à 8 + 8** sur le profil natif. Les routes candidates, leur rang et le nombre d’essais consommés jusqu’au premier admissible doivent rester identiques. Garder la limite de concurrence de la cible et le budget de la source. Un premier essai coûteux mais admissible provoquerait du calcul spéculatif : mesurer aussi ce cas, les cycles et le pic mémoire. Le journal donne 1,867 s pour l’ensemble de la réservation, sans décomposer les temps par groupe. Nous retirons toute prévision de secondes gagnées avant cette mesure. [Ordonnancement et restitution du budget](../rust/crates/core/src/urban/springs.rs#L204)
- **Grande ville : le cache cadastral marche déjà lors des dernières passes.** Sur les quatre vérifications, les couples succès/échecs de découpe d’îlot sont `1/1923`, `419/1440`, `1854/4` et `1857/1`. La génération des parcelles descend de **355 à 23 ms**, tandis que leur affectation prend encore **119 et 120 ms** aux deux dernières vérifications. Agrandir ce cache offrirait très peu sur ces deux dernières coupes. Un traitement incrémental peut réutiliser les faits géométriques des lots intacts et les voisinages dont les contacts sont restés identiques. Il faut rejouer les décisions de réservation et d’affectation dans l’ordre global, car une seule rue retirée peut changer à qui revient le dernier logement. Le partage des faits n’est intéressant que si son coût bat la reconstruction complète. [Entrées de la découpe](../rust/crates/core/src/urban/parcels/cadastre.rs#L132) · [Consommateurs de l’affectation](../rust/crates/core/src/urban/trim.rs#L112)

## Ordre proposé et part de `quarters` à titre de diagnostic

1. **Halfling et 100 000 habitants** : compter les essais cadastraux dominés, tester le rejet avant géométrie et le rejet après le premier côté. Comparer les pièces élues à la recherche exhaustive et les cycles de `quarters`.
2. **Persan et Halfling** : séparer préparation, solveur et conversion sur les découpes sèches à froid. Essayer les opérandes fixes si la préparation pèse. Sur les quais, compter les segments visités pour savoir si l’index se justifie. Comparer chaque contour, trous et ordre des sommets compris.
3. **Côte romaine** : chronométrer les trois groupes de routes. Essayer le regroupement si le premier groupe isolé allonge le temps mural. Contrôler les chemins retenus, les décisions d’obstacle, le budget restant et le pic mémoire. Sur **100 000 habitants**, poursuivre l’affectation incrémentale seulement après attribution de ses coûts par passe.

À chaque candidat retenu, rejouer à froid les cinq produits natifs des dix villes et des trois villes tenues à part, avec la même normalisation qu’à la référence et un diff détaillé au premier écart. Les treize villes constituent un filet de régression, en complément de la preuve locale et des cas de seuil, d’égalité et de géométrie dégénérée. Les campagnes existantes comparent les produits de génération. La parité visuelle pixel à pixel reste une validation distincte.

**Diviser par deux le temps de tous les `quarters` ne ferait descendre leur part médiane que de 84,42 % à 73,09 %.** En laissant les autres étapes à leurs temps mesurés et en appliquant le même facteur à chaque ville, il faudrait **49,5×** pour une part médiane de 10 %. Pour une part cumulée de 10 %, le calcul est différent : 6,557 s d’autres étapes autorisent 0,729 s de quartiers sur dix villes, contre 39,442 s aujourd’hui, soit **54,1×**. Aucune des mesures disponibles ne permet de promettre ces facteurs. Les gains proposés dans cet audit restent à mesurer.

### Données de vérification

Sous `web/out/profilage-native-10/` dans le workspace de mesure :

- `fouille-1130/second/comparison-qualified.json` contient temps, cycles et empreintes par ville et par étape.
- `fouille-1130/{second-probes,coast-probes,walls-probes}/<ville>/engine.log` fournit les étapes et les appels. Les valeurs de ce rapport s’arrêtent au retour de la première requête `/urban` de chaque ville. Les piles de six secondes du candidat précédent sont dans `fouille-1130/residual/`.
- `callgrind/<ville>/quarters-edges.tsv`, `quarters-functions.tsv` et `quality.json` fournissent, respectivement, les appels directs avec leurs instructions, les fonctions et le dénominateur par requête Linux.
- `audit-quarters-apres-cd8/` contient la lecture structurée des sondes (`sondes.json`), son extracteur et les deux avis de Fable. Les estimations de son premier avis sont remplacées par les vérifications ci-dessus.
