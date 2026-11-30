# Génération des quartiers, du routage côtier aux découpes de terrain

Les deux nouvelles passes ramènent **`quarters` de 45,34 à 39,44 s (−13,0 %)** sur les dix villes de référence. Les cinq requêtes passent de **52,70 à 46,00 s (−12,7 %)**. Les quartiers consomment **352,39 milliards de cycles** contre 387,03 (−9,0 %). Les treize villes, y compris les trois réservées à la validation, gagnent du temps et des cycles dans les quartiers par rapport au moteur précédant ces deux passes.

Sur la série historique comparable, les quartiers sont passés de **64,15 → 59,08 → 45,34 → 40,57 → 39,44 s**. Le gain cumulé est de **24,71 s (−38,5 %)**. La chaîne complète passe de **71,78 à 46,00 s (−35,9 %)**. [Profilage initial](PROFILAGE_QUARTIERS_2026-11-30.md) · [Passe précédente](OPTIMISATION_QUARTIERS_2026-11-30.md)

## Temps des quartiers par ville

Les trois dernières lignes sont les villes tenues à part. Les colonnes comparent, dans l’ordre, les exécutables natifs Windows `2cfbf5cd`, `0adb9fb2` et `cd8ccf14`. Le pic mémoire est celui du processus au retour de la requête des quartiers.

| Ville | Départ (s) | 1ʳᵉ passe (s) | 2ᵉ passe (s) | Gain cumulé | Cycles départ → final (milliards) | Pic départ → final (Mio) |
|---|---:|---:|---:|---:|---:|---:|
| `q-eo-600-plain` | 0,628 | 0,426 | 0,405 | 35,5 % | 2,5 → 2,3 | 99 → 98 |
| `q-mongol-800-plain` | 1,478 | 1,316 | 1,327 | 10,2 % | 4,8 → 4,7 | 91 → 92 |
| `q-american-20000-plain` | 1,441 | 1,301 | 1,227 | 14,8 % | 10,4 → 10,4 | 139 → 141 |
| `w-roman-15000-river` | 3,876 | 3,599 | 3,327 | 14,2 % | 35,5 → 34,0 | 184 → 191 |
| `w-roman-15000-coast` | 10,201 | 7,840 | 7,668 | 24,8 % | 88,5 → 77,2 | 636 → 602 |
| `q-halfling-10000-flank` | 6,811 | 6,406 | 6,285 | 7,7 % | 54,3 → 49,2 | 218 → 215 |
| `q-persian-20000-deep` | 8,626 | 8,245 | 7,973 | 7,6 % | 73,0 → 63,1 | 195 → 197 |
| `w-hanseatic-15000-estuary` | 2,182 | 2,082 | 2,034 | 6,8 % | 14,6 → 13,6 | 148 → 149 |
| `q-pair-b-inside` | 2,363 | 2,403 | 2,222 | 6,0 % | 18,8 → 18,3 | 146 → 145 |
| `s-eo-100000-smooth` | 7,730 | 6,948 | 6,974 | 9,8 % | 84,6 → 79,5 | 424 → 423 |
| `q-eo-2500-harbor` | 1,589 | 1,721 | 1,438 | 9,5 % | 14,7 → 13,3 | 299 → 257 |
| `q-pair-b-medina` | 3,636 | 3,419 | 3,368 | 7,4 % | 30,7 → 27,1 | 153 → 157 |
| `q-byzantine-10000-flank` | 3,902 | 3,405 | 3,438 | 11,9 % | 34,0 → 31,9 | 216 → 216 |

## Temps par requête

| Requête, dix villes | Avant (s) | Première passe (s) | Seconde passe (s) | Gain cumulé | Cycles avant → final (milliards) |
|---|---:|---:|---:|---:|
| raster | 1,128 | 1,069 | 1,296 | -14,9 % | 3,81 → 3,64 |
| quarters | 45,337 | 40,566 | 39,442 | 13,0 % | 387,03 → 352,39 |
| parcels | 2,815 | 2,566 | 2,448 | 13,0 % | 36,90 → 36,56 |
| programme | 1,002 | 0,956 | 0,895 | 10,7 % | 4,79 → 3,97 |
| buildingSites | 2,422 | 1,886 | 1,917 | 20,8 % | 43,55 → 43,44 |
| **Total** | 52,702 | 47,044 | 45,999 | 12,7 % | 476,07 → 440,01 |

Les trois villes tenues à part passent ensemble de **9,13 à 8,24 s de quartiers (−9,7 %)** et de 10,70 à 9,54 s sur les cinq requêtes. Le pic mémoire côtier diminue de 34 Mio sur le cas romain et de 42 Mio sur le petit port. Il monte d’environ 7 Mio sur le cas romain de rivière. Le raster des dix villes prend 168 ms de plus sur le passage final, ses cycles baissent légèrement. Chaque cellule du tableau vient d’un seul passage.

**Les quartiers restent le goulot.** Leur part médiane passe de 83,72 % à 84,42 %. Avec les autres étapes au coût final cumulé de 6,56 s, une part **cumulée** de 10 % demanderait environ 0,73 s pour les quartiers sur les dix villes. La ville persane (7,97 s), la côte romaine (7,67 s), la grande ville organique (6,97 s) et le versant halfling (6,28 s) concentrent 73 % du temps restant des quartiers.

## Première passe, du moteur précédent à `0adb9fb2`

- **Réseaux de rues sur berge.** Un sommet partagé par plusieurs rues est testé une fois par composante. Les détours sont examinés dans l’ordre stable de leur longueur. Dès qu’un coin donne deux segments secs et libres, la recherche peut s’arrêter. Sur les deux appels instrumentés de la côte romaine, `tail.join_bank_networks` passe de **923 à 84 ms** cumulés.
- **Routage des sources.** Une arrivée déjà développée peut dominer certaines directions d’une arrivée ultérieure. L’ordre des directions restantes et la pente calculée au premier passage sur l’arête sont conservés. Sur les essais côtiers instrumentés, le nouveau compteur relève **124,68 millions de transitions écartées**. La réservation des sources du dernier dessin passe de **2,518 à 1,867 s**. La mémoire maximale au retour des quartiers, sur le passage chronométré, descend de 636 à 601 Mio. Les tests de traversée à pente illimitée évitent également des interpolations sur les surfaces à hauteurs finies certifiées.
- **Affectation et aperçu des bâtiments.** Les demandes d’existence d’une enveloppe s’arrêtent dès qu’un rectangle admissible est trouvé. Les coupes d’un polygone sont partagées entre les 66 bandes testées par orientation. Un aperçu courant qui ne dépend pas du choix d’une cour peut se terminer avant la recherche de recettes. Sur la côte, les aperçus du dernier élagage passent de **183 à 43 ms** cumulés. La requête publique `buildingSites` gagne 536 ms de temps mural sur les dix villes, avec 1,2 % de cycles **supplémentaires**.
- **Relief et capacité.** Le candidat densifié conserve la finition et l’évaluation cadastrale seulement si elles peuvent changer la sélection. Le cas côtier enregistre une réutilisation du même plan formel. Le dessin préalable reste nécessaire.
- **Remparts et découpe.** Les replis d’enceinte sont cherchés par groupes d’arêtes et certains résultats du tour précédent sont réutilisés si la chaîne entière est identique. La découpe de quartiers réutilise les directions des routes régionales. Les temps de la ville persane et du cas halfling incluent toutes ces modifications et les changements cadastraux.

## Deux profils résiduels sur le premier candidat

Un échantillonnage séparé de six secondes a suivi les quartiers persans et halflings avec symboles natifs. Les cinq sorties instrumentées de chacun correspondent aussi au passage propre. Les piles sont dans `residual/<ville>/stacks.txt`. Les pourcentages inclusifs des fonctions imbriquées se recoupent.

- **Persan encaissé.** Le dessin initial occupe 3,67 s. Les trois appels d’ajustement des enceintes prennent ensemble 0,89 s, auxquels s’ajoutent d’autres opérations sur les remparts. Sur les 373 échantillons actifs, 106 passent par la découpe de terre sèche et 94 par une différence polygonale à l’intérieur de cette découpe. Les murs comptent, mais optimiser seulement leurs replis laisse une grande partie de la génération intacte.
- **Halfling sur versant.** Deux dessins formels occupent 4,14 s. La composition prend 0,59 puis 0,68 s, et la subdivision environ 0,39 puis 0,38 s. Sur 384 échantillons actifs, 81 passent par la découpe de terre sèche. Les trois marqueurs de finition et d’ajustement des fortifications relevés affichent chacun 0 ms à la résolution entière de la sonde.
- **Validation du premier candidat.** 71 tests Rust ciblés réussissent. Deux sondes de développement marquées `ignored` sont laissées de côté. La compilation de vérification pour `wasm32-unknown-unknown` réussit.


## Seconde passe, de `0adb9fb2` à `cd8ccf14`

- **Remparts persans.** Les longues chaînes orientées vers l’extérieur peuvent être rejetées avant d’allouer leur liste de sommets. La somme préfixée des aires garde une marge qui couvre la différence d’arrondi avec le calcul scalaire. Les dédoublonnages ambigus reprennent le calcul initial. La sonde compte **214 337 constructions de chaînes évitées, soit 148 246 912 sommets** sur le cas persan. Les quartiers de cette ville passent de 8,24 à 7,97 s, leurs cycles baissent de 7,2 % sur cette seconde passe.
- **Découpe de la terre sèche.** Chaque géographie réutilise les découpes coûteuses si les bits de chaque coordonnée et l’ordre des contours correspondent. Le cache utilise au plus 256 entrées, de 32 Kio chacune pour la clé et les données géométriques. Les sondes, qui ne publient qu’à certains paliers, observent au moins **64 réutilisations** sur le Persan et **97** sur le Halfling. Elles montrent aussi au moins 545 et 512 recherches sans résultat mémorisé. La découpe polygonale à froid reste une cible.
- **Subdivision sur pente.** Lorsqu’une rue échoue à la première limite de pente, le nouvel essai réutilise le préfixe qui a suivi partout le premier virage proposé. Ce préfixe reste admissible à une limite plus haute. Un virage alternatif, un seuil plus bas ou une autre géométrie entraîne un nouveau calcul sur la partie concernée. Les quartiers halflings passent de 6,41 à 6,28 s sur cette passe.
- **Limite du gain.** La seconde passe retire 1,12 s murale sur les dix villes (−2,8 %) pour 1,29 milliard de cycles en moins (−0,4 %). Six villes consomment davantage de cycles de quartiers qu’avec le premier candidat seul, dont la grille américaine (+13,2 %). Les trois villes réservées consomment ensemble 1,0 % de cycles en plus qu’au premier candidat tout en prenant 3,5 % de temps en moins. Les mesures groupées ne permettent pas d’attribuer ces variations à un changement isolé.

## Protocole et parité

Chaque candidat est comparé au moteur précédant ces deux passes sur les **65 produits des treize villes**. Le second est aussi comparé au premier. Les réponses binaires utiles sont identiques octet par octet. Pour le JSON, le contrôle normalise les clés, les temps et les identifiants de session volatils en conservant l’ordre des listes. Le manifeste du scénario et les entrées de chaque requête sont vérifiés. Le moteur privé démarre à froid pour chaque ville, les cinq requêtes partagent la session et les villes passent séquentiellement sur les mêmes douze cœurs physiques. Les sondes et échantillons de piles font l’objet de passages séparés. La mesure couvre le moteur natif Windows. La parité des pixels du rendu GPU et les performances du navigateur restent hors de cette campagne.

Sur le candidat final, 82 tests Rust ciblés passent, deux sondes de développement sont ignorées et le contrôle de compilation WASM réussit. Le test des longues chaînes compare les rejets au calcul scalaire. Celui des pentes compare chaque coordonnée à un tracé frais. Celui de la découpe vérifie les anneaux, le zéro signé et l’isolation de deux géographies. Les empreintes SHA-256 des moteurs et de leurs symboles archivés ont aussi été revérifiées.

Les détails de la première sonde côtière comparent les journaux de `46f10765` à ceux de `0adb9fb2`. Les deux profils résiduels et leurs piles sont dans `residual/`. Les deux sondes finales du Persan et du Halfling correspondent aussi aux dix produits des passages propres.

Les mesures locales sont dans `web/out/profilage-native-10/fouille-1130/`. Les fichiers `second/comparison-qualified.json` et `second-heldout/comparison-qualified-heldout.json` donnent les temps, cycles, pics et SHA-256 finaux face au départ. Les comparaisons avec le premier candidat sont `second/comparison-final.json` et `second-heldout/comparison-heldout.json`. Les exécutables, leurs symboles, les journaux des tests et les manifestes portent les noms de répertoires `0adb9fb2/` et `cd8ccf14/`. Le conseil de Fable et sa relecture sont archivés dans `fable.md` et `fable-review.md`.
