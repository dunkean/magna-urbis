# Intensité agricole et proportions d’occupation du sol

## Ce que règle l’intensité

Sur une carte de surface, **100** demande davantage de cultures et favorise les grandes étendues de champs contigus. La proportion obtenue dépend des habitants, de leurs pratiques, du relief, de l’eau et des accès. Une carte sans localité conserve son couvert naturel.

| Intensité | Cible de surface cultivée | Surface qu’un foyer peut travailler |
| --- | ---: | ---: |
| Auto | × 1 | × 1 |
| 0 | × 0,5 | × 0,5 |
| 50 | × 1 | × 1 |
| 100 | × 2 | × 2 |

En mode Auto, la graine continue de régler la continuité des champs et l’ouverture des bois. En mode manuel, pour une valeur divisée par 100 appelée `t`, le coefficient vaut `0,5 + t × (0,5 + t)`. Il s’applique aux deux plafonds pour que le réglage agisse aussi bien dans un hameau limité par ses besoins que dans une ville limitée par ses agriculteurs.

La cible de base vaut 0,7 ha par habitant multiplié par `1 + surplus`. Le modèle agricole de la culture et la part de campagne incluse dans un recadrage modulent cette cible. Le nombre de foyers, la distance de marche, les critères de sol, les exclusions du bâti et l’irrigation restent en vigueur. Les cultures souterraines gardent leurs propres règles.

Le parcours part de `region.farmingIntensity` dans `web/src/v2/regionControls.ts`. Les adaptateurs de `web/src/v2/engine.ts` et `web/src/ui/urbanLanduseData.ts` transmettent le réglage au plan rural. Dans `rust/crates/core/src/landuse/`, `rural.rs` détermine les terrains admissibles et `allocation.rs` répartit les surfaces accessibles.

## Mesure reproductible

Dans le lot de tests Rust coordonné, le filtre `landuse::tests::farming_intensity_changes_the_cultivated_area_on_retained_maps` avec `--nocapture` imprime les lignes `farming:`. Le générateur rural réel travaille sur trois cartes synthétiques de 1,6 km de côté, soit 256 ha chacune.

Mesures du 31 décembre 2026 avec le moteur Rust natif, profil de test, sur un seul processeur logique.

| Graine | Contexte | Intensité | Cellules retenues | Cultures après découpage | Part de la carte |
| --- | --- | ---: | ---: | ---: | ---: |
| `rural-terrain-study` | Plaine, 120 habitants | 0 | 42,88 ha | 39,26 ha | 15,33 % |
| `rural-terrain-study` | Même plaine | 50 | 85,69 ha | 79,50 ha | 31,05 % |
| `rural-terrain-study` | Même plaine | 100 | 171,38 ha | 164,24 ha | 64,16 % |
| `wooded-hamlet` | Même effectif, bois dense sur la moitié est | 100 | 171,38 ha | 161,71 ha | 63,17 % |
| `lakeside-village` | 450 habitants, lac de 20 ha | 100 | 235,00 ha | 220,91 ha | 86,29 % |

La part cultivée est la somme des surfaces finales des champs, vergers et jardins, trous déduits (`field.geometricHa`), divisée par la surface totale de la carte, eau comprise. Les pâturages en sont exclus. La surface des cellules retenues avant le découpage des parcelles (`field.selectedHa`) aide à expliquer les écarts. Ces cas contrôlent le moteur rural en isolant les contraintes de terrain. Ils ne mesurent ni les retouches manuelles ni la répartition moyenne des cartes générées en V2.

## Proposition pour l’interface complète

Ajouter un mode facultatif **Répartition des terres rurales**. La référence serait la surface émergée hors bâti, voies, emprises réservées et modifications manuelles. Afficher cette surface en hectares avant de saisir les objectifs.

| Groupe | Exemple pour 200 ha disponibles | Règles à préserver |
| --- | ---: | --- |
| Cultures, vergers et jardins | 40 % · 80 ha | Fertilité, accès, irrigation, main-d’œuvre |
| Prairies et pâturages | 25 % · 50 ha | Humidité et aptitudes au pâturage |
| Bois | 20 % · 40 ha | Climat, pente et couvert naturel |
| Autres terres | 15 % · 30 ha | Marais, rochers, friches et sols nus |

Ces chiffres illustrent une saisie. À l’ouverture, préremplir les proportions observées. Autoriser le verrouillage d’un groupe et répartir le solde proportionnellement entre les autres. Une commande **Auto** rétablirait la répartition du moteur.

Dans ce mode, la part demandée pour les cultures remplacerait la cible calculée à partir du surplus. L’intensité continuerait à régler la continuité et la surface travaillée par foyer. Attribuer d’abord les cellules dont la destination est imposée, puis classer les cellules restantes selon les scores actuels du moteur. Laisser les surfaces inaccessibles à leur classe naturelle.

Après calcul, afficher côte à côte les parts demandées et obtenues. Si 65 des 80 ha demandés sont cultivables, indiquer les 15 ha manquants et la contrainte dominante. Enregistrer les objectifs et les verrous dans la recette et le code de carte. Recalculer l’occupation du sol sans déplacer les localités ni refaire le relief.
