# Land use by biome, culture and style — design note

Status: validated by the owner on 2026-12-11, with the additions below (owner decisions). LU-1 to LU-5 and the grazing system are implemented. Lot L-1 of `docs/TODO_P0_P1_PLAN.md`. French translation: `docs/LANDUSE_BY_BIOME_CULTURE_DESIGN_FR.md`.

## Goal

The countryside should tell where and who: a Frankish open field, a Breton bocage, a Nile oasis, Javanese paddies and a Mongol steppe camp must not share one land-use recipe with a different palette. Three axes, kept separable:

- **Biome / climate** decides what the land can carry (classes and their shares).
- **Culture** decides how people divide and work it (field shapes, patterns, farm forms, enclosures).
- **Style** decides how each class is drawn (data per style, never a new generator).

## What exists today

| Piece | Where | Driven by |
| --- | --- | --- |
| Class raster: field, meadow, pasture, forest, orchard, garden, marsh, commons, close | `landuse/rural.rs` (class pass), `mod.rs::biome_kind` | slope, soil, prominence, water, travel cost; hard-coded climate branches (desert, forest/tropical, cold/steppe, underdark) |
| Crop budget and holdings | `allocation.rs`, `rural.rs::holding_ha`, `claim_holdings` | population, `cropSurplus`, `farmlandShare`; holding 12 ha, 6 ha cold, 4 ha underdark |
| Suitability, oases | `suitability.rs` (`fresh_supply`, oasis seeds) | arid climate, dependable freshwater |
| Field partition (furlongs, strips, closes, headlands) | `fields.rs` | `regular` (planned towns), slope and road direction; same rules for every culture |
| Farm forms | `farms.rs::farm_type` + `urban/catalogue.json` `cultures.*.types` | culture weights × site affinity (vierkanthof, longère, masseria, einhaus…) |
| Town-side landmarks | urban: `terrace-field`, `chinampa`, `cornfield`, `garden-bed`, `orchard` | culture, but only inside town extents |
| Render | vector: `render/cartography/landuse.ts`, `farmsteads.ts`; GPU: `ground/modules/occupation.glsl`, `landHolding.glsl`, `crops.glsl` | class kind + palette ink, brush textures, crop tone per holding |

## Gaps

1. Climate branches are code (`biome_kind`, class pass), not data: adding a biome means editing Rust in three places.
2. Culture never reaches the fields: strip width, field size, enclosure (open field / bocage / stone walls / none), and orientation rules are the same everywhere. `fields.rs` only knows `regular`.
3. Missing classes: **paddy** (flooded terraces, bunds), **terrace** (contour fields on slopes, not only in towns), **vineyard / olive grove** (row crops distinct from orchard), **oasis palm garden**, **transhumance / steppe grazing** (seasonal, unfenced), **slash-and-burn / swidden** (tropical clearings in forest), **irrigated huerta** (canals), **reed / salt marsh exploitation**.
4. Farm ground and fields were cell-bound: farm holes and limits followed the raster (fixed in L-1, see below); the shares of each class are not tunable per biome.
5. Styles: parchment and painted map have one ink/brush per class; a paddy or a terrace would currently render as a plain field.

## Proposal

### Data tables (no code per biome or culture)

- `landuse/biomes.json`: per biome/climate family — class shares (field, meadow, pasture, orchard, garden, wood kept, commons), allowed special classes (paddy, terrace, vineyard, olive, palm, swidden, huerta), suitability thresholds (field/pasture max slope, freshwater need), holding size, fallow share.
- `urban/catalogue.json` `cultures.*.landuse` (extends the existing culture entry): field system (`open-strips`, `enclosed-closes`, `bocage`, `irregular-blocks`, `grid`, `contour-terraces`, `paddy-cascade`, `none`), strip width and length range (m), enclosure kind (hedge, stone wall, ditch, none), field orientation rule (road, slope, cardinal, river), preferred special classes and their weight, grazing mode (fenced, common, transhumant).
- Shares resolve as biome × culture: biome says what is possible, culture picks among the possible. A culture placed outside its home biome keeps its field system but only the classes the biome allows.

### Code (once, generic)

- Class pass reads the biome table instead of branches; `biome_kind` becomes a table lookup plus the special-class rules below.
- `fields.rs` takes a `FieldSystem` from the culture (strip width, length, enclosure, orientation) instead of `regular` only.
- New generic placements: **terraces** (contour bands on slopes within `terrace` range; reuse the straightened contour tracing), **paddies** (cascade of level basins along low slopes near water, bunds as headlands), **row crops** (vineyard/olive: orchard geometry with row direction and spacing), **oasis** (existing oasis seeds → palm garden + garden mosaic), **swidden** (forest holes of 1–4 ha at varied ages).
- All sizes and noise in metres, independent of the map cell (rule kept from L-1).

### Per biome / culture family (first table content)

| Family | Classes and shares | Field system | Farm forms |
| --- | --- | --- | --- |
| Temperate western (Frankish, Germanic) | fields 45–60 %, meadow on floodplains, wood kept on slopes | open strips in furlongs; bocage variant for Atlantic cultures | courtyard farms, longère, haufenhof |
| Mediterranean (Roman, Greek, Iberian, Levantine) | fields 30 %, olive/vineyard 20 %, terraces on slopes, garrigue commons | irregular blocks, stone walls, terraces | masseria, courtyard |
| Arid / desert (Egyptian, Persian, Berber) | fields only where `fresh_supply`; oasis palm gardens; huerta along canals | small irrigated plots, grid along canals | courtyard house, walled compound |
| Monsoon / tropical rice (Khmer, Javanese, Chinese south) | paddies 40–60 % on low ground and terraces, garden mosaic, swidden in forest | paddy cascade, contour terraces | stilt house, compound |
| Steppe / nomadic (Mongol, Scythian) | pasture and steppe commons 80 %, almost no fields | none (transhumant grazing) | ger camps, pens |
| Cold / boreal (Norse, Slavic north) | small fields 15 %, hay meadows, wood dominant | small irregular closes | einhaus, longhouse |
| Mesoamerican (Maya, Aztec) | milpa swidden, chinampas near lakes, terraces | irregular blocks, chinampa grid | compound |
| Underdark | fungal beds, cave floor (exists) | unchanged | unchanged |

Exact values per culture go into the tables, tuned on the debug grid.

### Styles

Each class gets a style entry (data in the palette/style tables, not code): fill ink, pattern or brush, row/stripe direction from the area's `strip_angle`, edge (hedge, wall, bund) drawn from the enclosure kind. Satellite/GPU: one material per new class in `occupation.glsl` (paddy = water-tinted flat with bunds, terrace = contour banding, vineyard/olive = row texture); parchment/painted map: hatch or brush per class; cadastre/topographic: flat tint plus enclosure line. A class without a style entry falls back to its parent class (paddy → field) only as the declared default of that style table, not as a code path.

**Implemented (LU-5).** One table, `web/src/render/style/landClasses.ts`, holds each refined class's look: label (EN/FR), map tint (the parent's resolved land colour mixed toward a hue, so seasons, biomes and user colours carry over; season inks `lc-<class>` in `seasonPalette.ts`), hatch (ink, spacing, width, alpha, crossed for dots and beds, turned a quarter for reeds), fence flag (paddocks), and GPU ground material (albedo and its mix over the parent, mark, ink, period, width, strength). Each palette declares `landClasses` (`landClassStyle({ hatch, outline })` or `PARENT_LAND_CLASSES`): the classes it lists take their own look, the others keep their parent's.

- Satellite, Satellite 2 and the Painted map: `ui/landDetail.ts landClassRaster` rasterises the class areas into a byte grid (1 + class index, 0 none; cell 2 m or more, side 2048 at most), passed as the ground input `landClass` (`r8ui`, nearest texel, no mips). `ground/modules/landClass.glsl` repaints the parent's share (`occPaint`, `paintedGround`) with the class tint and its mark: rows (vineyard), dots (olive, palm, fungal grove), contour bands (terrace), bunds (paddy, cave fishpond), beds (market garden, huerta), mown swathes (hay meadow), tufts (grazing classes), burnt patches (swidden), reed strokes, a fence along the class edge (paddock). Marks follow the holding's row angle, fade to their mean as the footprint nears their period and lean to bare ground out of season.
- Parchment and Illuminated: class tint plus hatches as world stripes (`fillStripes`) by row direction (`scene.ts` layers `lc-<class>` and `lc-<class>-h<degrees>`); hatched classes drop the parent's symbols and furrows.
- Atlas, Plain (classic), Minimal and Illustration (colour): flat class tint. Cadastre and Topographic: tint plus the area outline in the hedge ink. Engraving, Blueprint, Night and Illustration (ink): every class keeps its parent's look.
- The legend lists the classes a style draws. Vector sheets keep fungal groves in the forest painters (forest look).
- Known limits: orchard crowns still stand on vineyards on Satellite (occupation class 4 from `ui/forestOccupation.ts`); the underdark classes are not drawn by the cavern ground family; the GPU paddock fence follows the class raster's cells.

## Lot plan

1. **LU-1 Tables** — move the climate branches of the class pass and `holding_ha` into `biomes.json`; same output (shots before/after on the debug grid).
2. **LU-2 Field systems** — culture `landuse` entries, `FieldSystem` in `fields.rs` (strips, closes, bocage, irregular, grid); before/after sheet over 6 cultures.
3. **LU-3 Terraces and paddies** — contour terraces and paddy cascades, with their render in every style.
4. **LU-4 Row crops, oases, swidden, huerta** — vineyard/olive, palm gardens, swidden holes, irrigated plots.
5. **LU-5 Style entries** — per-class style data for all styles; render board check, no perf regression (implemented, see Styles).

## Owner decisions (2026-12-11)

- **More complex, randomly diversified.** Each biome × culture recipe varies by seed: shares are jittered per region (low-frequency noise, about 2.6 km) and each field region draws its field system among the culture's, so a mostly open-field culture still has some closes and a few vineyards where the site suits. Market gardening, olive groves, oases and similar specialities are classes, not palettes.
- **Livestock: pastures are needed.** Grazing is a real system (below), with shares that follow the agricultural model (pastoral cultures mostly grazing, mixed farming, arable).
- **Underdark (later lot).** Two heroic-fantasy classes, generic names: giant-fungus timber groves and lichen/moss grazing caverns with underground herds, optionally blind-fish ponds in underground lakes (below).

## Tables (implemented, LU-1 and LU-2)

All tables are JSON embedded at build time.

- `rust/crates/core/src/landuse/biomes.json` (read by `landuse/profile.rs` `Biome::of(biome, climate)`): the climate families (`temperate`, `desert`, `steppe`, `cold`: exposure weight, crop preference, class of steep ground, wooded slopes, whether fields may open woods, rainfed orchards, close bias, irrigated-only crops, dry pasture soil), the biomes (climate override, holding size, verge classes, wild wood beyond the working reach, riverside meadow river width, natural wood rule, underground cave-garden rule; `underdark-caverns` is `like: underdark`), the holding sizes (12 ha, 6 ha for a short season, 4 ha underground) and the **zones**: the special classes each climate zone (`options.climate`, else the biome) allows, as a multiplier of the culture weight. This replaces `mod.rs::biome_kind`, the climate branches of the class pass and natural cover, `holding_ha`, `meadow_river_width` and the `Climate` enum.
- `rust/crates/core/src/landuse/farming.json`: agricultural **models** (`arable`, `mixed`, `horticultural`, `pastoral`, `foraging`: share of the crop budget kept as crops, weight of grazing), **grazing modes** (`fenced`, `common`, `transhumant`, `stall`: paddock reach, common fringe share, summer pasture share, hay meadow share), **field systems** (`open-strips`, `closes`, `bocage`, `irregular-blocks`, `grid`, `contour-terraces`, `paddy-cascade`, `none`: closed or furlong partition, parcel scale, regular, strips, boundary, orientation, class) and the regional jitter.
- `urban/catalogue.json` `cultures.*.landuse`, one entry for each of the 115 cultures, grouped in 32 agrarian families (`family`): `model`, `fieldSystems` (shares), `strip` (width and furlong length ranges, m), `enclosure` (hedge, wall, fence, none), `orientation` (road, slope, cardinal, river), `grazing` (mode) and `special` (class weights, including the LU-3/LU-4 classes, which are not generated yet).
- `rust/crates/core/src/landuse/classes.json`: the class contract (below).

Same output: with `options.landuseDiversity: false` the stage gives the same bytes as before the tables on the replay captures (`examples/landuse_profile.rs`, `LANDUSE_OPTIONS='"landuseDiversity":false'`). Diversity is on by default.

## Field systems (implemented, LU-2)

`fields.rs` takes a `Shape` (parcel scale, furlong length, strip width) in its `Context`; furlongs carry their strip width range, class and boundary. In `rural.rs`, each field region (after the crop budget) takes the culture of the nearest settlement (`CultureMap`, weighted by ring scale) and draws a system from its shares, jittered by the regional noise:

- **open strips**: furlongs cut into strips of the culture's width (regular parcels on planned maps, as before);
- **closes**: enclosed irregular plots with the culture's boundary;
- **bocage**: smaller hedged closes;
- **irregular blocks**: larger unenclosed blocks, no strips;
- **grid**: regular parcels on the cardinal axes (centuriation, survey grids);
- **contour terraces / paddy cascade**: closes along the contours whose parcels carry the class `terrace` / `paddy` (geometry of LU-3 to come; drawn as field until then); counted only where the zone allows the class;
- **none**: the region is grazed (`common-grazing`), not tilled.

Orientation rules: `road` (roads, contours on slopes, regional noise: the former rule), `slope` (contours), `cardinal`, `river` (lots running back from the nearest river). The closes by the farms keep their partition and take the culture's boundary. A plan's `fieldMaterial` still wins over the culture.

## Grazing system (implemented)

After the crop budget, `landuse/diversity.rs` refines the base classes cell by cell, by the culture of the place, the zone and the site:

| Class | Parent | Where |
| --- | --- | --- |
| `paddock` | pasture | pasture within the mode's paddock reach of a farm (fenced 220 m, stall 160 m, common 110 m, transhumant 70 m) times the model's grazing weight; also every enclosed close kept as pasture |
| `common-grazing` | pasture | outer pasture beyond the garden belt, by the mode's common share; regions of the `none` field system |
| `summer-pasture` | pasture | pasture and rough commons on high ground (upper quarter of the land and at least 200 m above the lowlands), by the mode's summer share: transhumance |
| `hay-meadow` | meadow | meadow within the field reach, mown before grazing, in patches of about a kilometre: the mode's hay share times the model's (arable 0.35, mixed 0.45, horticultural 0.25, pastoral 0.15, foraging 0); the rest stays grazed meadow |

The **agricultural model** scales the crop budget (`cropShare`: pastoral 0.2, mixed 0.85, arable 1.0) so the land a pastoral culture does not till falls back to pasture and then to the grazing classes; its `grazing` weight scales paddock reach and grazing shares. Livestock pens and paddocks inside farm lots already exist (`farms.rs` plots `paddock`, `pen`); the `paddock` class ties the fenced grazing around them to the farms. **Drove tracks** (later): ways joining the common and summer pastures to the villages along valleys, reusing the field-way network (`fields::connect`), only where a transhumant or common mode has summer pasture.

Special crops are chosen per parcel, never per cell, so they keep the shape of orchard and field parcels (`diversity::Specials`): an orchard parcel becomes `vineyard` (sunny ground preferred) or `olive`; a field parcel on a sunny slope becomes `vineyard`, and a field parcel by the town (1.6 × the garden belt) or by water becomes `market-garden`, beside the town's own gardens, which stay. Each by the culture weight times the zone allowance, clustered by a regional noise of about a kilometre.

## Class contract (implemented)

`classes.json` lists every class id with its parent; base classes are the eight the styles draw today (field, meadow, pasture, forest, orchard, garden, marsh, commons).

| Class | Parent | Generated |
| --- | --- | --- |
| hay-meadow | meadow | yes |
| paddock, common-grazing, summer-pasture | pasture | yes |
| vineyard, olive, palm-garden | orchard | yes, with `stripAngle` and `rowSpacing` |
| market-garden | garden | yes |
| huerta | garden | yes |
| terrace, paddy | field | yes: bands or basins in `strips`, risers and bunds in `headlands` |
| swidden | field | yes, with `stage` |
| reed | marsh | yes |
| fungal-grove | forest | yes, with `stage` |
| lichen-grazing | commons | yes |
| cave-fishpond | marsh | yes: basins in `strips` |

Web: `web/src/gen/landuse/landClasses.ts` reads the same JSON; `rust/bridge/landuseNative.ts` applies `withParentClasses` to every land-use layer it decodes, so an area of a refined class has `kind` = its parent and `landClass` = the refined class. Styles draw the parent from `kind` and the class from `landClass` through their declared table (Styles, LU-5); a class a style does not list keeps its parent's look.

## Special classes (implemented, LU-3 and LU-4)

`landuse/special.rs`. After the crop budget and the grazing pass, `special::place` turns raster cells of the base classes into the site-bound classes (culture of the place × what the zone allows × site, regional noise for the shares); the budget counted them under their base class. All sizes are in metres, independent of the map cell. Off with `options.landuseDiversity: false`, like the rest of the diversity.

| Class | Where | Geometry |
| --- | --- | --- |
| `terrace` | field parcels of the `contour-terraces` system, and hillside cells (pasture, commons, grazing, steep wood within the garden belt; terraced paddies instead for rice cultures within 800 m of water) with a slope from 0.8 × the field limit up to the terrace range (1.3 × the pasture limit, 0.3–0.6), within the inner reach, for terracing cultures | parcels along the contours (system scale 0.7), each cut into **contour bands** of constant riser height (1.2–2.4 m, so 5–28 m wide, wider on gentler ground); `strips` = bands, `stripAngle` = contour direction, risers in `headlands`, `enclosure: riser`. Below a 3 % slope a terrace parcel is a plain field |
| `paddy` | field parcels of the `paddy-cascade` system, and wet meadow, hay meadow and grazing within 500 m of water on slopes under 5 %, for rice cultures | parcels along the contours (system scale 1.1, larger: the basins make the small scale), each cut into **level basins**: contour bands of 0.25–0.6 m bunds (14–55 m), split by staggered cross bunds every 28–70 m; on slopes from 6 % terraced paddies (0.8–1.5 m risers, 4–18 m bands, cross bunds 40–90 m); on level ground a plain grid along the parcel. Basins in `strips`, bunds in `headlands`, `enclosure: bund` |
| `vineyard`, `olive`, `orchard`, `palm-garden` | per parcel (`diversity::Specials`), palm gardens where the zone allows them | `stripAngle` = row direction (contours on slopes, roads elsewhere), `rowSpacing` (m): vineyard 1.6–2.6, orchard 6–9, olive 7–12, palm garden 7–10 |
| `palm-garden` (oasis) | orchard and garden cells at a spring or lake outlet of an arid map (`suitability::fresh_supply` = 2): palms over a mosaic of gardens (patches of at least 110 m); date palms on part of the orchards along irrigated rivers (supply 1) by the culture's weight | planned maps: small plots of the horticulture partition |
| `huerta` | garden and field cells on irrigated river land (supply 1) or, in zones that allow it, within 220 m of water on low ground near the town, for huerta cultures | small plots (horticulture partition) |
| `swidden` | forest within the working reach of swidden cultures (tropical, savanna, forest zones), on a jittered 380 m lattice, clustered by district (1.8 km noise) | irregular clearings of 1–4 ha (9–12 cut corners) cut out of the forest areas; `stage`: `cleared`, `cropped` or `fallow` |
| `reed` | marsh within 180 m of open water inside the town's reach, by the culture's weight (0.25 when it names none) times the zone | reed beds (marsh outline) |
| drove tracks | from each summer pasture of 8 ha or more (underground: lichen grazing) down the travel cost to the first farmland, road or other track; at most 80, at least 300 m | `ways` polylines |
| `fungal-grove` | underground: cave floor within 450 m of water, below 0.8 × the pasture slope, within the working reach | areas; `stage`: `mature`, `regrowth` or `cut` |
| `lichen-grazing` | underground: cave floor round the cave farms (about 260 m, their pens) and on wide dry floor within the reach | areas, with drove tracks to the farmland |
| `cave-fishpond` | underground: marsh within 250 m of an underground lake near the towns | level basins like paddies (bands 14–30 m, cross bunds 18–40 m) |

Contour fields (`special::contour_fields`) sample the smoothed height on a local grid of a third of the band width (1–6 m, at most 9000 nodes per parcel), label each node by band and basin, trace each label with marching squares (`raster::contours`) and clip it to the parcel; adjacent basins share their vertices. Risers are the contours between two bands, cross bunds straight lines across their band. They follow the strip level of detail (`stripLod`) like the strips, nearest the focus first within a budget of 100 000 bands and basins per map (`special.contourBudgetAt` in the stats when it is reached); further parcels keep their class and row direction.

## Underdark classes (implemented in LU-4, see above)

What exists: the underdark biome carves caverns (`terrain/underdark.rs`); the land-use cave rule (`biomes.json` `caveGarden`) keeps fungal beds (`garden` with `cultivation: fungal`) within reach of the cave towns and cave floor (`commons`) elsewhere; farms are `fungal-farm` / `spore-farm` (`farms.rs`), capped per population (`cave_farm_cap`); `settlements/cave_outposts.rs` places single farms and outposts on usable floor.

- **Fungal-grove** (parent forest): harvested stands of giant mushrooms, used like timber. On damp cave floor beyond the fungal beds, near water and away from the cave walls, in stands of varied age (cut patches, regrowth); drawn as a wood of caps (style data). Replaces part of the wild cave floor within the working reach.
- **Lichen-grazing** (parent commons): lichen and moss caverns grazed by underground herds (cave goats, giant beetles: generic). On wide dry floor within reach, with pens tied to the cave farms (the `paddock` logic underground), herding tracks to the towns.
- **Cave-fishpond** (parent marsh, optional): blind-fish ponds in the shallows of underground lakes near a town: dammed basins along the shore.

The zone `underdark` in `biomes.json` already allows them; the cave cultures (drow, duergar, myconid, goblin warren) carry their weights.

## Done in L-1 (bug fixes, already in code)

- Fields and every other class are cut by the exact farm lots and drives (`rural.rs::farm_cuts`); the raster rim around farms is refilled with the nearest class first, so no bare patch around farms grows with the map.
- Class limits beside raster-only water are straightened like the others (no staircase along shores).
- The limit warp is metric (3 m, 90 m / 34 m wavelengths) instead of following the cell (up to 30 m on 2.5 cells), so limits and holes look the same at every map size.
