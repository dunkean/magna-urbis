# Graphe des rues, ponts et enceintes — première mise en œuvre du 13 décembre 2026

**Commencer par préserver les jonctions et les trajets utiles.** Fixer les liaisons régionales et les franchissements structurants, esquisser les quartiers, choisir ensemble le périmètre et ses passages, puis compléter la voirie locale sous ces contraintes. Une fois les portes arrêtées, aucune correction de rue ne peut ouvrir le mur.

Cette proposition précise l'ordre de migration du [graphe de rues](STREET_GRAPH_DESIGN_2026-11-20.md) et du [plan des murailles](../WALLS_ROADS_PLAN.md). Les changements déjà réalisés et les étapes encore proposées sont distingués ci-dessous.

## Ce qui a changé dans le moteur

Le premier lot modifie les décisions qui suppriment une rue, ajustent un circuit et autorisent une ouverture. Il réutilise la génération propre à chaque culture. Les mesures de la section suivante décrivent les deux versions antérieures à ce lot.

- **Dessin du quartier.** Si le profil active `road_end_joins`, une rue publique peut rejoindre un axe en T ou un bout qui lui fait face dans son prolongement, à 12 m maximum. Le raccord doit être praticable sur le terrain et respecter les murs. L'extension de portée est désactivée pour les plans de campement à chemins. Les accès privés et les ouvrages gardent leurs propres règles.
- **Avant la coupe aux murs.** `pipeline/plan.rs` appelle `street_graph/service.rs` après la desserte. Le petit plan spécialisé, la grammaire des quartiers, le rééquilibrage sur pilotis et les reprises d'édition passent par cette étape. Sur les plans structurés avec enceinte ou axes de transport, le graphe garde les trajets terrestres vers les centres, les axes et les deux culées. Un pont ne sert pas à prouver son propre accès. Les tronçons protégés se retrouvent par position et direction après découpage. Ce graphe temporaire est partagé en mémoire et ne change pas le format des sauvegardes.
- **Élagage.** `trim_detours.rs` regroupe les échantillons entre changements de desserte et carrefours. Une connexion publique utile de 15 m ou moins exige un autre trajet au moins aussi court. Pour une longueur L supérieure, le plafond est le minimum de 2L + 20 m et L + 100 m. Une voie privée ne justifie pas une coupe publique. Un passage utile sans façade reste admissible comme chemin. Ces budgets portent sur chaque suppression. Ils ne bornent pas le cumul des détours d'une génération.
- **Enceinte.** Au moment de la révision sur les lots bâtis, `fortification/fringe.rs` repère les groupes de voies extérieures de 115 m au plus à moins de 52 m de l'enceinte. Il rapproche les poches voisines et essaie au plus deux paires de points d'appui, à 126 et 160 m. Il limite l'allongement et la surface ajoutée selon les lots occupés, puis contrôle les rues, l'eau, la pente, les réserves, les voisins et les autres murs. Si la proposition échoue, le tracé précédent reste en place et la desserte extérieure est traitée par les passes existantes. Les circuits manuels et les ouvrages spéciaux sont exclus. Sans estimation d'occupation, notamment dans le mode historique, il n'y a pas d'agrandissement spéculatif.
- **Après les ponts.** Pour un plan ayant fixé ses passages, la reconnexion de morceaux isolés sait encore utiliser une porte existante. Elle ne peut plus en ouvrir une à cette étape. Les commandes d'édition et la réconciliation des franchissements restent des opérations distinctes.
- **Affichage V2.** Le découpage régional tient compte des portions colinéaires déjà produites par la ville. Un linteau en bois relie les montants des petites portes simples quand la hauteur le permet. L'audit photographie les six coordonnées même si les identifiants changent et choisit le graphe intérieur ou extérieur selon la position des anciens accès.

### Coût et limites

Deux recherches multisources au plus sur le réseau terrestre, dont la seconde seulement en présence de ponts. Pour les suppressions, les files et les distances temporaires sont réutilisées et les recherches s'arrêtent au plafond de distance. Le contrôle des poches reprend la sonde d'occupation existante. Il reconstruit les composantes extérieures par circuit éligible. Aucun recalcul de ville par tracé candidat.

Le graphe de référence protège les parcours structurants, mais chaque passe d'élagage lit aussi la géométrie courante. L'évaluation locale ne compare pas encore tous les trajets porte à porte depuis chaque parcelle. La migration vers des identifiants persistants partagés par tous les producteurs et la traçabilité exhaustive des suppressions restent ouvertes.

### Validation du 14 décembre 2026

Le moteur cd8acdb89 passe les 248 tests ciblés puis les 1 038 tests urbains actifs, avec 25 tests ignorés dans la suite complète. Les tests de petite ville parcourent les 115 cultures du catalogue. Ceux de composition contrôlent les contours sur terrain sec et avec rivière aux tailles prévues pour chaque culture. Ils ne garantissent pas la desserte de chaque parcelle. La suite web passe 104 tests, le contrôle de types et la construction V2 avec les deux moteurs WASM.

Le cas nordique avec rivière, graine `fill3`, 10 000 habitants, est corrigé. Les derniers travaux de mur peuvent laisser une courte voie sur une réserve. Après les coupes, `classify_wall_links` conserve le tracé et rétablit la classe chemin au contact de la réserve si aucune porte ni aucun bloc actif ne justifie une rue. L'export confirme que la voie 25 garde ses trois points, ses 8,09 m et ses deux raccords. Sa largeur est passée de 5 à 2 m.

### Kullervola sur le serveur V2 local

Capture du lien FMG complet en satellite et contrôle dans le même profil après un premier chargement sans crochet de test. La première capture a pris 57 s de la navigation à la stabilisation, avec la compilation de l'interface en parallèle. Cette durée inclut chargement et rendu et ne mesure pas le surcoût du graphe.

| Mesure | Avant, f30397193 | Après, cd8acdb89 |
|---|---:|---:|
| Composantes géométriques, ponts compris | 6 | 1 |
| Extrémités de degré 1 | 420 | 167 |
| Rapprochements sans obstacle détecté | 70 | 12 |
| Dont composantes distinctes | 5 | 0 |
| Dont détour supérieur à 100 m | 47 | 5 |

Les quatre liaisons témoins ont été mesurées aux coordonnées initiales, sur les axes terrestres après retrait de l'eau et des maçonneries. Les trajets de 361,30 m, 544,23 m, 288,23 m et 382 m passent respectivement à 9,45 m, 9,44 m, 9,88 m et 9,16 m. Une composante unique des axes ne suffit pas à démontrer la praticabilité de toutes les rues.

Les six ouvertures de la ville et celle du château ont une porte et une rue. Aucun axe ne traverse une courtine pleine. Les dix extrémités des cinq ponts rejoignent la voirie. Le pont sud-est a changé d'emplacement. La sonde le repère dans le secteur et vérifie tous les mètres du tablier sur un seul trait FMG avec une tolérance de 2 cm.

| Signalement | Distance à la coupure la plus proche | Trajet extérieur depuis la rue actuelle vers une porte |
|---|---:|---:|
| 3882, 4734 | 571 m | 1 360 m |
| 3774, 4716 | 626 m | 1 259 m |
| 3422, 4326 | 679 m | 1 204 m |
| 3283, 4057 | 407 m | 866 m |
| 3246, 3820 | 188 m | 504 m |
| 3216, 3775 | 168 m | 486 m |

Le petit groupe au sud reste en partie hors les murs. Ses rues rejoignent le réseau extérieur. Quatre des six points témoins sur les rues anciennes ne tombent plus sur un axe. La mesure conserve ces écarts et suit séparément la rue extérieure actuelle la plus proche, à 65 m au maximum. Les départs ont bougé de 0 à 52 m. Aucun raccord virtuel ne franchit cet écart.

La sonde stricte `v2_kullervola_audit.py --check` reste en échec avec 23 signalements à examiner. Quatre rues ont bougé, deux portes régionales sont à 131 m l'une de l'autre, sept axes touchent l'épaisseur des murs, cinq suivent le bord de l'eau sans pénétrer à plus de 1 cm et six extrémités de desserte restent à examiner. Les seuils de signalement sont conservés. Les résultats locaux sont dans `web/out/kullervola-reseau`, notamment `Jonctions.html`, `journeys.csv`, `suburbs.csv`, `review.csv` et les captures `site-*.png`.

## Kullervola, deux captures V2 antérieures au changement de graphe

Le lien FMG publié dans le signalement demande la ville 11, graine 2229461750011, 21 043 habitants, en mode compact, satellite, qualité complète. La première capture de référence a 13 ouvertures extérieures. La génération f30397193 en a six. Les deux ont un accès de château distinct et cinq ponts.

| Mesure sur les axes du réseau affiché | Référence | f30397193 |
|---|---:|---:|
| Composantes, ponts compris | 7 | 6 |
| Extrémités de degré 1, y compris les impasses légitimes | 462 | 420 |
| Rapprochements distincts dans le prolongement d'une rue | 92 | 76 |
| Dont sans obstacle détecté | 85 | 70 |
| Dont deux composantes séparées | 6 | 5 |
| Dont trajet existant de plus de 100 m | 51 | 47 |

69 des 70 rapprochements sans obstacle de la seconde capture sont déjà présents aux mêmes coordonnées au centimètre dans la première. 63 des 70 partent à au moins 25 m de l'enceinte extérieure. Une passe sur les seules murailles laisserait l'essentiel de ces cas sans examen.

| Départ → cible en mètres | Écart des axes | Trajet sur le graphe reconstruit | Décision à instruire |
|---|---:|---:|---|
| (4453,33 · 3725) → (4462,78 · 3725) | 9,44 m | 361 m | Préserver le tronçon aligné avant attribution des lots |
| (4670,56 · 4550) → (4680 · 4550) | 9,44 m | 544 m | Vérifier la jonction avec la rue d'accès |
| (3110,67 · 3395) → (3120,55 · 3395) | 9,89 m | 288 m | Chercher la première passe qui sépare ces rues |
| (4932,21 · 4832,99) → (4933,24 · 4832,58) | 1,11 m | Aucun | Contrôler le raccord régional entre les géométries urbaine et extérieure |
| (4255 · 4100,83) → (4255 · 4091,67) | 9,17 m | 382 m | Une réserve de programme touche le couloir. Examiner la décision avant réservation |

Les six points signalés sont à 0,2–2,7 m d'une ouverture dans la première capture. Dans la seconde, les ouvertures les plus proches sont à 168–626 m. Les rues extérieures du sud doivent alors parcourir environ 1 893 m et 1 756 m pour atteindre une porte en restant dehors. Une simple preuve de connexité accepte ce résultat. Les prochaines validations doivent comparer le coût d'accès des habitants avant et après toute fermeture.

### Portée de la mesure

Le script `web/scripts/v2_kullervola_roads.py` lit le même `snapshot.json` que l'audit des ouvertures. Il reconstruit les intersections au sol, raccorde les tabliers par leurs seules extrémités et fusionne les contacts à 1 cm. Il examine une cible par extrémité dans un cône de 60° de chaque côté, à 12 m maximum, en écartant les retours sur la même rue et les chemins déjà courts (au plus 12 m ou trois fois l'écart). Il regroupe les paires réciproques. Un couloir de la plus petite largeur locale est testé contre le bâti, les réserves de programme, l'eau et les maçonneries. Les seuils servent au diagnostic.

La mesure décrit les axes géométriques des rues de la ville et des routes régionales affichées. Les surfaces peuvent se toucher alors que les axes ne se rejoignent pas. La pente, les accès privés, le traitement des extrémités par le rendu et l'intention d'une impasse restent à contrôler. Les distances existantes supposent les axes praticables dans les deux sens. Le classement ne justifie jamais un raccord automatique. Les composantes comprennent aussi les routes de campagne et les petits résidus.

Depuis la racine, sur les captures déjà enregistrées, exécuter `python web/scripts/v2_kullervola_roads.py web/out/kullervola-openings web/out/kullervola-final`. Chaque dossier reçoit `Jonctions.html`, `road-gaps.csv`, `road-tips.csv` et `road-sites.csv`. Pour une autre exécution, choisir un nouveau dossier via `KULLERVOLA_OUT` avec le script de capture V2, puis le passer au même audit. Les numéros de rues sont locaux à chaque capture.

## Diagnostic avant modification

- `urban/network/junctions.rs::clean_terrain` charge `StreetGraph`, traite les contacts et les doublons, exporte les rues puis détruit le graphe. `urban/street_graph/snapshot.rs` offre déjà une vue de contrôle en lecture seule derrière `street-topology`. Ses identifiants sont locaux à la capture.
- `urban/pipeline/plan.rs::finish_quarter_pass` fait respecter une première enceinte, élague, révise l'enceinte sur les lots bâtis et élague à nouveau. `pipeline/finish.rs` modifie ensuite des entrées, des ponts et des rues. `pipeline/complete.rs` et `pipeline/mod.rs` refont les travaux de mur après d'autres opérations.
- `urban/trim.rs::prune_with` découpe à 10 m au maximum. Dans les grandes villes, il arrondit les points sur une grille de 50 cm et peut compter un contact virtuel jusqu'à la demi-largeur de la rue cible plus 1,5 m. Le test de suppression d'un tronçon de boucle accepte un détour de longueur quelconque si les recherches se rejoignent. Le tronçon de 9,44 m manquant entre les rues 732 et 733 vaut deux pas de leurs sommets voisins. Ce mécanisme est compatible avec la coupure observée. Seule une trace par étape peut en établir l'origine.
- `urban/fortification/connect.rs::connect_pieces` peut créer une porte pour une composante de quartier. `dead_gates_suburb.rs::share` peut ensuite supprimer ce passage et construire une liaison extérieure. Ces décisions se prennent alors que les tracés et les terrains ont déjà été largement attribués.

## Ordre de génération cible

1. **Réseau régional et eau.** Identifier chaque liaison entrante, sa destination et la rive à desservir. Réserver les axes structurants, les traversées et les emprises des rampes. Accepter un pont avec deux culées, deux accès terrestres connectés et une pente admissible. À une jonction régionale, les deux producteurs partagent le même nœud. Les niveaux du pont et du sol se rencontrent aux culées.
2. **Quartiers provisoires.** Brancher les collectrices sur des nœuds ou des positions explicites le long d'une arête. Scinder l'arête cible au raccord. Prévoir les façades et la demande de desserte sans figer les lots irréversiblement. Marquer chaque extrémité volontaire avec sa destination. Une proximité déclenche une proposition de jonction, jamais une connexion virtuelle.
3. **Choix conjoint de l'enceinte et des passages.** Pour chaque tracé candidat, couper virtuellement le graphe et mesurer les composantes, les destinations perdues et les détours par quartier. Comparer un tracé qui englobe les petits îlots, une desserte partagée vers une porte existante et un autre tracé de rue. Réserver les ouvertures aux destinations identifiées. Conserver les contraintes manuelles. Pour deux accès proches, tester d'abord une entrée commune, sur la distance directe et le long de l'enceinte. Refuser une porte qui termine sa desserte sur une poignée de maisons sans sortie structurante.
4. **Voirie fine et lots.** Une seule opération valide la rue, ses deux raccords, son emprise, les façades desservies et le passage autorisé. Une rue locale reste du bon côté du mur. Si la desserte est impossible, renvoyer le conflit à l'étape 3 avant la fixation des lots. Garder la correspondance des anciennes arêtes avec les nouvelles après découpe.
5. **Élagage et livraison.** Décider sur des tronçons fonctionnels entre carrefours, accès ou terminus. Vérifier le coût du trajet de remplacement et le maintien de chaque desserte avant suppression. Après fixation de la muraille, seules les corrections locales respectant les passages existants sont admises. Rejeter une opération invalide en conservant l'état antérieur. Dériver voies, tabliers, murs et symboles de porte de la même version du graphe pour le moteur, V2, les éditeurs et les bancs de test.

## Plan de migration initial et contrôles à poursuivre

1. Instrumenter le graphe avant et après `access.refine`, `derive_wall_works.plan`, chaque élagage, `revise_walls`, la sélection des ponts et la dérivation finale. Pour chaque changement enregistrer la phase, l'arête source et son intervalle, les coordonnées, le motif, les destinations affectées et les distances avant/après. Distinguer une rue jamais raccordée d'une jonction détruite.
2. Migrer en premier la décision de suppression dans `trim`. Réutiliser les nœuds réels du graphe, avec séparation des niveaux. Exiger un chemin de remplacement borné sur les arêtes restantes entre les deux raccords utiles. Une recherche de coût bornée peut s'arrêter dès que le budget est dépassé. Rendre ce budget explicite et le calibrer avec les exemples, sans transférer automatiquement les seuils de la sonde au moteur. Protéger les voies régionales, les deux approches de chaque pont et les accès des lots occupés.
3. Conserver le graphe vivant de la voirie structurante à la desserte locale. Migrer les autres producteurs par étape, comparer leur export avec la vue de contrôle et retirer au fur et à mesure les graphes temporaires divergents. Lier chaque passage à une arête, un identifiant de porte stable et un franchissement orienté de la muraille.
4. Rejouer les six sites, les cinq ponts et les jonctions témoins. Sur les petites poches du sud, vérifier l'inclusion des maisons et de leurs accès, la continuité de la muraille et les distances au réseau intérieur. À l'ouest, vérifier le trajet réel jusqu'à une destination. Au nord, contrôler aussi le symbole ou la géométrie visible de chaque passage depuis la caméra satellite. Bloquer toute ouverture sans autorisation, tout pont sans desserte aux deux extrémités et toute perte de desserte obligatoire. Un second passage sans modification doit laisser le même graphe.
