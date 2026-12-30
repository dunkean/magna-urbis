# Première intégration du moteur commun dans l’atelier

Cette itération applique les premiers lots de [la conception revue avec Opus 5.6](UNIFICATION_BATIMENTS_FR.md). Les planches comparent encore les deux filières pour que les silhouettes déjà obtenues restent accessibles durant la migration. Ce pilote est local, hors du site public.

## Essai à deux versions

- [Comparer les auberges et caravansérails de Médina](http://127.0.0.1:5304/v2.html?atelier=1&plans=1&lang=fr&planches=1&lodging=1&culture=medina). Les lignes de chaque paire partagent fonction, culture, richesse, parcelle et cinq graines. La ligne « MU · parcelle libre » utilise les volumes du moteur Rust. « Atelier · automatique » conserve les compositions de l’atelier. Deux algorithmes distincts peuvent interpréter différemment la même graine.
- [Ouvrir les coupes](http://127.0.0.1:5304/v2.html?atelier=1&plans=1&lang=fr&planches=1&lodging=1&culture=medina&view=cut). Cliquer sur une vignette, choisir Intérieur, puis Refaire cet étage. Refaire les pièces vise tous les niveaux libres. Nouveau bâtiment change aussi la silhouette. Un candidat incompatible avec les éditions exige un remplacement explicite.
- [Examiner les sites isolés](http://127.0.0.1:5304/v2.html?atelier=1&plans=1&lang=fr&planches=1&isolated=1). Cliquer sur une vignette puis sur Ouvrir dans l’atelier. La scène d’origine fournit les corps et leurs destinations. Une installation extérieure est conservée à part des pièces habitables.
- [Retrouver le témoin précédent](http://127.0.0.1:5303/v2.html?atelier=1&plans=1&lang=fr). Le répertoire local `web/out/atelier/temoin15` conserve des dessins, les vues et le WASM de référence.

## Décisions

Le moteur Rust réunit la construction des entrées de volumétrie. Les noms regroupés dans les menus ne suffisent plus à substituer un modèle. Les sites nécessitant une berge sont décrits dans les données communes. Les auberges utilisent leurs dimensions, la zone, la richesse et la tradition locale pour choisir une cour, une aile en retour ou un relais avec écurie séparée. Le caravansérail peut avoir une avant-cour ou une cour de service si le terrain le permet. L’ancienne composition reste disponible si la parcelle est trop contrainte.

Le plan réserve les passages de palier. Il contrôle la continuité par les portes, les escaliers et les espaces extérieurs praticables, puis lance la marche MU. Sur une façade courbe, en cas d’échec de la découpe des marges, le calcul réunit les extrémités et la bande de chaque segment en une enveloppe convexe. Le dégagement reste de 70 cm. Des latrines peuvent prendre un morceau de pièce terminale avec un seuil indépendant sur la galerie, le palier ou la cour. Une place pour une écurie exige aussi un accès extérieur.

Le tirage d’étage prépare une copie, immobilise les autres plans et compare les escaliers, les accès et les éditions avant acceptation. La correspondance des niveaux édités reste volontairement stricte sur les empreintes. L’atelier peut refuser une modification qu’une reprise manuelle autoriserait. Les installations détaillées reposent sur la scène native tant que son enveloppe reste compatible.

## Contrôles reproductibles

Dans le clone laboratoire, les commandes Node se lancent depuis `web` après compilation du WASM urbain et du pilote. Les rapports restent dans `out/atelier/pilot-v4`.

| Contrôle | Résultat et portée |
| --- | --- |
| `node scripts/atelier_pilot_catalogue.mjs --parity` | 1 912 cas sur 115 cultures, comparaison avec la parcelle libre et la géométrie de rendu MU après sérialisation |
| `node scripts/atelier_pilot_catalogue.mjs --lodging` | 15 anciennes enveloppes figées dont 10 refusées initialement, 25 auberges et 25 caravansérails Rust. Les 65 passent le graphe, la marche et la présence de latrines. 10 programmes réduits sur les caravansérails elfiques et myconides |
| `node scripts/atelier_pilot_catalogue.mjs --city` | 120 tirages, aucun refus. Sur douze séries de cinq, cinq séries MU et deux séries automatiques ont une seule signature de structure. La signature compte les sommets, trous et annexes par niveau. Elle ignore des changements de proportions |
| `node scripts/atelier_pilot_catalogue.mjs --isolated --imports` | 93 modèles avec la première graine en Europe organique et 12 essais de rive avec la dernière graine. Conservation du site et de ses corps à la relecture |
| `node scripts/atelier_pilot_catalogue.mjs --isolated` | 1 860 scènes avec volumes et triangles finis, 93 modèles, 4 cultures et 5 graines. Sept secondes implantations sur la graine 7919, trois scieries et quatre foulons |
| `node scripts/atelier_town_check.mjs out/atelier/temoin15/wasm` | Six villes sur sol plat. 3 014 parcelles, 2 385 sites, 2 282 logements, 19 310 126 octets UTF-8 dans les deux versions. Les 18 logements débordant du cadastre sont présents avant et après en nombre égal |
| `node scripts/atelier_lodging_check.mjs` | Parcours navigateur sur la RTX 3090. Ferme, scierie 7919, comparatifs de deux cultures, coupe, tirage local de l’auberge de Médina 631, vérification des niveaux voisins et annulation |
| Tests ciblés | 54 tests Rust et 359 tests web. Vérification TypeScript et construction du pilote Vite |

## Comparaison des cinq graines

Nombre de corps au sol, par graine dans l’ordre des planches, à richesse 55 %. Ce relevé porte sur les volumes MU. Il ne suffit pas à valider la silhouette et la logique des pièces.

| Tradition | Auberges de 26 × 30 m | Caravansérails de 44 × 65 m |
| --- | --- | --- |
| Europe organique | 3, 3, 3, 5, 3 | 5, 7, 8, 8, 5 |
| Médina | 3, 3, 3, 5, 3 | 8, 12, 13, 13, 11 |
| Géants | 3, 3, 3, 5, 3 | 5, 7, 8, 8, 5 |
| Myconides | 3, 3, 3, 5, 3 | 5, 7, 8, 8, 5 |
| Elfes | 3, 3, 3, 5, 3 | 5, 7, 8, 8, 5 |

Les mêmes graines produisent souvent un nombre de corps identique entre cultures. Les traditions modifient déjà les profils, les niveaux et les formes de façade. Elles doivent davantage influencer l’organisation au sol. Sur les autres séries, vérifier en priorité les deux petits logements elfiques et la grande salle des géants. Cette dernière apparaît aussi dans les essais forcés hors de sa culture, indépendamment de son admissibilité en ville.

Le terrain de revue des rives est synthétique. Pour la même graine de monde, il présente d’abord une berge puis l’autre. Si le placement échoue encore, une seconde implantation est demandée à MU avec une clé dérivée. Le rapport `isolated.json` conserve cette clé dans `siteKey`. Ce recours est réservé aux planches. Les cartes des utilisateurs restent intactes.

## Limites de cette itération

Les petits corps ronds de dix caravansérails ne proposent pas une façade dégagée suffisante pour une porte d’écurie adaptée. La prochaine évolution doit prévoir le gabarit d’une écurie ou d’un enclos avant la découpe. L’avertissement de programme réduit reste visible.

Les villes de contrôle mesurent les parcelles et les volumes. Elles ne démontrent ni le débit des plans intérieurs ni la qualité sur une pente réelle. La parité de rendu sur parcelle libre ne démontre pas à elle seule la qualité des plans. La revue des familles peu variables, les éditions intercorps sur carte, les tests de relief, la migration des marchés, ports, cultes, châteaux et palais et le retrait final des anciens chemins restent ouverts.
