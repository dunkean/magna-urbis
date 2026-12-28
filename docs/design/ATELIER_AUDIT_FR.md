# Atelier de bâtiments • audit d’usage

28 décembre 2026 · V2 autonome · version testée `0a5c6e49d` · diagnostic et propositions

## Décision proposée

Suspendre l’ajout de variantes dimensionnelles. Le premier objectif est de pouvoir terminer une auberge avec une dépendance, la meubler, la modifier puis la rouvrir sans intervention de réparation. Le second est de générer plusieurs organisations crédibles pour le même cahier des charges. Les deux objectifs partagent un besoin. Le logiciel doit identifier durablement chaque corps de bâtiment, étage, pièce, ouverture, surface et objet.

## Essais dans l’éditeur

J’ai utilisé le plan et la coupe 3D de la version locale en français dans Chrome sur RTX 3090, avec un profil isolé. Les gestes ont été effectués sur l’interface. Les mesures proviennent des instantanés du document et du plan exposés par le mode test. Le dépôt contient aussi des travaux en cours, hors de la version testée.

### La dépendance fait monter l’auberge

Dans l’Auberge du Pont à deux niveaux, tracer au rez-de-chaussée une dépendance de 6 × 3,5 m sans contact, puis choisir **Monter** sur cette seule surface. Le bâtiment passe de deux à trois niveaux. Le premier étage de la maison, identifié par le même identifiant et ses 45 meubles, devient le deuxième. Le premier contient seulement la dépendance. Un toit coupe la façade de la maison et l’atelier cherche un escalier entre deux volumes sans recouvrement. En répétant, la maison monte encore. Autre essai sur plan vide, dessiner deux corps et monter chacun une fois depuis le rez-de-chaussée produit trois niveaux au total.

Dans `start.ts`, `ascend` insère un nouvel élément dans la liste globale des niveaux. La surface sélectionnée détermine ce qui est copié, pas ce qui est déplacé. Une simple correction de l’étiquette laisserait le défaut intact.

**Action attendue.** Au clic sur l’annexe, afficher son nom, son emprise, son altitude et une commande **Ajouter un étage à cette annexe** directement sur le plan et dans l’inspecteur. Montrer la silhouette avant validation. Ajouter la surface au niveau compatible déjà présent ou créer son propre plancher à l’altitude voulue. Réserver **Insérer un niveau partout** à une commande distincte. Prévoir des hauteurs indépendantes, une entrée et des circulations locales, des niveaux en retrait et des passerelles explicites. Distinguer une annexe indépendante d’une pièce déconnectée. Les toits se déduisent des surfaces réellement exposées.

### Une chambre sans lit et sans porte

Dans l’auberge, neuf tentatives de cloison verticale dans la grande salle ont rencontré une ouverture ou du mobilier. Au sixième tracé horizontal essayé, le rez-de-chaussée passe de 10 à 11 pièces et garde ses 12 portes. La nouvelle pièce de 14,2 m² n’est référencée par aucune porte. Le plan ne signale pas ce défaut immédiatement. **Affecter → Chambre** conserve un comptoir, trois tonneaux, une table et deux tabourets, zéro lit. Une seconde expérience avec **Sélection → Pièce → Chambre** sur les 48 m² d’origine conserve également les 15 objets de la salle commune.

Dans `edit.ts`, la division réattribue les ouvertures existantes. L’affectation modifie le type de pièce. Dans `start.ts`, le changement protège ensuite tout le niveau. Il manque un passage local pour rétablir les accès et proposer un mobilier compatible. Une modification du nom libre devrait rester distincte d’un changement de fonction. Si l’utilisateur tape « chambre », proposer la fonction correspondante et son aménagement. « Chambre de l’intendant » peut conserver ce nom et la fonction Chambre.

**Action attendue.** Pendant le tracé, surligner exactement la porte ou le meuble qui gêne. Proposer le décalage d’un meuble automatique, le maintien d’un meuble épinglé, un passage et une porte adaptée. À la fin du geste, sélectionner la pièce créée et présenter fonction, nom, capacité, accès, sol et ameublement. Conserver comme brouillon une pièce volontairement fermée avec une indication visible. Une alerte d’accès obtenue après agrandissement disparaît au rechargement du document testé. Recalculer les diagnostics à chaque ouverture et après chaque modification.

### Le mobilier peut disparaître à l’écran

Trois extensions successives sans verrouillage ont donné 48 → 52 → 67 → 84 objets au rez-de-chaussée. Les 45 de l’étage ont été conservés. Le plan affiché est devenu indisponible pendant chacun des trois calculs, alors que le plan mémorisé contenait toujours les objets. Exemple mesuré, 48 affichés, plan absent, puis 52 environ 64 ms après le premier échantillon absent. Sur un autre essai avec corrections manuelles et quatre extensions, le rechargement retrouve 66 objets en bas et 45 en haut. Ces essais ne reproduisent pas une perte définitive de tout le mobilier. Ils montrent une disparition transitoire et, dans le cas des étages, un changement de niveau qui masque les meubles recherchés. Une perte réelle sur un autre dessin reste ouverte.

`changed` efface la proposition avant le calcul. En son absence, `board.ts / activePlan` reprend seulement le plan verrouillé. `preserve.ts` peut aussi retirer les objets coupés par une modification d’emprise. Ces chemins demandent des tests séparés. Distinguer à chaque étape le dernier document valide, la proposition, les objets affichés en plan et en 3D et le fichier relu. Conserver le dernier rendu valide jusqu’au remplacement atomique. Si le calcul échoue, garder le dessin et la version précédente, expliquer le problème et permettre d’enregistrer un cas reproductible sans la carte entière.

### Meubler à la main

**Meuble**, **Déplacer** et **Effacer** existent. J’ai placé et déplacé un lit. Le même clic deux fois a créé deux lits aux quatre sommets identiques. Une tentative de glissement à travers la cloison a été refusée. L’orientation se règle avant la pose. Il manque une sélection directe avec poignée, aperçu de collision, rotation après pose, duplication, suppression au clavier, alignement, aimantation au mur et verrouillage individuel. Distinguer les empilements voulus, tels que tapis et table, des collisions entre objets pleins. Vérifier également l’accès aux portes, aux marches et aux places utilisables.

Pour la pièce sélectionnée, proposer **Meubler**, **Autre disposition**, **Alléger**, **Vider les objets automatiques** et **Épingler**. Alléger retire en priorité une part réglable des accessoires non indispensables, selon une graine locale. Les lits nécessaires à la capacité restent en place. Prévisualiser les suppressions, conserver les objets posés à la main ou protégés et permettre d’annuler le lot en un geste. Un meuble supprimé manuellement ne réapparaît pas au prochain calcul d’une autre pièce.

### Les textures ont une mauvaise portée

Plan vide, dessiner un rectangle puis une aile par **Découper et garder**. Sélectionner la petite toiture de 32,5 m² parmi deux surfaces non fusionnées. Choisir le chaume. Les deux couvertures changent. La sélection contient bien un seul identifiant. Le matériau est enregistré sur le niveau, puis `scene.ts` applique la même finition à toutes ses surfaces. Dans l’auberge à deux niveaux, une façade en pierre ne modifie que le niveau courant. Les deux observations ont donc la même cause.

**Contrôle commun proposé** pour façades, parois, sols et couvertures, près de chaque palette.

| Portée | Effet attendu |
| --- | --- |
| Sélection | Seulement les faces, pièces ou toits choisis. Deux surfaces qui se touchent restent indépendantes. |
| Niveau | Toutes les surfaces compatibles de l’étage, avec aperçu du nombre touché. |
| Corps | Tous les niveaux de la maison ou de la dépendance active. |
| Tout le bâtiment | Tous les niveaux et toutes les ailes en une seule opération. Permettre aussi une palette complète avec plusieurs matériaux. |

Un réglage local prime sur le niveau, puis le corps, le bâtiment et le style. En portée globale, offrir **Conserver les exceptions** et **Uniformiser partout** avec le nombre d’exceptions concernées. Les étages créés ensuite héritent du réglage. **Revenir au style** enlève la dérogation choisie. Fusionner deux toits de matériaux différents demande un choix explicite. Séparer doit pouvoir restituer les réglages des parties. Vérifier le résultat en plan, coupe, 3D, annulation et réouverture.

## La règle de dessin à changer en premier

Essai avec deux corps séparés, la poignée 3D d’un seul a modifié la hauteur commune de 3,2 à 7,5 m. Un rectangle traversant les deux corps laisse une seule surface en mode par défaut et trois en mode **Découper et garder**.

**Comportement proposé.** Chaque tracé crée **un volume indépendant** par défaut. Une maison, sa tour et son annexe peuvent appartenir à un même projet, se toucher et avoir chacun leur propre nombre d’étages. Choisir la tour en plan ou sur la maquette doit surligner exactement le même objet. Afficher par exemple **Tour · RDC + 2 · 9,6 m** avec **− étage**, **+ étage**, **Hauteur** et **Isoler**. La poignée verticale actuelle modifie la hauteur de tout le niveau. La limiter au volume actif. À court terme, le bouton d’étage et une valeur numérique suffisent. Ensuite, tirer la face supérieure en 3D avec des crans aux planchers voisins et une option de hauteur libre. Montrer le futur toit pendant le geste.

| Geste | Comportement proposé |
| --- | --- |
| Dessiner dans le vide | Créer un corps avec son entrée et son accès vertical. Proposer de le nommer et de lui donner un usage, par exemple écurie de l’auberge. |
| Accoler deux bords | Accrocher au bord et conserver deux identités. Construire une seule interface de mur, sans double épaisseur ni fenêtres cachées. Garder les finitions de chaque côté. |
| Faire chevaucher deux formes | Montrer le recouvrement en couleur. Par défaut limiter la nouvelle emprise au bord existant. Proposer aussi de donner la priorité au nouveau tracé ou d’unir. Conserver les tracés sources. Éviter deux locaux occupant le même espace. |
| Tracer entièrement à l’intérieur | Proposer **Pièce**, **Cour**, **Découpe pour une tour** ou **Volume au-dessus**. Ne pas avaler silencieusement le dessin. |
| Relier | Percer une porte ou une arcade entre deux volumes compatibles sans modifier leur hauteur ni leur identité. Proposer une marche ou un palier si les sols diffèrent. |
| Grouper | Déplacer et copier les éléments ensemble sans modifier leurs limites. |
| Unir les volumes | Opération explicite sur une sélection multiple existante ou le tracé en cours, avec aperçu des murs, meubles et étages touchés. Choisir les niveaux concernés et pouvoir revenir aux parties sources. |
| Fusionner les toits | Opération indépendante. Proposer un raccord, un faîtage ou une couverture commune et signaler les hauteurs incompatibles. Les pièces ne changent pas. |
| Déplacer un volume | Montrer les raccords qui seront rompus. Restaurer les parois découvertes et recalculer seulement les jonctions. Préserver la position relative du mobilier. |

Aujourd’hui `surfaces.ts` fusionne les chevauchements par défaut et conserve un simple contact bord à bord. **Découper et garder** donne la priorité au nouveau contour en taillant les anciens. **Union** agit pendant le tracé. Il manque la sélection multiple durable des volumes déjà dessinés. Le modèle `Design → Level → Part` ne relie pas les parties d’une même aile entre les étages. Une première évolution peut conserver les niveaux d’affichage de MU et ajouter des identités persistantes de corps et de plancher, une altitude, des liens de support et un historique des contours sources. Les coupes, la navigation et la projection vers les plans MU se calculent à partir de ces données. À la migration, demander confirmation pour les associations ambiguës.

## Ce que valent les variantes

J’ai généré huit bâtiments successifs par fonction, en gardant la culture européenne organique, la richesse à 55 % et le lot conseillé pour chaque série. Les contours sont comparés en coordonnées absolues, après tri des sommets par partie et des parties, sans les identifiants. Le dernier indicateur compare les listes triées des couples de fonctions reliées par une porte au rez-de-chaussée, extérieur compris. C’est un indice partiel. Il ne voit ni les zones ouvertes ni l’identité de deux chambres de même type.

| Fonction | Graines | Parcelle en m | Emprises distinctes sur 8 | Listes de liaisons distinctes sur 8 |
| --- | --- | --- | --- | --- |
| Cathédrale | 1 à 8 | 40 × 72 | 3 | 2 |
| Château européen | 9 à 16 | 52 × 64 | 8 | 2 |
| Église paroissiale | 17 à 24 | 24 × 40 | 1 | 1 |
| Auberge | 25 à 32 | 26 × 30 | 2 | 8 |
| Palais | 33 à 40 | 57 × 74 | 1 | 1 |

La cathédrale alterne surtout les tours et la croisée. Les huit châteaux gardent six tours, treize parties et dix-neuf pièces au sol. L’auberge montre que les recettes intérieures peuvent déjà varier avec une silhouette proche. Ces séries limitées décrivent la version testée avec ses réglages par défaut. Elles ne couvrent pas toutes les cultures ni toutes les parcelles.

### Comment obtenir une diversité qui compte

1. **Choisir le programme.** Usage principal, usages secondaires, capacité, occupants, visiteurs, ressources, époque, culture, contraintes de rue, d’eau et de terrain. En mode simple, déduire ces paramètres et en montrer trois ou quatre pertinents. Une auberge demande des couchages et des places. Un fort demande une garnison et une forme de défense.
2. **Produire plusieurs organisations possibles.** Définir les pièces et espaces ouverts obligatoires, facultatifs, répétables ou exclus. Pour chacun, préciser la taille utile, les objets indispensables, la lumière, l’accès depuis la rue, le niveau et les relations de proximité ou d’éloignement. Distinguer desserte publique, privée, de service, de procession et de livraison.
3. **Composer les corps et les étages.** Distribuer ces fonctions autour d’une cour, le long d’une rue, en ailes, autour d’un noyau ou en plusieurs bâtiments. Prévoir les points de passage et les escaliers avant de remplir l’espace. Respecter les volumes imposés. Si le programme ne tient pas, proposer de réduire la capacité ou d’ajouter une aile.
4. **Réutiliser les solveurs MU.** Les formes de `rust/crates/core/src/urban/parcels/monuments`, le château autonome, les recettes, portes et équipements de `rust/crates/interiors` restent la base. Exposer par le pont WASM l’aménagement d’une pièce existante avec ses obstacles et ses objets épinglés. `furnish.rs / complete` saute déjà les pièces contenant un objet et certaines zones ouvertes. Une relance globale de cette fonction ne résout donc pas le cas de la chambre avec comptoir.
5. **Comparer des solutions viables.** Rejeter les plans coupés, circulations impossibles, escaliers sans arrivée, fenêtres enterrées dans le voisin, objets bloquant un passage et toits incompatibles. Comparer les graphes d’adjacence, cours, ailes, entrées, noyaux verticaux et vides, en ignorant translations, rotations, symétries et changements d’échelle. Présenter trois propositions structurellement différentes quand elles sont possibles et expliquer une contrainte bloquante.
6. **Rendre les tirages locaux.** Séparer organisation, volumes, distribution, mobilier et finitions. Commandes indépendantes pour **Autre organisation**, **Même enveloppe, autre plan**, **Autre mobilier ici** et **Autre style**. Une graine par couche et par objet stable. Conserver chaque décision manuelle, afficher les conflits avant validation et garantir l’annulation atomique.

### Cinq cas de référence

- **Cathédrale.** Faire varier la circulation des fidèles, la disposition du chœur et l’organisation des annexes. Par exemple nef et chevet droit, plan de pèlerinage avec déambulatoire et chapelles rayonnantes, ou ensemble avec cloître et bâtiments capitulaires. Distinguer accès du clergé, procession et entrées publiques. Nef, bas-côtés, transept, chœur, sacristie, trésor, porche, clocher et crypte ont des fonctions et des contraintes de hauteur différentes. Les tours occupent leurs propres niveaux. Voir [Smarthistory sur les églises médiévales](https://smarthistory.org/medieval-churches-sources-and-forms/) et [Amiens](https://smarthistory.org/amiens/).
- **Château.** Proposer tour résidentielle, cour entourée de logis, basse-cour et haute-cour ou enceinte suivant le relief. Rendre les tours, portes, écuries, chapelle, cuisine, cellier et logis indépendants. Distinguer le trajet d’un chariot, d’un garde et d’un invité. [Warkworth, English Heritage](https://www.english-heritage.org.uk/visit/places/warkworth-castle-and-hermitage/history/description/) documente notamment des liaisons de service verticales.
- **Auberge.** Petite maison avec salle sur rue, relais traversant avec cour et écuries, galerie autour d’une cour ou hébergement en pavillons. Dimensionner cuisine, réserves, lits et accès. Une livraison doit pouvoir rejoindre la cuisine sans passer par les chambres. [Royal Oak, Historic England](https://historicengland.org.uk/listing/the-list/list-entry/1270267).
- **Monastère.** Composer sanctuaire, cloître, salle capitulaire, réfectoire, dortoir, cuisine et espaces d’accueil. Varier l’organisation du couvent et l’écart entre hôtes et communauté. [Cleeve Abbey, English Heritage](https://www.english-heritage.org.uk/visit/places/cleeve-abbey/history/).
- **Mosquée.** Distinguer salle hypostyle, cour à quatre iwans et salle à coupole centrale. L’orientation de la prière, le parvis et les accès déterminent la distribution. [Smarthistory sur les types de mosquées](https://smarthistory.org/common-types-of-mosque-architecture/).

## Catalogue à enrichir

Le registre `rust/crates/interiors/src/families.json` contient 694 identifiants distincts, dont 517 dans 40 familles de bâtiments et 177 dans 41 familles de sites. Il inclut alias et usages ruraux. Le contrat Rust contient 29 catégories de pièces et 48 types d’équipements, sols spéciaux et éléments de site. La palette manuelle en propose 16. Les noms contextuels et les recettes donnent déjà des sens différents à une même catégorie. Ajouter des libellés sans règles d’accès ou d’équipement ne suffirait pas.

À traiter en premier dans le catalogue, les 110 entrées de production, 71 de stockage et 26 de tours. Distinguer une scierie d’une fabrique textile, un grenier d’un entrepôt portuaire, une tour de guet d’un phare. Les cas `civic.station` et `civic.fire-station` partagent la famille station. Un caravansérail et un hôtel partagent lodging. Définir des spécialisations sous la famille, avec des règles par fonction et des adaptations par culture. Un alias conserve son identifiant au chargement et à l’export.

Les lignes suivantes sont des propositions de conception pour le jeu. Pour la terminologie, consulter le [thésaurus architectural du ministère de la Culture](https://www.culture.gouv.fr/rechercher-une-publication-du-ministere-de-la-culture/publications-revues/Thesaurus-de-la-designation-des-aeuvres-architecturales-et-des-espaces-amenages). Pour les fonctions, voir les [bâtiments agricoles de Historic England](https://historicengland.org.uk/images-books/publications/national-farm-building-types/national-building-types-2014/), les [espaces scolaires du Department for Education](https://www.gov.uk/government/publications/area-guidelines-and-net-capacity/notes-on-area-guidelines-for-mainstream-schools-bb103), les [espaces cliniques de NHS England](https://www.england.nhs.uk/publication/designing-generic-clinical-and-clinical-support-spaces-hbn-00-03/) et les [locaux de production de la FAO](https://www.fao.org/4/w6864e/w6864e0b.htm). Les exemples modernes sont à utiliser uniquement dans les contextes correspondants.

### Bâtiments

| Famille MU | Fonction | Espaces candidats | Variations à produire | Point de contrôle |
| --- | --- | --- | --- | --- |
| house | Habitation | Séjour, foyer, couchage, réserve | Maison en bande, cour, longère, groupes de huttes | Accès privé au couchage, lit ou natte, coffre |
| farm | Ferme | Logis, grange, étable, aire de travail | Cour fermée, alignement, dépendances dispersées | Relier récolte et stockage, séparer animaux et cuisine |
| mansion | Demeure | Vestibule, salon, appartements, office | Maison double, hôtel sur cour, ailes de service | Distinguer réception et service, salons et chambres |
| shop | Boutique | Vente, arrière-boutique, stock | Échoppe sur rue, boutique traversante, atelier-logis | Comptoir côté public, livraison en réserve |
| inn | Auberge | Salle, cuisine, chambres, cellier | Relais à cour, maison, pavillons | Lits selon capacité, accès nocturne sans traverser la cuisine |
| tavern | Taverne | Salle, débit, cave, préparation | Comptoir sur rue, salles en enfilade, jardin | Trajet court des tonneaux vers le comptoir |
| craft | Artisanat | Atelier, matière, finition, vente | Atelier-logis, cour commune, appentis | Spécialiser par métier, four du boulanger ou forge du forgeron |
| works | Production | Réception, transformation, sortie | Halle, chaîne de pavillons, atelier à quai | Décliner par procédé et gabarit de machine |
| mill | Moulin | Apport, mécanisme, meules, ensachage | À eau, à vent, à traction | Réserver force motrice et accès des sacs |
| store | Stockage | Quai, contrôle, travées, réserve | Grenier surélevé, entrepôt, silos | Adapter racks, sacs et allées au produit |
| stable | Écurie et élevage | Boxes, sellerie, fourrage, abreuvoir | Rang simple, travée centrale, cour | Accès animal continu et largeur de sortie |
| watch | Tour | Accès, escalier, chambre haute | Tour isolée, accolée, poste sur rempart | Différencier veille, phare, cloche et pigeonnier |
| fort | Fortification | Entrée, garde, enceinte, logis, cour | Donjon, château à cours, kasbah, bastions | Relier chemin de ronde et tours, vérifier les portes |
| barracks | Caserne | Corps de garde, chambrées, magasins | Barre, cour d’exercice, pavillons | Lits, coffres et réfectoire selon effectif |
| palace | Palais | Audience, réception, appartements, service | Cours successives, ailes, pavillons | Filtrer les accès, séparer procession et intendance |
| public | Édifice civique | Accueil, assemblée, bureau, archives | Halle, cour administrative, conseil à l’étage | Séparer public, délibération et dossiers |
| library | Bibliothèque | Lecture, collections, copie | Grande salle, galeries, tour de savoir | Lumière aux pupitres, réserves contrôlées |
| hospital | Soins | Accueil, consultation, salles de repos, soutien | Hospice, cour, pavillons, unité moderne | Distinguer visite, soins et service, lits accessibles |
| school | Enseignement | Classes, étude, rangement, cour | École unique, collège à cour, campus | Places et matériel par discipline, accès commun |
| prison | Détention | Contrôle, cellules, promenade, garde | Bloc, cour, ailes distribuées | Contrôler le trajet entre entrée, parloir et cellules |
| theatre | Spectacle | Foyer, salle, scène, coulisses | Gradins ouverts, salle axiale, scène centrale | Vue sur scène, accès technique indépendant |
| church | Église et cathédrale | Nef, chœur, accès, sacristie | Nef unique, croix, déambulatoire, plan centré | Distinguer procession, officiants et chapelles |
| monastery | Monastère | Sanctuaire, réfectoire, dortoir, chapitre | Cloître, pavillons, terrasses | Garder une desserte de nuit et un accueil distinct |
| mosque | Mosquée | Prière, accès, ablutions selon programme | Hypostyle, quatre iwans, coupole | Orienter les rangs et ménager les passages |
| temple | Temple | Seuil, offrande, sanctuaire, dépendances | Enceintes, axe, cour, sanctuaire central | Définir les espaces accessibles selon le rite |
| baths | Bains | Vestiaire, salles de bain, chauffe | Suite thermique, bassin central, pavillons | Ordre de visite lisible, service de chauffe distinct |
| lodging | Hébergement | Accueil, unités de nuit, bagages | Caravansérail, hôtel à couloir, dortoir | Séparer marchandises, chambres et espaces communs |
| market | Marché | Allées, étals, stockage, livraison | Halle, galeries, place, souk | Accès à chaque étal et circulation de livraison |
| office | Bureaux | Accueil, postes, réunion, archives | Plateau, couloir, noyau, capitainerie | Accueil public en amont et archives protégées |
| habitat | Habitat collectif | Unités, communs, services, circulation | Dôme, ruche, îlots superposés | Chaque unité a un accès et une desserte technique |
| station | Gare ou service de départ | Accueil, attente, départ, locaux techniques | Gare traversante, terminus, remise de secours | Distinguer voyageurs et véhicules de secours |
| kitchen | Cuisine collective | Réception, garde-manger, préparation, cuisson | Four commun, aile de service, cuisine centrale | Relier réserve et service, dégagement du foyer |
| power | Énergie | Production, surveillance, maintenance | Halle, unités séparées, source magique | Distinguer opérateurs et matériel en fonction de l’univers |
| waterTower | Distribution d’eau | Réservoir, accès, entretien | Citerne, tour, réservoir sur socle | Superposer réservoir et support, accès de contrôle |
| growing | Culture abritée | Préparation, culture, récolte, outils | Serre, ferme en étages, champignonnière | Allées exploitables et lumière adaptée à la culture |
| vault | Coffre et dépôt | Accueil, contrôle, chambres de dépôt | Chambre unique, cellules, sous-sol | Distinguer visiteurs et espaces réservés |
| wash | Lavage | Réception, bassins, séchage | Lavoir ouvert, cour, traitement en série | Distinguer lavage du linge, travail des peaux et minerais |
| latrine | Latrines | Entrée, compartiments, nettoyage | Rang, cour, bloc annexe | Intimité, accès et entretien |
| tomb | Tombeau | Accès, mémoire, dépôt funéraire | Chambre, galerie, mausolée, crypte | Différencier parcours commémoratif et sépulture |
| gate | Porte urbaine | Passage, garde, contrôle | Porte simple, tours, entrée coudée | Garantir le passage vers les deux côtés |

### Sites et espaces ouverts

| Famille MU | Fonction | Espaces candidats | Variations à produire | Point de contrôle |
| --- | --- | --- | --- | --- |
| ruin | Ruine | Vestiges, accès, éboulis | Partir de la construction d’origine | Préserver les traces des usages antérieurs |
| grove | Bosquet | Clairière, arbres, seuil | Cercle, chemin, espace libre | Accès au centre sans traverser les troncs |
| moot | Assemblée | Orateur, rassemblement, accès | Arbre central, hémicycle | Visibilité et places |
| garden | Jardin | Plantation, eau, chemin | Carrés, verger, terrasses | Accès aux cultures |
| common | Commun | Aire partagée, lisière | Prairie, place libre | Maintenir les traversées |
| cemetery | Cimetière | Entrée, allées, sépultures | Rangs, enclos, nécropole | Desserte des tombes |
| pen | Enclos | Portail, abri, abreuvement | Corral, parc multiple | Accès des bêtes |
| fence | Clôture | Tracé, appui, ouverture | Mur, palissade, haie | Continuité hors portes |
| platform | Plateforme | Aire de travail, dépôt | Aire de battage, cour couverte | Surface libre suffisante |
| terrace | Terrasse monumentale | Socle, escalier, sommet | Pyramide, gradins, plateforme | Liaison des paliers |
| shrine | Oratoire | Offrande, seuil, abri | Niche, petit enclos | Accès depuis le chemin |
| monument | Monument | Socle, repère, approche | Colonne, cairn, ensemble | Dégagement et orientation |
| barrow | Tumulus | Tertre, chambre, accès | Rond, allongé | Conserver le relief |
| stupa | Stūpa | Masse centrale, parcours | Anneaux, terrasses | Chemin périphérique continu |
| arch | Arc | Piles, passage | Une ou plusieurs baies | Alignement de la voie |
| forum | Forum | Place, bordures, tribune | Portiques, place marchande | Préserver un centre utilisable |
| plaza | Place | Accès, aire libre, point focal | Parvis, carrefour | Maintenir les flux |
| arena | Arène | Piste, gradins, accès | Amphithéâtre, hippodrome, jeu de balle | Séparer spectateurs et piste |
| pit | Fosse | Fond, bord, descente | Fosse centrale, gradins | Assurer la remontée |
| basin | Bassin | Eau, rive, alimentation | Bassin, mare, retenue | Garder la rive accessible |
| stepwell | Puits à degrés | Eau, volées, repos | Descente axiale ou symétrique | Escaliers continus |
| ghat | Ghat | Berge, marches, quai | Volée large, paliers | Sens de pente vers l’eau |
| well | Puits | Puisage, margelle, accès | Puits, fontaine, abri | Zone de manœuvre |
| kiln | Four | Chargement, chauffe, dépôt | Four isolé, batterie de fours | Accès de travail |
| charcoal | Charbonnière | Bois, meule, dépôt | Clairière, batterie | Accès de transport |
| pyre | Bûcher | Aire, approche, assistance | Terrasse, abri | Parcours cérémoniel |
| quarry | Carrière | Front, extraction, sortie | Gradins, galerie | Accès de transport |
| salt | Salines et fosses | Bassins, desserte, stockage | Réseau de bassins, fosses | Enchaînement adapté au métier |
| landing | Débarcadère | Approche, quai, attente | Rampe, ponton, bac | Jonction terre-eau |
| shipyard | Chantier naval | Cale, atelier, stockage | Cales parallèles, bassin | Trajet libre vers l’eau |
| ropewalk | Corderie | Dévidage, fabrication, dépôt | Axe long, travées | Longueur libre |
| stack | Dépôt à ciel ouvert | Déchargement, tas, reprise | Rangs, amas | Accès latéral |
| hay | Meule de foin | Dépôt, accès | Meule, alignement | Accès depuis la ferme |
| rack | Séchoir et supports | Chargement, supports, passage | Rangs, bâti long | Accès sur les côtés |
| apiary | Rucher | Ruches, service | Rangs, lisière | Laisser une desserte |
| channel | Canal | Amont, dérivation, aval | Canal, barrage, pêcherie | Continuité de l’eau |
| crossing | Franchissement | Appuis, traversée, raccords | Pont, passerelle, digue | Relier les extrémités utiles |
| steps | Escalier extérieur | Départ, marches, arrivée | Rampe, lacets, volées | Suivre les altitudes |
| tunnel | Souterrain | Entrée, galerie, issue ou fond | Passage, mine | Raccord au terrain |
| cache | Cache | Accès, stockage | Fosse, petit dépôt | Adapter au contenu |
| trap | Piège | Zone, chemin de visite | Selon usage local | Éviter le passage public |

## Ordre de réalisation et critères de sortie

| Lot | À livrer | Test d’acceptation |
| --- | --- | --- |
| 1 · Conservation | Identités et liens persistants, proposition atomique, sauvegarde versionnée, restitution des diagnostics, verrouillage local | Ajouter dix pièces, annuler, refaire, relire. Aucune disparition visuelle pendant un calcul lent ou en échec. Aucun objet hors de la zone touchée ne change d’identité ni de position. |
| 2 · Volumes | Tracés indépendants, sélection en 2D et 3D, ajout local d’étages, repères d’altitude, jonctions, entrées et escaliers par corps | Monter une annexe à deux étages puis la tour à trois. La maison conserve ses niveaux et son toit. Aucune fenêtre dans un mur mitoyen, aucun étage flottant. |
| 3 · Matières | Portées et héritage, aperçu et fusion explicite | Donner du chaume à l’annexe et de l’ardoise au logis, appliquer la pierre à toutes les façades, annuler une fois, rouvrir et comparer. |
| 4 · Pièces | Fermeture automatique des boucles tracées, accès, fonction et nom distincts, équipement par pièce, déplacement, protections et tirages partiels | Couper la salle d’auberge, créer une chambre accessible à deux lits, déplacer un lit, en changer la disposition dix fois en gardant ce lit fixe. Aucun objet ne bouche la porte. |
| 5 · Génération | Programmes, variantes structurelles comparables, filtres culturels et tirages séparés | Pour les cinq références, comparer des séries à parcelle constante. Exiger plusieurs organisations valides quand le programme le permet. Montrer les motifs de simplification. Vérifier les accès, capacités, objets et supports. |
| 6 · Catalogue | Décliner les familles, distinguer formes propres, adaptations et sites ouverts, exposer les options pertinentes | Chaque fonction a un programme explicite ou une adaptation signalée. Une arène et un hippodrome gardent leur piste, leurs accès et leurs gradins. |
| 7 · Parcours complet | Multisélection, cotes saisissables, copie, rappel des outils, diagnostics cliquables, bibliothèque, import et export | Un utilisateur peut partir d’un bâtiment de carte, corriger une pièce et exporter une copie indépendante sans perdre les choix. Tester grand écran et écran étroit. |

### Détails transversaux

- **Lisibilité.** Le panneau doit nommer la cible et la portée. Masquer les commandes impossibles ou expliquer leur indisponibilité. Un clic sur un diagnostic doit cadrer et surligner le problème. Retirer les anciens messages au succès du geste. Distinguer visuellement nouveau contour, support, voisin au-dessus, accès manquant et modification proposée.
- **Édition.** Cotes numériques, alignement, aimants de bord et d’angle, déplacement par valeur, copier-coller entre niveaux et duplication d’une aile. Permettre l’édition des deux côtés d’un mur avec sa matière et son épaisseur. Synchroniser sélection et coupe dans les deux vues. Autoriser les vides sur plusieurs niveaux, sous-sols, raccords de toits et circulation verticale.
- **Compatibilité.** Garder lisibles les fichiers de l’atelier, les copies de plans et les projets MU. Établir un test aller-retour sur chaque format. Signaler les éléments convertis ou approximés avant d’ouvrir une copie. Conserver un historique de récupération après échec ou fermeture.
- **Bibliothèque.** Séparer modèle exact et recette générative. Le modèle garde le dessin. La recette précise contraintes, variantes, capacités, usages, cultures autorisées, fréquence et parcelle compatible. Les modèles personnels restent locaux aujourd’hui. La sélection automatique des recettes lors de la génération d’une ville relève du raccordement ultérieur à MU.
- **Qualité.** Ajouter aux tests de validité une comparaison de plans avant/après, des contrôles de connectivité et d’accessibilité des équipements, une mesure de diversité et une revue visuelle. Un fichier valide et une liste de pièces non vide ne garantissent pas qu’un bâtiment fonctionne.
