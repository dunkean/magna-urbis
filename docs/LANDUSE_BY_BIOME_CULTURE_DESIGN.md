# Land use by biome, culture and style — design note

Status: proposal, 2026-12-11. The owner validates it before any code. Lot L-1 of `docs/TODO_P0_P1_PLAN.md`.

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

## Lot plan

1. **LU-1 Tables** — move the climate branches of the class pass and `holding_ha` into `biomes.json`; same output (shots before/after on the debug grid).
2. **LU-2 Field systems** — culture `landuse` entries, `FieldSystem` in `fields.rs` (strips, closes, bocage, irregular, grid); before/after sheet over 6 cultures.
3. **LU-3 Terraces and paddies** — contour terraces and paddy cascades, with their render in every style.
4. **LU-4 Row crops, oases, swidden, huerta** — vineyard/olive, palm gardens, swidden holes, irrigated plots.
5. **LU-5 Style entries** — per-class style data for all styles; render board check, no perf regression.

## Done in L-1 (bug fixes, already in code)

- Fields and every other class are cut by the exact farm lots and drives (`rural.rs::farm_cuts`); the raster rim around farms is refilled with the nearest class first, so no bare patch around farms grows with the map.
- Class limits beside raster-only water are straightened like the others (no staircase along shores).
- The limit warp is metric (3 m, 90 m / 34 m wavelengths) instead of following the cell (up to 30 m on 2.5 cells), so limits and holes look the same at every map size.
