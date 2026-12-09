# Réglage des cultures FMG

[English](FMG_CULTURE_MAPPING.md) · [JSON actif](../web/src/v2/externalCity/fmgCultureMapping.json) · [Schéma JSON pour l’éditeur](../web/src/v2/externalCity/fmgCultureMapping.schema.json)

Modifier **`web/src/v2/externalCity/fmgCultureMapping.json`**. Ce fichier est la configuration exécutée, pas un exemple. Les imports de bourgs, les aperçus iframe et l’import régional `.map` utilisent le même sélecteur. Les exemples ci-dessous remplacent les sections portant le même nom ; ne pas ajouter de clés en double. Le JSON ne permet pas de commentaires.

## Ordre du choix

1. Une culture MU choisie explicitement conserve la priorité.
2. Résoudre la famille FMG depuis l’identifiant stable `culture.baseId`, puis `culture.base` (nom ou ancien index), puis `culture.name`. Une famille inconnue utilise `selection.unknownProfile`.
3. Pour un humain explicitement nomade de moins de `tribalBelow` habitants, utiliser `nomadic`.
4. Choisir le groupe principal : `smallPrimary` pour une population connue sous ce seuil, sinon `primaryByClimate[climat]` si présent, sinon `primary`.
5. Tirer une culture principale selon ses poids.
6. Avec la probabilité `rareChance`, tenter une variante de `rare` dont toutes les conditions sont remplies. Sinon conserver la principale.

**Les types `Naval`, `River`, `Lake`, `Highland` et `Hunting` n’éliminent plus les cultures principales.** Ils peuvent servir de condition à une variante. Un port ne transforme donc plus une famille italienne en Venetian à 100 %.

Le tirage est reproductible par graine, avec des tirages indépendants pour le groupe principal, la tentative rare et la variante. Une probabilité de 10 % décrit une fréquence attendue sur de nombreuses villes, pas un quota exact dans chaque carte.

## Les trois réglages essentiels

```json
"selection": {
  "rareChance": 0.1,
  "tribalBelow": 500,
  "unknownProfile": "Human Generic"
}
```

- `rareChance` : probabilité totale de tenter **une** variante rare ; `0.1` = 10 %, `0` = aucune, `1` = toujours tenter. Une famille peut la remplacer avec son propre `rareChance`.
- `tribalBelow` : limite exclusive pour les camps et profils tribaux. À 500 habitants, ils sont exclus avec cette configuration. Une population inconnue n’autorise pas un camp.
- `unknownProfile` : famille utilisée quand base et nom sont inconnus. La famille générique utilise une courte liste explicite par climat, pas toutes les cultures humaines du catalogue.

## Exemple européen : Bastide reste rare

Remplacer `profiles.French` par cette configuration :

```json
"French": {
  "language": "french",
  "primary": { "european-organic": 1 },
  "rareChance": 0.1,
  "rare": {
    "bastide": { "weight": 1, "when": { "climates": ["temperate", "mediterranean"], "reliefs": ["flat", "valley", "mixed"] } },
    "flemish-cloth-town": { "weight": 1, "when": { "climates": ["temperate", "wetland"], "reliefs": ["flat", "valley", "mixed"] } }
  }
}
```

En plaine tempérée, les deux variantes sont éligibles : environ **90 % European, 5 % Bastide, 5 % Flemish**. Si seule Bastide est éligible : environ **90 % European, 10 % Bastide**. Si aucune ne l’est : **100 % European**.

Pour rendre Bastide trois fois plus probable que Flemish **dans le groupe rare**, passer son `weight` à `3`. La part rare totale reste à 10 %. Pour réduire toutes les variantes françaises à 2 %, passer le `rareChance` de cette famille à `0.02`.

## Exemple italien : limiter Venetian

Exemple volontairement réduit à une seule variante :

```json
"Italian": {
  "language": "italian",
  "primary": { "italian-comune": 1 },
  "rareChance": 0.1,
  "rare": {
    "venetian-lagoon": {
      "weight": 1,
      "when": {
        "coast": true,
        "climates": ["mediterranean", "wetland"],
        "reliefs": ["flat", "valley", "mixed"]
      }
    }
  }
}
```

Avec les trois conditions remplies : environ **90 % Italian Comune, 10 % Venetian**, y compris avec le type `Naval`. Côte absente, climat incompatible, relief montagneux ou donnée requise inconnue : **100 % Italian Comune** dans cet exemple. Le JSON actif conserve aussi d’autres variantes italiennes ; leur poids partage ces mêmes 10 %.

Pour exiger également une fonction portuaire FMG, ajouter `"types": ["naval"]` dans `when`. Les conditions côte, climat et relief restent nécessaires.

## Plusieurs cultures principales

```json
"primary": { "european-organic": 4, "italian-comune": 1 }
```

Ce groupe contient 80 % European et 20 % Italian. Avec 10 % de variantes rares éligibles, les proportions finales attendues deviennent 72 %, 18 % et 10 % de variantes. Les poids sont relatifs, pas des pourcentages ; un poids nul désactive une entrée. Garder au moins une principale de poids positif et non désactivée. Une famille sans principale utilisable ne tire pas de variante en remplacement.

`primaryByClimate` remplace entièrement `primary` pour le climat concerné. Sans climat connu ou sans entrée correspondante, `primary` reste actif. `smallPrimary`, lorsqu’il existe et que la population est connue sous le seuil tribal, prend la priorité sur les deux.

```json
"primary": { "european-organic": 1 },
"primaryByClimate": {
  "desert": { "medina": 3, "persian": 1 },
  "nordic": { "norse-ringfort": 1 }
}
```

Les principales expriment une identité régionale ; elles ne sont pas filtrées par un habitat caché. Leur adaptation éventuelle au climat est celle que l’on écrit explicitement dans `primaryByClimate`.

## Peuples fantasy

```json
"Dwarven": {
  "fantasy": true,
  "language": "dwarven",
  "primary": { "dwarven": 1 },
  "rareChance": 0.1,
  "rare": { "duergar-hold": { "weight": 1 } }
}
```

Ici : environ 90 % Dwarven, 10 % Duergar. Le peuple reste dans ce profil quels que soient le climat ou les types FMG, y compris `Nomadic` et `Hunting`. Pour une correspondance stricte, définir `rareChance` à `0` ou supprimer `rare`.

Le profil `Elven` utilise actuellement **`gnomish` comme principale**, avec `wizard-city` comme variante réservée aux capitales. `elven` reste dans `disabledCultures` à cause de son coût de génération en aperçu. Pour le réactiver, il faudrait à la fois le retirer de cette liste et modifier la principale ; le désactiver seul ne sélectionne aucun remplacement implicite.

`Draconic` a intentionnellement `"primary": {}` : aucune culture MU automatique n’est revendiquée pour ce peuple. Un choix explicite MU reste possible.

## Conditions disponibles dans `rare.*.when`

Toutes les propriétés sont combinées avec **ET**. Les éléments d’une même liste sont combinés avec **OU**. Une propriété absente n’impose aucune restriction. Une propriété présente exige une donnée connue et correspondante, même pour `false`.

| Propriété | Valeur JSON | Effet |
| --- | --- | --- |
| `climates` | `["mediterranean", "wetland"]` | Climat local calculé depuis le biome, la température, la pluie et l’altitude. |
| `reliefs` | `["flat", "valley"]` | Relief calculé de l’import. Le bourg exporté produit généralement `flat`, `hills`, `mountains` ou `valley`. |
| `types` | `["naval", "lake"]` | Au moins un des deux types FMG, bourg ou culture, correspond ; comparaison insensible à la casse. |
| `coast` | `true` | Côte effective ou port, selon les données de l’import. Un port lacustre peut compter comme côtier. |
| `lake` | `true` | Présence d’un lac indiquée par la source. |
| `capital` | `true` | Capitale déclarée. |
| `populationBelow` | `2000` | Population connue strictement inférieure à cette valeur. |

Climats reconnus : `arctic`, `nordic`, `continental`, `temperate`, `mediterranean`, `desert`, `steppe`, `savanna`, `tropical`, `wetland`, `alpine`.

L’import `.map` transmet actuellement la famille, les types, la graine, la population et le statut de capitale au sélecteur. Il ne transmet pas le climat, le relief ou le littoral : les variantes exigeant ces informations y restent désactivées. Le CSV et les liens simples ont eux aussi moins de contexte qu’un export `fmg-burg-v1`. La même famille et la même graine produisent le même résultat **à contexte égal** ; des mesures supplémentaires peuvent autoriser des variantes.

## Camps et petits peuplements

```json
"nomadic": {
  "default": "nomad-camp",
  "byClimate": {
    "arctic": "siberian-camp",
    "nordic": "siberian-camp",
    "savanna": "kraal",
    "tropical": "kraal"
  }
}
```

Cette exception concerne uniquement les familles humaines explicitement `Nomadic`, avec population connue sous `tribalBelow`. Elle ne passe pas par le tirage rare. Les grandes villes nomades et les petits bourgs `Hunting` utilisent normalement leur profil de famille. Les cultures de `tribalCultures` sont exclues des principales et variantes si le bourg atteint le seuil ou si la population est inconnue.

## Autres sections et application

- `cultureNames` : alias des noms FMG prédéfinis vers une famille, par exemple `"tallian": "Italian"`.
- `baseAliases` : variantes de noms de bases, par exemple `"spanish": "Castillian"`. Écrire les clés en minuscules sans accents.
- `language` dans chaque profil : langue des toponymes, distincte du choix architectural. `culture.base` peut être un nom de base ou son indice FMG ; un indice numérique de culture sans table de cultures ne permet pas de retrouver sa base.
- `biomes` : tableau indexé par l’identifiant du biome FMG, utilisé pour calculer le climat.
- `disabledCultures` : exclusion commune au sélecteur et au choix de culture de l’iframe. La sélection manuelle du studio garde ses propres possibilités.
- `density.minimum` et `density.maximum` fixent la plage de densité (0,7 à 1 par défaut) tirée selon la graine pour les villes non fortifiées sous le seuil `density.smallTownBelow` (2 000 habitants par défaut). Les probabilités culturelles sont indépendantes.

La configuration complète de chaque famille est dans `profiles` du [JSON actif](../web/src/v2/externalCity/fmgCultureMapping.json). Les identifiants MU utilisables figurent dans [cityCodeDefaults.json](../web/src/v2/cityCodeDefaults.json), avec leurs libellés dans le [catalogue](https://magna-urbis.org/scientific/catalogue-architecture-fr.html).

Le fichier référence son schéma local via `$schema` pour les suggestions et erreurs de saisie dans un éditeur compatible. Après modification, depuis `web/` :

```sh
npx vitest run tests/fmgCultureMapping.test.ts
npm run typecheck
npm run build:v2
```

Ce test vérifie les familles, les identifiants MU, les poids et les probabilités de la configuration. Les tests de régression du sélecteur (`tests/v2/externalCityAzgaar.test.ts`, `tests/v2/fmgCultureSelection.test.ts` et `tests/fmgPrimaryCultures.test.ts`) contrôlent aussi les fréquences livrées ; adapter leurs assertions si ces probabilités sont volontairement changées. La reconstruction embarque le JSON dans l’application ; une application installée doit être reconstruite et redistribuée pour recevoir le réglage. Les projets déjà enregistrés avec une culture explicite conservent ce choix.
