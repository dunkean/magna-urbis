# Faire grandir une ville à partir de son plan existant

Plan d’implémentation V2 · [Édition, E35](BACKLOG_EDITION_CARTE_V2_FR.md) · 16 décembre 2026

Base de lecture `6f64d34d2` · Proposition après revue de Fable (`claude-fable-5-2`, Claude Code CLI, lecture seule). Les choix du premier prototype sont précisés ci-dessous. Les sections 3 à 8 décrivent la cible et les essais à mener.

**Décision proposée.** À chaque changement de population, reprendre le dernier état construit. Garder des quartiers entiers, des îlots et les rues qui les desservent. Densifier certaines parcelles à l’intérieur de ces îlots. Faire partir les extensions des sorties de rues, puis des portes lorsque la ville s’entoure d’un mur. Une action demande une seule génération de la ville cible et ne rejoue aucune époque antérieure.

Le critère visuel est simple. En alternant deux plans au même cadrage, on doit pouvoir suivre la même rue depuis le pont jusqu’à la place, reconnaître les îlots qui la bordent et voir où de nouvelles maisons se sont installées. À l’étape suivante, cette rue peut mener à une porte, puis à un faubourg.

Voir aussi [l’ouverture d’une ou plusieurs villes depuis FMG, les sauvegardes et la proposition pour dater une édition](HISTORIQUE_FMG_ET_EDITIONS_FR.md).

## 1. Ce que fait l’utilisateur

La taille désigne la **population en habitants**. Le rayon et la surface restent des conséquences du site, de la culture, de la capacité du tissu et des réglages.

| Action | Résultat attendu |
| --- | --- |
| Créer un lieu | Avec l’historique désactivé, saisir une seule population comme d’habitude. |
| Donner un historique au lieu | Cocher « Historique du lieu » puis saisir « Population d’origine » et « Population d’arrivée ». Les deux valeurs sont éditables. Dans l’inspecteur, cliquer sur « Générer avec cet historique ». |
| Passer directement de 500 à 6 400 | Produire une transition depuis le village disponible. Aucune ville intermédiaire cachée. |
| Passer de 500 à 1 500, puis 3 200 et 6 400 | Chaque étape hérite des décisions précédentes, y compris les murs. Ce chemin peut donner un autre plan à 6 400. |
| Poursuivre la croissance | Pour partir de la ville à 1 500, saisir 1 500 comme origine et 3 200 comme arrivée. Garder 500 comme origine pour essayer une autre évolution du même village. |
| Parcourir la croissance | Dans la liste des villes ou dans la fiche du lieu, ouvrir « Parcourir la croissance ». Déplacer le curseur, saisir une population précise ou choisir un palier. « Appliquer à la ville » met à jour la carte et le projet. Fermer le panneau conserve cette étape. |

La simulation de croissance accepte une augmentation de population jusqu’à 5 000 000. Revenir à un palier de l’historique reconstitue un état antérieur. L’abandon et les ruines viendront plus tard (§ 7).

### Lecture de l’historique

Le [curseur](../web/src/v2/page/townTimeline.ts) indique séparément la population de la ville active et celle en préparation. Le déplacer redessine un aperçu local sans appel au moteur. On peut zoomer et déplacer le plan, choisir un palier ou saisir une valeur. Le volet se replie après application et se rouvre par « Aperçu ».

Les plans disponibles montrent les îlots, les voies et les enceintes, ainsi que les toits lorsqu’ils sont disponibles. Entre deux plans, l’aperçu ordonne le dessin selon un temps de trajet approximatif sur les rues, avec une progression plus rapide sur les axes principaux. Ce choix visuel ne modifie pas la génération. Une mention distingue l’estimation du plan enregistré. En quittant la population finale, le projet conserve un dessin allégé de cette destination (4 Mio maximum). Si un ancien fichier ne contient pas cette destination ou si le dessin dépasse le budget, l’aperçu indique le plan le plus proche et sa population réelle. Le bouton applique le palier à la carte normale avec ses rues, ses maisons et ses enceintes. La caméra, la vue 3D, les outils de mesure et les inspecteurs restent disponibles. La ville affichée peut être enregistrée, fermée et rouverte. Le projet conserve les deux bornes et la population active.

Le [projet](../web/src/v2/townTimeline.ts) conserve le dernier plan source, puis les plans de quartiers des origines précédentes dans une enveloppe supplémentaire de 8 Mio par ville. Les étapes récentes ont priorité. Entre deux paliers, le moteur repart du dernier plan disponible en amont et produit le cadastre et les bâtiments pour la population choisie. Si un plan ancien manque, le moteur peut le reconstituer à partir de la graine et des réglages actuels. Un tel palier peut différer d’un ancien dessin. Les anciens projets ne contiennent parfois que les populations et les contours des toits.

### Croissance le long des axes à développer

L’ancien aperçu triait les îlots par distance au centre et dévoilait les voies selon leur rang dans le tableau. La carte utilise maintenant exclusivement la géométrie calculée. Un second biais demeure dans le moteur. Dans [les petites extensions](../rust/crates/core/src/urban/transition/streets.rs), les départs et les nouvelles branches sont tous deux classés par distance au centre. Les grandes extensions utilisent [la composition culturelle](../rust/crates/core/src/urban/footprint/growth.rs) qui tient déjà compte des routes et du relief, mais ne reçoit pas les axes hérités du village comme lignes de croissance.

**Prochaine étape proposée** — mesurer l’épaisseur depuis le réseau structurant plutôt que le rayon depuis le centre.

1. Extraire les rues traversantes, routes d’accès, ponts et portes réellement connectés. Distinguer les axes qui desservent les quartiers de simples segments régionaux lointains. Conserver les branches d’un village en Y, d’une ville-rue et d’un tissu à plusieurs noyaux.
2. Sur les petites extensions, ordonner les fronts par le coût du trajet depuis ces axes. Favoriser le prolongement de chaque branche puis les rues latérales et le remplissage des vides. Borner la longueur de prolongement par l’échelle de l’habitat pour éviter une bande continue jusqu’au bord de la carte. Aux enceintes, les départs extérieurs restent liés aux portes.
3. Pour les grandes extensions, intégrer ce même réseau au champ de coût déjà calculé pour la composition, avec la pondération de la culture, les pentes, l’eau et les limites des voisins. Ne pas relancer une ville complète supplémentaire. Conserver une préférence compacte pour les cultures et sites qui le demandent.
4. Comparer aux mêmes populations un village-rue, une bifurcation, une rive et un noyau compact. Mesurer l’extension longitudinale et transversale, l’occupation de chaque branche, la continuité des accès et les franchissements. Contrôler aussi les deux côtés du seuil de 4 000 habitants supplémentaires et la ressemblance avec la cible directe.

### Périmètre du premier prototype

Le [formulaire](../web/src/v2/page/townGrowthPanel.ts) enregistre [deux populations](../web/src/v2/townGrowth.ts) dans les réglages du lieu. [L’orchestration V2](../web/src/v2/rustUrban.ts) reprend le plan courant s’il correspond à l’origine ou retrouve l’origine enregistrée dans le projet. Si aucun de ces plans ne convient, le moteur calcule les quartiers d’origine au même emplacement. Seule l’arrivée reçoit la chaîne complète de génération des bâtiments. Mesurer séparément les deux cas.

Le [moteur de croissance](../rust/crates/core/src/urban/transition.rs) garde les quartiers et îlots de départ en tête du plan. Il prolonge les [rues accessibles](../rust/crates/core/src/urban/transition/streets.rs), découpe le terrain neuf et peut poser une [première enceinte](../rust/crates/core/src/urban/transition/walls.rs). La découpe cadastrale est recalculée sur le plan assemblé, avec densification sélective. La conservation exacte des lots, la filiation complète des objets et la réoccupation restent des objectifs ultérieurs. Les retouches qui ne peuvent pas être rattachées avec certitude doivent bloquer la transition.

### Du village à la ville

En zone automatique, un ancien quartier de village devient central à partir du seuil de bourg du catalogue. Sa phase prend la recette centrale de sa culture, sous réserve des réglages explicites. Le classement des îlots tient compte de la façade desservie et de la proximité du centre. Une croissance importante peut désormais sélectionner tous les îlots admissibles. Les places et les emprises de services restent protégées. Mesurer la densité sur le même ensemble d’îlots, en comptant les maisons et leur surface au sol.

Pour un gain d’au moins quatre fois le seuil du bourg (4 000 habitants actuellement), [l’extension](../rust/crates/core/src/urban/transition/city.rs) reprend le dessin culturel de la cible avec sa graine, ses époques et ses enceintes. Le moteur découpe les quartiers et rues qui atteignent le noyau conservé, raccorde les extrémités accessibles et remappe les indices avant le programme. Une enceinte incompatible avec le noyau peut être écartée. Les faibles gains continuent à utiliser les sorties du réseau existant. Ce seuil est expérimental et peut produire une rupture en comparant deux cibles proches de la bascule.

La comparaison directe se fait à site, entrées routières, culture, population finale et graine identiques. Compter les voies de la ville directe reprises sommet pour sommet. Un placement régional relancé à une autre taille peut déplacer le site et changer cette comparaison.

### Comparaison du 16 décembre 2026 à 21 000 habitants

Dans la V2, ouvrir deux fois le même village de 500 habitants sur le décor `city-temperate-river-s`, site plaine, graine `e35-plaine`, culture européenne organique et route principale active. Dans un cas, fixer directement 21 000 habitants dans la fiche locale. Dans l’autre, activer l’historique de 500 à 21 000.

| Mesure | Directe | Avec historique |
| --- | ---: | ---: |
| Population atteinte selon les affectations aux bâtiments | 21 000 | 21 000 |
| Quartiers | 30 | 34 |
| Îlots | 356 | 336 |
| Bâtiments de la scène | 6 156 | 5 937 |
| Portes | 5 | 4 |

Sur les 14 îlots d’origine, les maisons passent de 151 à 190 et l’emprise mesurée sur les contours extérieurs de 9 603 à 41 945 m². Les deux générations font chacune un appel à chaque étape des quartiers aux sites bâtis. Le plan du village était déjà disponible.

Les découpages des rues changent. Sur 428 voies directes, 37 gardent exactement la même séquence de sommets au millimètre. En échantillonnant chaque segment de la ville directe tous les mètres au plus et en pondérant par la longueur, 92,6 % des 48,6 km du tracé se trouvent à moins d’un mètre d’une voie historique. Ce contrôle géométrique ne garantit ni les mêmes connexions ni les mêmes portes. Ces chiffres décrivent ce cas de test uniquement.

### Rejouer le prototype dans la V2

Avec la V2 locale démarrée et le décor `city-temperate-river-s` disponible dans `web/decors`, lancer `node scripts/v2_town_growth_check.mjs` depuis `web`. La variable `V2_BASE` permet de viser une prévisualisation du build. Le [scénario navigateur](../web/scripts/v2_town_growth_check.mjs) passe par l’inspecteur, contrôle les sommets des îlots, les voies, les portes et les parcelles, puis rouvre le projet à chaque étape. Il distingue la reprise d’une ville existante du calcul d’une origine absente.

Deux points de comparaison sur ce décor en culture `european-organic`, avec placement automatique et `townMainRoad`, ont été relevés sur la version WebAssembly à un seul fil du 16 décembre 2026.

| Site et graine | Étapes demandées | Ce qu’on peut vérifier |
| --- | --- | --- |
| Pont, `e35-croissance` | 500 → 1 500 → 3 200 → 6 400 | Les 20 îlots et 40 voies du village subsistent. Les quatre premiers îlots choisis passent de 76 à 83 parcelles au total. La capacité atteint 1 440 pour 1 500 demandés. Le moteur reporte l’enceinte faute de tracé sûr. |
| Plaine, `e35-plaine` | 500 → 3 200 → 6 400 | L’enceinte à cinq portes apparaît à 3 200. Les 55 îlots et les portes restent en place à 6 400, avec sept quartiers de faubourg supplémentaires. |

Chaque transition depuis un plan disponible a demandé une seule requête pour chacune des étapes `quarters`, `parcels`, `programme` et `buildingSites`. Cette mesure ne suffit pas à valider l’objectif de temps du § 8.

## 2. Arbitrages après revue

| Constat vérifié dans le dépôt | Conséquence pour l’essai |
| --- | --- |
| [La forme du lieu](../rust/crates/core/src/urban/kinds.rs) change avec la population. Certains villages utilisent leur propre générateur. [Les époques](../rust/crates/core/src/urban/footprint/epochs.rs) découpent un budget cible. | Accepter le plan réalisé comme source, même si sa grammaire diffère de celle de la cible. Une époque calculée à 3 200 ne reproduit pas le village de 500. |
| [Le plan des grands axes](../rust/crates/core/src/urban/macroplan.rs) peut dévier ou éliminer les routes en pente. Chaque voie importée peut déjà découper les secteurs et épuiser le nombre de quartiers prévu. | Fable déconseille de réinjecter toutes les rues dans `roads`. Conserver le réseau intérieur à part. Seules les amorces qui sortent du noyau guident les nouveaux axes. |
| [Les retouches](../rust/crates/core/src/urban/overrides.rs) utilisent notamment des indices. [La reprise d’un quartier](../rust/crates/core/src/urban/edits/quarter_splice.rs) attend le même indice et un recouvrement majoritaire. | Établir la correspondance des objets avant de réappliquer les retouches. Un indice encore valide peut viser un autre quartier. |
| [L’emprise d’un voisin](../rust/crates/core/src/urban/neighbours.rs) fournit un contour simplifié et des départs de rues. La réservation d’un voisin écarte les cas où le centre serait couvert. | Réutiliser ces primitives. Traiter le noyau comme du sol déjà occupé de la même ville. Le transformer en voisin fictif bloquerait le départ de la croissance. |
| [Une retouche structurelle](../rust/crates/core/src/urban/edits/quarter_splice.rs) peut calculer deux plans. [Une courtine dessinée](../rust/crates/core/src/urban/pipeline/mod.rs) peut entraîner un autre `lay_out`. | Fournir l’héritage directement à la génération. Éviter de le convertir en série de retouches de quartiers ou en `WallOverride.path`. |

La revue suggère de conserver en tête des tableaux tous les objets hérités. On le fera lorsque possible, avec une table de correspondance explicite après chaque découpe ou suppression. Le classement interne peut changer pendant la finition. De même, on conserve le centre géographique et on déplace uniquement les points de départ de l’extension vers la lisière.

## 3. Ce que la ville conserve

Sélectionner les objets sur le plan source **avant** de calculer la cible. Enregistrer cette sélection pour pouvoir mesurer les pertes, même si la génération échoue.

| Partie du lieu | Invariant | Changements permis |
| --- | --- | --- |
| Ancrages | Centre, pont, carrefour principal, place, monuments retenus et objets protégés | Nouveaux accès compatibles avec leurs emprises |
| Quartier conservé | Contour avec ses trous, identité, rues internes, îlots retenus et caractère local | Densification des îlots éligibles, évolution des usages non réservés |
| Îlot intact | Contour, axe, dessertes, découpe cadastrale et identités des lots | Occupation des lots disponibles et évolution du bâti ordinaire |
| Îlot à densifier | Contour, axe, rues, accès et lots protégés | Division de grands lots, construction de dents creuses, augmentation de l’emprise ou des étages dans les limites culturelles |
| Lisière | Connexion entre le cœur et les sorties utiles | Reprise locale d’une limite, jonction, élargissement, passage d’une enceinte |
| Extension | Terrain constructible et desserte réelle | Nouveaux quartiers, îlots, parcelles et bâtiments |

**Règle initiale reproductible.** Partir de la place principale ou, à défaut, du carrefour desservi le plus proche du centre. Garder son quartier entier, ses îlots bâtis et les chemins jusqu’aux entrées régionales. Ajouter les quartiers déjà retenus aux étapes précédentes, les objets protégés et les îlots bâtis intérieurs contigus. Classer en lisière la première rangée d’îlots périphériques encore libres de protection. Dans un village à quartier unique, conserver le quartier et raccorder à l’extérieur. Quand un village-rue ne fournit pas de quartier exploitable, garder l’axe et les îlots riverains comme unité de départ.

Traiter les extensions anciennes comme candidates au prochain noyau en fonction de leur occupation et de leurs accès. Éviter de figer toutes les franges à chaque étape. Un élargissement qui mord sur un îlot intact est limité à la lisière ou refusé. Un objet protégé reste prioritaire sur une règle de densification ou de fortification.

### Évolution locale des ruelles à étudier

Retour du premier essai en V2. La reprise intégrale des petites voies donne parfois un noyau trop figé. Lors d’une densification, essayer de redresser ou décaler une courte desserte, de prolonger une impasse ou de percer un passage vers une cour. Réserver ces changements aux îlots concernés et conserver les grands axes, le pont, la place, les portes et les voies retouchées par l’utilisateur.

Vérifier que chaque entrée reste desservie et que les lots protégés restent intacts. En cas de conflit, garder le tracé existant. Comparer les deux plans au même cadrage et mesurer le coût de la reprise locale. Le curseur doit alors conserver les anciennes géométries des seuls tronçons modifiés.

## 4. Données et contrat de transition

Noms proposés pour l’implémentation. Le contrat porte sur un seul lieu et s’applique au moteur natif et à WASM.

```ts
type TownTransition = {
  town: string
  from: number
  target: number
  step: number
  sourceDigest: string
}
```

1. **Avant de modifier la recette**, lire le [dernier état Rust du lieu](../web/src/v2/rustUrban.ts) et les protections du projet. Utiliser les rues effectives de `layouts`, les parcelles et les affectations finales. Si la partition contient des îlots préparés, reconstruire leur référentiel avec [`partition_layout`](../rust/crates/core/src/urban/mod.rs). Les indices des lots s’y rapportent. Relever les bâtiments réellement placés et les réservations. Vérifier la clé du lieu, le terrain, les graines, le centre et la cohérence du plan source.
2. **Entrée d’exécution `growthBase`**. Transmettre les contours retenus, rues et largeurs, jonctions, îlots et lots concernés, accès de bord, ancrages, enceintes et portes, contraintes d’auteur et capacité observée par îlot. Référencer les produits déjà détenus lorsqu’ils sont disponibles. Prévoir la même requête avec les données matérialisées après réouverture. Ne transmettre ni terrain dupliqué, ni ancien programme entier, ni suite récursive de plans.
3. **Identité entre étapes**. Ajouter une table par lieu reliant un identifiant persistant aux indices courants, à l’étape d’apparition et aux éventuels parents. À la première transition, attribuer ces identifiants dans un ordre déterministe. Une conservation garde l’identifiant. Une scission donne des enfants distincts avec filiation. Une fusion conserve les références à ses parents. Les [identifiants cadastraux actuels](../rust/crates/core/src/urban/parcels/identity.rs) restent utiles dans une partition. Un changement de forme ou de numéro d’îlot peut les modifier.
4. **Éditions**. Remapper quartiers, îlots, lots, rues, portes et signatures de maisons. Garder les suppressions explicites. Une forme déjà intégrée ne doit pas être rejouée une seconde fois. Comparer les ensembles d’objets protégés avant et après, leur position et leur accès. Le seul décompte peut masquer une substitution. Si une retouche ne peut être rattachée sans ambiguïté, refuser la transition en nommant l’objet. Conserver les protections et les refus actuels des retouches intégrées ou non protégées.
5. **Cache et sauvegarde**. Calculer une empreinte déterministe de la source, de la sélection effective et de la version des règles. L’inclure dans `compositionOf`, [`plan_memo::key`](../rust/crates/core/src/urban/pipeline/plan_memo.rs) et les caches qui dépendent de ces données. Deux sources différentes vers la même cible doivent rester distinctes. Garder les données volumineuses hors des clés et de `Layout.config`. Éviter de les cloner à chaque tentative.
6. **Après succès**, conserver le nouvel état dans le [projet V2](../web/src/v2/project.ts), avec un résumé léger par étape dans `growthSource.steps`. Une sauvegarde doit permettre de continuer hors ligne sans poignée native ni rejeu. Une recette MU3 limitée à la graine et à la cible ne suffit pas pour reproduire ce parcours. L’indiquer lors du partage.

## 5. Construire une étape dans le moteur

### A. Choisir la forme à la population cible

Faire entrer la transition dans [`generate_quarters`](../rust/crates/core/src/urban/mod.rs), à côté du traitement de `retained_quarter_plan`. Valider la source une fois, puis passer le même contexte immuable aux tentatives de [`pipeline::lay_out`](../rust/crates/core/src/urban/pipeline/mod.rs). Garder le centre réalisé, y compris quand le nouveau rayon changerait le choix automatique du site. La génération ordinaire sans héritage garde son chemin actuel.

La population cible détermine la forme urbaine, la culture applicable, les besoins de services et l’éligibilité à une enceinte. Seul le calcul du terrain supplémentaire utilise un besoin résiduel. Cette distinction permet de faire passer un village à la grammaire d’un bourg même si peu de ménages doivent s’installer en périphérie.

### B. Répartir la demande entre densification et extension

Utiliser une seule unité pour les calculs de logement, le ménage. Reprendre [les règles de capacité](../rust/crates/core/src/urban/footprint/capacity.rs) de la ville cible et les observations des parcelles bâties et desservies de la source.

```text
H_cible      = ménages demandés pour la population cible
H_conservés  = ménages déjà logés dans les lots qui subsistent
H_gain       = gain net prudent sur les îlots sélectionnés pour densification
H_extension  = max(0, H_cible − H_conservés − H_gain)
```

Par exemple, pour une demande de 300 ménages, 100 conservés et 25 places supplémentaires estimées, dimensionner le terrain neuf pour 175 ménages. Le programme commun répartira les 300 ménages sur le plan assemblé. Les 25 places estimées ne comptent comme réalisées qu’après vérification du bâti. Déduire les logements perdus en lisière et tenir compte du terrain nécessaire aux nouveaux services.

Pour estimer le gain, classer les îlots selon les façades desservies disponibles, les lots larges, les espaces libres constructibles et la proximité des axes. Exclure les places, jardins imposés, monuments, lots protégés et accès nécessaires. Départager les égalités par graine et identifiant persistant. Réutiliser les mesures de rendement du moteur. Une estimation incertaine reçoit un crédit réduit. Éviter une première découpe complète destinée uniquement à mesurer le gain.

Dans [la préparation des îlots](../rust/crates/core/src/urban/parcels/block_preparation.rs), appliquer la densification locale aux candidats retenus, dans les plages culturelles et en respectant les réglages explicites. Donner d’abord une occupation aux lots libres admissibles, puis diviser les grandes façades. Un lot enfant doit avoir accès à la rue et recevoir un bâtiment viable. Réutiliser les lots intacts et vérifier à nouveau les contacts des lots touchés. Mesurer séparément la subdivision du parcellaire, le nombre de logements construits et leur occupation.

### C. Trouver du terrain sans déplacer le centre

Premier essai sur la croissance organique par accessibilité. Préparer un masque propre au noyau dans [le calcul d’emprise](../rust/crates/core/src/urban/footprint/generate.rs). Utiliser `claim.land` pour accélérer la recherche et `claim.streets` pour repérer les sorties. Le contour simplifié peut inclure des vides et des enceintes entières. Vérifier les intersections finales sur les polygones exacts et les emprises des rues.

Dans [le champ de croissance](../rust/crates/core/src/urban/footprint/growth.rs), distinguer sol occupé, sol admissible neuf et obstacles. Amorcer la propagation depuis les sorties accessibles du noyau, en priorité les axes et les portes. Le centre historique reste au même endroit dans le plan. Comptabiliser uniquement le terrain neuf dans le budget d’extension. Dimensionner la fenêtre pour contenir le noyau et ses sorties même si la demande supplémentaire est petite.

Si le gain interne suffit et qu’aucun service ne demande de terrain neuf, sauter la subdivision extérieure. Si une rive est inaccessible, ne pas inventer de pont. Quand toutes les sorties sont bloquées, signaler le déficit ou refuser la transition selon les règles de capacité. Éviter une relance automatique de la ville vierge.

### D. Raccorder et assembler avant la programmation

1. Dans [la composition](../rust/crates/core/src/urban/composition/modern.rs), planifier les secteurs sur le terrain neuf. Conserver les routes régionales comme entrées régionales. Donner au plan des extensions seulement les tronçons utiles à partir de la lisière. Dédupliquer les tronçons communs avec la route traversante du village.
2. Dans [la passe des quartiers](../rust/crates/core/src/urban/quarters/pass.rs), laisser les rues héritées visibles pour les tests de proximité et les raccordements. Exclure les quartiers tenus de `cut_quarters` et les îlots conservés de `carve_blocks`. Raccorder les extrémités compatibles et créer des jonctions réelles. Restreindre les corrections géométriques aux bandes de contact.
3. Assembler le noyau et les nouvelles pièces avant les contrôles communs d’accès, de capacité et de desserte. Remapper phases, quartiers, districts, blocs, rues, portes et réservations. Distinguer l’étape historique de la zone de densité. Un îlot du village peut devenir dense tout en gardant son âge.
4. Protéger les invariants pendant [la finition](../rust/crates/core/src/urban/pipeline/plan.rs), [l’élagage](../rust/crates/core/src/urban/trim.rs) et les éventuelles reprises de capacité. Vérifier après finition qu’aucune rue structurante n’a disparu, qu’aucun îlot neuf ne mord sur le noyau et que chaque extension habitée est reliée au réseau.
5. Préparer les services et l’allocation à l’échelle de la ville assemblée. S’inspirer de [`prepare_retained`](../rust/crates/core/src/urban/programme/preparation.rs) et de `freeze` pour conserver les réservations encore pertinentes. Éviter de créer un second marché principal ou une seconde église unique par génération indépendante de la périphérie. Recalculer les pressions là où le réseau change. Vérifier la capacité réellement bâtie et mettre à jour le territoire revendiqué auprès des [lieux voisins](../web/src/v2/townNeighbours.ts).

## 6. Apparition et persistance des murs

Le mur doit dater la ville. Dans l’essai, sélectionner une culture et un site qui permettent un premier circuit au passage au bourg fortifié. Les populations du scénario de test ne constituent pas des seuils universels.

- **Première enceinte.** Proposer à [`fortify`](../rust/crates/core/src/urban/composition/curtains.rs) le contour du noyau bâti et les terrains qu’on veut intégrer. Réserver la largeur de l’ouvrage avant les nouvelles découpes. Faire correspondre les portes aux traversées structurantes effectivement connectées. Adapter la courtine en lisière pour épargner îlots intacts et bâtiments protégés.
- **Après ajustement.** Contrôler le tracé après [`revise_walls`](../rust/crates/core/src/urban/composition/built_circuits.rs) et [`settle`](../rust/crates/core/src/urban/fortification/settle.rs). Tester qu’une porte débouche des deux côtés et qu’aucune rue ordinaire ne traverse un mur plein. Si un mur facultatif est impossible, conserver le noyau et expliquer le report. Si le mur est exigé, refuser une solution incompatible.
- **Étape suivante.** Reprendre le circuit réalisé, ses portes et leurs identités. Faire croître les [faubourgs](../rust/crates/core/src/urban/composition_faubourgs.rs) depuis ces portes en comptant leur terrain et leurs logements une seule fois. Le mur ne doit pas suivre automatiquement le nouveau périmètre.
- **Ultérieurement.** Lors d’une deuxième enceinte, expérimenter les politiques culturelles existantes de mur intérieur ou de boulevard sur l’ancien tracé. Conserver l’origine des anciennes portes devenues carrefours.

## 7. Décroissance et réoccupation, livraison ultérieure

**À prévoir dès la croissance** — conserver la population cible absolue, l’étape de première apparition, l’identité et les parents des objets, la capacité et l’occupation observées par îlot, les protections et l’emplacement des bâtiments. Séparer la géométrie d’une rue, d’un lot ou d’un bâtiment de son occupation. Un identifiant retiré ne sera pas recyclé.

**À développer ensuite** — pour une cible inférieure, partir du maximum effectivement bâti encore présent. Réduire d’abord l’occupation, puis libérer certains bâtiments et dédensifier par groupes cohérents. Les franges récentes, les lieux mal desservis et les quartiers déjà vacants sont des candidats. L’âge seul ne suffit pas. [`grown_at`](../rust/crates/core/src/urban/growth.rs) ordonne des quartiers d’un plan fini et peut servir de comparaison. Masquer ses derniers quartiers effacerait les traces recherchées.

| État possible | Trace au sol | Si la population repart |
| --- | --- | --- |
| Occupé, puis sous-occupé | Même bâtiment, moins de résidents | Remplir la capacité libre |
| Vacant | Bâtiment fermé, parcelle et accès en place | Réoccuper en priorité |
| Dégradé ou en ruine | Toiture partielle, murs ou vestiges sur l’ancienne emprise | Restaurer ou reconstruire selon l’état |
| Disparu | Jardin, terrain libre, parcelles éventuellement réunies, origine conservée | Réutiliser le terrain et retrouver les anciennes dessertes |

Réemployer les [états visuels de ruine](../rust/crates/core/src/urban/parcels/ruins.rs). Déterminer la dégradation à partir de l’état précédent et de la durée d’abandon quand cette notion existera. Une baisse démographique ne donne aucune durée en années. Éviter les ruines instantanées systématiques ou un nouveau tirage complet à chaque étape. Garder les murs, les anciennes places et les axes en place, même entourés de parcelles vides.

Scénario futur de référence — **6 400 → 2 000 → 4 000**. Les faubourgs peuvent se vider, certains bâtiments disparaître et d’autres tomber en ruine. Lors de la reprise, utiliser les maisons vacantes avant de consommer du terrain neuf. La ville à 2 000 doit porter la trace de celle à 6 400.

## 8. Ordre d’implémentation et essais

| Lot | Travail | Vérification avant de poursuivre |
| --- | --- | --- |
| 0. Témoin | Capturer dans la V2 un village groupé européen organique de 500 habitants, ses demandes Rust et la génération directe aux cibles. Choisir une vallée avec rivière, pont et route traversante. Fixer la graine et le cadrage. | Mesurer les pertes de continuité actuelles et le coût de référence. |
| 1. Prototype Rust | Rejouer le village comme source, garder un quartier, ses îlots et son réseau. Faire croître depuis les sorties, assembler les extensions et densifier au moins un îlot admissible. | **500 → 1 500**, sur un site ouvert. Le centre reste dans le noyau, l’extension trouve une sortie et le quartier reste identifiable. Tester aussi un faible gain absorbé entièrement dans le bâti existant. |
| 2. Continuité et édition | Brancher la cible libre et l’héritage dans la V2 et les deux moteurs Rust. Suivre la filiation des lots et les protections. Parcourir les étapes au curseur. | Retoucher un quartier, protéger une maison, sauvegarder, rouvrir, continuer. Une cible ou une correspondance invalide laisse l’état initial intact. |
| 3. Fortifications | Tracer puis hériter du circuit et des portes. Raccorder la croissance extérieure. | **1 500 → 3 200 → 6 400**. Première enceinte puis faubourgs. Comparer les portes et tester les parcours jusqu’au pont à chaque étape. |
| 4. Élargissement | Couvrir village-rue, voisin contraignant, pentes, graines de rues distinctes et retouches structurelles complexes. Qualifier séparément les plans importés, camps et sites sur pilotis. | Pour chaque cas encore non pris en charge, indiquer la limite avant le calcul. Éviter tout remplacement silencieux par une reconstruction. |
| 5. Après la croissance | Développer vacance, dédensification, disparition, dégradation et réoccupation. | Parcours du § 7, y compris réouverture au point bas. |

### Ce qu’on mesure

Utiliser [`window.__v2Test`](../web/src/v2/testHook.ts) sur `v2.html?test=1`, avec `cityProbe`, `captureRequests`, `stageReport`, `display()` et `settled()` avant les captures. Suivre les consignes locales de compilation et de rendu de `CLAUDE.md` et du registre partagé `BUILD_COORDINATION.md`. Préparer une planche à cadrage constant avec le témoin direct, la transition et une superposition des objets conservés, modifiés et ajoutés. Montrer le noyau en détail et une vue 3D de la densification.

| Mesure | Méthode et critère proposé |
| --- | --- |
| Continuité des rues | Échantillonner le linéaire ancien à pas fixe, comparer distance et direction au réseau final, avec une tolérance initiale de 2 m. Vérifier les jonctions et chemins entre ancrages pour écarter une rue parallèle. Viser 100 % des liaisons obligatoires. |
| Quartiers et îlots | Contrôler identité et différence symétrique des contours retenus à la tolérance géométrique du moteur. Publier aussi la part de surface et du nombre d’îlots anciens conservés sur **tout** le tissu source, par catégorie et depuis le village initial. |
| Densification | Sur les mêmes îlots, comparer lots constructibles, façades, logements bâtis et ménages logés par hectare avant et après. Dans le cas choisi, vérifier une division effective et un gain de logements dans le noyau. |
| Capacité et accès | Comparer la demande aux ménages réellement logés et desservis et relever les déficits face au témoin. Une population inscrite dans la recette ne prouve pas la capacité. Aucun chevauchement nouveau, accès coupé, monument unique dupliqué ou objet protégé perdu. |
| Reproductibilité | Même état source, mêmes contraintes, mêmes graines et même cible donnent la même transition après réouverture. Deux chemins différents vers la même population ne doivent pas partager une entrée de cache par erreur. |

### Comment vérifier le coût

Le témoin est une génération ordinaire de la cible sur le même terrain déjà chargé, avec le même moteur, les mêmes réglages de détail et les mêmes graines. Mesurer séparément le temps de bout en bout et celui du moteur, à cache froid puis chaud, sur plusieurs répétitions comparables. Écarter les réponses qui ont simplement restitué la ville cible déjà calculée. Les témoins et les superpositions appartiennent aux essais uniquement.

Compter les requêtes `quarters`, les appels à `lay_out` et `generate_once`, les reprises de capacité, les îlots redécoupés et les voisins relancés. Relever les temps d’extraction, de transfert, de raccordement, de cadastre, de programme et de construction, ainsi que la mémoire et le poids du projet. Les [reprises de capacité](../rust/crates/core/src/urban/quarters/capacity.rs), les [essais de configuration](../rust/crates/core/src/urban/pipeline/ladders.rs) et le cas de deux graines distinctes pour composition et rues existent déjà. Compter leur écart au témoin, y compris si une seule requête les déclenche.

**Critère architectural** — aucune régénération de la source, aucun plan cible complet calculé uniquement pour être jeté, aucune passe globale supplémentaire systématique pour l’héritage. **Objectif expérimental** — médiane du temps total par transition inférieure ou égale à 1,15 fois celle du témoin direct. Cette cible reste à vérifier. En cas de dépassement, isoler d’abord le poste responsable avant de généraliser la solution.
