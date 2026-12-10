# Style architecture — inventory, target spec, exposure, migration

Current implementation entry points are documented in the [V2 display guide](../web/src/v2/display/README.md), the [live WebGL2 compositor](../web/src/render/live/README.md) and the [ground style authoring guide](GROUND_STYLE_AUTHORING.md). The inventory and milestones below describe the November design study.

Design document, 2026-11-28. Read-only study: nothing was built, run or rendered. It follows the agreed target of
[DISPLAY_AUDIT_2026-11-28.md](DISPLAY_AUDIT_2026-11-28.md) (one page V2, one renderer WebGL2, Rust for compute, ground material baked into
cached tiles, rest/captures/exports from the same compositor, roofs lit live, benches removed) and adds no framework.

Owner request: *"see the construction logic of the different styles well exposed, to work on performance and to be able to step in to change or
improve the art direction"*, with a clear engine (remove rather than add).

Tags: **[V]** verified in code at the given `file:line` (paths relative to `web/` unless they start with `rust/` or `docs/`; working tree of
2026-11-28, several of these files carry uncommitted edits by other sessions, so lines may drift by a few). **[A]** taken from the two audits,
not re-measured. **[I]** inferred or proposed.

## 0. Summary

1. A style is defined today in **about ten tables and 110 files**: the preset, the ground variant, the traits, the palette, the view table,
   the building table, the appearance resolver, the shader variant rule, three quality policies and module-level season/road state, plus
   style-id comparisons inside renderers. Nobody can read "what is parchment" in one place.
2. Target: **one data module per style** (`src/render/style/styles/<id>.ts`): the ordered layer stack, each layer's data source and WebGL2
   pass, LOD and tier rules, and the art-direction knobs. One resolver turns it into what each layer reads. Renderers receive knobs, never a
   style id.
3. Every knob declares what it invalidates (`bake`, `display`, `overlay`, `town`, `text`, `geometry`). Cache keys and the ground tile key are
   derived from that, so "sun, season, night = display only, no rebake, no compile" is a property of the data, not of scattered code.
4. Shaders: a small registry of programs with a size budget each; a style selects programs and `#define` features through the existing
   `specializeShader`. No style id in GLSL, no program above the audit's 400 k inlined characters.
5. `?debug=style` shows the live stack, per-layer cost, toggles and live knob editing with export of the edited spec; the same report feeds
   the V2 test hook and every capture.
6. Migration in eight lots; the first three change no pixel and already delete the duplicated tables.

## 1. Inventory: where a style is defined today

### 1.1 The definition tables

| Concern | Where | What it holds | Tag |
|---|---|---|---|
| Style and preset ids | `src/render/composition.ts:28-29`, `:41-42` | `StyleId` (9 looks), `PresetId` (+ `satellite-light`, `parchment-light`) | V |
| Preset values | `composition.ts:120-133` `PRESETS` | ground, contours, vegetation look, semantic land use, building look, text per style | V |
| Roads / water / town plan per look | `composition.ts:135-145` `VIEW_STYLE` | `roads: ink\|wash\|rendered`, `water: ink\|natural`, `plan`, `parcels`, `blocks` | V |
| Ground variants | `composition.ts:63-73` `GROUND_VARIANTS` | look → concrete `TerrainStyle` list (parchment: parchment, engraving, illuminated; cadastre: cadastre, watabou, blueprint; satellite: render-v2 + 7 diagnostics) | V |
| Building look → 2D style, 3D meshes | `composition.ts:237-242` `BUILDING_2D`, overridden per variant at `:307-317` | footprints / roofs / volumes; flat plans forced to footprints by variant id | V |
| Night | `composition.ts:244-245` | map-family grounds swap their whole palette for the one `night` palette; `minimal` stays day | V |
| Recipe → low-level appearance | `composition.ts:251-289` `applyComposition` | style-specific choices for Parchment trees, Topographic land use, layers, and `palette: 'terrain'` on material grounds | V |
| Ground material and traits | `src/render/terrainStyle.ts:6`, `:11-50`, `:58-77`, `:81-158` | `TerrainStyle` ids, `StyleTraits` (19 fields), five trait bases, one definition per style (palette + water ramp) | V |
| Palettes (design tokens) | `src/render/styles.ts:31-153` (`Palette`, about 90 tokens), eleven literals, `:1069` `PALETTES` | paper, inks, hypsometric stops, shade, water, land fills, textures, roads, urban, labels, frame, cartouche | V |
| Appearance resolver | `src/render/appearanceRecipe.ts:296-476` | path (`minimal`/`classic`/`composite`, `:309`), flat building inks by style id (`:351-358`), atlas/plan layer cuts (`:396-397`), 2D building style (`:399-407`), hand-written pass keys (`:424-470`) | V |
| V2 glue | `src/v2/appearance.ts:121` `resolveSettingsAppearance`, `src/v2/display/appearance.ts:46-143` `AppearancePasses.apply` | runs the nine passes whose key moved; pushes season, climate, snow relief and road ground into module state (`:55`, `:70-81`) | V |
| City contract | `src/render/cityContract.ts:23-33`, `:42-53` | display defaults; `cityGlBlockReason`: which looks send the 2D town to Canvas (urban land use, natural roads, building style, painted, night) | V |
| City draw options | `src/render/cityDrawOptions.ts:27-34`, `:42-57`, `:76-109`, `:125-147` | volume towns excluded for four looks by id; building appearance; Canvas options; 3D plan options | V |
| Town look | `src/render/city/look.ts:1-37` and `levels.ts`, `planLook.ts`, `streetLook.ts`, `buildingLook.ts`, `canopyLook.ts`, `turfLook.ts`, `farTown.ts`, `planPath.ts` | LOD limits (`levels.ts:11`), plan palettes (`planLook.ts:28`), street inks and widths, roof pans, shadows, far raster fade (`farTown.ts:16`) | V |
| Rest coverage | `src/render/city/restCoverage.ts:47-86` `townRestGaps` | 25 conditions under which the Canvas town still repaints the frame at rest | V |
| Season | `src/render/seasonPalette.ts:38`, `:45`, `:114` (module setters), `:292` `seasonPaint`, `:332` `applySeason`, `:383` `seasonalPalette`, `:472` `SeasonColorTable` | palette re-tinting, snow by altitude, crown calendar; one global season per page | V |
| Roads | `src/render/roadStyle.ts:43` `ROAD_RANK_STYLE`, `:72` `RoadStyle`, `:168-260` tones, `:272` `setRoadGround` (module state), `src/render/cartography/roads.ts:103-104`, `:177` | rank widths, ink / natural / rendered / wash painters, ground-following tones | V |
| Labels | `src/render/labelStyles.ts:40` `kindStyles`, `src/render/textLayer.ts:24` `TextSettings`, `:133-162` | per-kind size, weight, caps, symbols; family, halo, density from recipe + palette | V |
| Water | `src/render/waterStyle.ts:5-96`, `waterPalette.ts:122-228`, `waterRegime.ts`, `materialLook.ts:21-34`, `src/v2/display/waterProducts.ts:33-` | ramp stops, fresh-water tones by zone and season, GLSL of the material water; vector SVG water for ink styles | V |
| Contours | `composition.ts:54-60` `contourDrawOf`, `src/v2/display/contours.ts`, `src/render/live/contourInk.ts`, `src/render/strokes.ts:2-24` | fixed vs per-zoom set, sparse cadastre, stroke weights; drawn as an overlay plate (the ground shader's own contours are off in V2: `v2/display/groundProducts.ts:245`) | V |
| Trees | `groundProducts.ts:361-368` (paper tree symbols), `src/render/treeSymbols.ts`, `canopy.ts`, `cityGrove.ts`, `src/render/world/treesLayer.ts:578`, `treesShader.ts` | symbols in the ground shader for parchment only; procedural crowns in the material; modelled trees when tilted | V |
| Light | `src/render/terrainLighting.ts:10` (default sun 315°/45°), `src/render/roofPlaneLight.ts:12-22` (fixed NW sun for roofs), `src/render/cityMassing.ts:841`, `:845` (shadow from the north-west) | relief light is a recipe value; roof light and cast shadows are baked constants | V |
| Shader variant rule | `src/ui/terrain/variant.ts:17-26`, `:35`, `:49-65`, `src/ui/glVariants.ts:34-45` | variant = `mode . v2 . forest . brushes`; `lookMode` and `lookVariant` derive it from traits + quality + data arrival | V |
| Look → uniforms | `src/ui/terrain/lookParams.ts:121-285` | about 90 uniforms written from the look, the palette, the traits, the season module state | V |
| GLSL sources | `src/ui/terrain/gl/shaders.ts:39` `TERRAIN_FS` (58 kB file) + `rust/bridge/terrainForest.ts` (117 kB), `terrainMaterial.ts` (49 kB), `terrainRenderV2*.ts` (5 files, about 115 kB), `terrainMaterialOccupation.ts`, `terrainGround.ts`, `terrainRenderUnderdark.ts` | one map fragment with `#ifdef AUX_PASS / AUX_TEXTURE / NATURAL` | V |
| WGSL twins | `scripts/wgsl_shaders.ts`, `wgsl_shaders_3d.ts`, `wgsl_shaders_check.ts`; `src/ui/terrainWgsl.generated.ts` (3.10 MB), `terrain3dWgsl.generated.ts` (1.08 MB) | machine translation, no size gate | V (sizes), A |
| Quality tiers | `src/render/displayQuality.ts:49-81`, `composition.ts:116-117` `LIVE_LOOK_QUALITY`, `variant.ts:34`, `:41-48`, `src/ui/glContextRecovery.ts` (`mapGpuLight`, `mapGpuLowEnd`), `src/v2/machineTier.ts:14-16`, `:103` | three places decide what "light" removes | V, A |
| LOD | `src/render/lod.ts:4-18`, `:50-72` (overlay bands), `city/levels.ts:11` (town, m/px), `farTown.ts:16`, `src/render/live/groundLayer.ts:44-62` (tile pyramid) | four independent scales, in two units (px/m and m/px) | V |
| Live layers | `src/render/live/contract.ts:53-55` `LIVE_LAYER_ORDER`, `compositor.ts`, `groundLayer.ts:667`, `compositor.ts:288` (water), `overlayLayer.ts:116`, `city/live/townLayer.ts:567`, `world/buildingsLayer.ts:532`, `world/treesLayer.ts:578`, `world/bankPlantsLayer.ts:241`, `world/caveLayer.ts:168`, `live/textLayer.ts:419` | the nine layers of the WebGL2 compositor | V |
| Overlay sub-order | `src/render/cartography/vector.ts:83-175` | terrain raster, graticule, contours, land use, land mask, field network, textures/symbols, *(baked prefix ends, `:151`)*, semantic land use, water, farmsteads, regional roads, urban, structures, furniture | V |

### 1.2 The stack of a V2 frame

Bottom to top, `live/contract.ts:55` **[V]**. This order is the same for every style; styles differ by which layers exist and by their inputs.

| # | Live layer | Draws | Data source | Program today | Decided by |
|---|---|---|---|---|---|
| 1 | `ground` | baked 512 px world tiles (`groundLayer.ts:44`), draped on the relief when tilted | terrain field + forest field + occupation + shore ring | bake: the big map program (`TerrainGl.renderWorldTile`); display: tile quad / `world/terrainShader.ts` | `groundProducts.ts:87-92` `mode()`, `:218-253` `setLook`, `variant.ts:49` |
| 2 | `water` | ground's own water, or vector water raster for ink styles | lakes, rivers, sea | aux pass + composite (`ui/terrain/gl/passes.ts:40-130`) or SVG raster (`waterProducts.ts`) | `VIEW_STYLE[look].water`, trait `waterAlwaysDrawn` |
| 3 | `overlay` | retained display lists of the cartography (order of 1.1, last row) | landuse, roads, farmsteads, contours | `render/gpu/` recorder + replay | `cartographyProducts.ts`, palette, `selectLod` |
| 4 | `city` | town plan and 2D houses, isolated group | town scene | `city/gl/shaders.ts`, style tables `city/gl/styleTables.ts` | `cityContract.ts:42`, `planLook.ts`, `restCoverage.ts` |
| 5 | `buildings` | volumes (also in the top view for volume looks) | massing meshes | `world/buildingsShader.ts` | `cityDrawOptions.ts:27` `volumeTownBuildings` |
| 6-8 | `trees`, `banks`, `cave` | modelled trees, bank plants, cave roof (tilted frames) | forest inventory, banks, cavern field | `world/treesShader.ts`, `bankPlantsLayer.ts`, `caveLayer.ts` | tilt, biome, `composedView.ts:375-379` |
| 9 | `text` | names and symbols | names layer | glyph atlas (`live/textLayer.ts`) | `TextSettings`, `labelStyles.ts` |
| — | furniture, exact canvases | frame, legend, scale bar; Canvas 2D repaint of any layer whose live layer is not `restExact` | — | Canvas 2D | `composedView.ts:8-23` |

The Canvas fallback for displays without WebGL2 runs outside the compositor. The Minimal preset uses the compositor on WebGL2 displays.

### 1.3 The stack per style (defaults of each preset)

All rows **[V]** from `composition.ts:120-145`, `:183`, `:188`, `:244-289`, `:307-317`; `terrainStyle.ts:58-158`; `variant.ts:35-65`;
`appearanceRecipe.ts:351-407`. Inlined sizes **[A]** (Fable audit, static estimator, 2026-11-28).

| Style | Ground: variant, bake program | Vegetation | Land use | Roads | Water | Town plan | Buildings 2D / tilted | Text | Night |
|---|---|---|---|---|---|---|---|---|---|
| **parchment** (+ engraving, illuminated) | paper + hypsometry + hillshade, mode 0, tree symbols on the brush binding (`0.0.01`, 434 k) | symbols in the ground shader + hand-drawn canopy on the overlay (`:260`) | painter on | `wash` (ground blend) | ink (vector raster) | on, blocks | volumes / volumes | palette serif | palette → `night`; tree symbols and canopy drop (`groundProducts.ts:364`) |
| **satellite** | `render-v2`, mode 3, map `3.1.10` (2.30 M) + aux (0.99 M) | procedural canopy (forest bit) | painter on, no semantic | `rendered` | natural, in the material, sea in material | off (`withoutUrbanPlan`) | volumes, city palette `terrain`, far raster beyond 1.6-2.2 m/px | sans, strong halo | `uNight` moonlight grade (`materialLook.ts:11`, `lookParams.ts:138`), same programs |
| **satellite-2** | `parchment-render`: same programs as satellite, `uPaperMap` uniform (`lookParams.ts:179`) | procedural canopy | painter on | `rendered` | natural, custom colours allowed | off | volumes, city palette parchment | palette serif | `uNight` |
| **atlas** | hypsometric tints, mode 0 | none (faint wash) | painter on, urban semantic off | ink | ink | off (`buildingsAndRoadsOnly`) | volumes / volumes | sans | palette → `night` |
| **topographic** | relief **off** by default: CPU raster tiles (`groundProducts.ts:500-530`) | none | painter off; rural `outlines`, fields only | ink | ink | on, no blocks, no domains/gardens/places | footprints (edge `#262626`) / volumes | sans, dense, 4 groups | palette → `night` |
| **cadastre** (+ watabou, blueprint) | flat paper, mode 0 | none | rural + urban `categorical`, readable | ink | ink | on, blocks, parcels | footprints `#323232` / footprints | sans, city + landmarks + pins | palette → `night` |
| **minimal** | light paper with retained hillshade | none | plain, soft class washes | ink | ink | blocks and parcels | coloured footprints in both views | sans, places only | none (day only) |
| **illustration** (hidden, `:166`) | `fantasy-color` / `fantasy-ink`: CPU raster + washes and stamps, fallback view | painted brushes | urban `subtle` | ink | ink | on, blocks | volumes | palette | palette → `night` |
| *satellite-light* | material kept, forest and brushes dropped at compile time (`variant.ts:55-63`) | forest floor tone only | as satellite | rendered, simple | as satellite | off | boxes | as satellite | as satellite |
| *parchment-light* | mode 0 without symbols (`variant.ts:53`) | flat land-use fills | flat | ink, simple (`cartography/roads.ts:104`) | ink | on | boxes | as parchment | as parchment |

Reading notes **[V]**: "parchment-night", "atlas-night", "cadastre-night" and "topographic-night" share one palette (`night`,
`composition.ts:245`, `:264`) and differ only by their other passes. Satellite and satellite-2 share every heavy program
(`variant.ts:9-10`); only uniforms differ. A sheet name such as `satellite-2-night` is neither a renderer nor a program.

### 1.4 What makes the definition hard to read and to tune

| Finding | Evidence | Tag |
|---|---|---|
| Style decisions are tested by id inside renderers | about 320 `=== '<style or palette id>'` comparisons in 110 non-test files (grep, includes ambience and city-palette strings); `styleTraits(` 90 uses / 23 files; `pal.name` 44 / 23; `palette === 'parchment'` 33 / 17; `satelliteVariant` 36 / 19; `paperMap` 34 / 22; `ambience === 'night'` 40 / 27 | V (counts) |
| The same decision is taken several times | flat-plan styles listed by id in `composition.ts:309`, `appearanceRecipe.ts:351`, `cityDrawOptions.ts:33`; "satellite family" in `farTown.ts:10-13`, `composition.ts:281`, `variant.ts:41` | V |
| Art-direction values are spread by technology, not by style | palette tokens in `styles.ts`; town inks in `planLook.ts:23-131`, `buildingLook.ts:105-165`, `streetLook.ts`; road ranks in `roadStyle.ts:43-52`; label kinds in `labelStyles.ts`; water tones in `waterPalette.ts`; constants inside GLSL (`materialLook.ts:11`) | V |
| Hidden inputs | season, climate zone, snow relief, road ground and display quality are module-level state set by `AppearancePasses.apply` (`v2/display/appearance.ts:55`, `:70-81`); renderers read them through free functions (`mapGroundSnow(` 25 uses / 13 files) | V |
| Cache keys are hand-maintained lists | `appearanceRecipe.ts:424-470`: adding a knob means remembering the right key | V |
| Light, season and night are baked into the ground tiles | the tile is the full look (`lookParams.ts:138`, `:183`, `:230`); any change bumps `contentRevision` (`ui/terrain/revision.ts:1-5`) and rebakes every tile | V |
| Roof light is a constant | `roofPlaneLight.ts:19-22` (NW sun + SE fill), independent of `effects.lighting` | V |
| One fragment program holds every ground | satellite map 2.30 M inlined characters, preview 373 k, no budget | A |
| Two pictures per layer | live layer + exact Canvas renderer, reconciled by `restExact` lists (`restCoverage.ts`, `cityContract.ts:42`) | V |

## 2. Target: one declarative spec per style

### 2.1 Three levels, one direction

```
CompositionRecipe  (what the user chose; persisted; composition.ts — kept, slimmer)
      │  preset id / ground look, switches, effects (ambience, season, sun), quality
      ▼
StyleSpec          (how a look is built; authored data, one module per style; NEW, replaces the tables of 1.1)
      │  resolveStyle(spec, recipe, context)   — one pure function
      ▼
ResolvedStyle      (what each layer reads for one target: knobs, program keys, bake key, display key; frozen)
```

`ResolvedStyle` takes the place of `ResolvedAppearance` + `ResolvedComposition` + `StyleTraits` + `TerrainLook` assembly. It is a rename
and a narrowing, not a fourth layer: the old types go as their readers move (section 4).

### 2.2 Files

```
src/render/style/
  spec.ts        types only: StyleSpec, LayerSpec, knob groups, StylePatch (deep partial)
  order.ts       LAYER_ORDER — the one place the stack order is written
  knobs.ts       KNOBS: one descriptor per knob path (type, range, unit, what it invalidates)
  passes.ts      PASSES and BAKES: the WebGL2 programs and bake producers a layer may name, with their size budgets
  resolve.ts     resolveStyle(), styleKeys(); no DOM, no GL
  report.ts      styleReport(): the resolved stack + live costs, read by the debug panel and the test hook
  styles/
    parchment.ts  satellite.ts  satellite2.ts  atlas.ts  topographic.ts  cadastre.ts  minimal.ts  illustration.ts
    variants.ts   engraving, illuminated, watabou, blueprint as patches of their base
  index.ts       STYLES: Record<StyleId, StyleSpec>
```

Nine data modules, six small code modules. No registry class, no plugin mechanism, no schema library: plain `as const satisfies StyleSpec`
objects checked by the TypeScript compiler, plus one unit test.

### 2.3 Format

```ts
// spec.ts (abridged)
export interface StyleSpec {
  id: StyleId;
  label: string;
  /** Bottom to top. A subsequence of LAYER_ORDER: a style omits layers, it never reorders them. */
  layers: readonly LayerSpec[];
  light: LightKnobs; // sun azimuth, elevation, strength, relief exaggeration, ambient, roof contrast, cast-shadow strength
  season: SeasonKnobs; // tint response, snow threshold by slope/exposure/altitude, crown calendar response, water regime on/off
  /** Day/night as a patch of this spec; `false`: the style has no night (Minimal). */
  night: StylePatch | false;
  /** Quality tiers as patches: what `light` and `minimal` remove or coarsen. */
  tiers: { light?: StylePatch; minimal?: StylePatch };
  /** What applying the preset writes into the user's recipe (contours on, text groups, building look). */
  recipe: RecipeDefaults;
}

export type LayerSpec = GroundLayer | WaterLayer | ContoursLayer | LandLayer | VegetationLayer | SemanticLayer
  | RoadsLayer | TownPlanLayer | BuildingsLayer | TreesLayer | NamesLayer | FurnitureLayer;

interface Layer<Id extends LayerId, Source extends SourceId, Pass extends PassId, Knobs> {
  id: Id;
  /** The product the layer draws (v2/display/*Products.ts, world volumes): never fetched by the layer itself. */
  source: Source;
  /** The WebGL2 pass that draws it (passes.ts). */
  pass: Pass;
  /** Shown from/to these scales (CSS px per metre), with an optional fade band; one unit for every layer. */
  lod?: { from?: number; to?: number; fade?: number };
  /** Migration only: the Canvas exact renderer still paints this layer at rest. Deleted with the last Canvas path. */
  rest?: 'canvas';
  knobs: Knobs;
}

export interface GroundLayer extends Layer<'ground', 'terrain', 'ground.tiles', GroundKnobs> {
  /** Producers that write the tile planes, in order; each is one small program today and one Rust function in the target. */
  bake: readonly BakeId[]; // e.g. ['paper', 'treeSymbols'] or ['land', 'crowns', 'water']
}
```

One style, complete enough to show the reading experience. Knob names are proposals; values are transcribed from today's code where a
counterpart exists (`terrainStyle.ts:134-152`, `roadStyle.ts:761`, `buildingLook.ts:105`, `farTown.ts:16`, `roofPlaneLight.ts:3-5`):

```ts
// styles/satellite.ts
export const satellite = {
  id: 'satellite',
  label: 'Satellite',
  layers: [
    { id: 'ground', source: 'terrain', pass: 'ground.tiles', bake: ['land', 'crowns', 'water'],
      knobs: { material: 'render-v2', paperWash: 0, coastWaves: true, crownDetail: 'plain' } },
    { id: 'water', source: 'water', pass: 'ground.tiles', knobs: { look: 'natural', seaInMaterial: true, riverWidth: 'physical', ramp: [[0, '#1a4d5c'], [1, '#051126']], band: 0.016 } },
    { id: 'land', source: 'landuse', pass: 'vector.replay', knobs: { fills: 'material', furrows: true, hedges: true, opacity: 1 } },
    { id: 'roads', source: 'roads', pass: 'vector.replay', lod: { from: 0.02 },
      knobs: { look: 'rendered', emphasis: 1, ranks: ROAD_RANKS_RENDERED, canopyFade: { path: 0.58, road: 0.25 } } },
    { id: 'buildings', source: 'town.massing', pass: 'buildings.volume', lod: { from: 0.45, fade: 0.17 },
      knobs: { look: 'detailed-volumes', palette: 'terrain', roof: 'v2', shadowOpacity: 0.32, farRaster: true, grain: true } },
    { id: 'trees', source: 'forest.inventory', pass: 'trees.volume', knobs: { tiltedOnly: true, fadeWithTilt: true } },
    { id: 'names', source: 'names', pass: 'text.glyphs', knobs: { family: 'sans', halo: 'strong', groups: 'all', density: 'normal' } },
  ],
  light: { azimuth: 315, elevation: 45, strength: 1, exaggeration: 2, roofSun: 0.22, roofAmbient: 0.78 },
  season: { tint: 1, snow: 'slope-exposure', crowns: 'calendar', waterRegime: true },
  night: { light: { grade: 'moonlight' }, layers: { buildings: { knobs: { lamps: true } } } },
  tiers: { light: { layers: { ground: { bake: ['land', 'water'] }, buildings: { knobs: { look: 'boxes', grain: false } }, trees: false } } },
  recipe: { contours: false, vegetation: 'procedural-canopy', building: 'detailed-volumes', relief: true },
} as const satisfies StyleSpec;
```

`satellite-2` is then a short file: the same `bake`, `paperWash: 1`, `water.seaInMaterial: false`, contours on, `palette: 'parchment'`,
palette serif. `parchment-night` stops being a hidden palette swap: `parchment.night` names the tokens it changes.

Rules that keep it readable **[I]**:
- A token lives with the layer that draws it (the 90-token `Palette` is regrouped by layer; shared tokens such as `paper` and `ink` stay at
  the top of the style).
- A knob has one name, one unit, one range, declared once in `knobs.ts`; a style file holds values only.
- Variants and tiers are patches, never code. Anything a patch cannot express is a missing knob, to be added to `knobs.ts`.
- Culture and biome stay data of the scene (roof materials per culture, soil per biome): the style says *how* they are drawn, not what they are.

### 2.4 Knobs declare what they invalidate

```ts
// knobs.ts (abridged)
export const KNOBS = {
  'ground.material':        { type: 'enum',   affects: 'bake' },
  'ground.paper':           { type: 'color',  affects: 'bake' },
  'ground.hypso':           { type: 'ramp',   affects: 'bake' },
  'light.azimuth':          { type: 'number', min: 0, max: 360, unit: 'deg', affects: 'display' },
  'light.grade':            { type: 'enum',   affects: 'display' },
  'season.tint':            { type: 'number', min: 0, max: 1, affects: 'display' },
  'roads.ranks.major.width':{ type: 'number', min: 1, max: 20, unit: 'm', affects: 'overlay' },
  'buildings.shadowOpacity':{ type: 'number', min: 0, max: 1, affects: 'display' },
  'buildings.roof':         { type: 'enum',   affects: 'geometry' },
  'names.family':           { type: 'enum',   affects: 'text' },
} as const satisfies Record<string, KnobInfo>;
```

| `affects` | What is redone | Cost class | Replaces |
|---|---|---|---|
| `bake` | ground tiles of the changed producer (new bake key) | ms per tile, cached | `terrainLook`, `terrainBase`, `forest` keys |
| `display` | nothing: a uniform of a display program on the next frame | free | (new: sun, season, night no longer rebake) |
| `overlay` | retained lists of that overlay family, by region | tens of ms | `cartography`, `roads`, `semantic` keys |
| `town` | style table upload of the town layer | under a ms | `city` key (style part) |
| `geometry` | meshes of the layer | hundreds of ms, in slices | `city` key (roof mode, building look) |
| `text` | placement and glyph runs | tens of ms | `overlays` key |

`styleKeys(resolved)` hashes, per layer, the values of the knobs of each class. The hand-written lists of `appearanceRecipe.ts:424-470` and
the `contentRevision` bumps of the look become derived. The declaration is also what the debug panel shows next to each knob ("rebakes
ground", "free").

### 2.5 How renderers consume it

| Today | Target |
|---|---|
| A layer imports `styleTraits`, `terrainStyle`, `PALETTES`, `composition`, reads module season state, tests ids | A layer exports `apply(layer: Resolved<LayerSpec>, frame)`: it reads its own knobs and nothing else |
| `composedView.ts:340-401` creates a fixed set of layers and each decides whether it has something to draw | The compositor walks `resolved.layers` (already in `LAYER_ORDER`) and gives each live layer its entry; an absent entry is a layer not drawn |
| `lookVariant` (`variant.ts:49`) derives the programs from traits, quality and data arrival | `resolved.layers.ground.programs`: keys computed by `resolveStyle` from `bake` + feature knobs; the renderer links what it is told |
| `cityGlBlockReason`, `townRestGaps`, `volumeTownBuildings` list looks by exception | the spec says it: `pass`, `rest: 'canvas'`, `knobs.look` |
| Season, snow, road ground set as module state | `resolved.season` (date, zone, calendar, snow terms) passed in; the setters of `seasonPalette.ts:38-114` and `roadStyle.ts:272` go |

Guard **[I]**: one unit test (`tests/styleBranches.test.ts`) greps `src/render`, `src/ui/terrain`, `src/v2/display` for comparisons against
style, variant and palette ids outside `src/render/style/`, against an allowlist that only shrinks. It is the cheap equivalent of
`cityParity.test.ts` for this rule.

### 2.6 Shaders: small programs selected by the spec

The audit's finding is that one fragment entry inlines everything. The spec makes the cut explicit and budgeted, with the mechanism that
already exists (`specializeShader`, `glVariants.ts:34-45`; background link, `:65-92`).

```ts
// passes.ts (abridged) — budgets in inlined characters, enforced by scripts/wgsl_shaders_check.ts (audit lot E)
export const BAKES = {
  paper:       { chunks: ['relief', 'hypso', 'shore'],           features: ['hatch', 'grain'],        budget: 120_000 },
  treeSymbols: { chunks: ['treeSymbols'],                        features: [],                        budget: 150_000 },
  land:        { chunks: ['groundEnv', 'earth', 'occupation'],   features: ['paperWash', 'underdark'], budget: 400_000 },
  crowns:      { chunks: ['forest', 'crownClumps'],              features: ['brushes'],               budget: 400_000 },
  water:       { chunks: ['v2Water', 'coast', 'ice'],            features: ['waves', 'estuaries'],    budget: 300_000 },
  raster:      { cpu: true }, // relief-off plans, until the paper producer covers them
} as const;
export const PASSES = {
  'ground.tiles':     { chunks: ['tileSample', 'light', 'seasonGrade', 'nightGrade', 'haze'], budget: 20_000 },
  'vector.replay':    { program: 'render/gpu/shaders.ts' },
  'town.plan':        { program: 'render/city/gl/shaders.ts' },
  'buildings.volume': { chunks: ['walls', 'roofs', 'sunLight', 'seasonSnow', 'nightLamps'], budget: 60_000 },
  'trees.volume':     { program: 'render/world/treesShader.ts' },
  'text.glyphs':      { program: 'render/live/textLayer.ts' },
} as const;
```

- **A program key is `(pass or bake id, sorted feature set)`**, nothing else. No `uMode`, `uRenderV2`, `uPaperMap` matrix; no style id in
  GLSL. Two styles that name the same producer with the same features share the program and, for a bake, the tiles.
- **Budget per program**: 400 k is the audit's threshold where FXC stops being pathological and DXC costs about 6 s cold **[A]**; the display
  program is three orders of magnitude smaller, so a style switch that keeps the producers compiles nothing.
- **Producers write tile planes, the display program reads them.** Proposed planes **[I]**, to be confirmed by measurement in lot S5:

  | Plane | Content | Written by |
  |---|---|---|
  | A, RGBA8 | unlit colour of the ground in its reference season, alpha = water share | `paper` or `land`, then `water` |
  | B, RGBA8 | surface normal (xy), snow affinity (slope, exposure), seasonal class (evergreen, deciduous, crop, bare) | `land` / `paper` |
  | C, RGBA8 (only with `crowns`) | crown colour and height for the painted crowns, alpha = cover | `crowns` |

- **No generator**: chunks are the existing GLSL string modules (`rust/bridge/terrainRenderV2*.ts`, `terrainForest.ts`, …) assembled by
  name. The WGSL generators and the 4.2 MB of generated source go with the WebGPU display (audit lot H).
- **Target**: a producer becomes a Rust function (native on desktop, WASM in workers) with the same id and the same knob struct; the spec
  does not change, `BAKES[id]` switches from `chunks` to `rust: '<function>'`. The interim GLSL producers are the audit's lot G.

### 2.7 Bake or display: which knob costs what

| Knob group | Class in the target | Note |
|---|---|---|
| Ground material, paper, hypsometric ramp, hatching, grain, shore detail | bake | Paper bakes are cheap; if palette iteration on paper styles needs it, the ramp can move to a 1D texture read by the display program [I] |
| Forest crowns, crown detail, tree symbols | bake (plane C / A) | data-driven rebake by region already exists (`ui/terrain/revision.ts:16-40`) |
| Water ramp, coast waves, river width rule | bake (`water` producer) | seasonal river *regime* changes geometry: it stays a `water` rebake by reach |
| Sun azimuth, elevation, strength, exaggeration | **display** | from plane B; today a rebake of every tile |
| Season tint, snow line, crown season | **display** | from plane B classes; fallback if parity is not reached: a few baked season keyframes cross-faded [I] |
| Night grade, lamps, haze | **display** | `MOONLIGHT_GLSL` is already a pure grade (`materialLook.ts:11`); map-family night palettes become a `night` patch of bake tokens until they are expressed as a grade |
| Roof sun, roof snow, roof season tint | **display** (buildings program) | replaces `roofPlaneLight.ts:12-22` vertex light; cast shadows: geometry recomputed when the sun changes, not per frame |
| Road, land-use, town plan, label tokens | overlay / town / text | unchanged in cost; now named and editable |

Tile cache key **[I]**: `terrain revision + tile (tier, x, y) + producer id + features + hash of that producer's bake knobs`. It is the key of
the audit's persistent tile cache (IndexedDB/OPFS on the web, disk on desktop); sun, season and night are absent from it by construction.

## 3. Exposure: `?debug=style`

One developer panel in V2, sharing its frame with the audit's `?debug=display` (lot F) as two tabs: *display* says which backend drew,
*style* says what was drawn and what it cost. It is loaded on demand (as the test hook is: `v2/testHook.ts:117-118`), so it adds nothing
to the normal bundle.

### 3.1 What it shows

| Block | Content | Source |
|---|---|---|
| Header | style id, variant, day/night, season date, tier, target (top / tilted), bake key, display key | `ResolvedStyle` |
| Stack | one row per resolved layer, bottom to top: id, source, pass, program key, LOD range and current state (shown / faded / out of range), `rest: canvas` flag | `styleReport()` |
| Cost per layer | CPU ms (last, p50, p95), draw calls, triangles, GPU ms, memory, pending work | `__muLive.layers`, `.layerMs`, `.pending` (`live/contract.ts:267-284`, `liveStats.ts:16-38`); memory from each layer's stats (`groundLayer.ts:210` `bytes`, `tiles`) |
| Programs | per program key: inlined size against its budget, state (linking since n s / ready / failed), compile + link ms, first-draw ms | program registry of `passes.ts`; timings recorded where programs are started and polled (`glVariants.ts:65-92`) |
| Ground tiles | tiles baked, pending, bake ms per tile (p50, p95), tier in view, cache hits, bytes | `groundLayer.ts:210` stats (`bakeMs`, `baked`, `pending`, `tier`) |
| Knobs | the knobs of the selected layer, grouped; each with its control (colour, slider with the declared range, enum) and its class badge (`bake`, `display`, …) | `KNOBS` + `ResolvedStyle` |

Per-layer GPU time **[I]**: the compositor has one `TIME_ELAPSED` query per frame and forbids nested ones (`live/gpuTimer.ts:1-5`). In debug
mode the single query wraps one layer per frame, in rotation, so each layer gets a sample every N frames with no extra query and no change
to normal frames.

### 3.2 What it does

| Action | Mechanism |
|---|---|
| Toggle a layer | `StylePatch` with `layers.<id>: false` applied in the resolver; the recipe and the saved project are untouched |
| Solo a layer / show a tile plane (A, B, C) | debug features of the display program, compiled only when asked |
| Edit a knob live | the panel holds one `StylePatch` (in memory, mirrored in `sessionStorage`); `resolveStyle(spec, recipe, ctx, patch)`; the invalidation class of the knob decides what is redone, and the panel prints the measured cost of the edit |
| Compare | hold a key to show the unpatched style (two resolved styles, one swap of uniforms and tile sets) |
| Export | *Copy patch* (JSON) and *Export spec* (the patched style printed as its `styles/<id>.ts` source, Prettier 280), to paste into the repository; *Reset* |
| Freeze for a sheet | `__v2Test.setStylePatch(patch)` so `render_board.mjs` can shoot a before/after board of an art-direction proposal without a code change |

### 3.3 Link with the test hook and the display report

The hook is being extended with a display report and a real "frame drawn" signal (audit lots A, B). Proposed contract, to align with that
work rather than duplicate it **[I]**:

- `styleReport()` (`render/style/report.ts`) is the single function behind the panel and behind the hook's display report: the report gains a
  `style` section `{ id, variant, night, season, tier, bakeKey, displayKey, layers: [{ id, source, pass, program, state, cpuMs, gpuMs, bytes,
  pending, rest }], programs: [{ key, chars, budget, linkMs, state }], tiles: { baked, pending, bakeMsP50, bakeMsP95 } }`.
- The "frame drawn" ticket carries `bakeKey` and `displayKey`: a capture is accepted only when the frame was drawn with the keys of the style
  it asked for and no layer is on a stand-in. This is the audit's "frame drawn with the wanted look", made checkable.
- Capture scripts write the `style` section next to each PNG. A sheet then documents, per shot, the stack and its cost; a performance
  regression of one layer in one style shows in a diff of two JSON files.
- The developer journal of Settings › Performance (`v2/settingsPanel.ts:347-371` **[A]**) prints the same header line.

## 4. Migration plan

Order chosen so that the first lots are pure refactors with a mechanical parity check, and every lot deletes something. Lots S1-S4 can run
beside the audit's lots A-F; S5 *is* the audit's lot G seen from the style side; S6-S8 follow the agreed target. Bench removal (owner
decision) is assumed done or in progress: nothing below needs City Bench.

| Lot | Content | Deleted in the lot | Risk | Parity check | Gain |
|---|---|---|---|---|---|
| **S0** Reference set | Extend `scripts/render_board.mjs` to iterate `STYLE_IDS` × day/night × 3 zooms × top/tilt on V2; freeze one board + the v7 megacity subset as references, with the report JSON. Needs the honest frame signal (audit lot B) | nothing | none | — | a parity baseline per style that does not depend on a bench |
| **S1** Spec as the source of the tables | Write `render/style/` with the nine styles and four variants. `PRESETS`, `VIEW_STYLE`, `GROUND_VARIANTS`, `BUILDING_2D`, `StyleTraits`, the definitions map and `LIVE_LOOK_QUALITY` are *computed from the spec* | the literals at `composition.ts:63-73`, `:120-145`, `:237-242`, `terrainStyle.ts:58-158` | low: pure data move | unit test: for every preset × ambience × quality × target, `resolveAppearance` output and `lookVariant` are deep-equal before/after (snapshot taken first); `cityParity.test.ts` green; no image run needed | one readable file per style |
| **S2** Report and panel, read-only | `styleReport()`, `?debug=style` stack + costs + programs + tiles, `style` section in the hook's display report, rotating GPU query | `__muLiveOverlayWhy`, `__muLiveCityGaps` globals once the panel shows the same (`live/contract.ts:286-289`) | low | none (no render change) | per-layer cost visible per style; sheets carry their cost |
| **S3** Knobs and derived keys | Regroup `Palette` tokens and the town/road/label constants into per-layer knobs; `KNOBS` with `affects`; `styleKeys` replaces hand-written keys; resolver takes season/zone/quality as values; live editing + export in the panel | `appearanceRecipe.ts:351-358` (ink by style id), `:424-470` (key lists); module setters `seasonPalette.ts:38-114`, `roadStyle.ts:272`; `applyComposition` id tests (`composition.ts:260-286`) | medium: a forgotten key dependency shows as a stale layer | S1's unit test extended to keys (a key moves iff a knob of its class moved); render board vs S0, expected identical on the same backend | art direction editable live; cache keys cannot be forgotten |
| **S4** No style id in renderers | File by file, replace id tests by knobs: ground (`variant.ts`, `lookParams.ts`), town (`buildingLook.ts`, `planLook.ts`, `cityWalls.ts`, `cityDrawOptions.ts`), cartography, text. Allowlist test shrinking to zero | about 320 comparisons; `styleTraits` readers; `cityGlBlockReason` | medium: many small edits; do one layer family per batch | render board vs S0 after each family, identical expected; `tests/cityLook.test.ts` | a new style or variant is a data file |
| **S5** Bake / display split (= audit G) | Ground producers as small budgeted programs writing planes A-C; `ground.tiles` display program with light, season, night; tile key of 2.7. Start with paper styles (small), then land, crowns, water | `TERRAIN_FS` monolith and its `AUX_PASS`/`AUX_TEXTURE`/`NATURAL` variants; `lookVariant`/`lightVariant`; `uNight`, `uV2Season`, light uniforms in the bake; third material raster (`rust/bridge/terrainMaterialRaster.ts`) | **high**: the look of the satellite ground is rebuilt from planes; season is the hardest (keyframe fallback, 2.7) | before/after sheet per style on V2 (render board + `season_sheet.mjs` + v7 subset), owner judges; per-program size and cold link on ANGLE D3D11 and Vulkan; `nav_fps_probe.mjs` in every style (no regression rule) | largest program ≤ 400 k (from 2.30 M) [A]; sun/season/night change = 0 rebake, 0 compile; satellite ↔ satellite-2 share tiles [I] |
| **S6** One picture per layer | For each layer still flagged `rest: 'canvas'`, make the live layer exact, then drop the flag; captures and PNG export read the compositor frame | `restCoverage.ts`, `render/city/canvas/*`, `cityCanvas.ts` paths, `cartography/exactTiles.ts`, `stepwisePaint.ts`, the exact-canvas half of `composedView.ts`, `v2/display/fallback/`, `minimalRenderer` once `minimal` is a spec on the compositor | high per layer, but incremental: the flag list is the work list and the panel shows it | per layer and style: live frame vs the Canvas picture it replaces (`vector_gpu_parity.mjs` method), then render board | no pop at rest; rest frame costs a moving frame; one renderer to tune |
| **S7** Roofs lit live | `buildings.volume` reads `light` and `season` knobs as uniforms; snow by slope/exposure; shadows recomputed on sun change | `roofPlaneLight.ts` baked light, `roofLight` vertex term (`cityMassing.ts:841`), `cityNight.ts` Canvas night once lamps are a layer feature | medium: roof contrast is tuned by eye today | before/after sheet at the default sun (must match), then a sun sweep for review | roofs and relief share one sun; time of day becomes a display knob |
| **S8** Rust producers and persistent tiles | Port producers to Rust (native / WASM workers) behind the same ids; tile cache in IndexedDB/OPFS and on disk | GLSL producers; with audit lot H the WebGPU display (`src/ui/terrain/gpu/*`, generated WGSL 4.2 MB, generators) | high; decide on the measured WASM tile time first (audit) | S5's sheets, same thresholds; cold start and style switch timings, web and desktop | no shader compile for the ground at all; warm restart shows the map from cache |

Rules for every lot **[I]**, from the project's working rules: agents code first, one build and one test run per batch; shots once, at the end
of the lot, on V2, on the users' backend (ANGLE D3D11) with a persistent Chrome profile (audit lot D), never on the reserved RTX 5090; a
before/after example on disk and a go from the owner before any full v7 regeneration; a lot that is slower in any style is fixed or
reverted; `docs/DESKTOP_RELEASE_NOTES.md` only when something user-visible changes (S5-S8, and the knobs that become user settings).

### 4.1 Parity method per kind of lot

| Kind | Lots | Expectation | Tool |
|---|---|---|---|
| Data move | S1, S3 | resolved values deep-equal | unit test with a snapshot of today's resolver output |
| Reader move | S4 | identical pixels on the same backend and profile (tolerance: 1/255 on under 0.1 % of pixels, for GPU nondeterminism) | `render_board.mjs` against S0 + a per-pixel image diff |
| Method change | S5, S6, S7, S8 | not byte-identical; judged on a before/after sheet, clean top views plus a few tilted | render board, `season_sheet.mjs`, v7 megacity subset through `run.mjs` on V2; each shot with its `style` report |
| Performance | all | no style slower, moving or at rest | `nav_fps_probe.mjs`, `v2_chain_profile.mjs`, the panel's per-layer numbers saved with the sheets |

### 4.2 Risks and open points

| Point | Why it matters | How it is settled |
|---|---|---|
| Season as a display parameter | today the season moves crown colours, crops, snow, water regime and road tones in different modules; one grade may not reproduce it | S5 prototype on satellite with plane B classes; if the sheet is not accepted, bake N season keyframes and cross-fade |
| Night for map-family styles | it is a palette swap, not a grade | keep it as a `night` patch of bake tokens (one extra tile set, cached); revisit after S5 |
| Tile planes cost memory | three RGBA8 planes instead of one | measure in S5; plane C only for crown styles; the page budget of `groundLayer.ts:44-62` is per plane |
| Spec grows into a framework | a patch language, inheritance and feature sets invite cleverness | rules of 2.3: values only in styles, patches only one level of nesting semantics (replace a knob, drop a layer), no code in data modules |
| Concurrent edits | `composition.ts`, `appearanceRecipe.ts`, `cityDrawOptions.ts`, `v2/testHook.ts` are being changed by other sessions now | S1 lands as one short batch on a quiet tree; S2 aligns names with the hook lot before writing code |
| Budgets on GLSL | the estimator runs on generated WGSL today | keep the WGSL generation as a *measuring* step until S8, or port the estimator's inlining to the GLSL chunks (it works on call graphs, not on WGSL syntax) [I] |

### 4.3 What the owner gets, in order

- After S1: opening `styles/parchment.ts` answers "how is parchment built".
- After S2: `?debug=style` answers "what does each layer of this style cost here".
- After S3: moving a slider answers "what if the roads were warmer", and *Export spec* turns the answer into a commit.
- After S5: sun, season and night are free; the heaviest program is about six times smaller.
- After S6-S8: one renderer, one picture, no ground shader to compile.

## Adjustments after the Astra review (2026-11-28)

Full review: [display-audit-2026-11-28/astra-style-review.md](display-audit-2026-11-28/astra-style-review.md). Adopted:
1. **Smaller first step.** One typed file per style (art values and named choices), shared defaults, one pure resolver, the existing compositor
   order and pass dependency table. Defer the deep-patch language, the generic knob editor, the generated TypeScript export and the zero-ID grep rule.
   First deliverable: a read-only `?debug=style` report (requested look, actual drawing owner of each layer, its inputs, its measured cost) and an
   editable `styles/parchment.ts`.
2. **Tile keys over real inputs.** Each producer gets a versioned key over its actual inputs (persistent world/product identity and upstream products:
   roads, land use, towns, climate, seasonal water regime, moats), with regional invalidation. Tiles are shared between styles only when inputs match.
   No single `affects` value per knob: each consumer declares the inputs it reads; "display only" is reserved for changes measured to cause no tile
   or geometry work.
3. **Owner decisions before freezing tile planes:** directional cast shadows, winter rivers (frozen / dry beds), night plans.
4. **Tilt and trees first.** Prototype the top-to-tilt transition with the proposed planes on overlapping trees and a river crossing (crown identity,
   height, seams); measure resident bytes, eviction and upload time on a phone.
5. **One Rust tile producer early** (representative satellite tile with forest, shore, seasonal water), native vs worker-WASM: cold time to first complete
   view, warm reuse, navigation frame time, before any full GLSL rewrite. Keep the shader-size ceiling as a regression guard; measure cold WebGL2 link
   and first draw separately with a cold profile.
6. **Capture tooling first:** render board and season sheet select the reserved RTX 5090 (`0x2b85`); move them to the 4090, require the exact requested
   variant, presenter, camera and a completed `settled()` frame; snapshot V2 references before moving any table.
7. **Gate the Canvas path deletion (S6)** on full-map and cropped PNG, tilted capture, VTT alignment, SVG output (with furniture and labels),
   Firefox/Windows, low-memory phone, context loss, and an explicit decision on what a user without usable WebGL2 sees (today: CPU Minimal).
8. Inventory fixes: natural water belongs to the ground, not the live `water` slot; parchment woods are drawn once (ground symbols when the GPU ground
   owns them); Watabou/Blueprint and the extra satellite materials need their own entries; Illustration, Minimal and satellite-light have exceptional stacks;
   banks and cave layers are missing from the layer union.
