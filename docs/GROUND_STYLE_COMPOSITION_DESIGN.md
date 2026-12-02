# Ground style composition: one canvas, named parameters, explicit pass lists

Status: design proposal, revision 2, 2026-12-02, branch `work/one-backend-rebase`. Code is not changed by this document.

The [ground style authoring guide and qualification runbook](GROUND_STYLE_AUTHORING.md) follows the current implementation. Start with the area that owns the change.

- [Style specifications](../web/src/render/style/README.md)
- [Ground bake](../web/src/render/ground/README.md)
- [Live compositor](../web/src/render/live/README.md)
- [WebGL2 resources and replay](../web/src/render/gpu/README.md)
- [Town rendering](../web/src/render/city/README.md)
- [Tilted world](../web/src/render/world/README.md)
- [V2 display](../web/src/v2/display/README.md)

Sources:

- `web/out/gpu-bake/{CONTRACT,A-report,B-report,B-passes,C-passes,C-report,B-fxc,C-fxc,E-report}.md`;
- the reviews `web/out/gpu-bake/review-astra-full.md` and `web/out/gpu-bake/review-fable.md`;
- `web/src/render/ground/**`, `web/src/render/style/**`, `web/src/render/live/{groundLayer,materialLight,stampLayer}.ts`;
- `docs/STYLE_ARCHITECTURE_DESIGN.md`, `docs/RENDER_BACKEND_PLAN.md` §4.

Numbers come from those reports. Where none exists, this document says "to measure". What changed since revision 1 is listed in §7.

## 0. Summary

**The owner's goal:** easy authoring of ground styles (brushes, colours, noises) and recombination across styles, without losing today's looks or navigation speed. Recompiling is acceptable for experiments.

**The route is four small changes, in this order:**

1. **Measure first.**
   - A deterministic bake and compile bench, plus a phone measurement (lot 0).
   - An FXC experiment that turns the literals of `land-paint`, `land-cover` and `land-site` into uniforms (lot 1). It gates everything else.
2. **Make the baker share.**
   - Key programs by assembled-source hash, not by family name.
   - Key world textures by what they depend on, not by family and revision.
   - Free scratch textures the current family does not use.

   This costs nothing in looks, and it removes measured duplicates. Physical-looks already assembles world, land-env, land-ground, land-holding and land-paint byte for byte like Physical.

3. **Name the parameters.**
   - The ~240 colour and noise literals become plain module uniforms. Defaults live in TS files and come with validation.
   - A `?debug=style` editor changes them live (rebake, no compile).
   - Today's uniform-driven variants stay uniforms.
4. **Compose with one public interchange.**
   - The `canvas` is today's `water0/1` words, unchanged.
   - Base chains end by writing it, overlays read and write it, and the last pass of a family writes the three planes.
   - Families become explicit pass lists built by small functions (`satelliteLand()`, `water()`, `paperChain()`, `brushTreesOver()`, `paperTint()`).
   - Every other intermediate stays private and hand-packed.

**Also available from lot 0:** an experiment path (lazily loaded experimental families with GLSL hot reload).

**Dropped:** the schema generator, the planner, semantic layers beyond the canvas, compile-time "features" for diagnostics, crowns-off and symbols, and uniform blocks unless measured necessary (§7).

## 1. Current state

### 1.1 Families, passes, modules

| Family (`ground/families/`)                                           | Programs | Pass chain                                                                                                                                                                                                                    | D3D11 cold sum (max), two measurements                                                   |
| --------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `physical` (Satellite, satellite-light, 4 diagnostics)                | 14       | `world`, then `land-site` → `land-env` → `land-ground` → `land-holding` → `land-paint` → `land-crowns` → `land-crown-shade` → `land-cover`, then `water-river` → `water-fresh` → `water-ice` → `water-surf` → `water-compose` | 5,754 ms (land-cover 1,001) in A's table; 5,407 ms (land-cover 1,183) in B's later table |
| `physical-looks` (render, render3d, render3d-brush, parchment-render) | 16       | Physical plus `land-finish` and `water-look`; crown style modules swapped in `lookPasses()`                                                                                                                                   | 5,854 ms (land-cover 1,123), B's table                                                   |
| `cavern`                                                              | 8        | `cavern-wall`, `-ground`, `-floor`, `-rock`, then C's river/fresh/ice, then `cavern-compose`                                                                                                                                  | 1.53 s (water-ice 390), E's table                                                        |
| `painted-map`                                                         | 7        | `painted-ground` → `painted-cover` → `painted-trees`, then C's river/fresh/ice, then `painted-compose`                                                                                                                        | ≈2.0 s (painted-trees 431), C's table                                                    |
| `paper` (11 map styles + copernicus)                                  | 4        | `paper-ground`, then `paper-marks` or `paper-scallops` (at most one), then `paper-finish`                                                                                                                                     | 631 ms (259), E's table                                                                  |
| `illustration`                                                        | 1        | `illustration-wash`                                                                                                                                                                                                           | 232 ms, C's table                                                                        |
| `flat`                                                                | 1        | `flat`                                                                                                                                                                                                                        | 11 ms                                                                                    |

The A and B tables disagree for near-identical sources: land-env 650 against 423 ms, land-paint 900 against 388, land-crowns 845 against 968. C-fxc reports ±40 % under load. Lot 0 replaces all of these with one bench (§4.1).

Mechanics today:

- **Modules and passes.** `GroundModule` = `{ name, glsl, requires, inputs, uniforms(ctx), textures? }`. `GroundPass` = `{ modules, main, outputs ≤ 4, reads, skip }`. The last pass writes the planes (`encodeMaterial`).
- **Family selection.** `GroundFamily.matches(recipe)` picks the family, `context()` re-maps the recipe, and `substitute` swaps module names.
- **Baker state.** The baker holds one `FamilyPrograms` per **family name** (`baker.ts:63-72`). It contains the linked programs and the world textures.
  - `prepare` redraws the world passes whenever `GroundInputs.revision` moves (`baker.ts:133`). The revision moves on every new context (`inputs.ts:227`), and `materialTiles.ts:47-55` makes a new context for every change of the recipe JSON.
  - So a colour edit redraws the 2048² world fields.
  - Every family with a world pass holds its own copy: 3 × RGBA16F, up to 100.7 MB.
- **Scratch pool.** The scratch pool keeps one 536² texture per output name and never frees it (`baker.ts:101, 329-341`).
  - Physical alone writes 26 RGBA32UI words, which is 119.5 MB.
  - After the user has visited every family, the pool holds 41 names, about 189 MB.

Uniform-driven variants that already cost no compile:

- crowns off is a skip rule plus `uLandForest` (`families/physical.ts:28`, `landCover.glsl:29`);
- the diagnostics are `uPhysicalLookKind` and `uPhysicalLookChannel`;
- the paper symbols are `uPaperSymbols` plus a skip;
- paper styles differ by uniforms only (E-report);
- the painted paint is `uPaint*`, the climate zones `uClimateArt`, and the water look ramps `uWaterLook*`.

### 1.2 What blocks easy authoring and recombination

1. **Literals.**
   - About 240 `vec3(0.x, 0.y, 0.z)` in `ground/modules/**/*.glsl`, mostly colours: `landSite` 29, `occupation` 28, `landHolding` 25, `forest` 22, `lookFinish` and `cavernFloor` 14 each, `crownShade` 13, `waterWinter` and `landGround` 11 each.
   - Noise tables too: `occupation.glsl` `paintNoise` `const vec2 P[9]`, and `landSite.glsl` `WAVES[4]`.
   - Most of these files declare no uniform at all.
2. **Recipe-shaped modules.**
   - `uniforms(ctx)` reads `ctx.recipe.<kind>`.
   - Painted map and Cavern reuse the land and water modules only through `paintedContext()` and `cavernContext()`, which fabricate a Physical recipe.
3. **Pass-list surgery.**
   - `physical-looks.ts` `lookPasses()` rewrites Physical's passes by name.
   - `cavern.ts` and `painted-map.ts` copy C's passes with a local `water()` helper.
4. **Programs and world fields are not shared.**
   - Identical sources are linked once per family name. From the hashes of today's `web/out/gpu-bake/assembled/*.glsl` dumps:
     - Physical and physical-looks share world, land-env, land-ground, land-holding and land-paint: 1.46 s of cold compile in B's table, 2.09 s in A's;
     - water-ice is identical in physical, cavern and painted;
     - water-river and water-fresh are identical in cavern, painted and physical-looks. Physical's own copies differ, because of `substitute: waterLookWidthPhysical`.
   - World textures are redrawn per family and per revision (§1.1).
5. **No authoring tools.** Nothing edits a parameter live, shows which pixels a colour touches, hot-reloads GLSL, or validates style data or brush manifests.
   - The brush layout is hard-coded in GLSL: 16 columns and a 40-row level offset in `paintedCommon.glsl:128`.
   - `inputs.ts:201-207` skips the module-texture refresh while source, configuration and module set keep their identities, so a changed atlas would not reload.

**What already works:** `water0/1` (`WATER_SITE_OUTPUTS`) is the one boundary that several families share.

- It holds the material plus the LandSite fields water reads: albedo, normal, crown, inside, material height, liquid, ice, snow, roughness, land height, gradient, temperature, canopy, sand, moisture and mineral, in 256 bits (`waterSite.glsl:15-21`).
- Because `land-cover`, `painted-trees` and `cavern-floor` write it, the water passes serve three families.

## 2. Proposal

### 2.1 One public interchange: the canvas

**Definition.** `canvas` is exactly `water0/1`: same layout and same packer (`waterSitePack` and `waterSiteUnpack`), renamed `canvasPack` and `canvasUnpack` in `canvas.glsl`. Nothing is removed from it, so the water passes keep their inputs and their sampler counts.

**The three roles a pass can take:**

- **Base chain.** It writes the first canvas: `land-cover`, `painted-trees`, `cavern-floor`, and the new canvas variant of `paper-finish` (§3.3).
- **Overlay.** It reads the canvas and writes the next one: water, `paper-tint`, brush trees.
- **Final.** The family's last pass writes the planes.

Each overlay main exists in two thin variants, written by hand: `foo.pass.glsl` writes `oCanvas0/1`, and `foo.final.pass.glsl` calls `encodeMaterial`. Standard families keep their current final passes byte for byte.

**Base chains must fill every field.** Paper fills temperature from `climate.ts`, sand, moisture and mineral with 0, land height with the surface height, and gradient from `mHeightSurface`. Painted already does this in `paintedTrees.pass.glsl:24`.

**Overlays sit after the base chain's finish.**

- Paper's coast blend and land share are consumed inside `paper-finish`, so brush trees drawn after it keep their canopy. Today `paper-finish` rebuilds a default material (`paperFinish.pass.glsl:4-8`).
- Painted map's beach stays after its trees, as now.

**Everything else stays private.** `site`, `env`, `land`, `holding`, `paint`, `crown` and `shade`, water's `river`, `fresh`, `ice` and `surf`, and `pground`, `pcover`, `paper0/1` and `cavern*` stay as they are, hand-packed with the existing `*Pack`/`*Read` modules. No other layer becomes public until a pilot needs it (§6).

### 2.2 Explicit pass lists from small functions

`ground/chains/*.ts` (new) holds functions that return `GroundPass[]`. Family files compose them in plain sight:

```ts
// ground/chains/satellite.ts
export function satelliteLand(o: { crowns: 'plain' | 'brush'; finish?: boolean }): GroundPass[]; // world .. land-cover (+ land-finish)
// ground/chains/water.ts
export function water(o: { width: 'physical' | 'other'; look?: boolean; surf: boolean; compose: 'water' | 'none' }): GroundPass[]; // river, fresh, [look], ice, [surf], [compose]
// ground/chains/paper.ts
export function paperChain(o: { finish: 'planes' | 'canvas' }): GroundPass[]; // ground, marks, scallops, finish
export function paperTint(o: { final: boolean }): GroundPass;
// ground/chains/painted.ts
export function paintedChain(): GroundPass[]; // painted-ground, -cover, -trees (canvas)
export function brushTreesOver(o: { final: boolean }): GroundPass[]; // overlay variants of painted-cover / painted-trees over a canvas
export function paintedCompose(o: { final: boolean }): GroundPass;
```

```ts
// families/physical.ts
passes: [...satelliteLand({ crowns: 'plain' }), ...water({ width: 'physical', surf: true, compose: 'water' })];
// families/physical-looks.ts (replaces lookPasses())
passes: [...satelliteLand({ crowns: 'brush', finish: true }), ...water({ width: 'other', look: true, surf: true, compose: 'water' })];
// families/painted-map.ts
passes: [...paintedChain(), ...water({ width: 'other', surf: false, compose: 'none' }), paintedCompose({ final: true })];
```

**Compile-time switches** are only the module swaps that exist today: `crownStyle` / `crownStyleBrush` and `waterLookWidth` / `waterLookWidthPhysical`. These are arguments of the functions.

**Uniform-driven variants stay uniforms and skip rules,** and keep the programs they share today: crowns off, the diagnostics, paper symbols, the look kinds and satellite-light. A new switch becomes a module swap only when the branch it guards is a heavy body that FXC would compile in every variant, and a measurement says so.

**What goes, and what stays:**

- **Deleted:** `lookPasses()`, the `water()` copy helpers, and `substitute` (now an argument).
- **Kept:** `GroundFamily`, `matches` and `context`, which are short and explicit.
- **Added:** `gpuFamilyFor` first honours an explicit `recipe.family?: string`, which `resolve.ts` sets for recombined and experimental styles. Matching stays as it is for the existing ones.

### 2.3 Named parameters as plain module uniforms

**How a parameter is declared.** Each module that owns literals gets a parameter declaration in TS next to it:

```ts
// modules/occupation.params.ts
export const LAND_USE = defineParams('landUse', {
  grassDry: rgb(0.36, 0.38, 0.24), // display-referred sRGB 0..1, as the GLSL used it
  grassGreen: rgb(0.3, 0.42, 0.21),
  heathGorse: rgb(0.28, 0.3, 0.2),
  // ...
  driftNoise: noise({ wavelength: 43, salt: 1013 }), // metres, integer salt
});
```

**Rules:**

- **Plain uniforms.** `defineParams` produces plain uniforms (`uLandUse_grassDry`, …), which the module's `uniforms()` returns. The baker already sets uniforms by GLSL type, once per binding. No uniform blocks unless lot 1 shows a need.
- **Defaults are today's literals,** so Satellite's pixels do not move.
- **Style overrides.** A style overrides members through `recipe.params?: { landUse?: Partial<…> }`.
  - `defineParams` validates overrides when the style resolves: unknown member, wrong type, colour or number out of range.
  - Errors name the style file and the member.
- **Noise.**
  - Only wavelengths (metres), amplitudes and salts (integers) move to uniforms.
  - Loop bounds stay constants with `uLoopZero`.
  - `paintNoise` keeps its single rolled `noise3` call site; a parameterised table read inside it is a uniform array indexed by the loop counter, as `TAU_TABLE` is today. Lot 1 measures it.
  - A different noise algorithm is a module swap, not a parameter.
- **Not every literal becomes a parameter.** The triage is part of lot 3, module by module. Colours an artist would pick, and noise wavelengths and salts, become parameters. Luma weights, Rust tuning ratios, smoothstep edges and the per-zone shades of `landCover.glsl:30-35` stay literals unless a style needs them.
- **Zone-dependent values** keep the `climate.ts` model: the CPU picks the zone row and sends it as uniforms (`uClimateArt`). A style that recolours them overrides rows per zone.
- **Uniform budget.** WebGL2 guarantees 224 fragment uniform vectors. Lot 1 reports the count per pass after conversion. If a pass would exceed about 200, its colours move to one uniform block for that module.

### 2.4 Brush sets

- **Manifest.** `ground/brushes.ts` registers a `BrushSet`: `{ id, version, columns, levels, cells, atlas urls, families table }`. It is validated at load: PNG size against columns × cells, brush count, level layout.
- **Generalised atlas.** `paintedAtlas.ts` becomes the loader for any set with the painted layout. The 16 columns and the 40-row offset of `paintedCommon.glsl:128` become uniforms from the manifest.
- **Reload on change.** The set id and `version` go into the recipe, so a new atlas makes a new revision. `GroundInputs.update` must also re-run `textures()` when the brush set changes; today it skips that while the module set is unchanged (`inputs.ts:201-207`).
- **Out of scope:**
  - The Multiscale crowns (`physicalBrushCrown`) are procedural; their shape parameters go through §2.3.
  - The Illustration foreground stamps are a Rust stamp plan drawn by `stampLayer.ts`, not part of the ground bake.

### 2.5 Baker sharing: programs, world fields, scratch

1. **Programs by source hash.**
   - `baker.ts` keys `PassProgram` by the hash of the assembled source, with per-family lists of references.
   - Linking, warm-up and the Satellite prewarm then serve every family that assembles the same source.
2. **World fields by inputs.**
   - The world textures are keyed by world-pass source hash, the uniform values the world modules return, and the height source identity.
   - They are no longer keyed per family or per revision.
   - A colour edit on land modules no longer redraws them. At most two world sets are kept (LRU), the current one and the previous one, to bound VRAM.
3. **Scratch.**
   - Pool targets are released when the current family does not name them, which bounds the union across switches (today about 189 MB).
   - Liveness aliasing inside a family is a later option. The peak is about 10 words, so 46 MB for Physical. It comes only if the phone measurement asks for it, and it must exclude every texture bound for sampling during the writing draw, including the guarded reads of skipped passes (Astra 2).

### 2.6 Authoring tools

- **`?debug=style` parameter panel.** For the active family it lists every `defineParams` member: name, value, default, and the module and pass that read it.
  - Editing a member writes `recipe.params`, which makes a new revision, which rebakes the tiles. No compile happens and, after §2.5, no world redraw.
  - The panel shows passes, samplers and new links for the current recipe, so "this edit compiles" is visible.
  - Export copies the overrides as a style-file snippet.
- **Touch view.** A per-member "touch view" can replace one colour by magenta to show where it lands. Cost: one rebake, no compile.
- **GLSL hot reload (dev only).**
  - A Vite HMR handler in `registry.ts` and `moduleRegistry.ts` accepts updated `*.glsl?raw` and module files, rebuilds the families and asks the baker to re-assemble.
  - Unchanged sources keep their programs (hash keys), changed ones relink, and the tiles rebake.
- **Validation.**
  - Style overrides are validated by `defineParams` (§2.3), and brush manifests at load (§2.4).
  - Pass lists are validated by the assembler's existing errors (a read of an unwritten output, too many outputs, an unregistered module) and by `groundProgramBudget.test.ts`, extended to the chain functions' argument combinations.

### 2.7 The experiment path (available in lot 0)

- **Where experiments live.** `ground/experiments/<name>/` holds a family file plus its modules and GLSL.
  - They are loaded with a non-eager `import.meta.glob` when a style names `family: 'experiments/<name>'`, so they are absent from the eager registries, and a duplicate module name only fails that experiment.
  - Reachable from `?debug=style` or a hidden preset.
- **Behaviour.**
  - The experiment compiles on first selection; stand-ins show meanwhile, as for any family.
  - It is not prewarmed.
  - `groundProgramBudget` reports experiments as warnings.
  - Hot reload (§2.6) works on experiments from the start.
- **Graduating.** An experiment that graduates moves to `families/` and must meet the compile gate (§4.1).

## 3. Worked examples

### 3.1 Satellite, as today

```ts
// families/physical.ts
passes: [...satelliteLand({ crowns: 'plain' }), ...water({ width: 'physical', surf: true, compose: 'water' })];
// style/styles/render-v2.ts: no params override → every member at its default
```

The pass list stays the same: 14 programs, the same words and the same planes. Satellite-light and the four diagnostics keep sharing these programs through their uniforms and skips.

### 3.2 Topographic on Satellite's land paint

```ts
// families/topographic-satellite.ts (experiment first)
matches: r => r.family === 'topographic-satellite',
passes: [...satelliteLand({ crowns: 'plain' }), paperTint({ final: true })]
// style data (resolve.ts → recipe.params)
params: {
  landUse: landUseFrom(palette.land),   // field '#f8f2cc', meadow '#dceeb2', pasture '#e4efbd', garden '#d3e8ac', marsh '#c2e0d2'
  crops: cropsFrom(palette.stripA, palette.stripB, palette.furrow),
  forest: forestFrom(palette.land.forest),
  substrate: substrateTowards(palette.paper, 0.15),
  paperTint: { ramp: palette.hypso, grain: 0, mode: 'multiply', opacity: palette.landOpacity },
}
// recipe: crowns off (forest.crowns = false → the existing skip + uLandForest), no water passes
```

- **Programs.** World through land-cover are Satellite's own programs: crowns off is today's skip and uniform, and `land-cover` already writes the canvas. They are shared and prewarmed after §2.5. Only `paper-tint` final is new: a subset of `paper-ground`, which compiles in 116 ms.
- **Looks.**
  - The Satellite-only zone shading of `landCover.glsl:30-35` (`look == 0`) applies unless lot 3 makes it a parameter. That is the owner's call on the first sheet.
  - Water remains `waterLayer.ts` vector ink.
  - The overlay land-use fills must be off for this ground, so that land use is drawn once.
- **Cost.** Tile cost is to measure on the lot-0 bench. The six land passes plus the paper tint are expected below Satellite's full chain, since crowns, crown shade and water do not run.

### 3.3 Parchment with Painted map trees

```ts
// families/experiments/parchment-brush-trees.ts
passes: [...paperChain({ finish: 'canvas' }), ...brushTreesOver({ final: true })];
// params: paper as Parchment; brushTrees: { set: 'painted-trees', crowns: shades(palette.treeFill, 4), ink: palette.treeInk, spacing: 12 }
// recipe: paper symbols off (uPaperSymbols 0 → the marks and scallops passes skip), so woods are drawn once
```

- **Overlay variants.** `brushTreesOver` uses new mains of `painted-cover` and `painted-trees`.
  - They read the canvas instead of `pground0/1`: albedo, the inside flag, height and gradient.
  - They recompute the beach mask from the coast grid with the painted helper, one `mCoast` call.
  - They compute the holding edge with `paintHoldingEdge`, as the hedges already do.
  - The sampler count stays at 14: `pground0/1` are replaced by `canvas0/1`.
  - Tree placement stays in world cells, and the occupation and stand queries at the stamp roots still sample the grids, so stamps continue across tile seams.
- **Standard styles unchanged.** Parchment and Painted map keep their programs byte for byte.
- **New programs.** `paper-finish` canvas variant (the base compiles in 65 ms), and the overlay `painted-cover` (272 ms base) and `painted-trees` (431 ms base) variants. All to measure.
- **Checks on the sheet:** hedges across a tile seam, a wooded beach, and canopy in tilt.

### 3.4 "Autumn watercolour", data only

This is the Painted map family with a parameter preset. Every value below is already a uniform today (`uPaint*`, `uWaterLook*`):

```ts
recipe.family = undefined // painted-map matches as usual
paint: { grass: '#c9a45c', moss: '#8f8a4a', dryGrass: '#d8b46a', stone: '#a89a86', sand: '#e8d3a6', town: '#b49a7e', fieldInk: '#7a5a34', grain: 0.05,
         crowns: ['#b5532a', '#d98c2b', '#e3b448', '#8a6d2f'], crownInk: '#4a2c1a', ... }
season: { date: 0.8, fixed: true } // resolve.ts knob: autumn whatever the map season
water: { look: { kind: 'painted', ramp: [[0, '#6f8f99'], [1, '#c9d6cf']], river: '#7d9aa0' } }
```

It needs no new program and no new code beyond the fixed-season knob in `resolve.ts`. With the experiment path, the same preset with an extra `paperTint` overlay costs one new program.

## 4. Performance and compile budget

### 4.1 Lot 0 bench: the only baseline

Machine: the RTX 4090, ANGLE D3D11 and Vulkan. The driver version, the commit and the hashes of the assembled shaders are recorded with every result.

- **Compile.**
  - Measure each program of each family with `glsl_check.mjs` on an idle machine, as the median of 5 or more cold runs. Measure link and real-format first draw separately, as A did.
  - Report the sum and the max per family.
  - Gate:
    - a new standard program is ≤ 500 ms;
    - the recorded exceptions are land-crowns and land-cover, at their lot-0 medians plus 10 %;
    - a family's sum is ≤ its lot-0 sum plus 10 %.
  - CI keeps stripped bytes and samplers as its proxy (`groundProgramBudget.test.ts`). The compile gate is run at each lot's end, not in CI.
- **Tile.** A test-hook bench bakes a fixed tile set 50 times back to back and reports GPU ms per pass. A10 showed tile medians of 5.91 against 3.30 ms between two navigation runs, so only paired, same-session comparisons are valid. The gate is ±5 %.
- **Display and navigation.** The compare harness, 3 quiet runs, on these points:
  - cold direct launch and prewarmed style switch, timed separately;
  - pan and zoom medians;
  - both sides of the 4 and 20 m/px skip thresholds;
  - winter water, provisional inputs, and repeated style switches.

  The targets are the owner's: about 2 s cold, about 0.4 s per zoom step. The visible-complete figure of 1.6–2.1 s predates the removal of the Rust root, so lot 0 re-measures it.

- **Planes.** A test hook `groundBakeTile({ tier, x, y })` returns the planes. A fixed tile set per style file is dumped into `web/out/ground-ref/`. This is the parity reference now that the Rust kernel is gone, and it is valid per GPU, driver and backend.
- **Phone (Redmi test device).** Per-pass ms, compile, VRAM peak across style switches, sustained zoom and context loss. Lot 0 sets the phone budget, in ms per tile and MB of scratch plus world, that later lots must meet.

### 4.2 VRAM inventory

| Item                                            | Size                                                                                            | After this design                                               |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Tile pages                                      | budget 288 MiB light / 512 MiB full (`groundLayer.ts:168-170`)                                  | unchanged                                                       |
| Tile scratch, Physical                          | 26 words × 4.6 MB = 119.5 MB                                                                    | unchanged; aliasing to ≈46 MB only if the phone budget needs it |
| Tile scratch, union after visiting every family | 41 names ≈ 189 MB                                                                               | the current family's names only                                 |
| World fields                                    | 3 × RGBA16F, up to 100.7 MB per family with a world pass, redrawn per revision                  | keyed by inputs, at most 2 sets kept                            |
| Canvas overlay traffic                          | 2 words read + 2 written = 18.4 MB of logical traffic per overlay pass on a 536² tile (Astra 5) | counted in the phone budget                                     |

**Bandwidth.** Physical's intermediates are about 0.37 GB of logical traffic per tile: 119.5 MB written and up to 253 MB read. Crown arithmetic, not bandwidth, dominates the RTX 4090's ~3 ms. On a phone, the bandwidth share is to measure (lot 0).

### 4.3 Keeping Satellite where it is

- Satellite's pass list does not change, and neither do its words or its programs, except where lot 1 turns literals into uniforms. Lot 1 gates that conversion on the compile and tile bench.
- Program sharing and world keying remove work; they add none.
- The prewarm stays "the Physical family", which now also warms the programs every Satellite-based recombination shares.
- `tilesAllowed` scheduling is unchanged.

### 4.4 Phones

- **Precision.** Highp stays wherever there are world metres, `uint` hashes or f32 heights. Mediump colour temporaries in paint passes are a measured option, not a plan.
- **Phone tier.** It is a recipe patch using today's uniforms and skips: crowns off, holding skipped. It never adds compile-time variants.
- **World extension.** `EXT_color_buffer_float` is needed for the RGBA16F world fields, and there is no fallback since Phase 2 deleted the Rust path.
  - World reads use hardware-linear `texture()` (`world.glsl:16-25`).
  - A packed RGBA32UI fallback would need four explicit taps and a parity check.
  - Lot 0 checks the extension on the Redmi; the decision is the owner's (§6).

## 5. Migration lots

Each lot is one batch: code, then one compile check, then one bench pass, ending with the supervisor's measurement. No family or recipe is deleted before the pilots have been reviewed.

| Lot                           | Content                                                                                                                                                                                                                                                                        | Acceptance                                                                                                                                                                                                                                                                                                                                                |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0. Bench and experiments      | §4.1 bench, plane dumps and phone measurement. Experiment path (§2.7) with GLSL hot reload.                                                                                                                                                                                    | The re-dump of the same build gives 0 diff; the bench spread is ≤ 5 %; the phone budget is written down. An empty experiment family links and shows.                                                                                                                                                                                                      |
| 1. FXC uniform spike (gate)   | Literals of `land-paint`, `land-cover` and `land-site` become plain uniforms with today's values: occupation palettes, `paintNoise` table, forest palette, soil and lithology, `WAVES`. If plain uniforms regress, the same members are tried as one uniform block per module. | Planes bit-identical to lot 0 (expected, since the values are equal), else max ≤ 1/255 with a note. Median cold compile of those three passes within +10 % of lot 0. Tile bench within ±5 %. Uniform vectors per pass reported. **If the gate fails for every form, §2.3 shrinks to the members whose passes stay within budget, and the owner decides.** |
| 2. Baker sharing              | Programs by source hash, world fields by inputs (at most 2 sets), scratch released per family (§2.5).                                                                                                                                                                          | Planes bit-identical. Physical-looks cold compile drops by the shared programs (about 1.5–2.1 s). A colour edit redraws no world field (mark count). VRAM union reported.                                                                                                                                                                                 |
| 3. Parameters and tools       | `defineParams` for the rest of Physical (holding, crown shade, crops, regional, winter water) and for cavern, with the literal triage. `recipe.params`. `?debug=style` panel, touch view, validation, brush-set manifest and reload (§2.4).                                    | Planes bit-identical, or max ≤ 1/255 noted. Compile per pass within +10 %. Editing a parameter compiles nothing (mark count).                                                                                                                                                                                                                             |
| 4. Canvas and chain functions | `canvas.glsl` (renamed `water0/1`), the chain functions, families rewritten one at a time (physical, physical-looks, painted, cavern, paper), `lookPasses()` and the `water()` copies deleted, `recipe.family`.                                                                | Per family: planes bit-identical and the same program hashes as before the rewrite.                                                                                                                                                                                                                                                                       |
| 5. Pilots                     | §3.2 and §3.3 as experiments, then promoted on the owner's go; §3.4 as a preset.                                                                                                                                                                                               | The owner's review sheet (20k towns, one 2D and one 3D view). Each new standard program ≤ 500 ms. Standard styles' planes and programs unchanged. Phone within budget.                                                                                                                                                                                    |

Lots 1 and 2 are independent and can run in either order. Lot 4 is a rename and a refactor, with no look change. Recombination itself needs only lots 0, 2 and the experiment path; lots 3 and 4 make it pleasant and permanent.

## 6. Risks and questions for the owner

**Risks:**

- **FXC.** Moving literals to uniforms removes constant folding, and cold compile may grow. Lot 1 measures it first. Land-crowns and land-cover are already near or above 1 s.
- **Sampler ceiling.** Land-cover binds 15 samplers, land-env 14, painted-trees 14. Overlays must swap reads, never add them.
- **Recombined looks inherit hidden Satellite tuning,** such as the zone shading in `landCover.glsl`. Lot 3's triage decides what becomes a parameter. The rest is judged on sheets, not by thresholds.
- **Phones.** Every phone figure is still an estimate until lot 0.

**Questions:**

1. Should the recombined styles (§3.2, §3.3) become user-visible presets after review, or stay behind `?debug=style`?
2. Parity: bit-identical for lots 1, 2 and 4, and max ≤ 1/255 with a note for lot 3. Agreed?
3. Devices without `EXT_color_buffer_float`: give the world fields a packed integer fallback (four taps and a parity check), or accept no Satellite ground there?
4. Which Satellite tunings should become parameters (zone shades, snow tints, crown shading) and which stay literals?
5. Should a fixed season per style (§3.4) be a style knob, or must every style follow the map's season?

**Owner decisions (2026-12-02):**

1. A recombined look becomes visible to a user who saves it as their own style; saved styles can be exported and shared like any project recipe.
2. Parity tolerance is 1 % (pixel-level differences up to about 1/100 of the range). Exact parity is welcome but not required; an optimisation that costs up to 1 % is preferred over bit-identity.
3. Devices without `EXT_color_buffer_float` (some older mobile GPUs) lose the half-float world fields, the only `rgba16f` targets. Make the world fields `rgba32ui` with `packHalf2x16` (core WebGL2) and manual bilinear as the single path if lot 0 shows no measurable cost; no dual path.
4. Satellite is a locked view type, not a style: keep it fast and minimally parameterised (only the obvious knobs). Parameters and recombination target the stylised families.
5. Seasons stay configurable per style where the data allows it; otherwise the map season, whichever is simplest.

## 7. Decisions after review

Both reviews were checked against the code. Every factual point below was confirmed, or is marked as not reproduced.

**Changed:**

- **Dropped the semantic layers beyond the canvas, and the schema generator.**
  - `relief` was 145 bits in a 128-bit word, and `land-site` already writes 4 outputs.
  - The packers carry codecs that a field schema cannot express: `(1 - herbTone.x) / 0.19`, the shore sentinel, `moisture / 4`, zero outside the grid.
  - The holding colour is a per-pixel painting (`landHolding.glsl:28-92`), not a palette lookup.
  - Generated readers would not save fetches.
- **The canvas is `water0/1` exactly.** Revision 1 contradicted itself by removing the site fields the water passes need.
- **Dropped the planner** (needs, wants, makes, producers, pruning, private-word refusal). It rejected real dependencies: `land-finish` reads private land and paint words, `water-look` runs between fresh and ice, and painted and cavern compose read `fresh`/`ice`. Explicit pass lists from small functions do the job and stay readable.
- **No compile-time features for crowns off, the diagnostics or symbols.** They are uniforms and skips today; as features they would multiply cold compile (≈2.9 s per diagnostic variant, per Fable). Only the existing module swaps remain switches.
- **Dropped `use.occupation`, `relief.basic` and `water.mask`.** Their consumers query other positions (stamp roots, crown cells) and keep the grid samplers anyway.
- **Plain uniforms first, not uniform blocks.** Blocks only if lot 1 measures a need.
- **The FXC spike is lot 1, and the baselines come from one lot-0 bench.** The A and B tables differ by up to 2.3×. The 0.82 ms Topographic figure was a sum of historical medians and is removed.
- **Added:**
  - world fields keyed by inputs (they were redrawn per family and per revision);
  - a VRAM inventory and a phone budget at lot 0;
  - authoring tools: live editor, touch view, hot reload, validation, brush manifest and reload;
  - the experiment path at lot 0, lazily loaded.
- **Corrected:**
  - Water passes are not identical across all families: Physical's river and fresh differ (`substitute`).
  - The examples now count every new program.
  - Painted Map's beach stays after its trees.
  - Brush trees over paper go after `paper-finish`.

**Rejected or kept against a review:**

- **"Introduce program sharing only when measurements justify it" (Astra).** Kept as lot 2 without a separate justification. The duplicates are measured (identical hashes), and the change cannot alter a pixel.
- **"Put experiments as plain family files under `families/`" (Fable).** Replaced by a lazy `experiments/` folder (Astra), so that an unfinished experiment cannot break the eager registries or the bundle's module-name check.
- **Liveness aliasing.** Deferred rather than adopted. It saves allocation, not traffic, and carries the sampled-target hazard Astra describes. It comes only if the phone budget requires it.
- **The compile table as a CI gate.** Rejected. It needs a Windows D3D11 GPU and goes stale on any shared-module edit. CI keeps stripped bytes and samplers, and the compile gate runs at lot ends on the bench.
- **Fable's "≈2.1 s" of shared physical-looks compile.** Kept as a range (1.5–2.1 s), since B's later table gives 1.46 s for the same five programs.
