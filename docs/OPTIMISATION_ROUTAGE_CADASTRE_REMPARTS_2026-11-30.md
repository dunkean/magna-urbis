# Coût des quartiers après optimisation des recherches de tracés et de parcelles

Sur les dix villes de la campagne native, le candidat `0adb9fb2` fait passer les quartiers de **45,34 à 40,57 s** (−10,5 %) et les cinq requêtes de **52,70 à 47,04 s** (−10,7 %). Les quartiers consomment **353,68 milliards de cycles**, contre 387,03 milliards auparavant (−8,6 %). Par rapport aux 64,15 s de la référence initiale, le gain cumulé sur les quartiers atteint **36,8 %**. [Mesures de la passe précédente](OPTIMISATION_QUARTIERS_2026-11-30.md)

## Dix villes de référence

| Ville | Quartiers avant → après (s) | Gain mural | Cycles avant → après (milliards) | Pic avant → après (Mio) |
|---|---:|---:|---:|---:|
| `q-eo-600-plain` | 0,628 → 0,426 | 32,1 % | 2,51 → 2,16 | 99 → 98 |
| `q-mongol-800-plain` | 1,478 → 1,316 | 11,0 % | 4,84 → 4,46 | 91 → 93 |
| `q-american-20000-plain` | 1,441 → 1,301 | 9,7 % | 10,44 → 9,15 | 139 → 143 |
| `w-roman-15000-river` | 3,876 → 3,599 | 7,1 % | 35,46 → 32,40 | 184 → 190 |
| `w-roman-15000-coast` | 10,201 → 7,840 | 23,1 % | 88,47 → 75,99 | 636 → 601 |
| `q-halfling-10000-flank` | 6,811 → 6,406 | 6,0 % | 54,34 → 50,12 | 218 → 216 |
| `q-persian-20000-deep` | 8,626 → 8,245 | 4,4 % | 73,01 → 67,98 | 195 → 202 |
| `w-hanseatic-15000-estuary` | 2,182 → 2,082 | 4,6 % | 14,57 → 13,85 | 148 → 147 |
| `q-pair-b-inside` | 2,363 → 2,403 | -1,7 % | 18,78 → 18,47 | 146 → 148 |
| `s-eo-100000-smooth` | 7,730 → 6,948 | 10,1 % | 84,62 → 79,11 | 424 → 424 |

| Requête | Avant (s) | Après (s) | Gain mural | Cycles avant → après (milliards) |
|---|---:|---:|---:|---:|
| raster | 1,128 | 1,069 | 5,2 % | 3,81 → 3,52 |
| quarters | 45,337 | 40,566 | 10,5 % | 387,03 → 353,68 |
| parcels | 2,815 | 2,566 | 8,8 % | 36,90 → 35,71 |
| programme | 1,002 | 0,956 | 4,5 % | 4,79 → 3,96 |
| buildingSites | 2,422 | 1,886 | 22,1 % | 43,55 → 44,09 |
| **Total** | 52,702 | 47,044 | 10,7 % | 476,07 → 440,95 |

Les raccordements côtiers expliquent une partie des 2,36 s gagnées sur la côte romaine. Le cas intérieur organique prend 40 ms de plus malgré une petite baisse des cycles. La médiane de la part des quartiers dans la génération monte de 83,72 % à 84,77 %, car le reste de la chaîne accélère aussi. Pour obtenir une part **cumulée** de 10 % en gardant fixes les 6,48 s des autres étapes, il faudrait environ **0,72 s** de quartiers sur les dix villes.

## Trois villes tenues à part

| Ville | Quartiers avant → après (s) | Gain mural | Cycles avant → après (milliards) | Pic avant → après (Mio) |
|---|---:|---:|---:|---:|
| `q-eo-2500-harbor` | 1,589 → 1,721 | -8,3 % | 14,69 → 12,25 | 299 → 232 |
| `q-pair-b-medina` | 3,636 → 3,419 | 6,0 % | 30,66 → 26,51 | 153 → 154 |
| `q-byzantine-10000-flank` | 3,902 → 3,405 | 12,7 % | 34,01 → 32,88 | 216 → 216 |

| Requête | Avant (s) | Après (s) | Gain mural | Cycles avant → après (milliards) |
|---|---:|---:|---:|---:|
| raster | 0,290 | 0,285 | 1,7 % | 1,02 → 1,03 |
| quarters | 9,127 | 8,545 | 6,4 % | 79,36 → 71,64 |
| parcels | 0,557 | 0,498 | 10,6 % | 7,45 → 7,39 |
| programme | 0,183 | 0,172 | 6,1 % | 1,01 → 0,73 |
| buildingSites | 0,540 | 0,371 | 31,4 % | 6,58 → 6,83 |
| **Total** | 10,698 | 9,871 | 7,7 % | 95,42 → 87,62 |

Les treize cas consomment tous moins de cycles dans les quartiers. Le port organique de 2 500 habitants prend 132 ms de plus sur ce passage, avec 16,6 % de cycles en moins et un pic de mémoire inférieur de 67 Mio.

## Changements et mesures internes

- **Réseaux de rues sur berge.** Un sommet partagé par plusieurs rues est testé une fois par composante. Les détours sont examinés dans l’ordre stable de leur longueur. Dès qu’un coin donne deux segments secs et libres, la recherche peut s’arrêter. Sur les deux appels instrumentés de la côte romaine, `tail.join_bank_networks` passe de **923 à 84 ms** cumulés.
- **Routage des sources.** Une arrivée déjà développée peut dominer certaines directions d’une arrivée ultérieure. L’ordre des directions restantes et la pente calculée au premier passage sur l’arête sont conservés. Sur les essais côtiers instrumentés, le nouveau compteur relève **124,68 millions de transitions écartées**. La réservation des sources du dernier dessin passe de **2,518 à 1,867 s**. La mémoire maximale au retour des quartiers, sur le passage chronométré, descend de 636 à 601 Mio. Les tests de traversée à pente illimitée évitent également des interpolations sur les surfaces à hauteurs finies certifiées.
- **Affectation et aperçu des bâtiments.** Les demandes d’existence d’une enveloppe s’arrêtent dès qu’un rectangle admissible est trouvé. Les coupes d’un polygone sont partagées entre les 66 bandes testées par orientation. Un aperçu courant qui ne dépend pas du choix d’une cour peut se terminer avant la recherche de recettes. Sur la côte, les aperçus du dernier élagage passent de **183 à 43 ms** cumulés. La requête publique `buildingSites` gagne 536 ms de temps mural sur les dix villes, avec 1,2 % de cycles **supplémentaires**.
- **Relief et capacité.** Le candidat densifié conserve la finition et l’évaluation cadastrale seulement si elles peuvent changer la sélection. Le cas côtier enregistre une réutilisation du même plan formel. Le dessin préalable reste nécessaire.
- **Remparts et découpe.** Les replis d’enceinte sont cherchés par groupes d’arêtes et certains résultats du tour précédent sont réutilisés si la chaîne entière est identique. La découpe de quartiers réutilise les directions des routes régionales. Les temps de la ville persane et du cas halfling incluent toutes ces modifications et les changements cadastraux.

## Conditions de comparaison

Le service privé Windows démarre à froid sur chaque ville. Les cinq appels qui suivent partagent sa session. Les villes passent une seule fois, séquentiellement et avec la même affinité sur douze cœurs physiques. Les passages instrumentés sont séparés des chronos. Les compteurs de cycles couvrent les threads du processus. Le pic mémoire est le maximum atteint depuis son lancement au retour de la requête des quartiers. Les sondes comparées proviennent de `46f10765` et `0adb9fb2`. Les chronos propres et le contrôle de parité utilisent `2cfbf5cd` et `0adb9fb2`.

Les vérifications comparent le manifeste, les entrées et chacun des **65 produits** des deux exécutables. Les réponses binaires utiles sont identiques octet par octet. Le JSON est normalisé pour les clés, les temps et les identifiants de session volatils, en gardant l’ordre des listes. Cette campagne mesure le moteur CPU. La comparaison de pixels du rendu GPU et les performances du navigateur restent hors de cette mesure.

Les replays et les sondes se trouvent dans `web/out/profilage-native-10/fouille-1130/`. Les deux fichiers `final/comparison-qualified.json` et `heldout/comparison-qualified-heldout.json` regroupent les temps, cycles, pics et SHA-256 par appel. Le moteur, ses symboles et son manifeste sont dans `0adb9fb2/`. Le conseil de Fable et sa relecture ciblée sont archivés dans `fable.md` et `fable-review.md`.

## Deux profils résiduels sur le premier candidat

Un échantillonnage séparé de six secondes a suivi les quartiers persans et halflings avec symboles natifs. Les cinq sorties instrumentées de chacun correspondent aussi au passage propre. Les piles sont dans `residual/<ville>/stacks.txt`. Les pourcentages inclusifs des fonctions imbriquées se recoupent.

- **Persan encaissé.** Le dessin initial occupe 3,67 s. Les trois appels d’ajustement des enceintes prennent ensemble 0,89 s, auxquels s’ajoutent d’autres opérations sur les remparts. Sur les 373 échantillons actifs, 106 passent par la découpe de terre sèche et 94 par une différence polygonale à l’intérieur de cette découpe. Les murs comptent, mais optimiser seulement leurs replis laisse une grande partie de la génération intacte.
- **Halfling sur versant.** Deux dessins formels occupent 4,14 s. La composition prend 0,59 puis 0,68 s, et la subdivision environ 0,39 puis 0,38 s. Sur 384 échantillons actifs, 81 passent par la découpe de terre sèche. Ce cas passe moins d’un milliseconde dans les trois marqueurs de finition et d’ajustement des fortifications relevés.
- **Validation du premier candidat.** 71 tests Rust ciblés réussissent. Deux sondes de développement marquées `ignored` sont laissées de côté. La compilation de vérification pour `wasm32-unknown-unknown` réussit. Les deux contrôles diffèrent d’un rendu de pixels.
