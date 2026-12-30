# Refonte de la génération des bâtiments de Magna Urbis

**Conception du 29 décembre 2026 à partir de `cda957df3`.** Deux passes de Claude CLI avec `claude-opus-5-6` en effort élevé, rédaction indépendante depuis le code puis arbitrage sur les mesures corrigées. Codex a vérifié les références, ajouté les témoins et intégré les corrections. Le [rapport du pilote 15](AUDIT_BATIMENTS_PILOTE_15_FR.md) reste disponible pour les mesures historiques.

**Décision proposée.** Garder les logements adaptatifs dans le laboratoire. Geler les nouveaux générateurs exclusifs à l’atelier. Vérifier les accès, transmettre les données complètes à Rust et protéger les modifications manuelles avant d’exposer les nouveaux tirages. Commencer par une auberge qui fonctionne sur carte, sur parcelle libre et en site isolé, puis le caravansérail.

Les repères **[P]**, **[M]** et **[D]** distinguent respectivement le code observé, les mesures du pilote et les déductions. Les contrats, exemples et seuils décrivent une proposition. Les lots restent à implémenter.

## 1. Thèse

Le problème principal n'est pas le nombre de modèles. **Magna Urbis possède deux grammaires de formes, et les partis propres à l’atelier ne participent pas au tirage des villes.**

- La grammaire Rust sert les villes, la parcelle libre et les sites isolés. Elle sait poser des toits, des matériaux et des volumes culturels, mais certaines familles n'y ont qu'un ou deux partis.
- La grammaire TypeScript de l'atelier porte une grande part de la diversité récente. `townDesign` n'est appelée que par l'atelier.

Le parti architectural désigne ici l’organisation des corps, des espaces libres et des circulations. Il guide quatre décisions.

1. **Rust décide du parti, des volumes, des niveaux et des accès.** TypeScript affiche, édite et transmet des intentions.
2. **Un bâtiment devient un assemblage nommé.** Il contient ses corps, ses cours, ses annexes, ses caves et leurs liaisons. L'intérieur ne devine plus ce que l'extérieur savait déjà.
3. **La diversité vient d'abord du parti architectural**, ensuite des proportions, enfin de l'habillage.
4. **Le premier chantier est l'auberge et le caravansérail, sur toute la chaîne.** C'est là que se concentrent la répétition, les échecs d'accès et les annexes.

Je déconseille d'étendre encore les générateurs TypeScript du pilote. Chaque famille ajoutée là creuse l'écart avec le monde.

## 2. Où résident les divergences

### 2.1 Ce qui est déjà commun et doit rester

[P] `urban/forms/mod.rs` décrit une chaîne saine en trois couches. `plan` compose les masses, `roles` les élève et `roof` construit les toitures. La parcelle libre l'emprunte par `free_plot::building`, avec les mêmes monuments, la même occupation et le même `massing::massing` que la ville.

[P] Les sites isolés l'utilisent en partie. `activities::formed` remplace un bâtiment simple par la forme urbaine correspondante au moyen de `standalone::parts`.

Il ne faut donc réécrire ni les toits, ni les kits culturels, ni l'élévation. Il manque un étage au-dessus, qui choisit le parti et transmet son sens.

### 2.2 Les ruptures constatées

| Rupture | Preuve | Conséquence |
|---|---|---|
| Contexte reconstruit à la main | Dix constructions de `massing::Input` dans `activities.rs`, `free_plot.rs`, `building_sites/index.rs` et `shanty/buildings.rs` | Les hypothèses peuvent varier selon la provenance du rôle |
| Richesse fixée dans certains parcours isolés | `building_massing` fixe 0,4 et `formed` fixe 0,5 | Le niveau de richesse ne peut plus influer sur ces choix |
| Ensembles posés en croix | `settlements/activities.rs`, constante `SLOTS`, cinq positions et 5 m d'écart | Des activités très différentes partagent le même plan de cour |
| Cascade propre à l'atelier | `massing.ts`, `townDesign`, de `openEstate` à `siteFamily` | La diversité dépend du point d'entrée |
| Sens perdu à l'entrée du planificateur | `interiors/src/lib.rs`, `Card` et `Body` | Ni étiquette de corps, ni cour, ni cave, ni richesse, ni culture |
| Annexes tardives | `siteFamily.ts`, `yardServices` | La latrine est placée sur une grille, sans connaître les circulations |
| Extérieur natif fragile | `citySource.ts`, `shell` et `keptCity` | Modifier un seul toit ou une hauteur abandonne tout le volume natif conservé |
| Site isolé non éditable | `isolatedSites.ts`, `isolatedScene` rend `model` et `requests` | L'atelier montre une vignette, pas un document modifiable |

Trois points méritent un développement.

**La répétition des auberges a une cause précise.** [P] Dans `monuments/utility.rs`, `inn` ne tire qu'un booléen `left`. Sur un grand terrain, il place le portail à 30 % ou à 70 % de la façade. [P] Le catalogue `activities.json` indique 30 × 34 m pour la forme de `roadside_inn`. Cette activité est distincte de l’intention `isolated-inn` et du test en parcelle libre.

[D] Une auberge isolée qui passe par cette fonction n'a donc que deux plans, en miroir, pour une échelle donnée. Le caravansérail est encore plus figé, car `khan(x, persian)` ne reçoit aucun générateur aléatoire. Ajouter des graines ou des façades n'y changera rien.

**L'échec d'accès des auberges est probablement structurel.** [P] Le grand plan d'auberge comporte cinq corps, dont deux corps de façade séparés par un passage de 3,2 m. [P] La carte transmise au planificateur ne contient pas la cour qui les relie. [M] Dix des quatorze échecs observés viennent des auberges natives. [D] Le planificateur doit réunir des corps dont le lien principal lui est caché. Cette hypothèse reste à tester.

**La preuve en relief n'existe pas dans l'atelier.** [P] `isolatedScene` remplit toute la grille de hauteur avec la valeur 10. Les planches isolées ne prouvent donc ni les soubassements, ni les caves sur pente, ni les accès en terrasse.

### 2.3 Trois modes au lieu de deux

[P] L'opposition entre simple et complexe s'est déplacée. `townDesign` reçoit `catalogue` et `varyOpenSite`, `createGenerator` reçoit `pilot` et `unified`, et `VITE_ATELIER_PILOT` apparaît dans treize fichiers, dont deux de test. [P] `createDialog.ts` appelle encore `townDesign` sans `catalogue`, donc sans la plupart des formes récentes.

Il faut retirer ces modes après validation du chemin commun. Un seul chemin suffit, avec un niveau de détail demandé et un résultat explicite.

### Test de causalité sur les dix refus

**Témoins du pilote.** Les quinze tirages de l’auberge MU sur 26 × 30 m ont été relus dans `city-review.json`. Dans `web/src/v2/atelier/pilot.ts`, le premier contrôle rejette un nœud inatteignable. Le second contrôle teste la place disponible pour circuler avec les épaisseurs de parois. Les deux messages concernent le premier étage.

| Culture | Graines refusées par le graphe | Graines refusées par le contrôle physique | Témoins acceptés |
| --- | --- | --- | --- |
| Géants | 1763, 3251, 4789 | — | 631, 7919 |
| Myconides | — | 3251, 4789 | 631, 1763, 7919 |
| Elfes | — | 631, 1763, 3251, 4789, 7919 | — |

Ces messages localisent le contrôle en échec. La cause reste à établir. Pour le protocole suivant, conserver le tracé des murs, des seuils et du premier segment bloqué.

L'absence de cour dans `Card` ne prouve pas quel sous-système a refusé. Pour les 15 cas `commerce.inn` en parcelle libre, on enregistre d'abord le chemin de code emprunté, le premier contrôle en échec et le premier espace inaccessible. On rejoue ensuite chaque cas à volumes, programme et graines identiques, sans repli.

| Variante | Cour explicite | Escalier et palier dégagés |
|---|---|---|
| A | Non | Non |
| B | Oui | Non |
| C | Non | Oui |
| D | Oui | Oui |

B ajoute seulement le sol praticable et ses seuils, sans déplacer l'escalier. C libère seulement la trémie et les paliers, sans relier les corps.

- **B et D réussissent, C échoue** — la liaison par la cour manquait.
- **C et D réussissent, B échoue** — l'escalier ou le palier bloquait.
- **Seul D réussit** — les deux corrections sont conjointement nécessaires sur ce cas.
- **B, C et D réussissent** — chaque correction suffit, sans cause unique.
- **D échoue** — il faut chercher ailleurs, par exemple dans les dimensions, les portes ou le programme.

A doit reproduire les dix échecs, et les cinq succès servent de témoins. Le verdict se rend cas par cas.

## 3. Architecture cible

```text
Ville ───────────┐
Parcelle libre ──┤
Habitat dispersé ┼─> Demande ─> Parti ─> Assemblage ─> Volumes ─> Rendu par distance
Site d'activité ─┤                            │
Atelier ─────────┘                            └─> Plans ─> Contrôle des accès
Import ou carte ────> Assemblage verrouillé ──┘
                                    Éditions par portée appliquées à chaque étape
```

### 3.1 Responsabilités

| Composant | Décide | Ne décide pas |
|---|---|---|
| Urbanisme et campagne | Lieu, terrain, rôle, culture, richesse, voisinage | Forme interne du bâtiment |
| Compositeur Rust | Parti, corps, cours, annexes, niveaux, liaisons | Couleur des tuiles, triangles |
| `forms` et `massing` | Élévation, toits, matériaux, détails culturels | Programme fonctionnel |
| `interiors` | Pièces, portes, escaliers, fenêtres | Déplacement silencieux des volumes |
| Contrôleur Rust | Validité géométrique et parcours | Réparation cachée |
| Atelier TypeScript | Outils, verrous, affichage, historique | Second générateur |
| Rendu | Simplification selon la distance | Contenu du bâtiment |

Le compositeur peut vivre dans un module de `core`. Les types échangés doivent aller dans une petite crate sans dépendance, car `interiors` est aujourd'hui indépendant de `core` et compilé dans son propre WASM. Cette indépendance est utile et doit être conservée.

### 3.2 Contrats minimaux

```rust
struct BuildingBrief {
    id: StableId,
    role: RoleId,              // jamais remplacé par un synonyme
    activity: Option<ActivitySpec>, // template, archetypes, forms, identité des corps
    culture: CultureId,
    setting: Setting,          // réaliste ou fantasy
    wealth: f32,
    capacity: Capacity,        // personnes, animaux, stockage
    site: Site,                // contour, façades, voisins, eau, relief
    seeds: ScopeSeeds,
}

struct Assembly {
    parti: PartiId,
    bodies: Vec<BodySpec>,     // id stable, étiquette, contour, niveaux, usage
    grounds: Vec<GroundSpec>,  // cour, jardin, quai, passage
    links: Vec<Link>,          // porte, galerie, escalier, échelle, pont
    origin: Origin,            // généré, carte, importé, manuel
    locks: Vec<Lock>,
}

enum Outcome {
    Valid { assembly: Assembly, plans: Vec<Storey> },
    Reduced { assembly: Assembly, plans: Vec<Storey>, losses: Vec<Loss> },
    Refused { causes: Vec<Cause> },
}
```

Quatre règles donnent sa valeur à ce contrat.

- **Un identifiant décrit une place dans le parti.** `cour-arriere/latrines/0` reste stable quand une autre aile change. Un indice de tableau ne le garantit pas.
- **Une cour est un espace de circulation.** Elle a une surface, des seuils et parfois un usage réservé aux animaux.
- **Une cave déclare son accès et son emprise porteuse.** Un niveau négatif ajouté après coup ne suffit pas.
- **Une réduction est visible.** Aujourd'hui, `interiors::plan` revient toujours avec un plan, un degré de repli et une liste de défauts, tandis que `pilot::plan` peut refuser. L'appelant doit recevoir une seule sémantique.

### 3.3 Import, carte et manuel

Les trois origines rejoignent la chaîne au niveau de l'assemblage.

- **Bâtiment de carte.** Les volumes sont verrouillés, avec leurs étiquettes Rust d'origine. Le plan intérieur s'adapte.
- **Fichier importé.** Les contours sont nettoyés puis verrouillés. Les usages absents sont déduits et marqués comme tels.
- **Dessin manuel.** L'auteur possède les volumes. Le moteur signale un accès impossible, mais ne corrige rien sans accord.

Une sauvegarde reconnue s’ouvre sans régénération. Un fichier incompatible reste intact.

## 4. Des partis reconnaissables

Un parti est une organisation que l'on identifie en vue de dessus sans lire son nom. Un miroir, une autre couleur ou une proportion modifiée ne comptent pas.

| Famille | Partis à proposer | Règle distinctive |
|---|---|---|
| Auberge | Maison sur rue à cour latérale, deux ailes en L, cour cochère, halle avec étage de chambres, pavillons autour d'un jardin | Clients et chevaux ont des parcours distincts dès que la taille le permet |
| Caravansérail | Cour unique, cour et basse-cour arrière, double cour, halle compacte couverte | Porte contrôlée, eau, bêtes et stockage structurent le plan |
| Ferme | Maison-bloc, longère, cour ouverte, cour fermée, bâtiments dispersés | Le climat et l'élevage déterminent la proximité de l'étable |
| Marché | Halle à nefs, place bordée, rue couverte, îlots d'échoppes | Le flux traversant prime sur la façade |
| Port | Entrepôts en peigne, halle parallèle au quai, comptoir à cour, maisons sur pilotis | Une façade sert l'eau et une autre la terre |
| Culte | Nef, plan centré, salle hypostyle, axe de cours, sanctuaire à enceinte | La liturgie locale choisit le parti, pas un type occidental par défaut |
| Château | Donjon et basse-cour, enceinte à logis adossés, double enceinte, éperon | Le graphe défensif précède les logements |
| Palais | Axe d'apparat, cours successives, pavillons, noyau vertical | Le public, la cour et le service se croisent peu |
| Myconide | Pied unique, bouquet de pieds, anneau, grand chapeau commun | Les consoles portent des chapeaux ou des loges, et chaque charge rejoint un pied |
| Elfe | Tronc habité, couronne de plateformes, arbres reliés, racines creusées | L'arbre est la structure et l'escalier suit le tronc |
| Géant | Salle monumentale, foyer entouré de niches, grande maison à demi enterrée | Peu de pièces, avec portes, marches et mobilier à l'échelle |

Le myconide actuel à consoles doit servir de témoin de non-régression. [P] Le code précise déjà que le contour de la parcelle n'est pas celui de l'habitation pour les chapeaux et les arbres. L'assemblage doit donc distinguer **emprise au sol, emprise haute et pied porteur**. Réduire un champignon à un rectangle ferait perdre sa forme, puis fausserait son plan.

Le réaliste et le fantasy partagent le moteur. Le cadre filtre les partis et les matériaux admissibles. Un géant en cadre fantasy reste soumis à la portée des planchers et à la continuité des accès.

## 5. Algorithme grainé et borné

### 5.1 Étapes

1. **Normaliser la demande.** Calculer la surface utile, les façades, la pente, l'eau et la capacité requise.
2. **Filtrer les partis.** Écarter tout candidat qui échoue à une contrainte obligatoire de dimensions, de culture ou de fonction.
3. **Classer sans hasard.** Noter l'adéquation à la culture, au rôle, à la richesse et au terrain.
4. **Tirer au plus trois partis** sans remise parmi les candidats proches du meilleur score.
5. **Dimensionner au plus deux fois chacun.** Réserver d'abord les cours, passages, escaliers et annexes, puis les pièces.
6. **Contrôler le graphe grossier.** Un parti sans parcours possible est rejeté avant toute découpe.
7. **Découper les plans au plus deux fois** pour chaque dimensionnement retenu.
8. **Valider la géométrie réalisée.** Prendre le premier résultat valide, ou le moins réduit, sinon refuser avec les causes.

Le pire cas compte six assemblages et douze découpes. Aucun algorithme ne tourne jusqu'à réussir.

### 5.2 Graines par portée

```text
graine = hash(version, bâtiment, portée, identifiant de place, tirage)
```

Les portées sont `parti`, `volumes`, `niveau/<id>`, `ouvertures`, `habillage` et `mobilier`. Ajouter une fenêtre ne doit pas changer l'escalier. L’assemblage validé et sa version sont enregistrés pour qu’une amélioration du moteur ne modifie pas une ville sauvegardée.

### 5.3 Exemple d'un caravansérail avec latrines et cave

Exemple de dimensionnement à éprouver, sans validation géométrique ou historique.

**Demande.** Terrain plat de 44 × 52 m, culture persane, richesse 0,6, quarante voyageurs et vingt-quatre animaux. Un accès sur rue, une latrine et une cave sont exigés.

**Choix du parti.**

| Parti | Résultat |
|---|---|
| Double cour | Écarté, profondeur minimale fixée à 60 m |
| Halle compacte | Admissible, mais faible adéquation culturelle |
| Cour unique | Admissible, mais bêtes et voyageurs se croisent |
| Cour et basse-cour arrière | Premier score et parti tiré |

**Réservations.** Une marge de 1 m laisse 42 × 50 m. Le corps principal prend 42 × 37 m et la basse-cour 42 × 13 m. Quatre ailes de 6 m entourent une cour de 30 × 25 m, bordée par une galerie de 2,4 m sur deux niveaux.

| Zone | Composition | Contrôle |
|---|---|---|
| Aile avant, 42 m | 19 m de garde, bureau et boutiques, porche de 4 m, 19 m de boutiques et dépôts | Porche ouvert sur la cour |
| Aile ouest, 25 m | Escalier 3,1 m, salle commune 7,3 m, travée de service 2,6 m, cuisine 7 m, réserve 5 m | La réserve est un terminal de la cuisine |
| Aile est, 25 m | Escalier 3,1 m, puis stockage loué | Chaque dépôt ouvre sur la galerie |
| Aile arrière, 42 m | Fourrage 6 m, étable 13,4 m, passage animal 3,2 m, étable 11,4 m, passage piéton 1,6 m, sellerie 6,4 m | 148,8 m² bruts pour les bêtes, soit 6,2 m² chacune |
| Étage est et ouest | Sept cellules par aile, trois places chacune | 42 places pour 40 voyageurs |

**Latrines.** Le bloc de 6 × 3 m occupe l'angle est de la basse-cour. Il s'atteint par la galerie, le passage piéton et un cheminement séparé des bêtes. Vérifier séparément la position du puits. Personne ne traverse une chambre ni une réserve pour s'y rendre.

**Cave.** Elle occupe 6 × 9,6 m sous la travée de service et la cuisine. Son escalier de quatorze marches descend dans la travée de service, avec 2,6 m de hauteur à franchir et environ 3,1 m de course. La travée garde 1,4 m de passage à côté de l'escalier.

**Parcours à vérifier**

- Rue, porche, cour, galerie, salle commune.
- Cellule, galerie haute, escalier, galerie, passage piéton, latrines.
- Porche, cour, passage animal, basse-cour, étable.
- Galerie, travée de service, escalier, cave.

**Variantes de terrain.** Dans une variante où la cave est facultative, si la nappe l’interdit, le moteur propose une réserve au rez-de-chaussée et rend `Reduced`. Si l'auteur a rendu la cave obligatoire, il rend `Refused`. Il ne supprime jamais une demande en silence.

**Nouveau tirage local.** L'auteur verrouille les volumes et relance le tirage des chambres de l’étage de l’aile est. Seules les cellules de cette aile changent. L'escalier et la galerie restent fixes, car ils appartiennent aux liaisons du bâtiment.

## 6. Accès, niveaux et annexes

Les liaisons se construisent avant les pièces. L'ordre est important, car une circulation ajoutée à la fin prend souvent la place d'une chambre.

1. L'entrée publique mène à un espace partagé.
2. Chaque chambre atteint un espace partagé sans traverser une autre pièce privée.
3. Une réserve peut dépendre de la cuisine, mais ne dessert rien.
4. Chaque escalier relie deux espaces de circulation superposés.
5. Une annexe habitée ou utile possède un seuil extérieur et un chemin praticable.
6. Une cave reste sous un corps porteur, sauf parti explicitement creusé.

[P] `accessGraph.ts` contient déjà une bonne partie de cette doctrine, notamment dans `servicePair` et `accessIssues`. [P] `interiors/check.rs` et `pilot/walk.rs` contrôlent aussi les parcours. Je recommande de porter la règle complète en Rust et de garder TypeScript pour afficher les chemins. Deux arbitres finiront par donner deux verdicts.

Le module Rust `pilot` est une bonne base de contrôle strict, mais pas encore un planificateur général. [P] Il accepte au plus cinq corps quadrangulaires, un à trois étages et quelques rôles. L'auberge n'en fait pas partie.

## 7. Éditions et tirages par portée

[P] `Design` sépare déjà plusieurs graines et un niveau peut porter un plan `fixed`. [P] Pourtant, `prepareLayouts` efface les plans non verrouillés quand la graine ou le rôle du document change. Les verrous protègent donc un étage, pas une aile, une porte ou une annexe.

Je propose une couche d'éditions séparée du résultat généré.

```ts
type Edit = {
  target: StableId
  scope: 'volume' | 'level' | 'room' | 'opening' | 'roof' | 'dressing'
  operation: EditOperation
  lock: boolean
}
```

| Tirage demandé | Peut changer | Reste fixe |
|---|---|---|
| Tout le bâtiment | Parti et tout ce qui n'est pas verrouillé | Éditions manuelles et verrous |
| Volumes | Dimensions, ailes et toits | Parti, rôle et corps verrouillés |
| Un niveau | Pièces et portes du niveau | Escaliers, murs porteurs, autres niveaux |
| Une pièce | Cloisons locales et mobilier | Contour, accès et voisines |
| Habillage | Matériaux et petits détails | Géométrie habitable |

Si une édition perd sa cible, l'atelier montre un conflit avec trois actions possibles, à savoir conserver l'ancien corps, transférer l'édition ou l'abandonner. Le résultat précédent reste affiché jusqu'au choix.

Cette couche remplace aussi la comparaison globale de `citySource.ts`. Modifier une fenêtre conserve l'arbre, le chapeau ou le toit natif des autres corps.

### Carte, édition et tirage

La carte enregistre l'identifiant stable, la version du moteur, la demande complète, les graines par portée, **l'assemblage résolu** et les éditions manuelles.

1. **Ouvrir** lit cet assemblage sans le régénérer.
2. **Tirer** crée un candidat pour la portée choisie, puis réapplique les éditions par identifiant.
3. **Signaler un conflit** conserve l'état précédent jusqu'au choix de l'auteur.
4. **Valider** écrit ensemble l'assemblage, les graines et les éditions. Annuler n'écrit rien.

Toute donnée manuelle est protégée par défaut, même sans verrou. Son abandon exige un geste explicite. L'alpha autorise à refuser un ancien format avec un message clair, jamais à écraser son fichier en silence.

Le test d'acceptation couvre l'aller-retour carte, édition, carte, puis des tirages successifs. Les données manuelles doivent rester identiques.

## 8. Sites isolés et ensembles

Un site isolé n'est pas une grande parcelle urbaine. Il ajoute un **parti de site** au-dessus des bâtiments.

- **Alignement sur route** pour un relais ou un péage.
- **Cour de travail** pour une ferme, une forge ou une exploitation.
- **Ligne de processus** pour une scierie, une tannerie ou une saline.
- **Front d'eau** pour une pêcherie, un moulin ou un chantier naval.
- **Noyau et satellites** pour un ermitage ou une mine.
- **Enceinte** pour un monastère, un fort ou un caravansérail.
- **Terrasses** pour un site de pente.

Ces partis remplacent progressivement la croix de `SLOTS`. Ils reçoivent la richesse, les accès, l'eau et le relief. Les objets non bâtis, comme les meules ou les séchoirs, restent des installations. Ils ne doivent pas devenir de faux bâtiments pour profiter du générateur.

### Rôles et sites isolés

Que 85 modèles d'activité sur 87 portent `craft.activity` ne prouve pas une perte de sens. Les champs `programme.activity.template`, `archetypes` et `forms` les distinguent déjà. Il ne faut donc pas créer 85 rôles. `BuildingBrief` doit transmettre ces champs avec le rôle, et le choix du parti doit les lire.

Pour dix sites, le terrain témoin TypeScript omet la rive que Rust recherche par `site_wants_water`. Le moulin à marée présente l'écart inverse. Le besoin d'eau doit devenir une donnée unique, lue par les deux côtés, et le moulin sera tranché selon sa fonction. D'ici là, ces onze lignes ne valident pas l'implantation.

L'atelier doit proposer trois échelles explicites, soit bâtiment, bâtiment sur parcelle et ensemble. Ouvrir une ferme isolée donne alors un ensemble modifiable, dont chaque corps peut s'ouvrir séparément.

## 9. Nettoyer sans appauvrir

### 9.1 Quatre relations à ne plus confondre

| Relation | Exemple | Traitement |
|---|---|---|
| Alias strict | `cart-shed` et `cart_shed` | Un identifiant canonique et une table de lecture des anciennes sauvegardes |
| Nom culturel | Caravansérail, funduq, dharamshala | Noms conservés, avec capacités et partis propres |
| Spécialisation | Forge urbaine et forge de mine | Parent commun, contraintes différentes |
| Géométrie partagée | Entrepôt et atelier dans une même halle | Même parti possible, rôles distincts |

[M] Parmi les 84 rôles réunis en 16 groupes de volumes, aucune paire n’a cumulé des volumes identiques sur les neuf essais et une règle urbaine complète identique dans l’échantillon. **Ce résultat plaide contre une fusion des rôles.** Il indique où ajouter des partis. L'échantillon de neuf conditions reste trop petit pour prouver une identité générale.

Les 74 groupes du pilote sont utiles pour alléger un menu. Ils ne sont pas tous des équivalences démontrées. [P] `roleGroups.ts` se déclare réservé à la présentation, alors que `cityRole` s'en sert pour choisir un modèle de ville. Cette contradiction est à corriger tôt. Marché ouvert et bâtiment de marché, ou coffre et caveau, demandent notamment une vérification de fonction.

Le registre canonique doit vivre dans les données Rust. TypeScript reçoit les noms, les relations et les capacités.

### 9.2 Conditions pour supprimer un modèle

Un modèle disparaît seulement si les cinq conditions sont réunies.

1. Aucun appel depuis la ville, la campagne, l'atelier, les imports et les tests utiles.
2. Aucune donnée manuelle détruite. Signaler les formats non reconnus.
3. Aucun usage à une autre distance ou dans une qualité d'affichage réduite.
4. Un remplaçant pour chaque capacité, y compris l'absence de WASM si elle reste prise en charge.
5. Une comparaison visuelle acceptée sur les cultures concernées.

Les seuils de `render/city/levels.ts`, `urbanBuildingFeatureLod.ts` et `yardLod` sont des simplifications de rendu. **Ils ne font pas partie des anciens modèles à effacer.** Un volume simple vu de loin peut être la bonne représentation d'un bâtiment riche.

Les premiers candidats au retrait sont `simpleBuilding`, les options `pilot`, `unified` et `catalogue`, puis chaque générateur TypeScript dont la famille a été portée. `simpleBuilding` attend une décision sur le fonctionnement sans WASM. Je choisirais un message clair et un document toujours modifiable, sans génération de remplacement.

## 10. Rust, WASM et éditeur

**Rust doit être la seule source de génération.** Le monde s'y construit déjà, et les plans aussi. TypeScript garde les gestes, l'historique, la sélection et le rendu. Les opérations géométriques immédiates de l'éditeur peuvent rester en TypeScript, avec validation Rust à la fin du geste.

Trois appels WASM suffisent.

- `compose(brief, edits)` rend un assemblage et ses volumes.
- `plan(assembly, scopes, edits)` rend les niveaux et les défauts.
- `check(assembly, plans)` contrôle un travail manuel.

La génération du monde ne calcule pas tous les intérieurs. Elle conserve la demande, le parti, les volumes et les graines. L'intérieur se calcule à l'ouverture ou lors d'un traitement par lot.

Les générateurs TypeScript du pilote deviennent une banque de partis. Chaque idée retenue est portée en Rust, comparée, puis son ancien code est supprimé dans le même lot. Une longue coexistence recréerait les deux modes d'origine.

## 11. Le pilote, décision par décision

| Décision | Avis | Raison |
|---|---|---|
| Aperçu avec la géométrie proche de la ville | Conserver | [M] 1 912 cas de parité donnent un bon filet |
| Conservation du volume natif | Remplacer à terme | Bonne intention, granularité trop large |
| Regroupement de noms | Limiter au menu | Une présentation ne doit pas choisir une géométrie |
| Cascade de générateurs TypeScript | Geler puis porter | Le monde n'en bénéficie pas |
| Grande salle des géants modifiée dans `townDesign` | Annuler sous cette forme | [P] Le document modifié perd sa source urbaine, donc le choix doit passer en Rust |
| Annexes placées après les volumes | Remplacer | Elles doivent réserver leur place et leur chemin |
| Nouvelle composition des logements | Garder dans le pilote avec retour arrière | [M] 2 282 ménages et 19 % de corps en plus. Effectifs de parcelles et de sites inconnus |
| 93 lignes à géométrie finie | Conserver comme test minimal | Une géométrie finie ne prouve ni variété, ni accès, ni qualité |
| Planches isolées sur sol plat | Compléter | Elles ne valident pas le monde réel |

La hausse de 19 % des corps à ménages constants demeure. Elle peut traduire une meilleure décomposition ou un morcellement excessif. La revue comparera, sur les mêmes cartes et graines, les effectifs réels de parcelles, ménages et corps, la surface bâtie, les accès et la taille en octets UTF-8. Une perte de ménages, un accès rompu ou un morcellement jugé mauvais sur carte justifierait le retour arrière. Un écart de temps isolé ne suffirait pas.

Le nouveau débord de porche de 3,88 cm² est visuellement négligeable. Il révèle toutefois un ordre de contrôle à vérifier. Je n'ajouterais pas une exception locale. Tout élément au sol doit être présent lors du contrôle d'emprise, avec une tolérance commune et documentée.

## 12. Mesures et garde-fous

### 12.1 La cible de 500 plans par seconde

La mesure porte sur des **plans intérieurs nus et valides**, sans mobilier, toit ni rendu. Elle doit préciser la machine, le nombre de fils, la version WASM et la distribution des surfaces. Je fixe la référence à un seul fil.

À 500 plans par seconde, chaque plan valide dispose de 2 ms en moyenne, échecs compris. Si une tentative réussit une fois sur deux, elle ne peut donc coûter que 1 ms. Le rejet précoce des partis compte autant que la vitesse de découpe.

Le lot de mesure doit mélanger petites maisons, commerces, fermes, auberges et grands ensembles. Je demande aussi un résultat par famille, car mille maisons faciles masqueraient un caravansérail lent.

### Trois mesures séparées

1. **Admissibilité** — terrain, accès et programme sont jugés avant la découpe, selon des règles déclarées. Un refus motivé n'est pas un échec.
2. **Échec** — une demande admissible n'obtient aucun plan valide. `Reduced` est compté à part. L'admissibilité des dix cas reste à établir.
3. **Vitesse** — le temps est mesuré par famille et par issue, tentatives ratées comprises, avec des passes répétées et alternées.

Les 500 plans/s restent un objectif à mesurer. Un débit élevé ne compense jamais un échec.

### 12.2 Seuils proposés

| Mesure | Seuil |
|---|---|
| Débit global sur le lot réaliste | Au moins 500 plans valides/s sur un fil |
| Temps au 95e centile | Au plus 5 ms, grands ensembles rapportés à part |
| Accès invalide accepté | Zéro |
| Échec sur un terrain déclaré admissible | Zéro sur 300 essais par famille |
| Répétabilité native et WASM | Même parti, mêmes identifiants, coordonnées à 1 mm |
| Variété d'une auberge isolée | Au moins quatre partis sur 100 graines, aucun au-delà de 45 % |
| Croissance des données de ville | Au plus 5 % par lot, sauf gain accepté |
| Édition verrouillée modifiée | Zéro |

Sous hypothèse d’essais indépendants et représentatifs, zéro échec sur 300 essais permet de situer le taux réel sous environ 1 %, avec 95 % de confiance. C'est plus parlant que les 120 essais actuels, dont 14 échouent.

La variété se mesure par une **signature de parti**. Elle encode le nombre de cours, l'adjacence des corps, la place de l'entrée et les axes verticaux. Elle ignore le miroir, la couleur et les petites variations de taille.

### 12.3 Garde-fous géométriques

- Contours simples, surfaces positives et orientation constante.
- Aucun recouvrement non déclaré entre corps.
- Emprise au sol incluse dans le terrain et surplombs contrôlés à part.
- Escaliers alignés entre niveaux.
- Portes sur un mur réellement commun ou sur un sol accessible.
- Reliefs plats, à 8 %, à 20 % et en terrasse.
- Limite explicite de corps, de niveaux et de tentatives.

## 13. Ordre des lots après arbitrage

Chaque lot possède ses tests et un commit réversible. Le choix temporaire de moteur reste interne pendant les comparaisons. Il disparaît à la fin de la migration.

| Lot | Contenu | Pour accepter le lot | Motif de retour arrière |
| --- | --- | --- | --- |
| 0. Témoins | Tests A à D sur les quinze auberges, rives, relief, admissibilité, débit, effectifs réels, taille UTF-8 | Reproduire les dix refus et les cinq succès, conserver les 1 912 cas de parité et les six villes | Résultat impossible à rejouer ou mesure ambiguë |
| 1. Entrée commune | Transmettre les activités complètes et centraliser les constructions de `massing::Input`. Séparer les noms de menu des correspondances de forme | À entrée identique, conserver la sortie de référence et documenter séparément les mauvaises substitutions | Changement involontaire de géométrie ou d’usage |
| 2. Sauvegarde minimale | Identité stable des corps et liaisons, candidat de tirage distinct du document, réapplication des éditions | Aller-retour carte, édition, carte et annulation sans perte | Modification manuelle perdue ou déplacement silencieux |
| 3. Auberge puis caravansérail | Appliquer les corrections établies au lot 0, intégrer les cours, escaliers, caves et annexes à la validation, puis proposer plusieurs organisations en Rust | Résoudre les cas admissibles, conserver les cinq témoins, vérifier ville, parcelle libre et isolé. Mesurer le débit et la diversité | Passage par chambre, perte de latrines exigées, échec masqué ou solution spécifique à un seul point d’entrée |
| 4. Ensembles isolés | Organisation des activités, habitat dispersé, richesse, pentes, rives et édition de chaque corps | Comparer les sites réellement tirés dans le monde et leur réouverture dans l’atelier | Accès rompu, activité sans installation requise ou perte de l’identité d’un corps |
| 5. Autres familles | Fermes, marchés, ports, culte, châteaux, palais et architectures fantastiques. Étendre les verrous à toutes les portées | Portage et retrait par famille, contrôles visuels à plusieurs distances, aucune édition perdue sur 1 000 séquences | Suppression d’une organisation existante ou duplication permanente du générateur |
| 6. Nettoyage final | Retirer options, chemins morts et alias prouvés selon le §9 | Un chemin de génération par usage, carte et atelier cohérents | Un détail de carte, un usage local ou une édition reste dépendant du chemin retiré |

La revue des logements avance parallèlement dès que les effectifs réels et les cartes sont disponibles. La garder dans le laboratoire ne vaut pas autorisation de déploiement. La priorité est de prouver que le même établissement garde son sens entre la carte, le plan et l’édition.

Le mobilier fin, les décors rares et le calcul des plans de toute une ville restent différés. Les résultats disponibles ne prouvent ni le débit, ni la cause complète des refus, ni la qualité visuelle de toutes les cultures. Les seuils de diversité ne s’appliquent qu’aux sites où plusieurs organisations tiennent réellement.

## Vérifications complémentaires sur le pilote

Ces constats viennent des sources et rapports du laboratoire au commit `cda957df3`. Ils complètent la conception et précisent les limites des chiffres de départ.

### Modèles de sites et noms d’activité

Sur les 87 modèles d'activité imposés dans le test `--isolated`, 85 renvoient le rôle général `craft.activity` dans les 20 essais par modèle. Les deux autres correspondent à la garnison et au caravansérail. Cela ne veut pas dire que 85 activités sont identiques. Dans `urban/building_sites/index.rs`, `programme.activity` contient déjà le modèle et deux tableaux parallèles, `archetypes` et `forms`. Le rendu `web/src/render/ruralSiteDetail.ts` les relie aux volumes par `ruralPiece`. Le test doit contrôler le modèle, les métiers, les formes et leur appariement après export, édition et rechargement. Comparer les rôles seuls effacerait presque toutes les différences.

Sur 372 couples site et culture, 246 conservent le même nombre de corps et la même liste de rôles sur les cinq graines. L'auberge isolée donne cinq corps dans chacun des 20 tirages. Ces nombres servent à sélectionner des cas à examiner. Pour juger la diversité il faut encore comparer cour, passages, implantation et hauteurs relatives. Les faces d'un maillage peuvent varier uniquement à cause du détail de façade.

### Rives et terrain

`urban/activities.rs::site_wants_water` tient compte des installations. `urban/kinds/isolated_sites.rs::activity_try` cherche alors une rive et, si elle existe, décale la cour vers la terre. `web/src/v2/atelier/isolatedSites.ts::hasBank` se fie au nom. Sur les 87 modèles, le moteur recherche la rive pour quinze d'entre eux. Le terrain témoin en omet dix.

| Activité concernée | Identifiants omis par le terrain témoin |
| --- | --- |
| Scierie, forges et foulons | `forest_sawmill`, `hammer_forge`, `riverside_fulling`, `upland_fulling` |
| Navigation | `shipyard`, `ferry_crossing`, `urban_harbour_quarter` |
| Alimentaire | `saltworks`, `maori_food_store`, `budj_bim_eel_complex` |

Le cas inverse est le moulin à marée `tide_mill_site`. L'atelier lui fournit de l'eau et le prédicat Rust ne la recherche pas. Vérifier la règle du modèle avant de choisir la source commune. Décrire le besoin en eau par une donnée partagée et distinguer l'absence de préférence, la préférence et l'obligation. Tester chaque modèle avec et sans rive, vérifier l'installation obtenue et son chemin au lieu de s'arrêter aux triangles finis.

### Lecture des mesures

Dans `web/scripts/atelier_town_check.mjs`, les champs `parcels` et `sites` sont des **durées en millisecondes**. Sur la dernière passe, 2 472 et 2 368 ms pour le témoin, 2 102 et 2 341 ms pour le pilote. Ils ne mesurent aucun changement du nombre de parcelles ou de sites. Le champ `bytes` contient la longueur de la chaîne JSON en unités UTF-16 JavaScript. Pour mesurer des octets, employer `Buffer.byteLength(buildings, 'utf8')`. Compter séparément parcelles, sites, logements et ménages puis comparer les identifiants de chaque ensemble.

Cette passe est insuffisante pour conclure sur les performances. Les six villes utilisent la même disposition de quartiers pour isoler le coût des étapes suivantes. Il faut aussi répéter le trajet complet de la carte. Le seuil des 500 plans nus par seconde se mesure séparément sur les plans acceptés, tentatives ratées incluses dans le temps total.
