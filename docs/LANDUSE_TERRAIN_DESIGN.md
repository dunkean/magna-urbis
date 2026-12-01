# Occupation des sols guidée par le terrain

## Résultat attendu

À vue aérienne, les cultures occupent les terrasses et replats accessibles. Elles s’interrompent aux fonds engorgés, aux versants raides, aux grands bois et aux emprises travaillées. Les fermes et les chemins organisent le travail. La population borne la surface exploitée. Une plaine homogène peut rester cultivée sur plusieurs côtés du bourg. Les limites suivent les sols, les accidents du relief et les parcelles.

## Diagnostic

Le moteur borne les cultures par trois seuils de trajet autour des bourgs puis privilégie les cellules les plus proches pour appliquer le budget. La passe de lissage et celle qui rétablit les cultures après l’analyse humide peuvent réintroduire des cultures sur des cellules écartées auparavant. Le parcours V2 des villes Rust retenues transmet le relief, mais omet la grille de fertilité, le climat et les axes fluviaux. Les carrières, mines, salines et autres activités ont déjà des installations placées par le moteur régional. Le programme urbain connaît les jardins arrière, les communs et les usages publics.

## Décisions intégrées après revue

### Aptitude et biomes

- Admissibilité de surface commune aux champs, vergers et potagers agricoles. L’eau, les réserves bâties, les emprises routières et d’activité, les marais et prairies inondables confirmés, les cœurs boisés compacts et les talus ou falaises dépassant le plafond de pente brute sont prioritaires. Réappliquer ces limites après le lissage, avant le budget. Une terrasse alluviale sèche peut être cultivée. L’Underdark garde les règles spécialisées de ses lits fongiques.
- Indice arable multiplicatif `Q = pente × drainage local × (0,30 + 0,70 × fertilité)`, dans [0, 1]. Point de départ pour la campagne. Fertilité normalisée entre 0 et 1, pente lissée en m/m avec pénalité progressive, plancher de qualité 0,34 et aptitude nulle au-dessus du plafond existant. Réutiliser la profondeur, la pierrosité et le drainage de la grille régionale lorsqu’elle est déjà disponible. Utiliser les coefficients de drainage arable 0, 0,15, 0,60, 1 et 0,85. Sans grille, combiner position dans le relief, distance et hauteur relative à l’eau, avec une petite variation spatiale déterministe. Une valeur invalide est inéligible.
- Exposition à partir du gradient nord–sud de l’altitude lissée déjà préparée pour les parcelles. Le versant descendant vers +Y représente l’adret. Pour ce lot, l’exposition départage les usages possibles, notamment prairie, verger et champ, sans intervenir dans le seuil dur arable. Effet nul sur les replats, borné à ±0,06 en froid, plus faible en tempéré et inversé en sec. Réutiliser les groupes climatiques. En forêt et en zone tropicale, le bois existant prime via un masque spatial, et les clairières peuvent être cultivées selon leur aptitude. Le froid favorise les meilleurs replats abrités, la steppe la pâture et les enclos, le désert les sites alimentés.
- Atténuer l’effet radial au moment de proposer les cultures et au classement final. Le vivier peut dépasser l’ancienne couronne, dans l’aire de travail. Plafonner la surface de la première livraison à celle des enveloppes agricoles précédentes, en plus des plafonds alimentaires et de travail. Cela évite de multiplier les hectares découpés en parcelles en même temps que leur emplacement change.
- Les jardins et vergers agricoles demandent une bonne aptitude et un accès plus direct. La proximité d’une habitation agricole ou d’une voie praticable apporte un bonus progressif. Les profils culturels existants modulent les enclos et l’horticulture. Sous une culture désertique, l’eau et le site décident avant la préférence culturelle. Les cultures à terrasses exploitent les replats présents.

### Accessibilité, budget et cohérence

- Réutiliser le trajet du bourg principal et les champs de distance pour les autres sources. L’accessibilité passe avant le classement. Une eau infranchissable sépare les terres sauf passage retenu. Utiliser la passabilité transmise et, si nécessaire, une propagation bornée ou des composantes connexes réutilisées. Un hameau sur la seconde rive donne accès à ses propres terres. Éviter les recherches par ferme et les scans systématiques de tous les bourgs pour chaque cellule.
- Garder les budgets alimentaires et de travail. Priorité indicative `Q + bonus de trajet (≤ 0,12) + bonus de chemin (≤ 0,06)`, en rampes lisses. Quantifier le classement final et départager par trajet puis index. Une ferme ne devrait pas capter plus que sa tenure de référence. Les fermes supplémentaires doivent rester accessibles et installer leur exploitation sur des terres adaptées. Un site non construit rend ses terres à l’usage de fond.
- Nettoyer les taches de culture isolées après la sélection, dans le sens culture → couvert naturel afin de préserver le budget et les masques. Faire suivre les bois par leurs cœurs et lisières, sans convertir une clairière boisée par le seul rapport de surface du district entier. Réutiliser les courbes de niveau, les chemins et les découpes exactes existantes. Éviter le biais fixe est–ouest des enclos.
- La première version conserve les géométries et classes visibles actuelles. Éviter une modification de contrat avec les agents de rendu. Inscrire les étapes de calibration dans le même lot de validation.

### Potagers, jardins et parcs urbains

- Le potager privé prolonge une habitation ou une ferme avec accès depuis sa cour. Les vergers et jardins agricoles périurbains comptent dans le budget de travail. Jardins d’agrément et parcs publics dérivent du programme urbain et restent hors budget. Une place de marché est un espace public minéral.
- Garder le cadastre et les usages explicites comme source de vérité. Les jardins arrière avec un propriétaire et un accès à son habitation peuvent recevoir des potagers. Le motif générique `public-garden` ne suffit pas à lui seul à identifier un parc. Exiger une réservation ou un usage civique ouvert, une desserte publique et une superficie cohérente. Un petit site devient jardin. Un commun végétalisable jouxtant une rue peut accueillir un parc dès 800 m² et 12 m de largeur utile. Une place sèche, un parking de marché, une cour de travail ou un lot laissé vide après un refus ne devient pas urbain vert par défaut. Réutiliser les classes jardin, prairie et verger et les surfaces prévues à cet effet.

### Oasis et emprises d’activité

- Une oasis cultivée réunit jardins et vergers sur des replats proches d’une source d’eau douce admissible en climat aride. Réutiliser les rivières pérennes de gabarit suffisant et les sources déjà connues du modèle de ressources. Les lacs n’entrent en jeu que si leur eau douce est établie. La mer, un oued intermittent et le biome désert seul ne déclenchent rien. Distinguer une oasis compacte du couloir irrigué continu. Limiter l’irrigation à une distance et une hauteur plausibles de la source. Produire un contraste net avec le sol nu ou les pâtures sèches voisines, avec la palette existante.
- Ancrer les carrières, mines, argilières, salines, moulins et installations portuaires dans leurs polygones d’activité effectivement placés. Leur emprise de travail à terre prime sur les cultures et la recolonisation forestière, même lorsque le polygone est plus petit qu’une cellule. Faire un masque raster puis une coupe exacte locale. Conserver les tracés et la représentation des installations existantes. Les terrasses, pâtures clôturées et diguettes de rizières gardent leur usage productif. Un gisement potentiel ne change pas la couverture à lui seul.

### Coûts

- Réutiliser pente et altitude lissées, grille du sol, masques et champs d’accès. Pas de nouveau modèle complet de ressources sur le chemin critique. Mesurer l’aptitude, la sélection, la vectorisation et la découpe séparément. Éviter de trier les candidats éloignés lorsque le budget ou le nombre de fermes est épuisé. Utiliser la sélection partielle pour une simple coupure de rang.
- Limiter l’état temporaire à un score et aux étiquettes nécessaires. Cible proposée de +5 % sur la médiane de l’étape rurale et de +10 % sur le grand cas de référence. Vérifier la surface cultivée, le nombre de régions et de sommets, et le temps de préparation V2 pour les acquisitions ou copies de données. Le budget d’hectares évite un effet multiplicateur dans la vectorisation.

## Roadmap

| Ordre | Responsable | Livrable |
| --- | --- | --- |
| 0 | Astra et Fable 5.2 high | Deux revues indépendantes, réalités agricoles, usages urbains et sites spécialisés. Intégrer les décisions avant le code. |
| 1a | Sol, aptitude et classes Rust | Score, pente, exposition, humidité et biomes. Horticulture et oasis. Préserver les masques après lissage. |
| 1b | Sol, attribution et emprises Rust | Relier la qualité au budget et aux sources, traiter les franchissements, conserver la cohérence parcellaire, rasteriser et découper les emprises d’activités. |
| 1c | Sol, raccord V2 | Faire parvenir sol, eau, climat, surplus et emprises au moteur. Rendre lisibles potagers et jardins publics à partir des usages cadastraux retenus, avec la représentation existante. Confirmer le contrat réel de la capture. |
| 1d | Responsable | Régressions sur recettes synthétiques, notes Alpha, fusion des fichiers, contrôle statique. |
| 2 | Responsable du build | Une fenêtre CPU avec cibles regroupées et une seule campagne de test. Inscrire le SHA et les cibles au registre. Coordonner la production du bundle et les captures avec le chantier rendu, sur un port privé. Publication source sur `main` après validation. |
| Suite | Selon résultats | Ajuster l’étendue agricole et la qualité des chemins vers les holdings, enrichir les profils culturels qui disposent de sites et de contraintes attestés. |

## Campagne unique

- Tester une terrasse fertile plus loin qu’un terrain pauvre et plus proche, une pente brute excessive, une prairie humide, et les deux états d’une rive séparée. Vérifier les plafonds de surface et de travail, la stabilité de la même graine et les règles Underdark. Comparer les surfaces finales des champs, jardins et vergers, nettes des trous. Faire évoluer les références de génération intentionnellement modifiées sans dégrader le test des bâtiments agricoles.
- Comparer plaine tempérée, vallée à terrasses, littoral humide, carte aride avec et sans source et grande région à plusieurs bourgs. Vérifier un potager attaché, un jardin civique, une place minérale et une carrière ou argilière sur un terrain autrement cultivable. Contrôler les surfaces réellement occupées et non les seuls changements de couleur.
- V2, recettes et caméras identiques, `?test=1`, `settled()` et RTX 4090 confirmée. Réutiliser les artefacts comparables. Mesurer les temps sans captures simultanées. Les agents d’implémentation ne lancent aucun build, test ou navigateur. Le responsable laisse libérer les créneaux actifs et évite les services de rendu partagés.
