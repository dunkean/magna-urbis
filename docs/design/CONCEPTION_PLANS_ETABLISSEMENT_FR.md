# Plans d’établissement dans Magna Urbis

Proposition de conception du 29 décembre 2026 pour la carte et l’atelier. L’[analyse de la génération actuelle](GENERATION_PLANS_VOLUMES_FR.md) décrit le code en place. Ce document fixe un comportement à tester avant intégration. Les budgets et les exemples chiffrés sont des hypothèses de travail.

**Un tirage doit produire le premier plan crédible issu de la graine, dans l’espace autorisé.** L’unité de travail est un établissement. Il peut occuper une maison, plusieurs ailes, plusieurs bâtiments ou un îlot explicitement réservé. MU décide de la composition de la ville. L’atelier aménage ce qui lui est confié.

La première livraison vise des plans nus, avec cloisons épaisses, portes, fenêtres, escaliers et parcours praticables. L’objectif est de 500 plans valides par seconde sur le poste de référence. L’affichage, le mobilier et la génération des volumes sont hors chronomètre.

La relecture de cette proposition par Opus 5.6 en effort élevé a conduit à préciser la réservation simultanée des ressources, les limites de travail, la stabilité numérique, l’identité des pièces et les contre-exemples de validation. Ces dispositions restent à éprouver sur le prototype.

## 1. Pourquoi partir des passages possibles

Prenons une auberge avec un bâtiment en L et une petite écurie séparée. Le même établissement peut fonctionner avec une cour publique, un porche et une salle commune traversante, ou avec un vestibule, une desserte latérale et une cour de service. Une répartition en pourcentages donnerait des surfaces comparables. Pourtant les deux plans n’utilisent ni les mêmes portes ni les mêmes pièces pour circuler.

Le premier objet géométrique utile est **un intervalle où l’on peut passer**. On conserve toute la longueur exploitable d’un mur commun tant qu’on n’a pas besoin de fixer la porte au centimètre. Un coin commun ne donne aucun passage. Un mur de 6 m traversé par deux obstacles peut ne laisser aucune ouverture assez large. La même ouverture peut convenir au personnel et être trop étroite pour un animal.

Trois graphes répondent à trois questions différentes.

| Graphe | Sommets et liens | Question |
| --- | --- | --- |
| Besoins | Fonctions reliées par obligation d’accès, proximité, exclusion ou partage | Quels usages doivent pouvoir coexister et communiquer ? |
| Possibilités | Régions et interfaces encore réalisables sur chaque niveau, dans les cours et entre étages | Où peuvent passer les parcours demandés ? |
| Réalisation | Pièces et espaces ouverts reliés par leurs portes, passages et volées réels | Les occupants peuvent-ils accomplir les trajets prévus ? |

Le deuxième graphe se raffine quand on découpe. Le troisième est reconstruit indépendamment à partir du résultat. Un chemin potentiel ne constitue jamais une validation.

### Cas de référence, caravansérail n° 2

Repartir des contours de l’atelier du 29 décembre, sans réutiliser ses cloisons. Les coordonnées en mètres suffisent pour reproduire le problème, même si le générateur de silhouettes évolue. Le rôle est `commerce.caravanserai`, la culture `european-organic`, la richesse 0,55 et la graine 2. La parcelle recommandée mesure 25 × 33 m. Les niveaux mesurent 2,50 m de haut, avec murs de 45 cm et cloisons de 15 cm.

| Corps | Intervalle x | Intervalle y | Niveaux |
| --- | --- | --- | --- |
| Avant gauche | −11,50 à −1,75 | 11 à 16 | 0, 1, 2 |
| Fond | −11,50 à 11,50 | −7 à −2 | 0, 1, 2 |
| Avant droit | 1,75 à 11,50 | 11 à 16 | 0, 1 |
| Latéral gauche | −11,50 à −6,50 | −2 à 11 | 0, 1 |
| Latéral droit | 6,50 à 11,50 | −2 à 11 | 0, 1 |

Le point d’approche (0, 16,50) tombe **dans l’axe d’une ouverture de 3,50 m**. La cour centrale mesure 13 × 13 m. La surface brute est de 342,50 m² pour chacun des deux premiers niveaux et de 163,75 m² au dernier. Les deux parties du dernier niveau sont disjointes. Le total est de 848,75 m² bruts. Un unique escalier débouchant dans l’une ne dessert pas l’autre.

Pour le premier test, déclarer la cour et son passage praticables au RDC, sans autoriser d’extension. Voici une possibilité à vérifier, pas une disposition imposée.

```text
Rue → portail → cour → accueil → salle commune
                    ↘ écurie → fourrage
                    ↘ desserte de service → cuisine → réserve
                    ↘ latrines
                    ↘ paliers et accès aux chambres
```

Le portail est une interface du site. L’entrée de l’accueil est une seconde interface. Réserver les deux avant les cellules de nuit. Au dernier niveau, si les deux corps restent occupés, rechercher deux arrivées depuis le premier étage ou employer une liaison explicitement fournie. Interdire toute passerelle inventée au-dessus du vide.

Pour le contre-test, retirer le droit de traverser la cour. Il faut retrouver une entrée et un parcours réellement accessibles. Si le point d’approche est imposé et isolé, signaler le conflit. Pour le test d’édition, verrouiller l’étage 1 et relancer une aile du RDC. La position, le sens et le dégagement de la volée commune sont alors imposés. Si une chambre doit devenir un transit interdit pour conserver cette volée, rejeter la variante et garder le plan précédent.

## 2. Une même entrée depuis MU, une graine ou un dessin

Le moteur Rust reçoit un instantané local en mètres. L’adaptateur conserve la transformation vers la carte. Le solveur ne consulte ni le monde entier ni l’état de l’interface.

| Donnée | Règle |
| --- | --- |
| Identité | Graine d’origine, identifiant stable de l’établissement, identifiants locaux des ailes et niveaux, version des règles et indices de tirage. |
| Programme | Rôle précis, culture effective, variante, richesse, paramètres réalistes ou fantasy. Affectations déjà connues des corps, ménages et résidents lorsqu’ils existent. Une valeur inconnue reste distincte de zéro. |
| Espace | Polygones par corps et par niveau avec trous, altitude, hauteur libre, fronts, accès, murs aveugles, murs intouchables, emprises des cours, obstacles et réserves. Les caves ont une altitude et des liaisons propres. |
| Droits | Distinguer le terrain praticable, la zone où une construction est autorisée et les volumes déjà bâtis. Préserver séparément les droits de passage et de modification. |
| Édition | Entrées, usages, cloisons, ouvertures et plans protégés, escaliers traversant la limite de l’édition. Chaque verrou indique précisément ce qui doit rester fixe. |

**Depuis la carte.** Relier le bâtiment à l’allocation par localité et identifiant de parcelle. Donner priorité aux contours effectivement affichés après édition. Exploiter les affectations secondaires explicites, par exemple une écurie existante. Ne jamais agréger des voisins sur le seul critère de proximité. Si un îlot comprend plusieurs propriétés, seule la partie explicitement confiée appartient au problème. Une population commune à plusieurs corps n’est comptée qu’une fois.

**Depuis une graine.** Le générateur de volumes existant fournit les corps et les espaces extérieurs. L’identité de la génération se transmet aux plans. Les identifiants aléatoires de l’interface ne doivent pas influencer le résultat.

**Depuis un dessin.** Les contours, les niveaux et les verrous font foi. Sans parcelle déclarée, le solveur peut rejoindre un accès extérieur désigné, mais ne s’approprie aucun terrain alentour. Si l’entrée manque, proposer un segment accessible et le rendre visible. Une simple façade libre ne suffit pas à prouver un accès à la rue.

**Mode par défaut sur l’existant.** Les volumes sont conservés. Une cabane de latrines est possible dans une dépendance disponible. Sur terrain libre, elle exige un droit d’extension. Le solveur peut proposer l’annexe avec son emprise et son accès. Le générateur de volumes MU la construit avant une nouvelle validation. Aucune modification silencieuse de la carte.

## 3. Le programme s’adapte à la géométrie

Une fonction décrit un besoin. Une pièce peut accueillir plusieurs fonctions compatibles. Une fonction peut occuper plusieurs pièces ou une annexe. Un établissement conserve un rôle principal, même s’il dispose d’une cuisine, d’un logement et d’un lieu de culte.

Chaque rôle compose des règles partagées. Une règle de fonction porte une priorité, une quantité minimale et souhaitée, des surfaces et dimensions utiles, les niveaux admissibles, les façades nécessaires, les partages permis et les parcours à satisfaire. Une règle culturelle peut modifier les proportions, l’intimité, la place de la cour, les activités partagées ou la spécialisation. La variante et les choix explicites de l’utilisateur précisent ces règles. Un conflit entre exigences impératives est exposé.

1. Mesurer séparément la surface brute par niveau, les surfaces protégées, les espaces ouverts et les ressources rares comme la façade sur rue ou le sol accessible aux animaux. Un étage de 100 m² ne remplace pas 100 m² au RDC.
2. Inscrire les fonctions déjà satisfaites. Réserver les minima du rôle et une provision pour parois et circulation. Une salle commune traversante ne consomme sa surface qu’une fois.
3. Attribuer des budgets souples par famille. Dimensionner par ménages et résidents pour les maisons lorsque MU les fournit. Pour les autres établissements, déduire une capacité plausible des surfaces compatibles et du profil culturel. La capacité urbaine en m² ne représente pas un effectif de clients.
4. Enrichir par croissance, apparition, spécialisation ou répétition. Toute chambre supplémentaire consomme aussi sa part de services et de desserte. Refuser l’ajout si cela compromet les fonctions communes. Vérifier la capacité après réalisation sur la surface nette, dégagements déduits.
5. En cas de manque, réaffecter les surfaces, partager les usages compatibles, utiliser une annexe autorisée, retirer du facultatif ou diminuer la capacité estimée. Ne jamais réduire silencieusement les habitants imposés par MU, un verrou ou une obligation du rôle.

Pour un palais de 400 m² de plancher, l’audience et la réception peuvent partager une salle. Un appartement privé reste accessible sans traverser les cuisines. L’absence de galerie d’apparat est acceptable. Un appartement utilisé comme unique passage vers la salle d’audience est un échec.

### Calcul concret sur une petite maison

Pour une maison rectangulaire à entrée fixée, sans escalier et sans besoin de couloir dédié, partir du côté donnant sur rue. Une pièce de vie traversante peut desservir deux espaces privés donnant sur l’arrière. Soit D la profondeur intérieure nette, p l’épaisseur de cloison et x la profondeur de la pièce de vie. Si les profondeurs minimales sont a devant et b derrière, la première plage admissible est [a, D − p − b]. La resserrer avec les minima de surface, les positions de baies fixes et les dégagements de porte. Calculer de même la plage de la séparation arrière. S’il reste deux choix d’orientation possibles, tirer l’un d’eux puis la position dans les plages autorisées.

Par exemple, dans une enveloppe intérieure de 5,40 × 7,40 m, avec p = 0,15 m, a = 3 m et b = 2,80 m, la première coupe dispose de 1,45 m de latitude, de 3 à 4,45 m. Une demande de 20 m² pour la pièce avant ramène la borne basse à 3,704 m après arrondi conservateur. L’emplacement des portes peut encore réduire cet intervalle. Si une protection de façade annule toute position compatible, essayer l’autre orientation. Cette construction évite de tester les positions centimètre par centimètre.

Pour les grandes séries de chambres, conserver les intervalles admissibles des cloisons successives sur chaque bande. Cumuler les largeurs minimales depuis les deux extrémités, en tenant compte des cloisons. À chaque choix, laisser la largeur nécessaire à toutes les pièces restantes. Lorsqu’une ouverture fixe introduit plusieurs plages disjointes, conserver les intervalles séparés. Une impossibilité locale ne force pas à redécouper l’aile d’en face.

## 4. Représentation géométrique

### Régions et interfaces

Conserver le contour original et la provenance de chaque segment. Construire, par niveau, des régions sans recouvrement. Les pièces ne sont pas dessinées à ce stade. Une région peut rester entière ou être recoupée. Les coutures de calcul ne créent aucune cloison dans le plan final.

- **Rectangle ou forme convexe simple.** Garder un seul polygone. Utiliser un repère local orienté par l’entrée et la façade. Les domaines de coupe se calculent avec des intervalles de largeur, profondeur et position.
- **L, U, ailes jointives.** Exploiter les séparations des corps connus, les angles rentrants et les changements de largeur. Découper seulement là où cela aide à distinguer un étranglement ou une branche. Conserver la possibilité de réunir des fragments de part et d’autre d’une couture libre.
- **Cours, formes concaves ou superpositions complexes.** Calculer une partition polygonale locale avec trous et composantes connexes. Évaluer le [moteur polygonal déjà fourni dans le dépôt](../../rust/vendor/i_overlay/PATCH.md) pour ces cas. Le module Rust des intérieurs ne le lie pas aujourd’hui. Mesurer aussi la taille ajoutée au WASM. Une coupe susceptible de produire deux composantes ne peut pas emprunter la routine qui ne renvoie qu’un anneau. Préserver les limites d’ailes et de droits, même lorsque les sols se recouvrent.
- **Tours, absides et parties obliques.** Conserver les contours. Une pièce unique reste possible. N’introduire une subdivision que si les largeurs utiles et les passages le permettent.

Classer les bords en accès imposé, façade libre, façade sur cour, mitoyenneté, couture libre, cloison modifiable et limite fermée. Couper les segments aux changements de voisin, y compris les raccords en T. Regrouper les arêtes proches via un index spatial puis vérifier leurs recouvrements réels. Ne pas comparer toutes les pièces deux à deux.

Pour chaque interface, conserver les régions de part et d’autre, les intervalles disponibles après retrait des obstacles, les classes de transit et les dégagements de chaque côté. En réservant un passage, retrancher son emprise et ses marges du disponible. Une porte ouverte dans une cloison partagée donne une seule liaison réciproque.

**Sortie compatible avec MU.** Le contrat [Room](../../rust/crates/interiors/src/lib.rs) possède un anneau par pièce. Si un espace ouvert entoure une cour, conserver ses fragments sans trou avec le même identifiant de zone et des coutures explicitement ouvertes. Les regrouper avant de compter une fonction, une superficie ou une pièce dans l’inspecteur. Une couture entre bâtiments qui se touchent reste fermée sauf décision explicite d’y pratiquer un passage.

### Volées et espaces extérieurs

Calculer les zones communes entre niveaux consécutifs, en retirant vides et réserves. Y chercher des volées réalisables avec départ, arrivée, encombrement et dégagements. Réserver simultanément les deux extrémités. Une cage continue est préférée quand elle convient. Des volées décalées sont possibles si leurs paliers communiquent. Une cave n’est pas un accès extérieur implicite.

Une cour déclarée accessible est une région à part entière. Un puits de lumière ou un trou de toiture reste un vide. Dans une cour ou une pièce traversante, réserver une bande praticable reliant les passages. Tester le chemin dans l’espace libre après retrait des obstacles et prise en compte du gabarit. Deux portes donnant sur une même région ne garantissent pas qu’on puisse passer de l’une à l’autre.

## 5. Déroulement du tirage

Pour chaque parcours, préciser les origines, les destinations, les types de transit permis et une largeur utile. Un visiteur peut traverser une salle commune prévue pour cela. Une chambre indépendante est un terminus. Une réserve peut dépendre de sa cuisine. Le parcours de service ne peut utiliser cette réserve pour desservir le reste du bâtiment. Les cultures et les rôles définissent les exceptions, par exemple une suite en enfilade.

1. Construire les domaines des fonctions sur les régions. Éliminer les incompatibilités physiques. Relever les passages qui sont la seule liaison possible vers une zone obligatoire. Y réserver un droit de transit avant de subdiviser.
2. Choisir d’abord une obligation ayant peu de placements compatibles. Départager selon la rareté des ressources consommées et l’effet sur les autres parcours. Conserver une possibilité d’accès pour chaque fonction restante, en testant aussi les conflits de ressources partagées.
3. Tirer un choix dans les options admissibles, pondérées par proximité, confort, surface utile, culture et effet sur les choix futurs. Réserver une bande de circulation avec ses extrémités. Elle peut devenir une galerie, un couloir ou une partie d’un espace traversant. Son usage et sa largeur sont déjà contraints.
4. Découper autour des accès réservés. Pour chaque cloison, calculer une plage de positions compatibles avec les minima des deux côtés et les passages à conserver. Tirer dans cette plage. Ne mettre à jour que les interfaces touchées.
5. Si un domaine obligatoire devient vide, annuler le choix qui a consommé la ressource et tenter une alternative. Conserver un journal local des modifications. Éviter la copie de l’établissement à chaque décision.
6. Matérialiser les murs et les ouvertures. Vérifier indépendamment géométrie, capacité et parcours. Accepter le premier résultat qui respecte les obligations et les seuils de qualité de son profil. En cas de rejet, reprendre localement puis élargir dans la limite du budget.

**Exemple de conflit.** Deux fonctions exigent chacune 25 m² au RDC et n’ont plus que la même aile de 40 m². Leurs domaines sont individuellement non vides. Un contrôle des minima cumulés pour cette aile rejette pourtant le choix. Faire ce contrôle sur les ressources rares et les groupes de domaines identiques. Ces tests précoces sont nécessaires et insuffisants à eux seuls.

### Maintenir une implantation provisoire commune

Avant de dépenser l’espace en options, construire un seul placement provisoire des fonctions indispensables, de leurs passages et des volées communes. Les pièces peuvent encore bouger à l’intérieur de leurs domaines. Les obligations doivent pouvoir partager **le même état** des ressources. Par exemple, deux portes de 1 m ne tiennent pas sur un intervalle libre de 1,60 m. Un seul portail partagé peut en revanche servir deux parcours si leurs gabarits et leurs règles le permettent.

Chaque ressource indique ses bénéficiaires, sa capacité résiduelle et si elle peut être partagée. Associer à chaque réservation les décisions qui en dépendent. Une nouvelle découpe vérifie seulement les réservations touchées, y compris au niveau voisin. Si elle en détruit une, essayer de la déplacer localement. Annuler la découpe si la réparation échoue. Pour une maison à accès unique, ce placement provisoire est souvent déjà la solution.

Cette implantation atteste la coexistence des réservations au niveau de détail courant. La validation finale vérifie aussi la géométrie réelle. Une affectation provisoire rejetée peut écarter une bonne variante. Ce compromis évite une exploration exhaustive et oblige à distinguer un échec de recherche d’une contradiction certaine.

## 6. Reproductibilité et variété

Utiliser le [générateur de MU](../../rust/crates/random/src/lib.rs) et ses flux dérivés. À version de règles identique, la géométrie normalisée, les contraintes et la graine déterminent le résultat. Les axes locaux, points de départ des anneaux, sens, ordres des corps et égalités de scores suivent une convention commune. Trier les candidats sur des clés stables et utiliser des poids entiers. Comparer les résultats natif et WASM sur un corpus partagé.

- Dériver les flux par établissement, objet stable, décision et numéro d’essai. Distinguer programme, distribution, découpage, ouvertures et mobilier. Éviter les indices de tableaux comme identité durable.
- Tirer les choix structurants avant les dimensions. Une relance de distribution conserve les besoins et peut changer le rôle de la cour, les groupes desservis par un escalier ou le partage de l’accueil et de la salle. Si une seule distribution passe, deux graines peuvent légitimement se ressembler.
- Une relance locale conserve l’emprise, les interfaces de bord, les usages imposés, les éléments épinglés et les volées partagées. Si aucune variante compatible ne sort, conserver l’original et indiquer quel verrou ou quel passage bloque la modification. Ne pas étendre silencieusement le périmètre.
- La carte et l’atelier emploient le même budget par défaut. Une recherche approfondie est une action explicite qui enregistre le choix obtenu. Aucune condition d’arrêt ne dépend de la durée ou de la vitesse d’un worker.

### Coordonnées et identité

Normaliser une seule fois les coordonnées dans un repère local fixé à l’import. Calculer les sommets communs sur une grille millimétrique, arrondie au plus proche avec demi-unités à l’opposé de zéro. Une intersection calculée est quantifiée une seule fois pour les deux voisins. Les contours source restent intacts. Arrondir les largeurs libres vers le bas et les encombrements vers le haut. Les prédicats qui décident un embranchement utilisent des données entières et des produits élargis. En présence de segments obliques, contrôler à nouveau la géométrie résultante avant d’accepter. Rejeter une normalisation qui ferme un passage ou change le nombre de composantes sans explication. Une translation entière en millimètres, un quart de tour du site et de ses accès ou une permutation des anneaux doivent conserver le graphe. Pour une rotation quelconque, vérifier les obligations et mesurer les écarts de quantification.

Chaque besoin reçoit une identité composée du site, du groupe fonctionnel et d’un numéro d’occurrence réservé à la création du programme. Une chambre déplacée garde ce numéro. Une pièce mutualisée référence plusieurs besoins. Une région s’identifie par le corps source, le niveau et ses limites stables. Une interface partagée est identifiée des deux côtés par le même couple ordonné de références et le même segment. Les éditions conservent les identifiants des objets inchangés. Stocker le résultat réalisé lorsqu’un plan est édité ou verrouillé, avec ses paramètres et sa version. Un changement de règles ne relance pas les pièces protégées.

## 7. Coûts et garde-fous

Une maison simple et une abbaye utilisent les mêmes règles de validité. Pour une maison convexe avec entrée connue, pas de décomposition générale ni de recherche de plusieurs solutions complètes. Pour une aile répétitive, calculer une fois la bande desservie et répartir les largeurs. Pour un grand établissement, distribuer d’abord les groupes et leurs interfaces. Les sous-problèmes deviennent locaux dès que ces interfaces sont fixées.

Les seuils initiaux à éprouver sont de 1 construction et 2 corrections locales pour le cas direct, 2 et 8 pour une distribution ordinaire, 3 et 24 pour une composition complexe. Les corrections sont cumulées sur l’établissement. Le coût des relances manuelles se mesure séparément. Borner également le nombre de candidats examinés par décision et le travail géométrique total en fonction de la taille d’entrée. Ne pas multiplier les budgets à chaque appel récursif.

Retarder les découpes polygonales, éviter les copies de plans entiers, partager les parcours par classe de transit. Utiliser les contrôles physiques détaillés sur les zones ambiguës et comme référence de test. L’absence de grille générale impose une preuve locale de largeur et de continuité pour chaque itinéraire obligatoire.

Le résultat précise les usages réalisés, les capacités et les parcours contrôlés. Il distingue le succès, la réduction explicite d’une capacité estimée, une incompatibilité démontrée et l’épuisement du budget. Un échec de recherche n’établit pas l’impossibilité. Un plan simplifié qui perd une obligation ne compte jamais comme valide.

### Mesurer le travail et les cas lents

Hypothèses de départ pour le prototype, à recalibrer sur les distributions réelles. Un seul établissement consomme les compteurs, y compris pour ses caves et ses reprises. Une décision a au plus huit propositions ordonnées après filtrage. Les essais suivants excluent le choix déjà rejeté au même état.

| Profil choisi avant le tirage | Propositions évaluées | Segments soumis aux opérations polygonales, cumulés | Arêtes visitées pour les parcours | Cible p99 par appel |
| --- | ---: | ---: | ---: | ---: |
| Direct | 64 | 512 | 512 | 8 ms |
| Ordinaire | 512 | 8 192 | 8 192 | 30 ms |
| Complexe | 8 192 | 131 072 | 262 144 | 200 ms |

Classer en direct une région convexe, un niveau, un accès et jusqu’à six fonctions sans conflit de verrous. Classer en ordinaire jusqu’à quatre régions initiales, trois niveaux et vingt besoins, hors cour intérieure ou conflit de verrous. Les autres cas sont complexes. Les compteurs incluent la validation finale, dont on garde une réserve avant chaque tentative. Compter les arêtes d’entrée et de sortie de chaque opération polygonale, limiter aussi les intersections et les fragments intermédiaires. Rejeter avant appel une paire de polygones dont la borne de travail excède le budget restant si aucune subdivision sûre n’est disponible. Les seuils de temps sont uniquement des critères de benchmark. Avec cinq workers, 500 plans/s laissent en moyenne 10 ms de travail par plan et par worker, hors pertes de parallélisme.

## 8. Cas à exécuter avant le mobilier

| Cas | Résultat attendu |
| --- | --- |
| Maison de deux personnes | Pièce de vie traversante possible, absence de couloir superflu, fonctions privées conservées. |
| Maison de plusieurs ménages | Respecter l’effectif assigné et les groupes privés. Signaler une capacité insuffisante sans changer la démographie. |
| Auberge et écurie séparée | Utiliser l’écurie existante, accès animal praticable et trajet public indépendant. |
| Caravansérail n° 2 | Rejoindre la cuisine en service sans traverser chambre ou réserve, accès aux latrines et capacités de la salle et de l’écurie cohérentes avec les usagers. |
| Académie avec pensionnat | Salles, chambres, sanitaires et paliers desservis. Aucun couloir accessible seulement par une réserve. |
| Palais de 400 m² | Programme condensé, réception publique et appartement privé distincts. |
| U avec cour puis même U avec vide interdit | La première géométrie peut utiliser la cour, la seconde doit réorganiser les accès ou signaler le conflit. |
| Tour décalée, caves, étage en retrait | Chaque volée lie deux paliers praticables, sans remplissage du vide. |
| Aile verrouillée puis relance voisine | Géométrie, accès communs et mobilier protégés identiques. |

### Critères vérifiables

G1, G2, P1, P2, R1 et R2 s’appliquent à tous les cas. E1 s’applique dès qu’il y a édition ou verrou. Q1 et Q2 sont enregistrés pour comparer les graines. Le premier prototype emploie les seuils du profil choisi et les expose dans son rapport de test. Une règle de qualité sert à classer les candidats encore admissibles. Tout échec à une règle impérative rejette le candidat, même si les autres scores sont excellents.

| Code | Règle | Mesure |
| --- | --- | --- |
| G1 | Géométrie, impératif | Aucune surface positive hors contour ou sur un vide, aucun recouvrement de pièces, aucun reste sans affectation. Comparer les unions polygonales quantifiées, parois et trémies comprises. |
| G2 | Interfaces, impératif | Pour chaque passage, largeur nette au moins égale au gabarit du parcours, segments porteurs valides, dégagement continu des deux côtés et absence de collision. |
| P1 | Programme, impératif | Zéro besoin obligatoire non satisfait à la capacité annoncée, zéro occupant imposé écarté et zéro double comptage d’un usage partagé. |
| P2 | Dimensionnement, impératif | Pour chaque fonction, surface nette et dimension utile au moins égales aux minima du profil pour sa charge. Compter les emplacements géométriquement possibles, en excluant les bandes réservées. |
| R1 | Accès, impératif | Pour chaque classe, toutes les destinations requises restent atteignables depuis une origine autorisée après suppression des transits interdits. Une destination terminale ne propage pas la visite. |
| R2 | Continuité, impératif | Chaque paire de passages successifs est reliée dans la composante libre du bon gabarit. Tout escalier possède un départ et une arrivée concordants, accessibles dans les deux sens requis. |
| E1 | Édition, impératif | Aucune différence sur les objets verrouillés et les contrats de bord, y compris les niveaux voisins hors périmètre. |
| Q1 | Économie, préférence | Comparer la part de surface dédiée aux circulations et le nombre de culs-de-sac sans destination. À services égaux, favoriser la moindre perte de surface. |
| Q2 | Proximité, préférence | Compter les interfaces traversées et mesurer la distance praticable entre fonctions liées, par exemple cuisine et salle commune. Appliquer les poids du profil. |

Pour R1 et R2, représenter les deux côtés de chaque ouverture et les extrémités des volées. Relier localement les côtés appartenant à la même composante de sol praticable pour le gabarit considéré. Filtrer ensuite les transitions selon l’usage autorisé, puis parcourir depuis les origines. Une porte de service ne peut pas valider une entrée publique. Une pièce subdivisée en deux parties inaccessibles l’une depuis l’autre ne fournit aucun raccourci.

**Exemple de calibration pour le test, à discuter.** Fixer provisoirement dans une variante du caravansérail 12 voyageurs, 6 montures, 8 places simultanées en salle et au moins un sanitaire. Exiger dans l’écurie six emplacements disjoints de 1,50 × 3 m accessibles depuis une desserte, soit déjà 27 m² hors desserte. Tester également une salle demandant 3 m² nets par place dans cette variante, soit 24 m². L’écurie de 24,1 m² et la salle de 18,8 m² du cas initial échouent à P2 pour ce cahier des charges. Ce sont des valeurs de test choisies pour vérifier que les capacités commandent les surfaces. Elles ne constituent ni une norme historique ni une règle universelle imposant que toute écurie dépasse toute chambre.

**Contre-exemples pour tester le validateur.** Injecter un défaut à la fois sur un exemplaire valide. Déplacer une cloison au-dessus d’un trou (G1), diminuer de 1 mm le seul passage à la largeur minimale (G2), supprimer les dernières latrines (P1), couper un emplacement d’animal par une bande de desserte (P2), transformer en chambre l’unique transit vers la cuisine (R1), isoler deux portes d’une même salle par une cloison continue ou décaler une arrivée d’escalier (R2), déplacer une porte de bord protégée (E1). Vérifier que le motif attendu figure dans les erreurs, avec les objets en cause.

**Sens d’un refus.** Une contradiction peut être démontrée par deux positions imposées incompatibles ou par un minimum de surface strictement supérieur à toute l’emprise permise, toutes possibilités de partage incluses. Un blocage dû à un choix du solveur ne suffit pas. Si la recherche bornée ne permet pas de trancher, rendre le motif du dernier conflit et le budget consommé sans condamner l’enveloppe.

### Protocole de mesure

**Mesure.** Rejouer les 20 000 entrées synthétiques de référence et publier séparément un corpus de villes MU réelles, avec fréquences par rôle, culture, forme et complexité. Cinq workers chauds sur i7-10700K, entrées prêtes, sans cache de plans ni rendu. Mesurer les appels de génération jusqu’au plan nu sérialisé, contrôle de validité inclus. Rapporter débit valide, temps médian, p95, p99, maximum, échecs par motif, réductions, essais et coûts par étape. Une sortie invalide reste dans le temps total. Sur un corpus entièrement résolu, 500/s correspondent à 40 s pour 20 000 plans. La référence de 58,97 s comprenait le mobilier. Isoler d’abord un témoin nu à périmètre comparable.

**Reproduction du témoin historique.** Le 29 décembre, appel direct à `interior_plan_json` du WASM local sous Node 24.10, cinq workers de 4 000 fiches chacun sur i7-10700K. Chaque worker répète 400 fois le même cycle de dix rectangles. Trois habitations de 4 × 6 m, trois de 6 × 8 m, deux de 8 × 10 m, une de 8 × 10 m à deux niveaux et une boutique de 6 × 9 m à deux niveaux. Les huit premières demandent un seul niveau avant ajout éventuel de combles par l’ancien moteur. Rôles `dwelling` et `commerce.shop`, origine (0, 0), approche (largeur/2, −1), aucun voisin. Identité `town/{worker}/{index}` à partir de zéro, tirage 0. Un cycle de chauffe avant chronométrage. La sortie JSON est produite dans le worker, sans retour des plans à l’interface. Les 339 sorties/s historiques n’ont pas été passées au nouveau validateur.

**Critère de passage.** Publier séparément le débit brut et le débit des succès conformes. Exiger au moins 500 succès/s en médiane sur trois exécutions du corpus synthétique, sans obligation perdue et avec un plan valide pour chaque cas connu comme soluble. Compter à part les capacités réduites, les refus démontrés et les budgets épuisés, y compris sur les villes réelles. Comparer aussi les temps par classe à leurs p99 cibles. Séparer les entrées volontairement contradictoires du corpus de débit. Ne pas généraliser aux villes réelles avant de les avoir mesurées.

**Diversité.** Sur 96 graines à enveloppe fixe, comparer séparément usages, graphes de parcours et géométrie. Inclure les origines, types de transit, étages et escaliers dans la signature. Ignorer l’ordre des pièces et les translations. Une signature de voisinage seule ne prouve pas l’équivalence de deux plans. Mesurer aussi la fréquence de la solution dominante, la répétition entre relances et le taux de succès. Examiner visuellement des graines fixées, des cas rares et les pires résultats.

**Comparaison des relances.** Construire deux témoins pour une même enveloppe admettant au moins deux dessertes valides, par exemple galerie sur cour ou desserte intérieure. Sur les 96 graines, exiger que les deux organisations apparaissent. Sur un témoin où les verrous imposent une seule solution, exiger au contraire la stabilité des interfaces. Rejouer chaque tirage avec un ordre de traitement des établissements différent et avec un puis cinq workers. Comparer les résultats normalisés, y compris les refus. Un autre tirage de mobilier ou une annulation dans l’éditeur ne doit modifier aucune de ces signatures.

## 9. Mise en œuvre proposée

1. **Instrumenter.** Extraire le parcours sans meubles, conserver le témoin actuel et figer les cas de régression. Séparer temps de programme, découpe, raccordement, contrôle et sérialisation.
2. **Relier les sources.** Enrichir le contrat Rust et WASM depuis les [allocations urbaines](../../rust/crates/core/src/urban/programme/model.rs), les [bâtiments](../../rust/bridge/urbanArchitecture.ts) et le [document de l’atelier](../../web/src/v2/atelier/types.ts). Vérifier que les trois entrées donnent le même problème normalisé à données équivalentes.
3. **Prototyper ensemble une maison et le caravansérail.** Réutiliser les [recettes](../../rust/crates/interiors/src/recipes.rs), les [découpes](../../rust/crates/interiors/src/cut.rs) et les [portes](../../rust/crates/interiors/src/doors.rs). Confronter les décisions du noyau à l’[analyse d’accès](../../web/src/v2/atelier/accessGraph.ts) et aux [contrôles physiques](../../rust/crates/interiors/src/check.rs). Comparer les plans nus, leur diversité et leur coût avant d’élargir.
4. **Généraliser.** Migrer les autres familles et les règles culturelles. Réutiliser l’expérience des [galeries académiques](../../web/src/v2/atelier/academicLayout.ts) et des [grands édifices](../../rust/crates/interiors/src/halls.rs). Une fois une famille prise en charge, empêcher que l’atelier lui réattribue des fonctions après validation.
5. **Édition puis mobilier.** Vérifier les relances, les imports et les verrous. Après validation des plans nus, relier le moteur de mobilier MU aux pièces achevées et à leurs dégagements réservés. Une relance du mobilier doit laisser les parcours et les murs intacts.
