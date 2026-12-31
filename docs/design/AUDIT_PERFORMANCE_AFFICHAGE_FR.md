# Affichage, navigation et édition

Contre-vérification de l’audit statique de Claude Opus 5.6 (effort élevé) sur `f9fdcbe29`, le 30 décembre 2026. Chrome, WebGL 2, ANGLE D3D11, RTX 3090. Pilote local avec l’atelier actif.

## Ce qui a changé

| Hypothèse de l’audit | Vérification et décision |
| --- | --- |
| Préparation anticipée des styles | Le premier dessin des autres styles pouvait tomber entre deux gestes. Les styles inactifs attendent maintenant trois secondes après un mouvement de caméra. Leur préparation utilise les tranches de travail du compositeur sans demander un dessin de la carte. Le style courant reste prioritaire. L’effet dépend du cache des programmes. |
| Interface de l’atelier | Les noms, la grille et l’étage en transparence ne nécessitent que le plan. Les contrôles de coupe, la sélection de pièce et les modifications de géométrie conservent le chemin 3D. |
| Fondu à l’arrêt | Un chargement en attente prolonge le mélange des images conservées. Seuls le mouvement, une animation visible ou une invalidation réelle demandent une scène neuve. La préparation continue indépendamment. |
| Niveau régional | Lorsque le niveau précédent couvre encore la carte immobile, la fin de couverture du niveau suivant déclenche le dessin groupé. Les vues inclinées, le déplacement, l’export et le manque de mémoire gardent leurs propres règles. |
| Tirage d’un bâtiment | Le moteur pouvait enchaîner des essais pour une même parcelle. Il rend la main au navigateur entre deux essais après 12 ms de travail et vérifie l’annulation. Le nombre de candidats et leur ordre sont conservés. Une génération individuelle peut encore dépasser 12 ms. |
| Hauteur à la souris | Une seule prévisualisation est programmée par image. Au relâchement, l’édition utilise la dernière hauteur demandée, même si sa prévisualisation n’a pas encore été dessinée. |

## Mesures

### Atelier Ultra

Caravansérail de 42 pièces sur trois étages. Dix bascules de « Noms » dans un profil neuf, avec deux images entre les actions. Le plan est identique avant et après les clics dans les deux essais.

| Pour dix clics | Avant | Après |
| --- | ---: | ---: |
| Envois de tampon de sommets de 473 760 octets | 10 | 0 |
| Passes à la résolution de l’ombre Ultra (3 072 × 3 072) | 10 | 0 |
| Médiane du traitement synchrone par clic | 13,85 ms | 1,95 ms |

### Carte régionale

Satellite Ultra, carte procédurale continentale de 20 km, graine `dwes75`, ville de 900 habitants, fenêtre de 1 800 × 1 080. Six crans de molette, deux secondes de pause, six crans en sens inverse, deux secondes de pause. Deux allers-retours par vue. Un parcours par version avec profil neuf.

Nombre de dessins complets du compositeur entre la première image à l’échelle finale et la fin de chaque pause, additionnés pour le zoom et son retour. Le mélange seul des images conservées ne compte pas comme un dessin complet.

| Vue | Premier aller-retour avant → après | Second aller-retour avant → après |
| --- | ---: | ---: |
| Région | 13 → 9 | 2 → 2 |
| Ville verticale | 6 → 5 | 2 → 2 |
| Ville en orbite | 45 → 40 | 30 → 30 |

Le gain porte surtout sur la première présentation. Lors de la mise en place initiale de la vue régionale, on passe de 143 à 24 dessins complets en 9,57 s et 9,81 s respectivement. Ce résultat mesure le travail évité pendant l’attente. La carte ne devient pas disponible plus vite sur cette mesure. Aucun travail de couche n’est signalé en attente à la fin des douze pauses dans les deux versions. Le second parcours en orbite garde des dessins liés aux tuiles drapées et aux transitions. Les variations du cache et de l’ordonnancement empêchent d’attribuer un gain de fréquence d’affichage à chaque correctif.

### Savane

Sur la même scène de 4 km, le calcul hors ligne remplace les deux formes d’acacia et leurs projections. Les autres espèces conservent leurs générateurs. Les résolutions des textures et les maillages de rendu sont inchangés. La limitation de l’aplatissement des houppiers utilise le rayon propre de la plante, avant l’élargissement du niveau de détail lointain. Les acacias d’autres climats utilisent aussi ces deux modèles. Le choix de buissons de berge et de haie est propre à la savane.

## Deuxième passage en orbite et audit des bâtiments

Claude Code, Opus 5.6, effort élevé, a relu la base `bf2fd67f1` avec les dernières corrections de maisons. Cette lecture statique couvre la génération urbaine, la projection, les parcelles, les clôtures et l’édition. La couverture des shaders et des cinq niveaux de détail reste partielle. Les vérifications et mesures ci-dessous sont celles de la reprise du code.

### Même parcours de 20 km

Même protocole, même taille de fenêtre que pour la carte régionale ci-dessus. La colonne avant reprend la passe précédente. Le pilote de comparaison comporte la correction du fondu seule, avant le lot d’édition.

| Vue | Premier aller-retour avant → après | Second aller-retour avant → après |
| --- | ---: | ---: |
| Région | 9 → 8 | 2 → 2 |
| Ville verticale | 5 → 5 | 2 → 2 |
| Ville en orbite | 40 → 25 | 30 → 16 |

Au second passage orbital, le détail est de 15 → 9 au zoom et 15 → 7 au retour. La préparation du sol reste à 4 + 1 tuiles et celle du drapé vectoriel à 18 + 10. Les douze pauses se terminent sans couche en attente. L’économie porte sur les dessins complets pendant les pauses. Ces comptages ne permettent pas de déduire une hausse des images par seconde.

Une fois la caméra arrêtée, le compositeur mélange déjà les images complètes. Tant qu’il lui reste assez de temps, il prend en charge le fondu du drapé. Les tuiles gardent leur propre transition pendant le mouvement, sans image conservée et en fin de fondu. Le nombre de tuiles vectorielles encore recalculées justifie de mesurer les variantes de couverture avant d’augmenter le cache.

### Contrôle du lot intégré

Sur le pilote complet avec les nouveaux moteurs WASM, le même parcours donne 9 puis 2 dessins en région, 2 puis 2 à la verticale et 29 puis 16 en orbite. Le deuxième passage orbital retrouve 9 dessins au zoom et 7 au retour, avec 3 préparations de sol et 26 de drapé cette fois. Les douze pauses se terminent sans couche en attente. Le premier passage varie selon le chargement.

Sur cette même ville, Chrome avec la RTX 3090 a présenté successivement Ultra, Extra, Élevé, Moyen, Faible et de nouveau Ultra, sans erreur remontée par le rendu. Le contrôle porte sur ces vues fixes et cette trajectoire. Les 765 suites web du niveau smoke passent, avec 4 907 tests réussis et un ignoré. TypeScript et le build complet incluant les workers passent également.

### Bâtiments et parcelles

| Défaut ou coût observé | Intervention et vérification |
| --- | --- |
| Un dôme, une pyramide, un cône ou un berceau incompatible avec une cour pouvait interrompre le lot. | Le groupe laisse ces maisons de côté. À la régénération, le moteur conserve la cour et traite les autres consignes. Un test Rust applique le même toit à deux plans. La demande individuelle incompatible reste refusée. |
| Le centre d’une maison en U peut tomber à l’extérieur du bâtiment. | Suppression, déplacement et retouche retrouvent la pièce par son contour. Contrôles sur un contour inversé et décalé dans la liste des sommets et sur un pavillon emboîté. |
| Une toiture calculée sur la largeur totale franchissait visuellement le vide. | Le rapport surface bâtie sur longueur des égouts extérieurs et intérieurs suit le calcul Rust. À 35°, une cour carrée de 32 m dans un carré de 40 m donne une montée de 1,40 m. |
| Une silhouette redessinée perdait ses données de toit. | La projection reconstruit un volume simple. Les passes de plan, ombre et maillage partagent le résultat du test de recouvrement des cours. |
| Les clôtures monopolisaient une étape pour une ville entière. | Le plan et la vue inclinée partagent une préparation progressive. Le maillage rend la main par groupe et ne publie que le résultat complet. Un changement d’îlot invalide la parcelle. La vue en direct peut différer la préparation des clôtures masquées jusqu’à leur activation. Les consommateurs synchrones gardent le même calcul. |
| Les modifications dispersées multipliaient les comparaisons de rectangles. | Après chaque fusion, seule la boîte agrandie est à recontrôler. Sur 400 rectangles disjoints de 80 m espacés de 100 m, répétés deux fois, une exécution Node passe de 151 à 2,6 ms. Résultats et ordre identiques sur 5 000 groupes synthétiques. Cette mesure exclut le reste de l’édition. |

Le survol de la même pièce, du même pan ou du même élément sélectionnable évite une nouvelle peinture du plan. L’atelier réutilise la projection des voisins inchangés quand leur source, leur position dans la liste et leur identifiant de requête concordent. Les noms et les rues locales restent portés par la couche éditée. En marche, le test des murs écarte les emprises hors du trajet élargi au rayon du personnage. Seuls les contours longs préparent un index de lignes.

### Limites

- Le premier index de collision et certaines étapes globales des clôtures, dont le graphe des limites, restent synchrones. Les mesures de zoom ne quantifient pas le coût de ces étapes.
- Le passage complet de la suite urbaine Rust donne 1 111 réussites, 26 tests ignorés et un échec. La ville khmère de 10 000 habitants avec rivière conserve deux rues sans façade. Ce cas figure déjà dans [le contrôle du pilote 15](AUDIT_BATIMENTS_PILOTE_15_FR.md). Les règles de voirie et le test sont inchangés.
- Les mesures de navigation ne couvrent pas les autres cartes graphiques ni la carte neuronale de 14 km.

### Mesure CPU du 31 décembre 2026

Depuis `web`, lancer `node scripts/v2_town_costs.mjs out/todo-b/mega-20.muproj` avec cette sauvegarde locale ou indiquer un autre projet binaire contenant une ville construite. Un passage Node sur un seul processeur logique, à priorité réduite, a donné les temps suivants sur 20 km.

| Travail | Volume | Durée |
| --- | ---: | ---: |
| Première préparation des bâtiments 3D | 43 649 bâtiments | 8 252,8 ms |
| Premier index de collisions | 43 649 bâtiments | 2 753,9 ms |
| Nouvelle préparation après remplacement d’un objet | 43 648 voisins réutilisés | 77,6 ms |
| Remplacement dans l’index | 1 bâtiment | 0,2 ms |
| Premier graphe des limites | 45 610 anneaux, 237 004 nœuds, 278 840 arêtes | 827,7 ms |
| Reprise du graphe conservé | mêmes anneaux | 244,2 ms |

Le graphe inclut toutes les parcelles hors réserves, même les cours ouvertes. La préparation 3D remplace un bâtiment par une copie de géométrie identique. Ce chronométrage isole le coût de l’invalidation, sans clic, calcul de plan, transfert au GPU ni présentation de l’image. Le premier index reste le poste synchrone le plus long de ces deux structures. Ce relevé unique ne donne ni fréquence d’images ni mesure de mémoire vidéo.

Depuis le passage Rust décrit plus haut, la classification finale des voies tient compte des coupes de berge. Le test ciblé inchangé de la ville khmère passe avec 1 900 silhouettes et aucune rue vide.

### Ville de 60 000 habitants et mémoire vidéo

Le parcours `large` du 31 décembre utilise une bastide de 60 000 habitants sur 8 km, graine `pal`. Chrome travaille sur deux processeurs logiques, moteur WebAssembly existant sur un fil, ANGLE D3D11, RTX 3090 et une page de 1 400 × 900. Le délai entre les images est volontairement allongé (`MAGNA_PAGE_REST=2`, `MAGNA_FAN_MAX=36`). Ce parcours contrôle la mémoire et le fonctionnement. Il ne permet pas de comparer les vitesses de navigation.

Windows a relevé jusqu’à **1 708 Mio dédiés** au groupe de processus Chrome du test. La mémoire totale de la carte mesurée par `nvidia-smi` culmine à 7 201 Mio, dont environ 5 500 Mio déjà utilisés hors test. Le compteur par processus est la somme de `DedicatedUsage` de `Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory` pour ces seuls PID. Sur 34 échantillons espacés d’environ trois secondes, la ventilation reste à 30 %. Des pointes entre les relevés restent possibles. L’ancien relevé de 4 Go ne documente pas assez ses conditions pour en déduire un gain.

Le passage en 3D puis les styles Atlas, Cadastre et Painted Map aboutissent sans perte du rendu. L’occupation du sol prend 3 150 ms, la génération des villes 38 323 ms, dont 24 511 ms de quartiers, 3 802 ms de parcelles et 6 308 ms de sites de construction. Les compteurs du moteur sont imbriqués. Ils ne séparent pas la fusion des maisons.

Après ce relevé, le cache cesse de préparer les bâtiments hors champ lorsque les maillages visibles remplissent son budget. Les niveaux demandés à l’écran restent prioritaires. Le test de cache vérifie la reprise après hausse du budget. Le relevé ci-dessus ne mesure pas le gain de cette protection.

### Zoom et carte de combat

Sur la carte procédurale de 20 km, le parcours `zoom` cible une ville de 900 habitants, graine `pal`. Les huit échelles de 0,04 à 5,12 px/m ont été comparées à l’aller puis au retour après deux secondes d’arrêt. Les images stabilisées de 1 400 × 900 px sont identiques aux trois premières échelles. À 0,32 et 0,64 px/m, 654 puis 144 pixels diffèrent, dont 181 puis 57 de plus de 15 niveaux sur un canal. Aux trois échelles suivantes, au plus 19 pixels diffèrent d’une unité. Les vues ne montrent pas de rupture persistante entre routes, forêt et terrain. Ce contrôle ne mesure pas les images intermédiaires pendant le geste.

Sur le même projet, une fenêtre de 96 × 96 m centrée sur la ville a fourni la scène d’une carte de combat de 2 048 × 2 048 px. Le fond de test est uni, le sol et les accessoires sont activés. La mesure commence à la collecte des objets et se termine au retour du PNG. Chrome signale les tâches du fil principal d’au moins 50 ms via `PerformanceObserver`.

| Étape | Lots sur le fil principal | Dessin et PNG dans un worker |
| --- | ---: | ---: |
| Collecte de la scène | 260 ms | 293 ms |
| Peinture et encodage | 10 346 ms | 8 836 ms |
| Plus longue tâche de l’interface | 8 771 ms | 135 ms |
| Taille du PNG | 5 692 979 octets | 5 692 979 octets |

Un seul passage par configuration sur deux processeurs logiques. La réception du PNG depuis le worker a été vérifiée. Le repli par lots reste utile sans `OffscreenCanvas`, mais peut encore bloquer pendant la restitution des commandes du canevas. Une taille de fichier identique ne garantit pas l’identité des pixels.

### Raccords au retour du zoom

Un nouveau passage le 31 décembre reproduit les écarts aux deux échelles. En comptant les pixels dont au moins un canal varie de plus de 15 sur 255, on en trouve 181 sur 1 260 000 à 0,32 px/m et 57 à 0,64 px/m. Les plus grands groupes de pixels contigus, diagonales comprises, en comptent respectivement 15 et 10. Tous ces écarts se concentrent dans ou près du bourg. Aucune ligne de raccord visible ne traverse les bois ou les chaussées. Aux six autres échelles, la variation maximale est de deux niveaux. La bande claire à gauche de la première vue correspond au bord de la carte. Le contrôle porte sur les vues stabilisées.

### Du clic à la maison reconstruite en 3D

Depuis `web`, avec Vite local, lancer `node scripts/v2_3d_edit_measure.mjs --web --single-thread --angle=d3d11 --url=http://127.0.0.1:5368`. Ville européenne de 1 200 habitants, graine `pal`, 3 km, inclinaison 0,75 rad, Chrome 159 en D3D11 sur RTX 3090. Un passage par version, trois processeurs logiques, repos entre images réglé à 2. Les temps partent du clic sur le bouton d’application. Le script contrôle la modification dans le résultat généré, puis annule avant l’essai suivant.

| Modification | Première image utile avant → après (ms) | Vue complète avant → après (ms) | Surface des rectangles invalidés | Bâtiments natifs conservés / total après |
| --- | ---: | ---: | ---: | ---: |
| Maison de deux à trois niveaux | 1 196 → 1 045 | 1 301 → 1 155 | 0,0491 % | 281 / 282 |
| Densité du quartier | 2 681 → 2 830 | 2 797 → 2 947 | 0,2922 % | 227 / 285 |
| Tissu du quartier | 2 730 → 2 199 | 2 846 → 2 315 | 0,3530 % | 223 / 272 |
| Culture du quartier | 2 881 → 2 369 | 2 997 → 2 464 | 0,3643 % | 222 / 277 |

La correction évite d’étendre le remodelage du terrain de 128 m autour de chaque bâtiment remplacé. Elle englobe les parcelles touchées et conserve les fondations si les entrées nécessaires et les appuis sont inchangés. La marge de recherche des candidats reste large. Pour la maison, 254 candidats sont encore examinés. Les pourcentages mesurent la portée logique de l’édition sur la carte, identique avant et après. Ils ne mesurent ni la surface finale des parcelles remaniées ni les pixels effectivement traités par le GPU. La densité a pris 150 ms de plus sur cet essai. Un seul passage avec pauses ne suffit pas à démontrer un gain de vitesse.

### Fusion des maisons sur 8 km

Depuis `web`, lancer `node scripts/v2_large_merge.mjs --web --single-thread --angle=d3d11 --url http://127.0.0.1:5369`. Un profil Chrome 159 neuf par passage, bastide de 60 000 habitants, graine `pal`, même cadrage et mêmes styles. Le script contrôle le moteur effectif et interroge les chronomètres de la page et du worker de rendu. La double déclaration de `mainland` dans le shader côtier empêchait le premier essai WebGPU. Une fois corrigée, les deux parcours ont terminé la génération, l’approche 3D et les vues Atlas, Cadastre et Painted Map.

| Étape (ms) | Relief et échantillonnage WASM | Érosion et échantillonnage WebGPU f32 |
| --- | ---: | ---: |
| Moteur de relief | 3 653 | 5 899 |
| Région | 4 294 | 4 573 |
| Occupation du sol | 3 142 | 2 834 |
| Ville | 38 125 | 36 760 |
| dont quartiers | 24 677 | 24 707 |
| dont parcelles | 3 703 | 3 371 |
| dont sites de construction | 6 063 | 5 595 |
| dont mise en volumes | 14 | 8 |
| dont projection urbaine | 43 | 43 |
| Fusion principale des empreintes avec l’occupation | 346,86 | 299,38 |
| dont appel de fusion WASM, copies incluses | 228,82 | 197,06 |

Même demande mais deux résultats différents. La version CPU compte 125 quartiers, 19 288 bâtiments urbains et 6 isolés. La version WebGPU en compte 111, 18 217 et 35. L’hydrologie vectorielle, la région et les villes restent sur CPU. Les quartiers dominent dans les deux cas. Un seul essai, incluant la préparation du moteur, ne permet pas de classer les deux méthodes.

La fusion mesurée est celle des empreintes pour le rendu de la végétation, grille de 1 536 de côté. Le premier passage sur les seuls bâtiments isolés (76,45 puis 57,90 ms) est exclu. La fusion principale porte sur 19 294 puis 18 252 formes. Le délai inclut la collecte, l’emballage, le travail déporté et le retour. Le chronomètre intérieur mesure `render_occupation_merge`. Ces durées sont imbriquées. L’assemblage incrémental d’une scène déjà bâtie (`town.houseDeltaMerge`) ne s’exécute pas lors d’une création complète.

### Orbite et couleurs de Lowbands sur 14 km

Carte neuronale `dwes75203cb1-000z3q0z4pv_o01na8o40`, graine `dwes75`. Le 31 décembre 2026, Chrome 159 identifie la RTX 3090 (2204), ANGLE D3D11 et WebGPU D3D12 sans adaptateur de secours. Relief neuronal `wasm-webgpu`, échantillonnage `gpu-f32`, ville de 14 000 bâtiments en Rust WASM sur un fil. Détail Ultra demandé et présenté, fenêtre 1 800 × 1 080. Aucun repos artificiel entre les images, arrêt de sécurité au-dessus de 36 % de ventilation.

Pour reproduire, depuis `web` sur un serveur V2 local avec les modèles neuronaux disponibles, exécuter `node scripts/v2_neural_orbit.mjs --url http://127.0.0.1:5369 --angle=d3d11`, sans `MAGNA_PAGE_REST`. Les images et le relevé JSON sont dans `out/neural-orbit`. La recette ouvre juillet (saison 0,5). Le couvert est vert foncé en vue régionale et près de la ville à 0,32 px/m. Les houppiers se distinguent à 0,64 px/m. Le gris du premier essai correspondait à janvier, obtenu en passant un mois entier (6) à un réglage exprimé en fraction d’année. Le parcours des styles emploie désormais 0,5 pour juillet.

Caméra centrée sur la ville, inclinaison 0,82 rad, orientation 0,4 rad. Six crans de 120 unités espacés de 120 ms, deux secondes de pause, six crans en sens inverse, deux secondes de pause. Deux passages sans rechargement. Les intervalles entre rappels d’animation couvrent le mouvement et les 50 ms suivantes. Les dessins complets du compositeur sont comptés séparément jusqu’à la première image à l’échelle finale puis jusqu’au dernier relevé de la pause.

| Passage | Mouvement en px/m | Intervalle médian / p95 (ms) | Dessins pendant le mouvement | Dessins pendant la pause |
| --- | --- | ---: | ---: | ---: |
| 1 | 1,55 → 4,56 | 16,68 / 83,35 | 46 en 1 346 ms | 22 |
| 1 | 4,56 → 1,55 | 16,66 / 16,73 | 61 en 1 058 ms | 18 |
| 2 | 1,55 → 4,56 | 16,67 / 33,27 | 63 en 1 140 ms | 14 |
| 2 | 4,56 → 1,55 | 16,67 / 16,73 | 57 en 998 ms | 14 |

Le premier rapprochement est le moins fluide. Les deux pauses totalisent 40 dessins au premier passage et 28 au second. Le matériau est prêt après chaque pause. Les deux retours indiquent encore du travail de couche (`buildings`, ainsi que `open`, `banks`, `cave` et `text` au premier retour). Le compteur brut inclut les couches masquées. Il ne prouve pas qu’un élément manque à l’écran. Ce relevé unique ne donne ni la cadence physique du moniteur ni une comparaison entre cartes graphiques.

### Parcours locaux du 31 décembre 2026

Les 35 parcours de `web/scripts/journeys.mjs` ont été contrôlés par lots sur la V2 locale. Les reprises des fiches longues ont conservé la même ville et recouvert les derniers contrôles du lot précédent. Le décompte retient les étapes vérifiées, sans les tentatives en échec ni les contrôles exécutés deux fois lors de la reprise. La durée des six séquences dépend du nombre de gestes que la machine peut exécuter avant la fin du temps imparti.

| Groupe | Parcours | Étapes |
| --- | ---: | ---: |
| Génération, écran étroit, zoom, grande ville, rempart, culture et place | 7 | 39 |
| Fiches | 11 | 171 |
| Outils en plan et en vue inclinée | 11 | 78 |
| Séquences d’édition | 6 | 132 |
| Total | 35 | 420 |

La grande ville de 60 000 habitants a utilisé `rust-webgpu` pour le relief et `gpu-erosion-f32` pour l’érosion. Les 18 217 bâtiments ont été produits par le moteur urbain WASM. La fusion principale a pris 356 ms lors du dernier contrôle. L’approche en 3D et les trois styles ont abouti.

Sur la carte `pal` de 3 km, la conversion des 317 maisons testées vers l’atelier a abouti, relecture des documents comprise. Le passage du quartier 3 à la grille a pris 5,4 s et changé les îlots d’un seul quartier. Lors du rejeu complémentaire des 20 quartiers constructibles dans le moteur, le quartier 5 reste refusé par le contrôle d’identité, comme avant la correction. La grille ne force pas la modification d’un voisin.

La séquence 2 comprend deux ajouts de ville. Avec le service Rust local du dépôt limité à deux threads, ils prennent 11,88 et 11,21 s. La première opération en WASM avec le groupe de workers dépasse le seuil de 15 s lors de deux essais (17,20 et 17,46 s). Dans le second essai, le cadrage et le choix du site prennent 1,58 s et la construction jusqu’au retour au repos environ 15,88 s. Le seuil du test reste inchangé. Le premier ajout prend 19,06 s en WASM monothread. Pour reproduire la comparaison, exécuter `node scripts/journeys.mjs --only chain:2 --angle=d3d11` depuis `web` avec Vite et le moteur local, puis relancer avec `--web` et enfin `--web --single-thread`. Les autres parcours ont été contrôlés dans le navigateur. Les essais ne couvrent pas le site publié.
