# Occupation du sol par biome, culture et style — note de conception

Traduction française de `docs/LANDUSE_BY_BIOME_CULTURE_DESIGN.md` (la version anglaise fait foi).

Statut : validée par le propriétaire le 2026-12-11, avec les ajouts ci-dessous (décisions du propriétaire). LU-1, LU-2 et le système de pâturage sont implémentés ; LU-3 à LU-5 restent à faire. Lot L-1 de `docs/TODO_P0_P1_PLAN.md`.

## Objectif

La campagne doit dire où et qui : un openfield franc, un bocage breton, une oasis du Nil, des rizières javanaises et un campement mongol de steppe ne doivent pas partager une même recette d'occupation du sol avec une autre palette. Trois axes, gardés séparables :

- **Le biome / climat** décide de ce que la terre peut porter (les classes et leurs parts).
- **La culture** décide de la façon dont les gens la divisent et la travaillent (formes des champs, motifs, formes de fermes, clôtures).
- **Le style** décide de la façon dont chaque classe est dessinée (des données par style, jamais un nouveau générateur).

## Ce qui existe aujourd'hui

| Pièce | Où | Piloté par |
| --- | --- | --- |
| Raster des classes : champ, prairie, pâture, forêt, verger, jardin, marais, communaux, clos | `landuse/rural.rs` (passe des classes), `mod.rs::biome_kind` | pente, sol, proéminence, eau, coût de trajet ; branches climatiques codées en dur (désert, forêt/tropical, froid/steppe, Outreterre) |
| Budget de cultures et exploitations | `allocation.rs`, `rural.rs::holding_ha`, `claim_holdings` | population, `cropSurplus`, `farmlandShare` ; exploitation de 12 ha, 6 ha en climat froid, 4 ha dans l'Outreterre |
| Aptitude, oasis | `suitability.rs` (`fresh_supply`, germes d'oasis) | climat aride, eau douce fiable |
| Découpage des champs (quartiers, lanières, clos, tournières) | `fields.rs` | `regular` (villes planifiées), pente et direction des routes ; mêmes règles pour toutes les cultures |
| Formes de fermes | `farms.rs::farm_type` + `urban/catalogue.json` `cultures.*.types` | poids de la culture × affinité du site (vierkanthof, longère, masseria, einhaus…) |
| Repères côté ville | urbain : `terrace-field`, `chinampa`, `cornfield`, `garden-bed`, `orchard` | la culture, mais seulement dans l'emprise des villes |
| Rendu | vectoriel : `render/cartography/landuse.ts`, `farmsteads.ts` ; GPU : `ground/modules/occupation.glsl`, `landHolding.glsl`, `crops.glsl` | type de classe + encre de palette, textures de brosse, teinte de culture par exploitation |

## Manques

1. Les branches climatiques sont du code (`biome_kind`, passe des classes), pas des données : ajouter un biome oblige à modifier le Rust à trois endroits.
2. La culture n'atteint jamais les champs : largeur des lanières, taille des champs, clôture (openfield / bocage / murets de pierre / aucune) et règles d'orientation sont partout les mêmes. `fields.rs` ne connaît que `regular`.
3. Classes manquantes : **rizière** (terrasses inondées, diguettes), **terrasse** (champs en courbes de niveau sur les pentes, pas seulement en ville), **vigne / oliveraie** (cultures en rangs distinctes du verger), **palmeraie d'oasis**, **transhumance / pâturage de steppe** (saisonnier, sans clôture), **brûlis / essartage** (clairières tropicales en forêt), **huerta irriguée** (canaux), **exploitation des roselières / marais salants**.
4. Le sol des fermes et les champs étaient liés aux cellules : les trous et limites des fermes suivaient le raster (corrigé en L-1, voir plus bas) ; les parts de chaque classe ne sont pas réglables par biome.
5. Styles : le parchemin et la carte peinte ont une encre/brosse par classe ; une rizière ou une terrasse serait aujourd'hui rendue comme un simple champ.

## Proposition

### Tables de données (pas de code par biome ou par culture)

- `landuse/biomes.json` : par famille de biome/climat — parts des classes (champ, prairie, pâture, verger, jardin, bois conservé, communaux), classes spéciales permises (rizière, terrasse, vigne, olivier, palmier, brûlis, huerta), seuils d'aptitude (pente maximale des champs/pâtures, besoin en eau douce), taille d'exploitation, part de jachère.
- `urban/catalogue.json` `cultures.*.landuse` (étend l'entrée existante de la culture) : système de champs (`open-strips`, `enclosed-closes`, `bocage`, `irregular-blocks`, `grid`, `contour-terraces`, `paddy-cascade`, `none`), fourchettes de largeur et de longueur des lanières (m), type de clôture (haie, muret de pierre, fossé, aucune), règle d'orientation des champs (route, pente, cardinale, rivière), classes spéciales préférées et leur poids, mode de pâturage (clôturé, commun, transhumant).
- Les parts se résolvent en biome × culture : le biome dit ce qui est possible, la culture choisit parmi le possible. Une culture placée hors de son biome d'origine garde son système de champs mais seulement les classes que le biome permet.

### Code (une fois, générique)

- La passe des classes lit la table des biomes au lieu de branches ; `biome_kind` devient une recherche dans la table plus les règles des classes spéciales ci-dessous.
- `fields.rs` prend un `FieldSystem` de la culture (largeur des lanières, longueur, clôture, orientation) au lieu de `regular` seul.
- Nouveaux placements génériques : **terrasses** (bandes en courbes de niveau sur les pentes dans la plage `terrace` ; réutilise le tracé redressé des courbes de niveau), **rizières** (cascade de bassins de niveau le long des pentes faibles près de l'eau, diguettes comme tournières), **cultures en rangs** (vigne/olivier : géométrie de verger avec direction et espacement des rangs), **oasis** (germes d'oasis existants → palmeraie + mosaïque de jardins), **brûlis** (trous de 1 à 4 ha dans la forêt, d'âges variés).
- Toutes les tailles et tous les bruits en mètres, indépendants de la cellule de la carte (règle gardée de L-1).

### Par famille de biome / culture (premier contenu des tables)

| Famille | Classes et parts | Système de champs | Formes de fermes |
| --- | --- | --- | --- |
| Tempérée occidentale (franque, germanique) | champs 45–60 %, prairie dans les plaines inondables, bois conservé sur les pentes | lanières d'openfield en quartiers ; variante bocagère pour les cultures atlantiques | fermes à cour, longère, haufenhof |
| Méditerranéenne (romaine, grecque, ibérique, levantine) | champs 30 %, olivier/vigne 20 %, terrasses sur les pentes, communaux de garrigue | blocs irréguliers, murets de pierre, terrasses | masseria, cour |
| Aride / désert (égyptienne, perse, berbère) | champs seulement là où `fresh_supply` ; palmeraies d'oasis ; huerta le long des canaux | petites parcelles irriguées, grille le long des canaux | maison à cour, enclos muré |
| Mousson / riz tropical (khmère, javanaise, Chine du Sud) | rizières 40–60 % sur les terres basses et les terrasses, mosaïque de jardins, brûlis en forêt | cascade de rizières, terrasses en courbes de niveau | maison sur pilotis, enclos |
| Steppe / nomade (mongole, scythe) | pâture et communaux de steppe 80 %, presque pas de champs | aucun (pâturage transhumant) | campements de yourtes, enclos |
| Froide / boréale (nordique, slave du Nord) | petits champs 15 %, prairies de fauche, bois dominant | petits clos irréguliers | einhaus, maison longue |
| Mésoaméricaine (maya, aztèque) | milpa sur brûlis, chinampas près des lacs, terrasses | blocs irréguliers, grille de chinampas | enclos |
| Outreterre | lits fongiques, sol de caverne (existe) | inchangé | inchangé |

Les valeurs exactes par culture vont dans les tables, réglées sur la grille de débogage.

### Styles

Chaque classe reçoit une entrée de style (données dans les tables de palette/style, pas du code) : encre de remplissage, motif ou brosse, direction des rangs/bandes depuis le `strip_angle` de la zone, bord (haie, muret, diguette) dessiné selon le type de clôture. Satellite/GPU : un matériau par nouvelle classe dans `occupation.glsl` (rizière = aplat teinté d'eau avec diguettes, terrasse = bandes en courbes de niveau, vigne/olivier = texture en rangs) ; parchemin/carte peinte : hachure ou brosse par classe ; cadastre/topographique : teinte plate plus trait de clôture. Une classe sans entrée de style retombe sur sa classe parente (rizière → champ) seulement comme valeur par défaut déclarée de cette table de style, pas comme un chemin de code.

## Plan des lots

1. **LU-1 Tables** — déplacer les branches climatiques de la passe des classes et `holding_ha` dans `biomes.json` ; même sortie (prises de vue avant/après sur la grille de débogage).
2. **LU-2 Systèmes de champs** — entrées `landuse` des cultures, `FieldSystem` dans `fields.rs` (lanières, clos, bocage, irrégulier, grille) ; planche avant/après sur 6 cultures.
3. **LU-3 Terrasses et rizières** — terrasses en courbes de niveau et cascades de rizières, avec leur rendu dans tous les styles.
4. **LU-4 Cultures en rangs, oasis, brûlis, huerta** — vigne/olivier, palmeraies, trous de brûlis, parcelles irriguées.
5. **LU-5 Entrées de style** — données de style par classe pour tous les styles ; contrôle sur le render board, aucune régression de performance.

## Décisions du propriétaire (2026-12-11)

- **Plus complexe, diversifié au hasard.** Chaque recette biome × culture varie selon la graine : les parts sont modulées par région (bruit de basse fréquence, environ 2,6 km) et chaque région de champs tire son système de champs parmi ceux de la culture, si bien qu'une culture surtout d'openfield a tout de même quelques clos et quelques vignes là où le site s'y prête. Le maraîchage, les oliveraies, les oasis et les spécialités du même genre sont des classes, pas des palettes.
- **Le bétail : il faut des pâtures.** Le pâturage est un vrai système (ci-dessous), avec des parts qui suivent le modèle agricole (cultures pastorales surtout en pâturage, polyculture-élevage, cultures arables).
- **Outreterre (lot ultérieur).** Deux classes de fantasy héroïque, aux noms génériques : des futaies de champignons géants exploitées comme bois d'œuvre et des cavernes de lichens et de mousses pâturées par des troupeaux souterrains, et en option des viviers de poissons aveugles dans les lacs souterrains (ci-dessous).

## Tables (implémentées, LU-1 et LU-2)

Toutes les tables sont du JSON intégré à la compilation.

- `rust/crates/core/src/landuse/biomes.json` (lu par `landuse/profile.rs` `Biome::of(biome, climate)`) : les familles de climat (`temperate`, `desert`, `steppe`, `cold` : poids de l'exposition, préférence des cultures, classe des terrains raides, pentes boisées, possibilité pour les champs d'ouvrir les bois, vergers sans irrigation, biais des clos, cultures seulement irriguées, sol des pâtures sèches), les biomes (climat imposé, taille d'exploitation, classes des accotements, bois sauvage au-delà de la portée de travail, largeur de rivière des prairies riveraines, règle des bois naturels, règle souterraine des jardins de caverne ; `underdark-caverns` est `like: underdark`), les tailles d'exploitation (12 ha, 6 ha pour une saison courte, 4 ha sous terre) et les **zones** : les classes spéciales que chaque zone climatique (`options.climate`, sinon le biome) permet, en multiplicateur du poids de la culture. Cela remplace `mod.rs::biome_kind`, les branches climatiques de la passe des classes et de la couverture naturelle, `holding_ha`, `meadow_river_width` et l'énumération `Climate`.
- `rust/crates/core/src/landuse/farming.json` : les **modèles** agricoles (`arable`, `mixed`, `horticultural`, `pastoral`, `foraging` : part du budget de cultures gardée en cultures, poids du pâturage), les **modes de pâturage** (`fenced`, `common`, `transhumant`, `stall` : portée des enclos, part des communaux en lisière, part des estives, part des prairies de fauche), les **systèmes de champs** (`open-strips`, `closes`, `bocage`, `irregular-blocks`, `grid`, `contour-terraces`, `paddy-cascade`, `none` : découpage en clos ou en quartiers, échelle des parcelles, régulier, lanières, clôture, orientation, classe) et la modulation régionale.
- `urban/catalogue.json` `cultures.*.landuse`, une entrée pour chacune des 115 cultures, regroupées en 32 familles agraires (`family`) : `model`, `fieldSystems` (parts), `strip` (fourchettes de largeur et de longueur de quartier, m), `enclosure` (haie, muret, barrière, aucune), `orientation` (route, pente, cardinale, rivière), `grazing` (mode) et `special` (poids des classes, y compris celles de LU-3/LU-4, pas encore générées).
- `rust/crates/core/src/landuse/classes.json` : le contrat des classes (ci-dessous).

Même sortie : avec `options.landuseDiversity: false`, l'étape donne les mêmes octets qu'avant les tables sur les captures de rejeu (`examples/landuse_profile.rs`, `LANDUSE_OPTIONS='"landuseDiversity":false'`). La diversité est active par défaut.

## Systèmes de champs (implémentés, LU-2)

`fields.rs` prend une `Shape` (échelle des parcelles, longueur des quartiers, largeur des lanières) dans son `Context` ; les quartiers portent leur fourchette de largeur de lanières, leur classe et leur clôture. Dans `rural.rs`, chaque région de champs (après le budget de cultures) prend la culture de l'établissement le plus proche (`CultureMap`, pondéré par l'échelle de l'anneau) et tire un système parmi ses parts, modulées par le bruit régional :

- **lanières d'openfield** : quartiers découpés en lanières de la largeur de la culture (parcelles régulières sur les cartes planifiées, comme avant) ;
- **clos** : parcelles irrégulières closes avec la clôture de la culture ;
- **bocage** : clos plus petits bordés de haies ;
- **blocs irréguliers** : blocs plus grands sans clôture, sans lanières ;
- **grille** : parcelles régulières sur les axes cardinaux (centuriation, cadastres en damier) ;
- **terrasses en courbes de niveau / cascade de rizières** : clos le long des courbes de niveau dont les parcelles portent la classe `terrace` / `paddy` (géométrie de LU-3 à venir ; dessinés comme des champs d'ici là) ; comptés seulement là où la zone permet la classe ;
- **aucun** : la région est pâturée (`common-grazing`), pas labourée.

Règles d'orientation : `road` (routes, courbes de niveau sur les pentes, bruit régional : l'ancienne règle), `slope` (courbes de niveau), `cardinal`, `river` (lots partant de la rivière la plus proche). Les clos près des fermes gardent leur découpage et prennent la clôture de la culture. Le `fieldMaterial` d'un plan l'emporte toujours sur la culture.

## Système de pâturage (implémenté)

Après le budget de cultures, `landuse/diversity.rs` affine les classes de base cellule par cellule, selon la culture du lieu, la zone et le site :

| Classe | Parent | Où |
| --- | --- | --- |
| `paddock` | pâture | pâture à moins de la portée d'enclos du mode autour d'une ferme (clôturé 220 m, à l'étable 160 m, commun 110 m, transhumant 70 m) multipliée par le poids du pâturage du modèle ; aussi tout clos gardé en pâture |
| `common-grazing` | pâture | pâture extérieure au-delà de la ceinture des jardins, selon la part commune du mode ; régions du système de champs `none` |
| `summer-pasture` | pâture | pâture et communaux rudes en hauteur (quart supérieur des terres et au moins 200 m au-dessus des basses terres), selon la part d'estive du mode : la transhumance |
| `hay-meadow` | prairie | prairie dans la portée des champs, fauchée avant le pâturage, par taches d'environ un kilomètre : la part de fauche du mode multipliée par celle du modèle (arable 0,35, polyculture 0,45, horticole 0,25, pastoral 0,15, cueillette 0) ; le reste reste de la prairie pâturée |

Le **modèle agricole** module le budget de cultures (`cropShare` : pastoral 0,2, polyculture 0,85, arable 1,0), de sorte que la terre qu'une culture pastorale ne laboure pas retombe en pâture puis dans les classes de pâturage ; son poids `grazing` module la portée des enclos et les parts de pâturage. Les enclos à bétail et les paddocks dans les lots des fermes existent déjà (`farms.rs`, parcelles `paddock`, `pen`) ; la classe `paddock` rattache aux fermes le pâturage clôturé qui les entoure. **Drailles** (plus tard) : chemins reliant les communaux et les estives aux villages le long des vallées, en réutilisant le réseau des chemins de champs (`fields::connect`), seulement là où un mode transhumant ou commun a des estives.

Les cultures spéciales sont choisies par parcelle, jamais par cellule, si bien qu'elles gardent la forme des parcelles de vergers et de champs (`diversity::Specials`) : une parcelle de verger devient `vineyard` (de préférence en exposition ensoleillée) ou `olive` ; une parcelle de champ sur une pente ensoleillée devient `vineyard`, et une parcelle de champ près de la ville (1,6 × la ceinture des jardins) ou de l'eau devient `market-garden`, à côté des jardins de la ville, qui restent. Chacune selon le poids de la culture multiplié par ce que la zone permet, regroupée par un bruit régional d'environ un kilomètre.

## Contrat des classes (implémenté)

`classes.json` liste chaque identifiant de classe avec son parent ; les classes de base sont les huit que les styles dessinent aujourd'hui (champ, prairie, pâture, forêt, verger, jardin, marais, communaux).

| Classe | Parent | Générée |
| --- | --- | --- |
| hay-meadow | meadow | oui |
| paddock, common-grazing, summer-pasture | pasture | oui |
| vineyard, olive | orchard | oui (géométrie de verger jusqu'à LU-4) |
| palm-garden | orchard | LU-4 (oasis) |
| market-garden | garden | oui |
| huerta | garden | LU-4 |
| terrace, paddy | field | en parcelles de clos pour l'instant ; géométrie en LU-3 |
| swidden | field | LU-4 |
| reed | marsh | LU-4 |
| fungal-grove | forest | lot Outreterre |
| lichen-grazing | commons | lot Outreterre |
| cave-fishpond | marsh | lot Outreterre |

Web : `web/src/gen/landuse/landClasses.ts` lit le même JSON ; `rust/bridge/landuseNative.ts` applique `withParentClasses` à chaque couche d'occupation du sol qu'il décode, de sorte qu'une zone d'une classe affinée a `kind` = son parent et `landClass` = la classe affinée. Chaque style dessine donc le parent jusqu'à ce que LU-5 donne à la classe sa propre entrée (et LU-5 remplace alors cette normalisation par les valeurs par défaut déclarées des tables de style).

## Classes de l'Outreterre (conception, lot ultérieur)

Ce qui existe : le biome Outreterre creuse des cavernes (`terrain/underdark.rs`) ; la règle souterraine de l'occupation du sol (`biomes.json` `caveGarden`) garde des lits fongiques (`garden` avec `cultivation: fungal`) à portée des villes des cavernes et du sol de caverne (`commons`) ailleurs ; les fermes sont des `fungal-farm` / `spore-farm` (`farms.rs`), plafonnées selon la population (`cave_farm_cap`) ; `settlements/cave_outposts.rs` place des fermes isolées et des avant-postes sur le sol praticable.

- **Fungal-grove** (parent forêt) : futaies exploitées de champignons géants, utilisées comme bois d'œuvre. Sur le sol humide de la caverne au-delà des lits fongiques, près de l'eau et loin des parois, en peuplements d'âges variés (coupes, repousses) ; dessinées comme un bois de chapeaux (données de style). Remplacent une partie du sol de caverne sauvage dans la portée de travail.
- **Lichen-grazing** (parent communaux) : cavernes de lichens et de mousses pâturées par des troupeaux souterrains (chèvres des cavernes, scarabées géants : génériques). Sur un sol large et sec dans la portée, avec des enclos rattachés aux fermes des cavernes (la logique `paddock` sous terre) et des chemins de troupeaux vers les villes.
- **Cave-fishpond** (parent marais, optionnel) : viviers de poissons aveugles dans les hauts-fonds des lacs souterrains près d'une ville : bassins endigués le long de la rive.

La zone `underdark` de `biomes.json` les permet déjà ; les cultures des cavernes (drow, duergar, myconide, terrier gobelin) portent leurs poids.

## Fait en L-1 (corrections, déjà dans le code)

- Les champs et toutes les autres classes sont découpés par les lots et les accès exacts des fermes (`rural.rs::farm_cuts`) ; la bordure raster autour des fermes est d'abord remplie avec la classe la plus proche, si bien qu'aucune tache nue autour des fermes ne grandit avec la carte.
- Les limites de classes à côté de l'eau présente seulement dans le raster sont redressées comme les autres (pas d'escalier le long des rives).
- La déformation des limites est métrique (3 m, longueurs d'onde de 90 m / 34 m) au lieu de suivre la cellule (jusqu'à 30 m sur 2,5 cellules), si bien que limites et trous ont le même aspect à toutes les tailles de carte.
