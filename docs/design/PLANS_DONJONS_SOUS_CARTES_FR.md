# Plans de bâtiments, donjons et sous-cartes dans Magna Urbis

Étude de faisabilité du 28 décembre 2026 · V2 web et bureau · Référence du dépôt `15f46087f` · Proposition à discuter

## Décision proposée

**Commencer par une auberge dont la cave mène à un donjon qui ressort dans un puits de la ville.** Ce parcours oblige à résoudre tôt les trois difficultés communes. Il faut retrouver le même lieu par deux entrées, conserver une porte déplacée après réouverture et revenir sur la carte au bon endroit.

Les trois demandes sont réalisables. Les plans et les donjons peuvent partager les pièces, les portes, la validation des passages et une grande partie de l’éditeur 2D. La ville souterraine a besoin du moteur de carte à une autre échelle. **Une sous-carte est un lieu qu’on peut ouvrir et relier. Un étage est une partie de ce lieu.** Cette distinction évite de créer un projet par étage ou des milliers de cartes dès la génération d’une ville.

| Résultat utilisable | Charge cumulée proposée |
|---|---:|
| Premiers plans plus variés, édition des usages et des portes, sauvegarde | 15–25 jours-personne |
| En plus, découpe, fusion et déplacement de cloisons | 24–40 j-p |
| En plus, accès multiples et donjon mixte à plusieurs niveaux en 2D | 46–76 j-p |
| Première version 2D consolidée sur les trois axes, avec essais intégrés | **52–86 j-p** |
| En plus, revue systématique de toutes les familles et régions ou villes Underdark liées | **74–126 j-p** |

Ces fourchettes décrivent un effort de développement, sans engagement de délai. Les lots, les hypothèses, une démonstration plus courte et les options moderne et 3D figurent en fin de document. L’étude repose sur la lecture du code et des tests existants. Aucun taux de réussite ni temps de calcul sur une ville réelle n’a été mesuré.

## 1. Ce qui existe déjà et ce qui manque

### Plans

Le changement `15f46087f` généralise la fiche avec plan à chaque bâtiment sélectionnable. La demande « tous les bâtiments » porte donc surtout sur **la qualité et la complétude du plan obtenu**, y compris quand la forme sort de l’ordinaire.

| Constat vérifiable dans le dépôt | Conséquence pour la conception |
|---|---|
| Le [catalogue partagé](../../rust/crates/interiors/src/families.json) contient 517 noms de rôles dans 40 familles bâties et 177 dans 41 familles de sites. Certains noms sont des variantes ou des alias. | On peut contrôler toute la couverture à partir d’un inventaire fini. Le nombre de noms ne mesure ni les plans distincts ni la fréquence des bâtiments en ville. |
| Le [moteur Rust](../../rust/crates/interiors/src/lib.rs) connaît les corps de bâtiment, emprises, entrées, voisins, pièces, ouvertures, escaliers, foyers, meubles et étages. Les [sept recettes détaillées](../../rust/crates/interiors/src/recipes.rs) couvrent maison, demeure, ferme, boutique, atelier, auberge et taverne. | Les surfaces, probabilités, pièces obligatoires, positions et voisinages existent déjà. Étendre ces règles et le vocabulaire des pièces est rentable. |
| Les [grands édifices](../../rust/crates/interiors/src/halls.rs) disposent aussi de traitements spécialisés, dont temples, prisons, bains et palais. [plain.rs](../../rust/crates/interiors/src/plain.rs) distribue les cas plus génériques et [sites.rs](../../rust/crates/interiors/src/sites.rs) agence entre autres puits et ruines. | Garder les compositions qui font reconnaître une nef, un théâtre ou une cour. Cibler les familles dont plusieurs métiers très différents partagent la même disposition. |
| Le [solveur](../../rust/crates/interiors/src/solve.rs) contourne la recherche détaillée dès 250 m² au sol, ou 700 m² pour auberge, taverne et demeure. Il limite les niveaux ordinaires à trois avant traitement des combles. La voie générique plafonne à trois et plusieurs cas spécialisés à quatre. | Une grande auberge ou une tour peut perdre en détail. Comparer les étages obtenus au volume prévu. Prévoir des schémas répétables pour les grandes emprises. |
| Le moteur peut simplifier tout l’ensemble si un corps est trop mince, si le découpage déborde ou si le nombre de corps dépasse 32. Les [cours complexes](../../web/src/v2/interiors/card.ts) peuvent être triangulées en de nombreux corps. La [vue](../../web/src/v2/interiors/plans.ts) sait aussi fournir un plan minimal en cas de panne du calcul. | Identifier le motif de simplification. Une annexe étroite ne devrait pas priver le logis de ses chambres. Une panne temporaire ne doit jamais remplacer une édition enregistrée. |
| La [fenêtre](../../web/src/v2/interiors/window.ts) affiche les niveaux, change le tirage et exporte en PNG ou DD2VTT. Les [paramètres](../../web/src/v2/contracts.ts) gardent un numéro de tirage par bâtiment. Les [murs](../../web/src/v2/interiors/walls.ts) sont déduits des contours des pièces et les portes les référencent par indice. | Il manque une représentation durable des modifications. Déplacer une cloison touche deux pièces, les ouvertures et parfois un escalier. Le dessin seul ne suffit pas. |

Exemple de priorité à vérifier en premier. La famille `works` réunit 110 noms. Le chemin spécialisé l’écarte explicitement et la voie générique la traite comme atelier, souvent avec un espace principal par corps. Différencier transformation alimentaire, forge et manufacture serait plus utile qu’ajouter des variations aléatoires de cloisons. Il faut mesurer la fréquence réelle des métiers avant de choisir la deuxième vague.

### Sous-cartes et souterrains

- Le [projet V2](../../web/src/v2/contracts.ts) décrit des paramètres, des modifications et un monde facultatif. Les [villes liées à Azgaar](../../web/src/v2/linkedTowns.ts) fournissent un précédent pour retrouver une carte par identifiant dans le navigateur. Elles ne constituent pas un réseau de cartes embarqué dans un fichier transportable.
- Les [repères JDR](../../web/src/v2/rpgPinEditor.ts) fournissent le geste de placement et une cible cliquable. Les [notes privées](../../web/src/v2/gameNotes.ts) apportent les règles de partage à respecter. Il reste à relier des destinations, à gérer les retours et à sauvegarder l’ensemble.
- [Underdark](../UNDERDARK_FR.md) sait déjà produire cavernes, rivières, galeries, routes et peuplements. Son [champ de roche](../../rust/crates/terrain/src/underdark.rs) décrit le sol, le masque de roche et la distance signée à la paroi. Le [rendu](../../rust/bridge/terrainRenderUnderdark.ts) traduit ces données en ombre, corniche, roche et sol. La topographie suit en partie le drainage.
- Le [terrain procédural Rust](../../rust/bridge/terrainDefinition.ts) commence à 500 m avec un pas minimal de 1 m. Une porte de 90 cm est plus petite qu’une cellule. Même sur une carte plus grande, réduire l’image ne garantit ni la largeur des passages ni l’alignement des escaliers. Je n’ai pas identifié de générateur de donjons jouables à plusieurs étages dans les chemins V2 examinés.

## 2. Concevoir les plans pour tous les bâtiments

### Définir la couverture

1. **Tout bâtiment sélectionnable ayant une emprise exploitable** ouvre un plan reproductible au premier clic. Le moteur le calcule à la demande. Seuls les choix de l’auteur et les lieux explicitement liés ou figés doivent alourdir la sauvegarde.
2. **Tout volume habitable** reçoit les niveaux utiles et une distribution adaptée à sa fonction et à sa taille. Une hutte à pièce unique est un résultat complet. Un étage manquant dans un immeuble ou un hôpital réduit à une salle faute de recette sont des lacunes mesurables.
3. **Tout site ouvert** garde son plan de site. Un puits montre sa margelle et son éventuelle descente. Un enclos garde ses accès. Une ruine peut recevoir une entrée vers une crypte sans inventer des chambres à ciel ouvert.
4. **Toute impossibilité** a un motif visible ou consultable. Distinguer plan complet, compact intentionnel, simplifié pour contrainte géométrique et échec technique. Conserver l’emprise éditable et proposer une correction ou une autre variante. Signaler les données importées sans polygone utilisable.

### Faire varier la distribution avant les détails

Conserver le calcul dans Rust, exposé par le [module WASM](../../rust/crates/interiors-wasm/src/lib.rs). Faire évoluer les recettes typées vers un catalogue validé, avec héritage de la famille et exceptions par métier. La culture est aujourd’hui retirée de la requête dans `plans.ts`, puis réappliquée côté affichage avec quelques adaptations. Pour changer la distribution, envoyer explicitement au moteur le contexte disponible. Prévoir un profil neutre pour les imports incomplets.

- **Choisir un parti architectural** selon le rôle, la surface nette, les accès, la forme, les étages, l’époque et éventuellement la culture ou le standing. Exemples pour une maison moyenne, salle traversante, distribution latérale, logis autour d’une cour existante. Écarter les choix incompatibles avec l’enveloppe.
- **Établir le programme** avec pièces indispensables, options pondérées, quantités par capacité, surfaces et largeurs minimales, voisinages souhaités ou interdits, accès public, privé et de service. Réserver les escaliers et les accès avant de répartir le sol restant.
- **Adapter en cas de manque de place** en supprimant d’abord les options, puis en réunissant des usages compatibles dans une pièce. Préserver la fonction principale et les passages. Pour les grandes surfaces, assembler des ailes, travées ou logements desservis par un noyau commun. Éviter une recherche exhaustive à l’échelle de l’immeuble.
- **Évaluer** la géométrie et les parcours avec les [contrôles existants](../../rust/crates/interiors/src/check.rs) étendus aux autres modes. Tirer parmi plusieurs solutions valides. Séparer les graines de la distribution, des détails et des meubles. Changer les meubles doit laisser les portes en place.

| Profil proposé | Petit ou contraint | Quand la surface augmente | Règle à vérifier |
|---|---|---|---|
| Auberge | Salle, cuisine, réserve, couchage si possible | Écurie sur cour, chambres ou dortoir, cave | Le client rejoint l’escalier sans passer par la cuisine. |
| Forge | Atelier sur rue ou cour, zone de feu | Dépôt, boutique, logement séparé | Le combustible arrive sans traverser le logis. |
| Temple | Espace de culte et sanctuaire | Sacristie, cellules, archives, accès à la crypte | Le parcours public respecte l’axe du culte. |
| Tour de mage | Une salle par niveau, circulation réservée | Bibliothèque, laboratoire, terrasse | Le passage vertical reste libre sur chaque palier. |
| Maison moderne | Séjour avec cuisine, chambre, salle d’eau | Chambres supplémentaires, bureau, buanderie | Les chambres ne desservent pas les autres pièces. |
| Immeuble moderne | Palier, noyau vertical, logements | Plateaux répétables, locaux communs | Chaque logement est accessible depuis une circulation commune. |

Ces exemples sont des propositions de réglage. Commencer par huit profils médiévaux et fantasy, par exemple maison, boutique, forge, auberge, ferme, temple, tour et caserne. Pour le moderne, tester ensuite maison, petits collectifs et bureaux en plan nu. Les tours de grande hauteur, ascenseurs fonctionnels et normes de construction demanderaient un périmètre propre.

### Éditeur 2D

**Première livraison.** Depuis la vue Plan, cliquer une pièce pour la nommer ou changer son usage. Ajouter, supprimer ou faire glisser une porte sur un mur admissible. Afficher les dimensions et les pièces devenues inaccessibles. Comparer un nouveau tirage à la version modifiée, appliquer ou annuler. Permettre un plan nu et conserver les plans meublés existants.

**Deuxième livraison.** Couper une pièce par un segment accroché à ses bords, fusionner deux pièces contiguës et faire coulisser une cloison droite entre ses limites valides. L’enveloppe, les cours, les escaliers et les murs porteurs identifiés restent fixes dans cette version. Réajuster les ouvertures ou refuser explicitement le mouvement impossible. Autoriser une erreur de circulation pendant le geste et la signaler avant validation.

**Représentation conseillée.** Travailler en coordonnées locales métriques. À la première modification, enregistrer une copie structurée du plan avec identifiants durables des niveaux, espaces, segments partagés et ouvertures. Une ouverture appartient à un segment avec position et largeur. Déduire les polygones et indices attendus par les vues actuelles. Éviter de rejouer à l’aveugle des gestes sur un nouveau tirage. Réserver la régénération partielle avec pièces verrouillées à une étape ultérieure.

**Un seul plan effectif.** Faire passer la fiche, [la vue sans toiture](../../web/src/v2/interiors/live.ts), [la fenêtre de plan](../../web/src/v2/interiors/window.ts), [la carte de combat](../../web/src/v2/interiors/battle.ts) et les exports par la même résolution des données. Priorité au plan modifié compatible, puis au tirage choisi, puis à la génération par défaut. Invalider les caches à chaque révision. Si le mobilier existant coupe une porte, masquer ou recalculer la pièce concernée. Laisser le donjon en 2D tout en conservant les coupes 3D actuelles des bâtiments.

### Correctif de sauvegarde livré avec cette étude

Quand [houseAt](../../web/src/v2/interiors/card.ts) ne retrouve pas de bâtiment placé, le numéro de liste servait à la fois de clé de variante et de graine de calcul. Après une reconstruction, la maison B pouvait donc recevoir le choix de la maison A. La nouvelle clé combine localité, usage, contour extérieur et cours, au millimètre. Elle tolère un changement de premier sommet, de sens de parcours ou d’ordre des cours. Les bâtiments retrouvés dans la scène conservent leur identifiant existant.

Le [test de persistance](../../web/tests/v2/planIdentity.test.ts) vérifie le passage par les formats JSON et binaire avec réordonnancement et remplacement. Les anciens choix uniquement indexés ne sont pas repris pour ce chemin. Deux bâtiments successifs strictement identiques au même endroit et de même usage restent indiscernables sans identifiant indépendant. Un déplacement ou une nouvelle emprise donne une nouvelle clé. Ce correctif protège le tirage actuel dans le cas identifié. L’éditeur ci-dessus et le rattachement manuel ci-dessous restent à développer.

## 3. Faire des sous-cartes un mécanisme commun

### Ce que voit l’utilisateur

- **Créer** depuis une fiche de bâtiment, un escalier sur un plan ou un point libre de la carte. Choisir « Créer un lieu » ou « Relier à un lieu existant », puis la carte, le niveau et le point d’arrivée. Accès possible par symbole discret ou action de la fiche pour conserver la sélection ordinaire.
- **Explorer** dans la même page, avec le nom du lieu, un sélecteur d’étage et un fil d’Ariane. Un clic sur une descente ouvre le bon palier. Plusieurs accès voisins donnent une liste. Le retour précédent restitue la sélection, le centre, le zoom et l’orientation.
- **Distinguer retour et sortie.** On descend par l’auberge puis on sort par le puits. « Sortir » cadre le puits. « Précédent » reprend la vue antérieure. La carte ne doit jamais téléporter le joueur vers la première entrée par défaut.
- **Retrouver** tout lieu enregistré depuis une liste du projet, même si sa dernière entrée a disparu. Signaler les accès à réparer, permettre de les rattacher ou de supprimer explicitement la destination.

Exemple de parcours à tester avec deux accès indépendants et une extension régionale.

```text
Ville de surface
  Auberge → plan, rez-de-chaussée → trappe → cave, niveau −1
                                                ↕ escalier
                                          Donjon, niveau −1
                                                ↕ puits intérieur
  Puits du marché ← échelle ────────────── Donjon, niveau −2
                                                ↕ galerie
                                          Région Underdark
                                                → cité → temple → crypte
```

La cave et le premier niveau du donjon portent ici le même numéro local. Leur altitude réelle peut différer. Pour une descente purement verticale, vérifier les coordonnées transformées et la différence de hauteur. Pour une galerie oblique, enregistrer ses deux extrémités.

### Modèle minimal proposé

| Objet | Contenu et rôle |
|---|---|
| Projet | Carte racine, registre des lieux par identifiant, liste de liaisons et ressources embarquées. Un lieu partagé n’est écrit qu’une fois. |
| Lieu | Identifiant stable, titre, type (bâtiment, donjon ou région), graine, version de génération, repère métrique et contenu propre à ce type. |
| Niveau | Identifiant stable indépendant de son rang, titre, altitude du sol et hauteur libre. Pour un plan, géométrie des espaces, murs et ouvertures. |
| Accès | Identifiant du lieu et du niveau, position locale, orientation, éventuelle référence à un bâtiment, une pièce ou un point de carte. |
| Liaison | Deux accès, mode (escalier, trappe, puits, passage ou portail), sens autorisé, visibilité. Une paire unique évite deux liens contradictoires. |
| Navigation | Pile de vues visitées distincte des liaisons permanentes. Un cycle de visites ne crée aucune copie de carte. |

**Deux formats de contenu suffisent au début.** Un plan local couvre bâtiment ou donjon. Une région utilise le moteur V2 avec ses propres paramètres, éditions et, si nécessaire, son monde sauvegardé. Une carte locale de 150 m sans peuplement peut très bien représenter une poche d’Underdark. Une cité avec population, routes et quartiers justifie une carte régionale.

**Repères.** Une position en mètres à partir d’une origine et d’un angle suffit pour superposer une cave et une maison. Conserver les emprises locales en cas de déplacement rigide. Pour une région librement liée, laisser les deux cartes indépendantes. Rendre la coïncidence géographique explicite pour les lieux réellement superposés. Prévenir si deux entrées physiques imposent des positions incompatibles.

### Sauvegarde et changements de carte

- Étendre [le document et sa validation](../../web/src/v2/project.ts), [la sérialisation binaire](../../web/src/v2/projectBinary.ts), [l’enregistrement automatique](../../web/src/v2/autosave.ts) et [l’historique](../../web/src/v2/editHistory.ts). Garder le registre au niveau du projet, hors des paramètres qui partent au moteur à chaque calcul. Le fichier complet doit s’ouvrir ailleurs, hors ligne. Une référence vers le cache du navigateur n’y suffirait pas.
- Un intérieur jamais modifié reste implicite. Dès qu’un accès dépend d’une pièce, figer le plan de référence autant que pour une édition. Pour le donjon, conserver la géométrie validée et les liaisons. Recalculer les textures et caches. Pour les régions, charger un seul monde actif et tester le coût du passage de l’un à l’autre avant d’augmenter leur nombre.
- Écrire les révisions modifiées avant de changer de vue. Associer le registre et ses contenus à une même révision pour l’autosauvegarde. Partager les données inchangées entre étapes d’annulation. Le format binaire actuel fixe des limites de 2 Gio compressés et moins de 4 Gio décompressés. Les budgets pratiques seront plus bas, en particulier dans le navigateur.
- Une maison déplacée avec identité sûre conserve son plan local. Une duplication reçoit un nouvel identifiant et aucun lien partagé par défaut. Après changement de taille, de rôle, recadrage ou régénération, vérifier l’identité et la compatibilité. Si elles sont incertaines, garder la version modifiée à part et proposer un rattachement avec aperçu. Appliquer ce principe aussi aux tours et aux sites importés dont certaines références sont ordinales.
- Si l’on efface un puits, sa liaison disparaît après confirmation et reste annulable. L’autre entrée du donjon fonctionne encore. Une suppression de la dernière entrée laisse le donjon dans la liste du projet. Si l’ouverture d’une destination échoue, garder la carte initiale.
- Distinguer le projet de l’auteur et les données partageables. Exclure par défaut les lieux privés, leurs noms, les liens cachés et les destinations déductibles par leur autre extrémité. Contrôler aussi les miniatures, exports et codes de partage. Ne jamais embarquer implicitement une région dans un code court.

## 4. Générer un donjon à l’échelle des personnages

### Paramètres de départ proposés

Trois profils couvriraient déjà des résultats distincts. La crypte est surtout maçonnée, la mine mêle galeries et cavités, le sanctuaire troglodyte contient des bâtiments dans une grande grotte. Les réglages exposés seraient la taille en mètres, les niveaux, le nombre d’entrées, la part naturelle, la densité de salles, les boucles et la graine. Les profils donnent les autres valeurs par défaut.

**Premier cas complet** — une mine abandonnée de 90 × 60 m, deux niveaux, deux accès depuis la ville, une galerie de contournement, un poste de garde maçonné dans une grotte et un sanctuaire creusé dans la paroi. Le trajet principal traverse les deux niveaux. Le contournement rejoint la sortie secondaire. L’eau reste décorative pour ce premier essai.

### Génération proposée dans Rust

1. **Dessiner le réseau des parcours.** Placer entrées, objectif, espaces de transition et sorties. Choisir un chemin principal, des embranchements et des boucles. Distribuer les passages verticaux entre niveaux avant les détails. Garder une graine distincte pour chaque étape.
2. **Réserver les volumes indispensables.** Poser les paliers, trémies, largeurs de circulation et zones à ne pas creuser. Construire chaque escalier avec deux extrémités liées. Imposer une réserve de roche entre couloirs voisins. Un passage au-dessus d’un autre prend deux niveaux distincts.
3. **Creuser les espaces naturels.** Générer un masque local de roche par niveau à partir des cavités et des axes de galerie, puis perturber les bords. Réutiliser les principes de distance à la paroi d’Underdark. Préserver une bande libre autour des trajets et des portes. Une grille de 25 cm donne 360 × 240 cellules pour l’exemple, soit 86 400 par niveau. C’est une hypothèse à tester. Les murs et portes restent vectoriels.
4. **Insérer les espaces construits.** Dans la caverne, réserver une emprise sur sol libre avec une marge de circulation, puis appeler le générateur de pièces. Dans la roche, réserver un volume excavable et raccorder ses ouvertures à la galerie. Fournir des accès imposés et un contexte souterrain qui interdit fenêtres extérieures et combles automatiques. N’appeler le solveur de maison que pour les ensembles qui en ont besoin.
5. **Vérifier la géométrie finale.** Parcourir le réseau théorique, puis le sol réellement franchissable avec un gabarit de personnage. Tester les deux sens des escaliers, le débouché des portes, les largeurs et l’absence de raccourcis accidentels après lissage. Réparer localement, limiter les tentatives et signaler un conflit impossible. Une salle secrète doit avoir un accès intentionnel.
6. **Habiller sans changer les collisions.** Dessiner une première vue technique avec échelle et grille facultative. Ajouter le style Underdark en adaptant les fréquences des roches, les liserés, la lumière et la végétation à quelques mètres. Conserver les portes, marches et contours lisibles au-dessus des textures.

| Situation | Sol et limites | Réutilisation des plans |
|---|---|---|
| Caverne naturelle | Sol irrégulier entouré de roche, piliers éventuels | Nom, zones, passages, accès et contrôles. |
| Bâtisse dans une grotte | Sol praticable autour de murs construits | Emprise, distribution, portes et éventuellement mobilier. |
| Pièces taillées dans la roche | Le sol est soustrait à la roche. Les bords non ouverts restent pleins. | Programme, cloisons internes, seuils et circulation. |
| Cité souterraine | Terrain, relief, routes, eau, parcelles et peuplements | Vraie région Underdark avec plans accessibles dans ses bâtiments. |

### Visualisation et édition

En 2D, utiliser le même sélecteur de niveaux, le déplacement, le zoom, les noms et la grille que pour les plans. Montrer sur chaque escalier sa destination et une commande pour le suivre. Un aperçu translucide du niveau voisin faciliterait l’alignement. Appliquer les commandes de pièces et de portes aux zones bâties. Un pinceau pour creuser et reboucher la roche demanderait ses propres contrôles de connexité.

Pour les tables virtuelles, partir des [obstacles et feuilles existantes](../../web/src/v2/interiors/sheet.ts). Exporter chaque niveau séparément en PNG et, en option, DD2VTT avec murs et portes. Une liaison entre cartes reste une donnée de Magna Urbis. La prise en charge d’une téléportation dépendrait de chaque logiciel cible.

Pour la 3D ultérieure, stocker dès maintenant altitude, hauteur libre, épaisseur, type de paroi et contours des trous. Réutiliser [les coupes de bâtiment](../../web/src/v2/interiors/model.ts) pour l’architecture. La première vue serait une coupe par niveau, puis des étages écartés verticalement avec leurs connexions. Les surplombs, plafonds sculptés, déplacements libres et éclairages volumétriques relèvent d’un chantier distinct.

## 5. Charge, priorités et critères de décision

### Hypothèses de chiffrage

Un jour-personne représente une journée de travail effectif d’un développeur connaissant Rust, TypeScript et V2. Les estimations incluent implémentation, tests du lot et interface utilitaire, avec réutilisation des rendus et formats en place. La borne basse suppose des formes régulières et des composants réutilisables tels quels. La borne haute inclut davantage de corrections sur les géométries difficiles, la mémoire et les changements de carte. Il ne s’agit pas de mesures de vélocité. Les temps d’attente, de validation artistique et de publication ne sont pas inclus.

| Lot | Résultat et critère de sortie | Dépendance | j-p |
|---|---|---|---:|
| A | Instrumenter le résultat et les motifs de simplification. Constituer un petit corpus de référence. Obtenir un bilan par famille, taille et forme. | Aucune | 3–5 |
| B | Régler huit profils médiévaux et fantasy, choix de distribution, priorités et mode compact. Vérifier la diversité à emprise identique. | A | 6–10 |
| C | Plan modifié persistant, noms, usages, portes, annuler et rétablir. Retrouver la même porte dans la fiche, le plan rouvert et l’export. | A | 6–10 |
| D | Couper, fusionner et déplacer des cloisons droites, contrôler les accès. Préserver les cours et les étages voisins. | C | 9–15 |
| E | Registre de lieux, accès depuis la carte ou une pièce, plusieurs entrées, retour, sauvegarde et accès orphelins. | C | 6–10 |
| F | Donjon construit, parcours, répartition sur plusieurs niveaux, escaliers, lecteur 2D et contrôles. Rejoindre une seconde sortie. | B, E | 10–16 |
| G | Cavernes locales, style Underdark, pièces creusées et bâtisses sur sol libre. Aucun passage obstrué après habillage. | F | 6–10 |
| H | Intégration web et bureau, mémoire, reprise après interruption, partage privé, exports existants, parcours de bout en bout et corrections. | A à G | 6–10 |
| I | Revoir la totalité du catalogue, spécialiser les groupes trop génériques, traiter annexes, grandes surfaces et étages répétables. Publier le bilan de couverture. | A, B | 12–22 |
| J | Lier de vraies régions ou villes Underdark au projet, basculer le monde actif, sauvegarder et rouvrir hors ligne avec ses propres modifications. | E, H | 10–18 |

**Lecture des coûts.** A à D représentent 24–40 j-p pour les plans éditables. E représente 6–10 j-p pour les sous-cartes locales. F et G ajoutent 16–26 j-p pour les donjons. Avec H, le total atteint 52–86 j-p. I et J portent l’ensemble à 74–126 j-p, soit environ 15–25 semaines à cinq jours effectifs pour une personne. La revue des familles peut avancer avant les donjons si les plans sont prioritaires. Elle ne finance pas 694 générateurs sur mesure.

### Options à estimer séparément

| Extension | Supplément indicatif | Limite de l’estimation |
|---|---:|---|
| Moderne en plan nu | 7–12 j-p | Trois profils, avec sanitaires, paliers et pièces propres à ces usages. |
| Outils de creusement et rebouchage libre | 6–12 j-p | Pinceau 2D, protection des seuils, contrôle des connexions et annulation. |
| Déplacer des escaliers et régénérer autour de pièces verrouillées | 10–20 j-p | Résolution sous contraintes et diagnostic des conflits sur plusieurs niveaux. |
| Exports de donjon par étage | 3–6 j-p | PNG et DD2VTT avec obstacles, sans automatisation propre à une table virtuelle. |
| Coupe 3D de donjon et étages écartés | 12–22 j-p | Sols, parois, percements et connexions à partir des données 2D. |
| Mobilier spécifique supplémentaire | 5–10 j-p par collection simple | Objets et placement pour une famille de styles. À recadrer selon les modèles disponibles. |

Hors chiffrage, un éditeur de dessin architectural libre, une simulation géologique commune à tous les étages, les règles de jeu, monstres et trésors, la 3D navigable en vue subjective et les nouveaux modèles artistiques complexes. Aucun modèle neuronal n’est nécessaire au parcours proposé.

### Premier essai conseillé avant d’engager l’ensemble

**Réserver 7 à 12 j-p à une démonstration sur une auberge.** Cette charge recoupe les lots précédents. Elle n’est pas à ajouter automatiquement au total.

1. Relever les limites actuelles sur l’auberge, une forge et quelques emprises difficiles. Conserver les tirages de comparaison (1–2 j-p).
2. Sur une auberge donnée, déplacer une porte et mémoriser le plan. Vérifier le retour après fermeture du projet (2–3 j-p).
3. Relier la cave et le puits à deux niveaux prédéfinis avec une salle générée et une caverne locale. Changer d’étage, suivre les deux sorties et tester le retour à la vue d’origine (3–5 j-p).
4. Faire relire la démonstration, mesurer et réviser les estimations (1–2 j-p).

Ce premier essai tranche trois questions avant de généraliser. La pièce reste-t-elle identifiable après édition et réouverture ? Le rendu Underdark est-il lisible autour d’une porte à cette échelle ? Peut-on relier deux entrées sans dupliquer ou perdre le lieu ? Si le style masque les passages, conserver le tracé technique et retravailler le rendu indépendamment. Si les régions saturent la mémoire, conserver le système de lieux locaux et différer J.

### Comment juger le résultat

- **Couverture.** Étendre le [test des rôles et des formes](../../rust/crates/interiors/src/lib.rs) et les [tests de fiche](../../web/tests/v2/buildingPlans.test.ts). Cible de 100 % d’ouvertures sur les entrées valides du corpus. Compter séparément plans complets, compacts, simplifiés et erreurs, par famille et par nombre de bâtiments dans les villes. Aucun étage habitable omis sans motif.
- **Qualité et diversité.** Sur une même enveloppe suffisamment grande, comparer plusieurs tirages en ignorant le mobilier et les symétries. Mesurer les distributions distinctes par le réseau de pièces et de portes. Vérifier visuellement les huit profils. Fixer un seuil de variété après la mesure A, en exemptant les typologies volontairement simples.
- **Jouabilité.** Chaque pièce obligatoire et chaque sortie déclarée accessible doivent être atteignables avec le gabarit prévu. Aucun escalier sans arrivée, aucune porte sur le vide. Contrôler aussi les seuils dans les exports.
- **Persistance.** Tester deux entrées, un cycle, une suppression, un déplacement, une duplication, un changement de rôle, un recadrage et une reconstruction. Rouvrir le projet hors ligne. Vérifier qu’aucune partie privée ne fuit par un lien public.
- **Coût.** Mesurer au premier clic puis en cache la médiane et le 95e centile du temps d’ouverture, le pic mémoire, le poids du fichier et le temps d’aller-retour. Comparer une ville sans plan ouvert, cent plans consultés et dix plans édités. La simple consultation doit rester sans effet sur la taille du fichier hors état de vue.
- **Validation V2.** Utiliser la page existante avec `?test=1` et [son interface de test](../../web/src/v2/testHook.ts) pour rejouer le parcours complet. Vérifier la carte, la fiche, les niveaux et les exports sur les mêmes données. Coordonner les compilations et les captures selon les règles du dépôt.

**Ordre recommandé après la démonstration.** Finaliser les plans et les accès locaux, livrer le donjon mixte en 2D, puis compléter la couverture des familles et ouvrir les régions souterraines. Le moderne peut démarrer dès que la répartition des pièces est stable. La coupe 3D attendra que les circulations verticales soient convaincantes en 2D.
