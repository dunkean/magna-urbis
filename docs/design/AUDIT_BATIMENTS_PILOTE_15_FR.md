# Audit historique du pilote 15

La [conception révisée avec Opus 5.6](UNIFICATION_BATIMENTS_FR.md) remplace les décisions de cette première étude. Les mesures ci-dessous concernent le pilote au 29 décembre.

## Décision

Garder un seul générateur urbain par parcelle. L'enveloppe, le programme et le niveau de détail sont trois décisions différentes. Une petite maison peut avoir un seul corps et tous ses détails. Un palais complexe conserve sa cour, même vu à distance. Le tirage des activités urbaines reste en amont et le plan intérieur prend les volumes réellement retenus en aval.

## État avant intervention

- Le réglage houseComplexity vaut simple par défaut dans urban/config.rs. forms/mod.rs force le complexe pour un site isolé. free_plot.rs force également le complexe, dans une zone de village sans murs mitoyens, pression ni population, quelle que soit la configuration de la carte.
- parcels/occupation.rs appelle forms/plan.rs pour les ailes du logis complexe. massing.rs choisit les toits composés, les cheminées et les lucarnes. Le mode simple dispose aussi d'un traitement des contours irréguliers et des chaumières. Les détails de proximité, façades et matériaux viennent surtout du rendu, indépendamment de ce choix.
- city3d/silhouette.ts fabrique une ancienne amanite, puis craftedFungalDwelling.ts reconnaît la présence de ses faces teintées et les retire au profit des consoles actuelles. La carte et l'atelier doivent consommer les mêmes volumes et les mêmes modèles à chaque distance. Les arbres utilisent encore réellement les plateformes et branches de base. La qualité Extra ajoute du détail.
- Les 694 entrées d'atelier agrègent des usages urbains, ruraux, sites ouverts, métiers et recettes intérieures. services.json porte 192 libellés urbains. Des noms culturels, des variantes de forme et des alias techniques sont mélangés. Certaines équivalences historiques de l'atelier renvoient même des moulins vers des tours de défense.

## Mise en œuvre par lots réversibles

1. Supprimer la construction du chapeau abandonné. Passer un marqueur explicite de corps fructifère dans le volume. Conserver les fenêtres, le pied, les cellules annexes, la vue 2D et les quatre détails. Rechercher les autres dépendances réelles avant de retirer un ancien chemin.
2. Remplacer le choix global simple/complexe par la grammaire existante, orientée par culture, parcelle, fonction, mitoyenneté et richesse. Utiliser le corps principal seul si aucune aile convenable ne tient, sans relancer le générateur. Garder les détails compatibles et les matériaux des deux voies. Les traits organiques, bâtis sur pilotis et édifices spécialisés restent prioritaires. Le choix du détail graphique ne modifie ni empreinte, ni graine ni programme. Nettoyer l'option dans Rust, ses ponts et l'UI. Garder la position des anciens paramètres dans les codes de ville si elle est significative. Aucun changement de zone artificiel pour faire ressembler une rue dense à une parcelle libre.
3. Établir un inventaire exploitable de tous les identifiants. Distinguer identité fonctionnelle, nom local, forme, contraintes d'implantation et famille de plan. Regrouper les synonymes exacts dans les sélecteurs, garder les termes locaux dans la recherche et les anciens identifiants à l'import. Un moulin à vent et un moulin à eau, une mosquée et une église, une auberge et un caravansérail peuvent partager des programmes sans être substituables. Une collision de géométrie seule ne justifie jamais la suppression d'une fonction. Conserver les poids et capacités dans le programme de ville. Signaler tout substitut de forme, éviter de proposer un type sans rapport.
4. L'atelier conserve une variante de création libre. La référence de pose réemploie le moteur MU et son rendu de proximité. À parcelle et graine explicites, vérifier les pièces de massing après sauvegarde et les triangles de la vue de pose. Une modification extérieure invalide la source originale. Conserver les étages éditables et les sous-sols.

## Qualification

Comparer avant et après sur plusieurs graines, tailles et cultures, parcelles denses et isolées. Mesurer logements perdus, débords et intersections, nombre de corps, détails, temps de génération et taille des données. Distinguer le débit du tirage et le coût de dessin. Vérifier les cultures fantastiques, châteaux, palais, édifices religieux, marchés, ports, auberges, maisons et fermes. Isoler les problèmes d'accès des problèmes de rendu. Annuler un lot qui dégrade la carte. Aucun déploiement depuis le laboratoire.

## Arbitrages après relecture

Claude CLI a transmis la conception initiale à Opus 4.5 en effort élevé, modèle `claude-opus-4-5-20251101`. La revue demandait de formaliser les choix en terrain contraint, la migration, les critères de regroupement et les seuils de régression. J'ai retenu ces demandes. Le plafond de 500 entrées proposé dans la revue n'a aucun lien démontré avec la qualité d'un plan.

### Comment la parcelle décide

1. MU fixe d'abord population, programme, culture, forme constructible, rue, mitoyenneté, réserves et orientation. Les recettes spécialisées, maisons longues et cours gardent leur priorité. La parcelle libre reste plate avec rue au sud de l'écran. Elle ne simule ni pente ni voisin.
2. Sur un logis admissible, la grammaire existante de `forms/plan.rs` garde un seul corps en dessous de 5 m de largeur ou de 3,5 m de profondeur. Pour une aile en L, elle demande au moins 7 m de façade et 3,2 m derrière le corps. Une cour demande 11 et 4 m. Culture, richesse et espace disponible pondèrent le choix grainé parmi les possibilités. Une aile impossible à loger est abandonnée. Si la coupe transversale échoue, la maison récupère son corps entier.
3. Les contours irréguliers ou jointifs et les détails de toiture nécessitant des pans déclenchent la composition. Les rectangles nus gardent le calcul léger du faîtage. Les saillies de toiture sont contrôlées dans le corps porteur sans compter leur surface une seconde fois. Une aile reste une pièce du logis. Le réglage des dépendances en fond de parcelle s'applique aux annexes indépendantes.
4. Le dessin consomme le volume et son type explicite. Pour les champignons, le modèle de consoles remplace la détection par la couleur. La comparaison intermédiaire sur le même moteur a retrouvé l'ancienne amanite dans trois maisons biopunk. La forme explicite commande aussi leur plan et le rendu lointain. Les dômes ordinaires biopunk restent des dômes. Les arbres utilisent des plateformes et branches encore nécessaires à plusieurs distances.
5. Dans l'atelier, Habitation utilise le générateur de parcelle MU par défaut. Les variantes d'atelier permettent également de composer des domaines et des architectures qui n'ont aucun service natif. Une recette interne approximative n'autorise plus à afficher le bouton de parcelle MU pour toute sa famille.

### Compatibilité

Le code de ville réserve le numéro de l'ancien paramètre et consomme son chiffre sans le réécrire. Un ancien tirage régénéré peut donc changer de silhouette. Les fichiers d'atelier conservent leurs identifiants. Le champ `city.shell` compare le rôle, la culture et, hors caves, les hauteurs, finitions, ouvertures, contours et toitures. Modifier une pièce ou le mobilier conserve les volumes sources. Changer la coque ou les fenêtres passe au dessin éditable. Le format conserve les pièces natives de la dernière génération intacte, sans reconstruction approximative.

### Inventaire et doublons

Lancer depuis `web` la commande `node scripts/atelier_pilot_catalogue.mjs --roles`. Le rapport interactif se trouve dans `out/atelier/pilot-v4/roles.html`. Le fichier `out/atelier/pilot-v4/roles.json` énumère les identifiants, familles de plan, groupes, cultures déclarantes et formes urbaines. Le contrôle utilise les services de chaque culture, accès navigable inclus. La présence d'un rôle dans ce fichier ne garantit aucune apparition dans une ville donnée.

- 694 identifiants d'atelier, dont 177 sites et 517 bâtiments selon les familles intérieures. Ils se répartissent entre 81 familles. 164 identifiants sont déclarés dans au moins une des 115 listes culturelles de services. Les autres comprennent aussi des recettes rurales et des termes techniques.
- Le menu principal propose 205 à 207 fonctions selon la culture avec Habitation sélectionnée. Le menu étendu en présente 616. Les 74 groupes rassemblent 78 synonymes supplémentaires. Ils partagent l'usage et la famille de plan. Le sélecteur conserve le nom en cours, puis préfère le nom local. Les planches, la recherche, les modèles personnels et les sauvegardes gardent les identifiants bruts. Exemple avec `commerce.inn` et `inn`. Les homonymes `bank` et `commerce.bank` désignent respectivement un talus et une banque.
- 148 types accessibles directement en parcelle libre ont été comparés sur neuf tirages chacun. Pour chaque culture européenne organique, médina et elfique, on teste les couples de parcelle et de richesse 36 × 44 m à 55 %, 22 × 28 m à 25 % et 50 × 60 m à 85 %. Graines respectives 631, 147 et 509. Le test exige l'égalité exacte des empreintes et de tout le champ massing sur la série. Il ignore les noms des pièces constitutives, les meubles et les façades générées plus tard.
- 84 rôles partagent ainsi 16 ensembles de volumes. Ce constat est limité à cet échantillon. Certaines recettes se spécialisent uniquement dans leur culture d'origine. Le contrôle compare les rôles dans les mêmes conditions pour isoler leur effet.
- Sur 588 déclarations, cinq groupes partagent au moins une règle de service identique une fois le nom retiré. Aucun couple n’a simultanément une telle règle en commun et les mêmes volumes sur les neuf essais parmi les formes testées. Cette comparaison inclut les seuils, surfaces et sites déclarés. Elle ne permet pas de trancher sur les rôles qui n'ont aucune forme urbaine directe.

| Cas | Décision |
| --- | --- |
| Fondouk et caravansérail | Conserver les deux programmes. Les règles du catalogue donnent respectivement 200 à 700 m² et 800 à 3 000 m² avec des seuils de population différents. |
| Hôpital et maristan | Garder le terme local, le site et la capacité. Les règles d'implantation privilégient le bord et la répartition en ville respectivement. |
| Taberna et taverne | Une boutique et une salle à boire nécessitent des intérieurs différents. |
| Château, fort et forteresse | Le partage des volumes sur la parcelle libre révèle une lacune de génération. Conserver les rôles, les dimensions et la diversité des compositions d'atelier avant de porter ces recettes dans MU. |
| Minaret, pigeonnier, moulin | Retirer le substitut de tour de défense. Les latrines cessent aussi d'emprunter les bains publics. |

### Critères avant intégration

À scénarios constants, vérifier que les ménages logés varient de moins de 5 %, sans nouveau dépassement du cadastre supérieur à 0,0001 m² par pièce. Cible de temps de tirage sous 120 % du témoin en médiane sur machine au repos. Une mesure isolée avec d'autres tâches ne suffit pas pour autoriser l'intégration. Chaque synonyme doit renvoyer à un groupe unique et à la même famille. Exiger l'égalité des triangles après réouverture et placement sur les cas natifs. Les comparaisons portent sur les coordonnées, sans éclairage ni ombres de terrain.

## Sites isolés et ensembles d’activité

Un bâtiment isolé a aussi un contexte d'implantation. L'intention « auberge isolée » peut produire un ensemble différent de la fonction « auberge » sur un lot urbain. Le choix du site précède celui de ses bâtiments. Chaque corps conserve sa fonction et son implantation. La comparaison doit porter sur l'ensemble, annexes comprises.

Dans les planches, « Sites isolés de MU » appelle le moteur des localités avec les valeurs V2, une route, un sol plat et une rive simulée pour le moulin isolé et certains sites liés à l'eau. Le terrain sert d'entrée au calcul. L'image ne montre que les corps bâtis. Les options de richesse et de coupe d'intérieur sont désactivées. Cliquer sur un site agrandit l'ensemble en lecture seule. La planche prend en charge les avis et le retrait d'une ligne.

- Six intentions spécifiques correspondent à la ferme, l'auberge, le moulin, la tour, le sanctuaire et le temple de bord de route.
- Les 87 autres lignes proviennent du catalogue d'activités. Certaines sont urbaines. Le test impose chaque activité pour examiner sa réalisation, sans supposer que la carte la choisira à cet endroit.
- Dans web, `node scripts/atelier_pilot_catalogue.mjs --isolated` confronte les entrées aux deux catalogues Rust puis contrôle les empreintes, les volumes et les triangles. Les 93 lignes sur cinq graines et quatre cultures (européenne organique, myconide, elfique et géants) donnent 1 860 résultats non vides et finis. Le contrôle visuel des planches retrouve les fermes à dépendances et les ailes des moulins à vent. La cour de l'auberge européenne isolée reste trop répétitive.
- Il reste à vérifier le choix spontané des implantations dispersées de `settlements/countryside.rs` sur relief naturel, l'accès réel aux rives et aux routes et l'édition de plusieurs bâtiments comme un seul site.

## Bilan du pilote du 29 décembre

| Contrôle | Résultat et portée |
| --- | --- |
| Parcelle libre avec `--parity` | 1 912 cas dans 115 cultures. Comparaison des triangles de proximité, sauvegarde et pose. La pression urbaine, la pente et les voisins peuvent changer le bâtiment généré en ville. |
| Planches avec `--sheets` | 10 410 tirages sur trois cultures. Neuf lignes sur 2 082 n'ont qu'une signature structurelle. Latrines publiques dans les trois cultures, dortoir monastique européen et de médina, quatre entrées de logement elfique. Le décompte des sommets et des niveaux ne mesure pas toute la diversité visuelle. |
| Intérieurs avec `--city` | Sur 120 essais ciblés, 2 sur 60 en automatique et 12 sur 60 en parcelle MU restent à l'état de brouillon pour défaut d'accès. Les deux séries répètent certains logements de géants. Dix échecs concernent les auberges MU. |
| Six villes avec `node scripts/atelier_town_check.mjs out/atelier/wasm14` | 2 282 ménages logés dans chaque version. Les corps de logement passent de 3 828 à 4 546. La longueur des données JSON passe de 17,4 à 19,3 millions d’unités UTF-16. Les dépassements passent de 17 à 18. Le contrôle refuse l'intégration pour un nouveau porche de 0,000388 m² hors parcelle, culture européenne organique, parcelle `parcel-4ee8895ba976fa24`. La dispersion des chronométrages impose une mesure au repos. |
| Rust | Première passe urbaine avec six échecs. Après révision de cinq attentes relatives aux ailes, aux jardins et aux toitures, 82 tests ciblés réussis et deux ignorés. Le test de voirie `fringe_rows_are_occupied_and_empty_connections_are_paths` reste en échec. Le cas khmer de 10 000 habitants présente déjà le défaut sur le WASM témoin. |
| Web | 423 tests réussis dans 66 suites puis 25 contrôles ciblés après reconstruction du WASM mono. Vérification TypeScript, build Vite et parcours Chrome RTX 3090 réussis. Le parcours ouvre les planches, agrandit un site, parcourt les cinq moulins, change de catalogue, choisit et annule une variante, puis contrôle la vue MU et la coupe. |

Le pilote reste isolé. Avant intégration, corriger la limite du porche et les accès des plans, traiter la voirie séparément et répéter les mesures. Les versions multithread et natives ne sont pas qualifiées par cet essai.
