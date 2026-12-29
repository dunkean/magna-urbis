# Du volume au plan dans l’atelier Magna Urbis

État du générateur observé le 29 décembre 2026 sur la V2 locale, base 5509712f8. Les observations portent sur le parcours de l’atelier. La ville partage le moteur d’intérieurs Rust, mais ne passe pas nécessairement par les étapes supplémentaires de l’atelier.

## Une lecture en trois décisions

1. **Quelle place est disponible ?** Le dessin ou le générateur d’architecture donne des contours par étage. Cours, retraits et ailes déterminent la géométrie à aménager.
2. **Où passent les murs et les gens ?** Plusieurs algorithmes proposent des pièces déjà typées. Le choix dépend du rôle du bâtiment, de l’emprise et des étages. L’atelier raccorde ensuite les propositions entre elles.
3. **À quoi servent les pièces obtenues ?** Une passe globale compare l’offre de pièces au programme souhaité et peut réaffecter certaines pièces. À ce stade elle travaille à cloisons constantes.

Le moment où les murs deviennent fixes est décisif. Une recette locale peut prévoir une galerie ou une salle dès la découpe. Si elle ne le fait pas, la dernière passe sait choisir une pièce mieux située pour la cuisine. Elle ne sait ni dégager un passage en prenant un mètre sur les chambres, ni agrandir une écurie en fusionnant deux cellules.

## Les données et leur échelle

| Objet | Échelle et contenu | Conséquence |
| --- | --- | --- |
| `Design` | Rôle, culture, variante, mode réaliste ou fantasy, graine, parcelle, richesse, entrée, niveaux ordonnés de bas en haut. `basements` donne l’indice du RDC. | Le bâtiment est une pile de plans en mètres. |
| `Level`, `Part` | Hauteur et graine du niveau, blocs identifiés par contour et trous, toiture et parfois fonction structurelle (tour, porte, nef…). | Une aile dessinée, un corps transmis au moteur et une pièce sont trois objets distincts. |
| `Footprint`, `InteriorCard` | Sol effectif, corps polygonaux, hauteur et nombre d’étages de chaque corps, rôle et entrée. | Une cour évidée peut rester un vide géométrique. Elle ne donne aucun droit de passage à elle seule. |
| `InteriorPlan`, `PlanStorey` | Recette, étages, diagnostics et recours éventuel à une solution de repli. Chaque niveau contient pièces, portes, fenêtres, escaliers et mobilier. | La 3D est reconstruite à partir du projet et de ces plans. |
| `PlanRoom` | Contour, surface, corps, type MU (`kind`), spécialisation éventuelle (`purpose`) et parfois zone commune. | Une spécialisation peut modifier l’usage sans modifier le contour. |
| `PlanDoor`, volée, fenêtre | Une porte référence deux indices de pièces du niveau ou une pièce et l’extérieur. `front` désigne l’entrée principale. Une volée est appariée entre niveaux par son pied et sa tête. Une fenêtre est attachée à une pièce. | Se toucher sur le dessin ne suffit pas pour communiquer. |
| `AccessNode` | Une pièce à un niveau donné, voisins, escalier, accessibilité physique, profondeur et parent sur un chemin public. | Le graphe est calculé à partir du plan réalisé. Il peut être recalculé après édition. |

Sources principales dans [types.ts](../../web/src/v2/atelier/types.ts), [contract.ts](../../web/src/v2/interiors/contract.ts) et [accessGraph.ts](../../web/src/v2/atelier/accessGraph.ts).

## De la forme aux cloisons

**Préparation.** [massing.ts](../../web/src/v2/atelier/massing.ts) réutilise les volumes de la ville et des compositions spécifiques. [planFootprint.ts](../../web/src/v2/atelier/planFootprint.ts) calcule la surface bâtie et les polygones aménageables, y compris autour des vides. [propose.ts](../../web/src/v2/atelier/propose.ts) regroupe les étages successifs tant que les corps supérieurs reprennent des contours du dessous. Une aile peut s’arrêter. Un contour inédit peut ouvrir un nouveau groupe, avec un niveau inférieur artificiel pour demander un étage au moteur. L’atelier envoie une fiche par groupe au moteur via un worker. La culture agit entre autres sur les volumes et l’identité du tirage. La fiche Rust ne décrit pas de programme social propre à chaque culture.

**La recette spécialisée.** [solve.rs](../../rust/crates/interiors/src/solve.rs) essaie notamment [halls.rs](../../rust/crates/interiors/src/halls.rs) pour les familles reconnues. Ces recettes peuvent réserver des fonctions architecturales, découper des ailes et répéter des usages. Dans le caravansérail, une aile assez large et régulière peut recevoir une distribution avec escalier et couloir. Il faut loger à la fois la profondeur des pièces, la circulation et les parois. Si cette découpe échoue, l’aile peut finir en une cellule ou en tranches successives. La séquence du RDC comporte réserve, écurie, cuisine et deux chambres. Les étages privilégient les chambres. Dans la branche avec couloir, une aile de plus de quatre cellules de pièces peut fournir des latrines en utilisant la plus petite. Ce seuil est **local à l’aile**. Trente pièces dans le bâtiment ne suffisent donc pas à garantir des latrines.

**La recette par surfaces.** L’auberge ordinaire suit un autre parcours. [recipes.rs](../../rust/crates/interiors/src/recipes.rs) donne des obligations, des parts de surface et des préférences de position. Les latrines y sont explicitement demandées, avec une cible de 2 % et des bornes de 1,8 à 3,2 m². [programme.rs](../../rust/crates/interiors/src/programme.rs) prépare les besoins, [cut.rs](../../rust/crates/interiors/src/cut.rs) découpe, [doors.rs](../../rust/crates/interiors/src/doors.rs) traite les ouvertures et [check.rs](../../rust/crates/interiors/src/check.rs) relève des défauts. Le solveur compare plusieurs candidats, avec des essais qui peuvent assouplir les contraintes. Les solutions de repli et les contrôles généraux de validité ne garantissent pas toutes les obligations de la recette initiale.

**Les exceptions de l’atelier.** Pour les écoles éligibles, [academicLayout.ts](../../web/src/v2/atelier/academicLayout.ts) essaie de réserver les circulations puis de desservir les pièces avant d’accepter la disposition. Certaines autres institutions peuvent essayer cette voie après échec du moteur. Les caves ont une génération propre et sont exclues de la répartition des fonctions hors sol. Un étage conservé (`layout`), protégé (`fixed`) ou prolongé (`extend`) restreint ce qui peut être redessiné.

## Ce que le graphe sait vérifier

[planStairs.ts](../../web/src/v2/atelier/planStairs.ts) raccorde les étages. [planOpenings.ts](../../web/src/v2/atelier/planOpenings.ts) cherche des murs communs où ouvrir des portes, en privilégiant la circulation existante. Cela peut raccorder deux composantes sans créer un couloir. Le graphe relie les portes intérieures, les portions ouvertes d’une même zone et les volées appariées.

- **Accessibilité physique** (`reachable`). On part de toutes les portes extérieures du RDC. Toute pièce peut être traversée, chambre comprise.
- **Distribution publique** (`depth`). On part des entrées principales. Seuls passage, palier, galerie, porte cochère, porche et cour permettent de poursuivre le parcours. Une pièce ordinaire peut être atteinte comme destination. Même une salle commune n’est pas automatiquement un lieu de transit dans cette définition.
- **Diagnostic.** L’inspecteur rassemble les pièces inaccessibles, circulations isolées, destinations indirectes et escaliers en pièce privée. Dans `checkAccess`, l’avertissement de génération sur la distribution stricte est réservé à la recette scolaire. Le compteur peut donc signaler beaucoup de pièces alors que la proposition est acceptée sans avertissement. Il ne compte pas des fautes indépendantes.

[programmeEngine.ts](../../web/src/v2/atelier/programmeEngine.ts) exploite le graphe, la surface, l’étage, les voisins et les usages existants. Il attribue les priorités successivement par score, puis diversifie par tirages pondérés avec des plafonds et des préférences. Il respecte les pièces conservées et tient compte du mobilier existant. Le profil caravansérail donne priorité à la salle, l’écurie, la chambre, la réserve et la cuisine. Il ne réclame pas de latrines et n’impose aucune proportion entre la capacité de l’écurie ou de la salle et le nombre de clients. Le mobilier déjà produit par MU peut être conservé. [roomFurnish.ts](../../web/src/v2/atelier/roomFurnish.ts) réutilise le moteur de mobilier pour les pièces à regarnir.

## Vérification dans l’atelier

Deux séries de 30 générations avec le worker réel, graines 1 à 30, culture `european-organic`, variante automatique, richesse 55 %, dimensions recommandées respectivement 25 × 33 m et 26 × 30 m. Ces résultats caractérisent ces séries précises.

| Contrôle | Caravansérail | Auberge |
| --- | ---: | ---: |
| Impossible de rejoindre une cuisine depuis l’extérieur en évitant les chambres | 23/30 | 0/30 |
| Même problème depuis la salle commune du RDC | 24/30 | 0/30 |
| Plus grande écurie du RDC plus petite que la plus grande chambre du RDC | 29/30 | 0/30 |
| Plus grande salle commune du RDC plus petite que la plus grande chambre du RDC | 28/30 | 0/30 |
| Aucune latrine sur l’ensemble des niveaux | 30/30 | 0/30 |

Pour reproduire la mesure, créer chaque rôle à partir du même état initial, générer les graines successives, puis parcourir le graphe depuis **toutes** les entrées du RDC, escaliers compris. Vérifier d’abord qu’une cuisine est atteignable, puis recommencer après retrait de toutes les chambres (`kind === 'chamber'`). Tout autre transit est permis, même par une réserve. Ce test est donc plus permissif que le filtre public de l’éditeur. Pour les surfaces, comparer les maxima par type à étage égal quand les deux existent. Une pièce absente ne compte pas comme plus petite.

**Caravansérail n° 2.** Le plus court chemin depuis l’extérieur suit salle commune → réserve → chambre → chambre → cuisine. Les surfaces sont de 18,8 m² pour la salle, 24,1 m² pour l’écurie et 31,6 m² pour la plus grande chambre du RDC. L’inspecteur indique 29 accès à vérifier sur 30 pièces. La génération n’émet aucun avertissement. Un unique défaut près de l’entrée peut affecter le calcul de presque toutes les profondeurs.

## Décision de conception à discuter

Pour un même volume en U, la cour peut être un distributeur ouvert, une cour bordée d’une galerie ou un simple vide. Ce choix détermine quelles façades doivent recevoir des portes, où arrivent les escaliers et quelle surface reste aux pièces. Il faudrait l’exprimer avant le découpage.

La piste à discuter consiste à établir d’abord une capacité d’accueil et un budget de surface par fonction à l’échelle du bâtiment, puis les liaisons exigées, permises ou interdites pour les voyageurs, le personnel et les animaux. La géométrie proposerait une implantation, et le graphe actuel servirait à comparer le résultat aux parcours demandés. Si le volume est trop petit, on pourrait réduire la capacité ou proposer explicitement une annexe. Cette partie est une proposition de conception. Les mesures ci-dessus décrivent l’existant.
