# Atelier de bâtiments de Magna Urbis

## Parcours à réussir

- **Construire sur feuille blanche**. Choisir Nouveau, cliquer ou tracer des corps indépendants, puis donner en une action plusieurs niveaux à la sélection. Proposer une répétition de l’étage, la symétrie d’une aile et l’ajout d’une cave. Le plan, la coupe et la maquette restent coordonnés. Garder la fusion explicite, le retrait et les tracés existants.
- **Partir d’une famille**. Choisir un rôle dans une liste filtrable et une culture, comparer plusieurs silhouettes générées sur la même parcelle et choisir un dessin. Comparer d’autres variantes ou relancer une seule dimension du projet. Conserver la fonction et la culture si l’utilisateur change seulement le tirage. Ajouter les caves et modifier les étages sans retourner à un écran de paramétrage.
- **Reprendre un dessin**. Ouvrir un fichier .mub.json, un modèle local ou une copie de la carte. Les pièces et les objets corrigés restent protégés. Accéder au plan d’une pièce, à son affectation et à ses meubles sans reconfigurer le bâtiment.
- **Transmettre à MU**. Depuis la fenêtre de pose de bâtiments autonomes de la carte, charger le bâtiment sauvegardé par l’atelier. Utiliser le curseur, la rotation, les contrôles d’emplacement et la sauvegarde existants. Préserver le fichier source et les plans complets dans le projet pour pouvoir les rouvrir dans l’atelier. Une carte ne doit pas s’ouvrir ou se modifier sans action de l’utilisateur.

## Ergonomie de la table de travail

Le dessin occupe l’essentiel de la fenêtre. Les commandes de document et d’annulation restent en tête. Réunir la création, le choix du modèle et les tirages dans un volet dédié. Sortir les trois grands sélecteurs permanents du chemin quand on dessine. Installer une barre de modes Volumes, Intérieur et Toits au-dessus de la zone de travail. Les outils de tracé, d’édition et les opérations booléennes dépendent du mode. Afficher des noms lisibles, des raccourcis et un état actif évident.

Un sélecteur Plan, Double et 3D donne la priorité à la vue utile. Préserver le zoom du plan et la caméra, permettre une coupe immédiate et des changements d’étage rapides. Le bandeau des niveaux distingue les caves, le RDC, les étages et les verrouillages. Les niveaux restent accessibles même à 32 étages. L’inspecteur regroupe d’abord les actions utiles à la sélection, puis les finitions et paramètres avancés repliables. Rendre accessibles les erreurs de génération et l’annulation sans superposer des panneaux aux salles. Tester à 1440 × 900, 1280 × 720 et sur une largeur réduite.

## Niveaux et plans

- Le document conserve l’ordre vertical existant, du bas vers le haut. Un entier facultatif `basements` donne l’indice du RDC, zéro par défaut. Les niveaux inférieurs sont éditables et enregistrés comme les autres. L’ajout ou le retrait en bas conserve l’identité et les corrections des niveaux existants. Un unique RDC est indispensable. Les variantes neuves n’héritent pas d’une profondeur orpheline.
- La proposition de la superstructure garde le RDC, l’entrée et les fenêtres MU. Le plan des caves réutilise le découpage disponible. Éviter les fenêtres de façade et les portes de rue en sous-sol. Les escaliers descendent depuis une distribution commune. La cave ne doit ni déplacer l’entrée ni engendrer un doublon de toiture. En mode bâtiment fermé, ne montrer que la partie hors sol. En coupe, permettre l’exploration de chaque cave. Signaler les volumes sans accès et les étages non supportés.
- Construire le réseau d’accès physique et réserver les circulations avant les fonctions. Réutiliser les recettes MU et garder leur mobilier sur les pièces inchangées. Protéger les usages manuels. Les salles et les fonctions obligatoires dépendent de la famille, de la taille réellement disponible, du nombre de niveaux et de la proximité des autres usages. Petites parcelles, grandes ailes, tours, cours, édifices de culte et installations ouvertes demandent des règles différentes.
- Introduire des choix de programme réaliste et fantastique adaptés au rôle, par exemple archives, laboratoire, salle d’étude ou cabinet de curiosités. Utiliser les équipements MU existants. Distinguer visuellement et dans l’historique le tirage de la forme, celui des plans, la redistribution à cloisons fixes et le remeublement d’une seule pièce. Ne pas supprimer des corrections quand une proposition est refusée.

## Raccordement à la carte

Le document .mub.json reste la source éditable. Le chemin de pose existant accepte des contours, des pièces de masse, une culture, un rôle et une entrée. Transformer ces données hors sol en coordonnées locales sans faire apparaître la cave à côté du bâtiment. Conserver les cours et les hauteurs compatibles, expliquer les limites de projection des toitures ou des porte-à-faux. Valider taille, nombre de sommets et intégrité du document à l’import. Pour les bâtiments placés, retrouver le document dans le projet et permettre son retour dans l’atelier. L’atelier reste utilisable sans charger de monde.

## Lots et vérifications

1. Stabiliser le graphe et le placeur MU, valider la régression de la tour ronde, intégrer le socle sur main.
2. En parallèle, modèle et calcul des sous-sols, interface de création et sélection du tirage, conversion vers un bâtiment autonome MU. Le superviseur pilote la table de travail, les niveaux, les actions rapides et les interfaces entre lots.
3. En parallèle, répartition procédurale par rôle et échelle, édition de masses en série, finition de la pose et réouverture. Relire les différences et réunir les fichiers avant compilation.
4. Essais complets sur main. Construire depuis zéro avec plusieurs ailes et une cave, comparer des variantes culturelles, modifier puis recharger une pièce, contrôler les accès de l’académie et ses deux étages, répéter sur petits et grands bâtiments, vérifier le retour depuis un projet MU. Vérifier l’interface et les captures, la réversibilité et la sauvegarde, compiler V2 et exécuter les tests ciblés puis smoke. Ne pas déployer.

## Décisions après la relecture d’Opus 5.6 en effort élevé

La revue de la conception a été faite avec Claude CLI avant la mise en chantier. Elle portait sur le document. La validation de l’implémentation se fait ensuite sur le navigateur et dans les tests MU.

- Depuis un rôle, comparer six emprises à la même échelle, avec une indication de hauteur, surface, niveaux et caves. Choisir la silhouette déclenche le calcul détaillé des pièces. Un modèle personnel propose son dessin enregistré. Distinguer les modifications du bâtiment courant des paramètres d’un nouveau tirage.
- Viser cinq actions pour arriver au bâtiment éditable avec un rôle et une culture déjà connus. Sur feuille vierge, dessiner librement ou commencer par une cour fermée, un U, un H ou quatre tours. Les ailes initiales se touchent sans fusion. Les opérations portent sur la sélection. Une montée de trois niveaux s’annule en une fois.
- Le menu des pièces regroupe les problèmes d’accès et cadre la zone choisie. Tester séparément l’existence d’un chemin de portes et d’escaliers et la possibilité de circuler sans traverser une pièce privée. Une réserve peut être desservie par une cuisine. Elle ne sert pas à relier deux couloirs.
- La carte reçoit une copie figée et indépendante. La préparation, la pose, l’enregistrement du projet et le retour à l’atelier sont quatre étapes distinctes. Lors d’une reprise, aucun fichier source externe ne doit être nécessaire. Garder les corrections locales tant qu’un remplacement n’a pas été accepté.

## Résultats de la vérification locale

Les scripts utilisent la prévisualisation V2 construite avec le module Rust des intérieurs. Ils s’exécutent depuis `web` sur une page à la fois avec la variable `V2_BASE` pointant sur le serveur de test.

- `node scripts/v2_atelier_flow_check.mjs` ouvre six propositions, relance le tirage, choisit une académie avec dortoirs et programme fantastique, puis visite la cave. La graine 7 produit deux cours, 98 espaces en comptant les circulations, une cuisine, un réfectoire, une bibliothèque, cinq classes, 17 dortoirs et 12 chambres. Le test modifie une pièce à l’étage, relance les plans sans perdre la correction, puis pose le bâtiment avec une rotation de 15°. La sauvegarde et la relecture du projet conservent le document. La réouverture depuis la carte retrouve les mêmes plans, mobilier et verrou compris.
- Le même scénario repart de zéro, crée une cour de trois niveaux, prolonge une aile de trois étages, crée une cave locale et recharge au RDC. Les captures incluent un écran 390 × 844 et un poste de travail 1540 × 960.
- `node scripts/v2_atelier_check.mjs` avec `MU_ATELIER_SERIES=200` et `MU_ATELIER_CATALOGUE=1` vérifie 200 campus, 200 églises avec presbytère, 200 palais, 200 forts et 200 mausolées. Une volée qui monte seulement vers une tour ne compte plus comme une arrivée depuis le RDC. Les neuf avertissements d’accès du premier passage disparaissent sur les mêmes tirages. Le test strict avec les salles fermées porte sur les campus. Les autres familles ont un contrôle de production du plan, des meubles et un relevé des avertissements.
- Les 694 fonctions du catalogue ont produit un plan non vide dans la culture du scénario. 371 utilisent une forme adaptée d’une autre fonction et trois une emprise de site simplifiée. Cet essai ne couvre pas toutes les combinaisons de fonctions, cultures, silhouettes, nombres d’étages et corrections manuelles.
- La vérification emploie la version web locale sur RTX 3090. Elle ne qualifie ni une distribution installable, ni la visite à pied à travers les meubles, ni la génération en masse d’une ville entière avec ces plans.
