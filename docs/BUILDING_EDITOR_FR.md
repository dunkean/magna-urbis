# Atelier de bâtiments de Magna Urbis

L’atelier sert à dessiner et à aménager un bâtiment en mètres, avec ou sans carte. Le fichier modifiable conserve les niveaux, les plans et les meubles. La carte peut ensuite en recevoir une copie indépendante.

## Créer un bâtiment

Ouvrir `v2.html?atelier=1&lang=fr`. L’exemple initial est une auberge à deux niveaux. Pour copier un plan de la carte, ouvrir **Plans intérieurs → Modifier une copie**. La copie a son propre brouillon dans l’onglet. La commande **Enregistrer** conserve le fichier modifiable `.mub.json`.

- **Composer un bâtiment** ouvre le choix de fonction, culture, variante, parcelle, richesse, niveaux et caves. Choisir une fonction avec la recherche ou l’étoile des favoris. Le mode **Fantastique** conserve les besoins de base et ajoute, quand il reste assez de place, des usages comme un atelier de gravure runique ou une bibliothèque de grimoires. Un site ouvert ou un local trop petit peuvent rester inchangés.
- Comparer les six dessins à échelle commune. **Nouveau tirage** garde les réglages. Cliquer sur un dessin lance le calcul des cloisons, accès et meubles. Un modèle personnel propose directement la copie enregistrée. Les hauteurs affichées vont jusqu’au haut des murs.
- **Feuille vierge** reprend la fonction et la culture choisies. Dessiner librement ou régler largeur, profondeur et nombre de niveaux et choisir **Cour fermée**, **En U**, **En H** ou **Quatre tours**. Chaque aile est sélectionnable séparément.
- Dans **Intérieur → Sélection**, retrouver une pièce par étage pour la cadrer. La rubrique **Accès à vérifier** réunit les pièces isolées et les cheminements qui passent par une pièce privée. Une chambre en enfilade peut être volontaire. Le graphe suit les portes et les escaliers, sans simuler le déplacement d’un personnage parmi les meubles.
- **+ Cave** reprend le niveau le plus bas. Sur ce niveau, sélectionner un corps puis **Cave sous cette aile** pour n’en reprendre qu’une partie. Les caves commencent à 2,6 m et s’éditent en coupe. En cas de conflit avec un niveau protégé, l’atelier signale le défaut de liaison. On peut dessiner l’escalier depuis le niveau inférieur ou déverrouiller le plan et le relancer.

## Poser sur une carte

1. Dans l’atelier, choisir **Vers la carte**. Dans MU, ouvrir une carte sur le même serveur et le même navigateur puis **Bâtiment → Générer → Dernier envoi de l’atelier**. Autre possibilité, enregistrer le fichier et utiliser **Charger un .mub.json** sur la carte.
2. Choisir **Placer sur la carte** et viser un emplacement libre hors des villes. Utiliser R pour tourner de 15° puis cliquer. Sauvegarder le projet MU. La copie contient le document complet, y compris les sous-sols et le mobilier des étages protégés.
3. Reprendre le bâtiment dans la liste des bâtiments placés. Inspecter le plan et la coupe ou choisir **Ouvrir dans l’atelier**. Les corrections s’effectuent dans une copie. Pour modifier la carte existante, renvoyer le dessin, sélectionner le bâtiment placé et utiliser la commande de remplacement.

La carte projette les porte-à-faux au sol et simplifie les couvertures sur cour. Les plans conservent le dessin complet, y compris lorsqu’on montre le bâtiment en ruine. La pose accepte un document de 8 Mo maximum, jusqu’à 64 volumes visibles, 512 sommets par anneau et 800 m d’emprise par axe, sous réserve des limites géométriques de la carte. Cette commande place des bâtiments autonomes. Le tirage des maisons d’une ville entière et le mode de promenade suivent toujours leurs propres règles.

## Modifier le dessin

1. Choisir **Paramètres → Modèles** pour parcourir les édifices complexes. La galerie montre les emprises réelles de MU dans la culture choisie. Cliquer sur un aperçu pour ouvrir le bâtiment, ou sur **Variantes** pour comparer les formes apparentées. Le bouton **Générer le bâtiment** crée une nouvelle proposition. Cliquer sur les dimensions pour préciser largeur, profondeur, richesse et graine. Les changements de fonction et d’architecture restent en attente jusqu’à la génération ou **Garder les volumes**. Cette dernière commande conserve le dessin et renouvelle les intérieurs automatiques en cas de changement de fonction. Ctrl+Z restaure le bâtiment précédent. Pour dessiner librement, choisir **Bibliothèque → Nouveau · vide**.
2. Tracer un rectangle entre deux coins ou un cercle depuis son centre. Pour un polygone, cliquer sur les sommets puis appuyer sur Entrée. Échap annule le geste. La molette zoome. Le bouton droit déplace le plan, Alt suspend l’aimantation.
3. Sélectionner la forme puis choisir **Retrait** et tracer un second contour à l’intérieur pour creuser une cour. **Ajouter** conserve le dessin existant et découpe le nouveau volume sur la place libre. Il garde sa propre toiture, même si les deux volumes se touchent. **Superposer** donne la priorité au nouveau contour. **Union** réunit les formes touchées. Les opérations portent sur les surfaces touchées.
4. Tirer la poignée verticale de la maquette ou saisir une hauteur. Cliquer une façade ou un toit dans la maquette permet de retrouver son étage et son contour. **+1 étage**, **+2 étages** ou **+3 étages** prolongent la surface sélectionnée sans décaler ses voisins. **Dupliquer cette aile** permet de choisir un écart et une direction de copie, avec ou sans symétrie. Si un plan traverse plusieurs ailes, MU aménage la copie séparément. **Répéter les niveaux** ajoute la plage choisie au sommet du bâtiment. **+ Étage** reprend les surfaces, les pièces et le mobilier. Les liaisons verticales sont ajustées. Pour hausser les murs d’une seule aile sans ajouter de plancher, sélectionner cette surface et régler sa surélévation. Choisir la couverture sur chaque partie exposée. La pente 0 du mode automatique reprend la tradition locale.
5. En mode **Intérieur**, choisir une pièce et lui attribuer une fonction, tracer une cloison, tirer une séparation droite ou glisser entre deux pièces à réunir. L’outil **Fenêtre** permet de fixer un nombre de baies sur toute une façade. Un escalier doit tenir sur les deux niveaux.
6. Chaque correction protège le plan du niveau concerné. Le déverrouillage conserve la disposition et autorise une nouvelle proposition. Un changement de fonction du bâtiment ou une relance remplace les plans non protégés. Ctrl+Z et Ctrl+Y parcourent l’historique. **Garder une copie** conserve un modèle dans la bibliothèque de ce navigateur.

7. **Étage supérieur** montre en bleu les volumes et cloisons au-dessus du niveau actif. Dans **Toits**, sélectionner les surfaces de même hauteur avec Maj + clic, puis **Fusionner les toits**. **Séparer** rend chaque pan indépendant. Les retraits automatiques créent des terrasses.
8. Dans **Intérieur**, cliquer une pièce pour la voir en coupe et régler le sol. **Tracer un mur** accepte un glissement ou une suite de clics. Entrée termine la chaîne. Les segments de mur qui rejoignent deux bords séparent la pièce. Utiliser une jonction explicite aux croisements. Une boucle isolée au centre reste un ensemble de murs. **Appliquer les textures** vise le niveau ou tous les niveaux. Une couverture générale remplace les exceptions locales. **Toits → Couverture de la sélection** crée une exception pour le pan ou le groupe choisi.
9. Un agrandissement complète le plan autour des pièces conservées. Les éléments qui ne tiennent plus après une coupe peuvent disparaître. Annuler le geste pour les récupérer.

## Vérifier les accès

Dans **Intérieur**, activer **Accès**. Le vert indique les circulations reliées à la porte principale, le rouge indique les coupures. Les points marquent les portes sur ces circulations. Sélectionner une pièce pour accentuer les couloirs et les portes de son trajet depuis l’entrée sur le niveau affiché. Une porte de service donnant dehors ne suffit pas à valider un couloir.

Pour reprendre un ancien dessin, enregistrer une copie puis choisir **Relancer les plans**. Les niveaux verrouillés restent intacts. **Redistribuer les fonctions** conserve les murs et ne peut donc pas ajouter une galerie manquante.

### Organisation des académies

1. Repérer les murs mitoyens des ailes et les points de raccordement des tours. Réserver la galerie et ses embranchements avant de découper les salles. Les galeries latérales restent côté cour aux étages en retrait.
2. Relier les paliers, poser les portes des galeries entre elles, puis ouvrir les salles sur ce réseau. Un petit local intermédiaire peut devenir un vestibule dégagé lors de la génération. Une salle de classe, une chambre et une réserve restent des destinations.
3. Parcourir le graphe réel des portes, des limites ouvertes et des escaliers communs depuis la porte principale. Une pièce ordinaire peut être atteinte, mais le parcours public s’y arrête. Une annexe de service peut dépendre de sa pièce principale. Une discontinuité de galerie, une volée privée ou une enfilade résiduelle déclenchent un avertissement sur un niveau scolaire nouvellement calculé.
4. Attribuer les fonctions avec une préférence pour des pièces qui partagent un couloir et dont les portes sont proches. Le réfectoire attire la cuisine, la bibliothèque attire les archives. Sur un campus avec internat, les dortoirs et salles communes occupent de préférence les étages.
5. Conserver les ensembles de meubles MU déjà en place dans les pièces inchangées. Pour les salles vides ou réaffectées, appeler les routines Rust de MU avec leurs véritables murs, portes, fenêtres, escaliers et meubles épinglés. Les pupitres alignés restent en place sans seuil de nombre.

Le graphe mesure la desserte topologique. Il ne simule ni les déplacements autour de chaque objet ni la capacité d’évacuation. Le filtre public est volontairement strict. Une enfilade voulue dans un palais ou un logement peut apparaître en rouge. Les volumes détachés et leurs portes propres ne sont pas reliés fictivement par l’extérieur.

### Repères

- Le [cours de TU Delft sur la représentation des bâtiments en graphes](https://digipedia.tudelft.nl/tutorial/transforming-building-plans-into-graphs/?tab=chapter-2) distingue les pièces et les relations qui les unissent. Deux salles partageant un mur ne communiquent pas forcément.
- [Merrell, Schkufza et Koltun](https://paulmerrell.org/floorplan-final.pdf) distinguent le programme architectural de sa réalisation géométrique. Les préférences du générateur restent explicites dans l’atelier.
- [Graph-based approach for enumerating floorplans based on users specifications](https://www.cambridge.org/core/journals/ai-edam/article/abs/graphbased-approach-for-enumerating-floorplans-based-on-users-specifications/C1632000D36BD0D0C1FA9E44584F1F00) traite les contraintes d’adjacence, de connectivité et l’insertion des circulations.
- Les recettes locales de référence sont dans `rust/crates/interiors/src/{plain,halls,doors,furnish}.rs`. L’atelier articule le découpage de ses emprises avec ces recettes et contrôle les trajets dans `accessGraph.ts`.

## Distribuer les pièces et le mobilier

Dans **Fonction**, choisir une académie, une église paroissiale, un palais, un fort ou un mausolée. Dans **Variante**, essayer le campus avec dortoirs, l’église et son presbytère, les cours et pavillons, la basse-cour ou les galeries. Ces ensembles demandent au moins 32 × 36 m. Sur une parcelle compatible, le mode automatique les tire dans 55 % des cas pour les fonctions éligibles. Les autres tirages utilisent les formes urbaines de MU.

- **Redistribuer les fonctions** conserve les murs, les accès et les étages verrouillés. **Relancer les plans** renouvelle aussi le découpage intérieur des étages automatiques. Utiliser l’une de ces commandes pour essayer le nouveau programme sur une ancienne maquette.
- Le programme compte les pièces déjà attribuées dans tout le bâtiment. Il réserve les fonctions prioritaires, puis pondère les autres selon la surface, le niveau, la fréquentation probable et les liaisons par porte. Les affectations restent des propositions. Une petite annexe peut manquer de place pour les fonctions secondaires.
- **Intérieur → Pièce** affecte un usage et installe le mobilier correspondant. **Remeubler** relance uniquement cette pièce. **Alléger** enlève un élément facultatif au hasard. **Vider** garde uniquement les objets épinglés.
- Cliquer un objet sur le plan ou le choisir dans la liste. On peut le faire pivoter, l’épingler ou le retirer. Pour le déplacer, utiliser **Déplacer** et le faire glisser. Un objet ajouté à la main, déplacé ou tourné est automatiquement épinglé. Une coupe qui détruit son support peut toujours le supprimer.
- Le moteur Rust de MU fournit le plan initial. Le programme et les interventions locales opèrent sur les pièces de ce plan dans l’atelier autonome. Les sites ouverts et certaines installations techniques conservent leurs recettes spécialisées. La carte ne tire pas encore ces bâtiments.

## Réutiliser un bâtiment

**Importer** accepte les fichiers `.mub.json`, les plans MU contenant `card` et `plan`, les bâtiments autonomes en JSON et les projets V2 en JSON ou `.muproj`. Pour un projet, rechercher le bâtiment dans la liste. Seuls les bâtiments dont la géométrie est enregistrée sont disponibles. L’atelier convertit les couvertures en profils éditables et peut simplifier les détails de toiture. Un volume sans plan reçoit une proposition d’intérieur.

Les copies de plans depuis la carte restent éditables. Le plan protégé garde ses meubles. Pour modifier la fonction d’un bâtiment dont les plans sont protégés, déverrouiller les étages concernés ou générer un nouveau bâtiment.

**Bibliothèque → Ajouter aux modèles de cette culture** référence la copie locale pour la fonction actuelle. **Ajouter aux modèles de toutes les cultures** la rend aussi disponible sous les autres architectures. **Modèles → Mes modèles** charge une copie indépendante. L’option **Retirer des modèles** conserve le fichier dans la bibliothèque. Ces modèles personnels sont locaux au navigateur. Les villes procédurales ne les utilisent pas encore.

**Toits** vise un étage qui possède une surface exposée. Un clic sur un profil l’applique immédiatement à la sélection. Un étage sans surface exposée présente les autres niveaux disponibles.

## Portée de l’atelier

Les listes suivent les catalogues MU. La fonction détermine la famille de plan. La culture pilote l’aspect, les sols et la tradition de toiture. Plusieurs fonctions et cultures peuvent partager le même traitement. Les plans sont vérifiés contre les surfaces dessinées. Un plan simplifié est signalé si le solveur échoue, si sa proposition empiète sur le vide ou si un bâtiment dépasse 8 000 m² ou 300 m de portée. Les étages dépassant les capacités d’une recette peuvent reprendre son dernier plan compatible hors combles.

Le format est limité à 32 niveaux, 64 surfaces par niveau et 512 sommets par anneau. La hauteur de plancher à plancher est commune aux surfaces d’un même niveau. La surélévation s’applique uniquement à la partie qui n’est pas recouverte par l’étage suivant. Les raccords complexes, la sauvegarde des corrections dans la ville et le placement de l’édifice restent à traiter.

## Vérification locale

Depuis `web/`, utiliser la V2 déjà lancée, définir `V2_BASE` sur son adresse et exécuter `node scripts/v2_atelier_check.mjs`. Le parcours s’appuie sur le véritable worker du générateur de plans et crée ses captures dans `web/out/atelier/`. Les fichiers `web/tests/atelier*.test.ts` couvrent géométrie, plans, corrections, façades, historique et maquette. Suivre la coordination de build du dépôt.

## Contrat et backlog de livraison

- Vague 1A, géométrie. Document JSON versionné, niveaux ordonnés, emprises avec cours, identifiants stables, hauteurs et toit par emprise, union, intersection, différence, contrôles et validation. Les altitudes cumulent les hauteurs de niveau. Déduire les surfaces à couvrir par différence avec le niveau supérieur.
- Vague 1B, procédural. Utiliser InteriorCard et le solveur Rust/WASM de MU, par blocs de niveaux compatibles. Respecter emprises et vides, usage, culture, graine, fenêtres et accès. Signaler les limites des replis. Le contrat actuel ne décrit que des corps avec contour et nombre d’étages. Vérifier la couverture avant d’accepter une proposition.
- Vague 1C, vue 3D. Réemployer le rendu des intérieurs MU, montrer les mêmes portes et fenêtres qu’en plan, dalles, murs, toits par surface, coupe à l’étage, caméra orbitale. Préserver les cours.
- Vague 2A, dessin. Plan coté, sélection, sommet, translation, rotation, grille et aimantation, rectangle, cercle, polygone. Duplication d’étage et montée. Historiques par geste.
- Vague 2B, édition des plans. Partir de PlanStorey. Déplacer, scinder ou réunir les pièces, changer leur usage, positionner portes, fenêtres, meubles et escaliers. Contrôler voisinage et renvois, alignement vertical. Préserver un étage corrigé par verrouillage, déverrouillage explicite.
- Vague 2C, contrôles procéduraux. Relance ciblée, contraintes de façade, gestion des conflits sans perte silencieuse. Partager le même éditeur pour ouvrir une copie de plans actuels.
- Supervision, assemblage. Entrée autonome dans v2.html, sans initialisation de carte. Historique, sélection de culture et usage, bibliothèque locale et import/export, reprise des plans existants. Revue puis intégration sélective sur main, notes de version, compilation et tests coordonnés par le superviseur seul.
- Reprise des plans. Conserver la précision des plans MU, des meubles et des ouvertures dans le fichier, y compris au déverrouillage. Seuls les contours dessinés utilisent la grille millimétrique. Générer les pièces des nouvelles ailes à partir de la différence des emprises. Contrôler les escaliers entre niveaux.
- Édition. Réutiliser les murs et matériaux MU pour le plan et la coupe 3D. Le clic au sol en coupe et le clic dans le plan pilotent la même sélection. Calculer une couverture commune pour les surfaces groupées avant de soustraire les volumes supérieurs.
- Suite, raccordement à la carte. Sauvegarder les plans modifiés dans les projets, respecter les corrections dans les exports, les vues ville et les battlemaps, placer un bâtiment. Séparer cette étape de la livraison autonome.
- Suite, contraintes avancées. Résoudre des programmes chiffrés, régénérer une pièce ou un meuble isolément sous contraintes, formes de toiture composées complexes via le moteur Rust.

## Recette

1. Partir du vide, dessiner une auberge, monter deux étages, déplacer un sommet, vérifier la génération sans intervention et la coupe.
2. Creuser une cour, ajouter une tour, contrôler les vides et ouvertures en vue 3D et plan.
3. Modifier un plan généré et un plan existant, relancer ailleurs, annuler, sauvegarder et rouvrir sans perdre les choix. Tester aussi des calculs asynchrones concurrents et une entrée invalide.
4. Vérifier le lancement normal de MU, le mode autonome, le rendu local et les tests ciblés sur main. Aucun changement de service partagé.

## Décisions après revue Opus 5.6 high

Préserver séparément le dessin, la proposition et les corrections. Une révision obsolète ne peut modifier le document. Première protection au niveau de l’étage, puis corrections locales identifiées par leur géométrie et avertissement en cas de conflit. Valider les superficies du solveur et les liaisons verticales dès la première vague. Unité de travail en mètres, coordonnées arrondies au millimètre. Inclure cour, tour et retrait parmi les cas de référence.
## Interface autonome

Plan horizontal de dessin à gauche, volume synchronisé à droite, inspecteur aligné à gauche dans la marge droite. En haut, nom et fichiers. Sous les vues, une coupe navigable par niveau. Sur petit écran, bascule plan et volume. Le geste actif reste près du dessin.

    Nom                      Annuler  Refaire      Ouvrir  Enregistrer
    Outils de dessin            Coupe / Toiture     Usage et culture
    Plan coté sur quadrillage   Maquette 3D         Sélection
    Étages et hauteurs                              Propositions

Encre #153b36, fond #244d47, ivoire #f7f3e8, cuivre #efc37d, sélection #16776f, fond de maquette #c9c4b8. Titres Georgia et commandes en police système comme le démarrage V2. Pas de tableau de bord. Le plan meublé et la maquette de la même auberge occupent le premier écran. Pour coller au travail par niveaux, la coupe et les niveaux restent visibles même quand l’inspecteur défile.

Le catalogue est alimenté par les identifiants de MU, y compris les fonctions et sites spécialisés. Le générateur Rust des intérieurs reste prioritaire. Toute approximation signalée par le solveur doit rester visible.

## Contrôle du 29 décembre 2026 avant la reprise des circulations

Le programme est appliqué après les cloisons, accès et escaliers de MU. Les pièces protégées comptent dans les quotas. Une annexe neuve est meublée indépendamment du plan accepté. Le premier essai sur les cinq maquettes produisait encore huit infirmeries à Poudlard et treize armureries à Édimbourg. Les limites s’appliquent désormais aussi aux pièces candidates qui conservent leur ancienne fonction.

### Séries reproductibles

Dans le navigateur de test de V2, lancer `web/scripts/v2_atelier_check.mjs` avec `MU_ATELIER_SERIES=200` et la base de la prévisualisation. Chaque variante passe par le générateur, le worker des plans et la validation du document. La série mesure les intérieurs sans dessiner mille scènes. Un test géométrique séparé contrôle 200 autres tirages par variante sur une même parcelle de 52 × 64 m. Les graines 1 à 200 servent aux deux séries.

| Variante | Plans avec mobilier | Suites distinctes de nombres de volumes par étage | Alerte de mobilier requis |
| --- | ---: | ---: | ---: |
| Campus et dortoirs | 200 | 11 | 1 |
| Église et presbytère | 200 | 38 | 1 |
| Palais à cours | 200 | 35 | 1 |
| Fort à basse-cour | 200 | 42 | 0 |
| Mausolée à galeries | 200 | 6 | 0 |

Les 200 campus ont des classes, un dortoir, une bibliothèque, une cuisine, un réfectoire et au moins un lit. Les 200 églises ont chacune un autel, au moins un lit et une cuisine. Les nombres de volumes ne mesurent ni la variété complète des silhouettes ni la qualité de la circulation. Le contrôle des accès relève les avertissements du planificateur et ne simule pas un piéton qui se déplace entre les meubles.

### Retour sur les cinq dessins

- **Poudlard** passe de 670 bureaux sans lit à 207 bureaux et 184 lits, avec une infirmerie, une bibliothèque et un grand réfectoire. Les petites surfaces résiduelles et le découpage simplifié du premier étage demandent encore une reprise.
- **Mont-Saint-Michel** passe de quatre autels à un sanctuaire, avec une chambre et une cuisine. Le plan signale le manque de place pour la sacristie.
- **Chambord** conserve une seule salle du trône, une bibliothèque et une cuisine pour les deux niveaux.
- **Édimbourg** conserve une armurerie et des quartiers d’habitation. Les deux anciens fichiers difficiles à afficher, Édimbourg et Chambord, ont été rouverts en coupe.
- **Taj Mahal** garde un accès intérieur incomplet à l’étage et une pièce trop petite pour son équipement. Les cinq dessins de référence ont été relancés sans retouche manuelle du mobilier.

Les cinq références et cinq nouveaux modèles ont été exportés puis réimportés dans l’éditeur. Les prochains contrôles concernent les parcours entre étages et annexes après modification manuelle, les fragments trop petits pour une fonction, l’ordre des meubles dans les grandes salles et la diversité des galeries de mausolées. Une campagne de ville entière demandera de mesurer les ressources consommées dans le moteur de carte avant de décider quand générer et mettre en cache ces plans.
