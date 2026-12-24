# V2 render pipelines

**Architecture plan · 3 December 2026** · [Version française](RENDER_PIPELINES_PLAN_FR.md)

## Owner summary

A field can already appear as crop rows on Satellite and as a parcel on Cadastre. Both views should read the same boundary. Today they have separate rules for what to rebuild and when a replacement can appear. That is how a change of biome can leave old trees on screen and how a distant tile can replace a sharp one during a gesture.

**Keep six sources of map content.** Terrain supplies relief and natural vegetation. Land use supplies fields and parcels. Towns supply streets, lots, buildings, walls and gardens. Hydrology, the regional road network and names each have their own owner. Where sources meet, resolve the result once. A field replaces natural cover and a new house clears trees within its footprint.

**Make styles tunable recipes.** Each recipe chooses among field shaders, vector drawing, 3D meshes, billboards or atlas stamps, and text. Text adds layout to atlas drawing. Tiles cache field shading or a band of vectors for reuse overhead or on relief. Changing road ink should update road ink. It should leave the forest, town geometry and shader programs ready to use.

| Lot | Outcome |
|---|---|
| 0 | Commit the fb5 baseline and record the same route through all nine styles. |
| 1 | Give ground, standing trees and export the same vegetation snapshot. |
| 2 | Describe each style’s choices in one typed recipe. |
| 3 | Share the code that keeps a drawing visible until its replacement is ready. |
| 4 | Make small recipe changes appear sooner and budget shader startup. |
| 5 | Use the same coverage and tile replacement rules in every view. |
| 6 | Define tree placement once per family for overhead, tilt and export. |
| 7 | Share one water geometry product across its readers. |
| 8 | Measure whether Painted map benefits from separate canopy tiles. |
| 9 | Optimise one expensive drawing band at a time. |

**Two acceptance rules.** A structure lot passes at equal visual quality and performance on the baseline route, with duplicated code deleted and a regression test added. An optimisation lot must also produce a repeatable gain for the user. A style that runs faster with a specialised drawing kernel keeps that kernel behind the shared contract. One style’s gain cannot pay for another’s slowdown.

## Implementation cards

**Status, 24 December 2026** (read from the code, not from a new matrix run). Paths in the cards and inventory are those of 3 December.

| Lot | State |
|---|---|
| 0 | Landed (`8f69d330`, `web/scripts/style_matrix.mjs`). |
| 1 | Mostly landed: products share `productRevision`. There is no `VegetationSnapshot` type. |
| 2 | Mostly landed (`3533c08f`). |
| 3 | Landed (`8b7858cd`, `render/live/retained.ts`, nine layers). |
| 5 | Partly landed. |
| 6 | Mostly landed (`00d57dc8`, `109fa462`, `render/vegetation/placement.ts`). |
| 7 | Open. The unused first geometry modules were removed on 24 December. |
| 4, 8, 9 | Not checked for this status. |

“Matrix” means the matched style × gesture run defined in Lot 0. File paths in the cards and inventory start at `web/src/` unless prefixed with `web/` or `rust/`.

### Lot 0 · Establish the baseline · Tooling

- **Goal.** Make “as fast on the same route” reproducible before changing the renderer.
- **Scope.** Have the integration owner commit the agreed fb5 render changes first. Record its SHA and production bundle hash. Promote the GPU frame probe into tracked `web/scripts/style_matrix.mjs`, driving the existing V2 test hook.
- **Files.** `web/out/fb2/gpuframe/gpuframe.mjs`, `web/scripts/{felt_check,felt_gestures,felt_gate,quick_check}.mjs`, `v2/testHook.ts`.
- **Gate.** Run the same nine presets × six operations twice on the baseline. Record the spread per cell, Full and constrained Light profiles, and a route hash. Target about 15 minutes per routine matrix run. A missing cell or unstable route blocks comparison.
- **Delete / stop.** Remove the gate’s dependency on the ignored probe in `web/out` and its duplicated gesture definitions. Keep historical reports. A misconfigured GPU, missing timer data or mismatched fixture calls for a rerun.

### Lot 1 · One vegetation snapshot · Structure

- **Goal.** A biome or river edit reaches the ground, trees and export together.
- **Scope.** Share the effective field, building-merged occupation, seed, climate/zone, season/calendar, water mask and height reference. Key before preparing segments. Join identical pending work and notify every subscriber, including one arriving after the ground starts the job. Add hydrology and effective display revisions to the retained scene inputs.
- **Files.** `v2/{renderScene,displayForest,exportTrees}.ts`, `v2/display/{appearance,groundProducts,worldVolumes,materialTiles}.ts`, `render/displayProduct.ts`.
- **Gate.** Matrix parity and `quick_check.mjs`. Add tests for A→B→A with late B, equal-length moved rivers/estuaries, two subscribers receiving one result and a rename rebuilding zero physical tiles/meshes. Check held ground and trees share a snapshot.
- **Delete / stop.** Merge `revisionOf` and `productRevision`. Remove segment-count identities in forest and material, double request preparation, terrain-wide pending checks and export’s private vegetation-input assembly. Block promotion on a mismatched snapshot.

### Lot 2 · Style recipes as data · Structure

- **Goal.** Change how a view depicts a subject in its recipe.
- **Scope.** Extend `ResolvedStyleStack.passes`. Each entry names source/product, flat mechanism, tilted mechanism, handover partner, paint/program family, order slot, detail/quality and export treatment. Resolve once per recipe change. Keep the compositor’s fixed layer order and select ordered bands within its existing slots. Generate the bilingual style table from the same data and check drift.
- **Files.** `render/style/{spec,resolve}.ts`, `render/style/styles/`, `render/live/contract.ts`, `v2/display/{groundProducts,worldVolumes}.ts`.
- **Gate.** Matrix parity and unchanged reference-board crops, including hidden Illustration, planar Cadastre/Minimal and a custom recipe. Add a table-driven test of all presets, overrides and export selections.
- **Delete / stop.** Remove style-ID dispatch outside the style resolver and superseded flags as their readers migrate. Use the review’s 35 branches as the starting audit, recount with a recorded scope, and bring renderer decisions based on preset names to zero. Retain kernel dispatch by resolved capability.

### Lot 3 · Keep the last complete drawing · Structure

- **Goal.** Write the pending/visible swap once and use it in each mechanism.
- **Scope.** Adopt `Retained` one layer at a time, starting with water, contours and overlay, then stamps, text, towns and buildings. Direct ground and the tiled ground expose the same status while retaining their spatial caches. Keep lookups and readiness allocation-free on the frame path.
- **Files.** `render/live/{contract,waterLayer,contourInk,overlayLayer,stampLayer,textLayer,directGround,groundLayer}.ts`, `render/city/live/townLayer.ts`, `render/world/buildingsLayer.ts`, `v2/display/readiness.ts`.
- **Gate.** For each adoption, matrix parity and no new flicker. Add a deterministic test for cancellation, failed upload, retry, context loss and late completion while a compatible old drawing is shown.
- **Delete / stop.** Delete each migrated layer’s hand-written pending/shown swap and status translation. Keep its GPU preparation kernel where it is faster.

### Lot 4 · Invalidate only the changed mechanisms · Optimisation

- **Goal.** Show a recipe edit sooner without mixing incompatible pictures.
- **Scope.** Extend the existing pass keys into a per-mechanism delta. Rebind uniforms, refresh a raster or prepare a program only when its respective inputs change. Prewarm the requested recipe’s missing programs within spare frame time. Hold only the changed, mutually dependent group. Keep a whole-picture hold when map coordinates, projection or ordering make a partial reveal unsafe.
- **Files.** `v2/passes/pass.ts`, `v2/display/{mapView,composedView,readiness}.ts`, `render/ground/{baker,registry}.ts`, `web/tests/groundProgramBudget.test.ts`.
- **Gate.** Measure faster cold **and** warm switches on the affected baseline transitions, with no slower cell. Time request → linked → first warm draw → first useful → visibly current. A uniform-only edit links zero programs. Check shader budgets below and exact, coherent frame crops during the wait.
- **Delete / stop.** Remove redundant pass work, broad recipe keys and the whole-style wait for proven compatible deltas. Reject a prewarm that moves the stall to initial load, another style or the next gesture.

### Lot 5 · One coverage query and tile table · Structure

- **Goal.** A tree block or coarser tile can replace only the area it can actually draw.
- **Scope.** Generalise `TreeCoverageQuery` and use the existing `DrapeSource` contract. Share one tile address, selection and fallback implementation across ground and drape, with separate storage policies. Migrate crowns, yard trees, grass and tier swaps first. Expose buildings through the same query. Exercise parcels, towns and roads through their existing routes.
- **Files.** `render/live/{contract,crownMode,groundLayer,groundPages,overlayLayer}.ts`, `render/world/{contract,tilePyramid,mapDrape,drapeAtlas,treesLayer,buildingsLayer}.ts`, `render/city/live/townLayer.ts`.
- **Gate.** Matrix parity, `felt_check.mjs --flicker` and blank/stand-in shares no worse. Add a reversal test spanning a partial block, a refused upload and an unready neighbour. Extend a field over woodland and build on an adjacent garden lot, then undo during tilt. Check old/new footprints, roof shadows and retained neighbouring blocks.
- **Delete / stop.** Delete duplicate tier fallback and per-layer pitch/yard readiness guesses. Preserve pinned coarse tiles, per-format allocators, the sharp native street path and any faster specialised draw kernel.

### Lot 6 · Define placement once per family · Structure

- **Goal.** A particular tree has the same root, species, size and seasonal state in every representation that shows it.
- **Scope.** Keep physical, painted and paper placement families. Own each definition with vegetation content and derive its GPU and CPU evaluators from it. Both use Lot 1’s snapshot. Ground can evaluate a cell procedurally without uploading every root. Standing meshes, billboards and export enumerate the same cells. Preserve planted orchard and yard anchors.
- **Files.** `render/ground/modules/crowns.glsl`, `render/ground/modules/painted/{paintedTrees.glsl,paintedPlacement.ts}`, `render/ground/modules/paper/paperMarks.glsl`, `render/{terrain3dTrees,world/paintedTrees3d}.ts`, `v2/exportTrees.ts`.
- **Gate.** Matrix parity, especially cold switch, pan and load. Add numeric CPU/GPU parity tests for all three families on fixed cells, negative coordinates, a clearing and winter. Compare top/tilt/export crops, roots, masks and shadows. Requalify FXC for any changed shader.
- **Delete / stop.** Remove the independently maintained placement formula per migrated family and guessed export/season inputs. Keep proven specialised evaluators behind the same definition if generic evaluation is slower. An unreviewed change to tree distribution fails.

### Lot 7 · Publish water geometry once · Structure

- **Goal.** A reach has the same banks, wet/dry state and crossings in material, ink, forest clearance and export.
- **Scope.** Publish geometry by immutable network × effective regime, with local moat/crossing cuts as dependencies. Preserve native vector water, hydrology-grid and imported/projected inputs. Share centrelines, physical widths, lake masks and bed edges. Derive persistent riparian vegetation from the same network’s long-term flow, so a seasonal ink change cannot move stable roots. Recipes keep ink width, colour and treatment. Route engine-side forest preparation through the same input definition.
- **Files.** `v2/display/{materialInputs,waterProducts}.ts`, `v2/{displayForest,exportTrees,engine}.ts`, `ui/vectorWaterRender.ts`.
- **Gate.** Matrix parity. Add one shared fixture for a dry reach, winter ice, a bridge and a moat, with equal-count geometry edits and undo. Compare all four readers, wet street cuts and exported bounds.
- **Delete / stop.** Remove per-reader segment extraction and private masks once readers have migrated. Preserve warranted differences in drawn line width and the cost of the fastest path for each style.

### Lot 8 · Trial separate canopy tiles · Optimisation

- **Goal.** Avoid rebaking the base during Painted map tilt or a vegetation-only edit.
- **Scope.** First count resident addresses with both bare and crowned tiles, bytes by tier, and bare bakes per tilt reversal. The current tile counter reports the main cache. Count the intersection with the bare cache on the diagnostic path. Prototype sparse canopy tiles only if the counts show plausible savings. The canopy owns crown pigment, coverage, height/normal as needed, and cast shadows.
- **Files.** `render/ground/families/painted-map.ts`, `render/ground/glsl/planes.glsl`, `render/live/{groundLayer,groundPages,materialLight}.ts`, `render/world/{drapedGround,terrainShader}.ts`.
- **Gate.** Measured whole-operation gain with no regression at rest, pan, first zoom-out, tilt, cold load or recipe switch. Compare shadow/occlusion crops, peak bytes, extra samples and compile budget at equal density and detail.
- **Delete / stop.** If the split wins, remove Painted map’s duplicate crowned/bare base jobs and keys. Otherwise discard the trial. Each further style earns its own adoption.

### Lot 9 · Optimise one measured drawing band · Optimisation

- **Goal.** Improve one shared vector replay, raster cache or field function where the matrix shows a cost.
- **Scope.** Start with Cadastre land-use fills or Parchment washes if still expensive. Compare native batching with a transparent world-aligned raster at equal sharpness. Keep regional roads as native strokes and contours as a field pass. Trial a far road band only if its own trace justifies it.
- **Files.** `render/cartography/{landRecording,landuse,roadRecording}.ts`, `render/gpu/replay.ts`, `render/live/{overlayLayer,contourInk}.ts`, `render/world/mapDrape.ts`.
- **Gate.** Show repeatable end-to-end gain above noise on the selected route. Check the first and repeated gesture, moving-frame edge sharpness, peak memory, worst frame, 4K and all matrix cells.
- **Delete / stop.** Remove the superseded cache branch only for a winning band. Keep canonical vectors for editing, cache misses and SVG. Revert any slower candidate or keep the faster style kernel behind the same entry point.

## Measurement and shader budgets

| When | What the implementer measures |
|---|---|
| Every lot | Use one versioned route on the existing V2 fixture. For **each** preset record rest (one forced redraw and subsequent idle submissions), pan out/back, zoom burst/reversal, tilt/orbit/return, cold switch and warm switch-back. Fix starting style for each transition, camera, inputs and timing, seed, biome/date, layers, quality, resolution, DPR, driver and cache state. Reset the context/profile for cold runs and record driver-cache state. Warm each target before measuring its warm return. Record initial load and first root separately so prewarming cannot hide work. |
| Each touched mechanism | Replay its relevant cells with per-layer GPU queries and CPU preparation/submission, frame p50/p95/worst, first useful, visibly current, release-to-sharp, blank/stand-in shares, jobs, links and peak bytes. Use matched moving-frame crops and settled images at the same pose. Use `quick_check.mjs` for correctness and fresh generation, `felt_check.mjs` for the established navigation route, its separate `--flicker` run for visual evidence, and the promoted `gpuframe.mjs` logic for GPU timings. |
| Before release | Sweep variants, custom recipes, night/winter, all climate zones, both underground biomes, saved/imported terrain, a dense town, a steep forest, first zoom-out and 4K. Check current/cropped/tiled PNG, SVG and mesh export. Repeat on constrained hardware and the owner’s Edge/RTX 3090 when available. |

**Comparison.** Run each lot against its immediate parent on the frozen fb5 route, retaining the original fb5 results to detect cumulative drift. Collect two baseline runs per profile, estimate a band per metric and cell, then compare alternating baseline/candidate runs. Repeat noisy or borderline cells before deciding. Missing evidence is inconclusive. Use the same reserved RTX 4090/D3D11 session for both sides. Require identical enabled content and sharpness, with the agreed 1% colour tolerance for equivalent pixels. A hole, double shadow or blurred street fails even if the image average passes. Structure passes inside the band with a deletion and a new test. Optimisation also needs a gain outside the band on its named operation. Never average away a single slower style.

**Measurement correction to the review.** In the existing script `--gpu-throttle` issues `Emulation.setCPUThrottlingRate` at 2×. Run constrained Light with that setting as a CPU-pressure proxy and qualify graphics limits separately on hardware. The current felt gestures run principally in Satellite, the GPU probe covers warmed overhead flings, and quick check covers correctness/load. The proposed matrix fills the missing cells. [Navigation protocol](NAVIGATION_PERF_PROTOCOL.md) · [Felt](../web/scripts/felt_check.mjs) · [Coverage thresholds](../web/scripts/felt_gate.mjs) · [GPU probe](../web/out/fb2/gpuframe/gpuframe.mjs) · [Quick check](../web/scripts/quick_check.mjs)

**Compile budget.** Each mechanism declares its required program set for a resolved recipe, target and context generation. Share identical sets across styles, warm one missing pass per slice and account for first-draw compilation on ANGLE/D3D11. The existing FXC target is about **1 s cold per bake pass**. The test guards 16 physical passes, 47,800 stripped bytes and 16 samplers per bake pass, and 20,000 bytes for each expanded overhead/tilted display program. A new variant, an additional pass or a larger shader requires new cold timings and a whole-route comparison even when byte checks pass. Budget foreground work, background prewarm, peak bytes and cancellations together. [Program budget](../web/tests/groundProgramBudget.test.ts) · [Physical pass graph](../web/src/render/ground/families/physical.ts)

## Content and drawing contracts

### Who publishes what

An immutable product’s identity is its runtime revision. Edits replace changed products and share the rest. Build each derived key from the objects actually handed to its builder. Add hydrology identity and an immutable effective display-state product, including biome, climate, calendar and season. One refinement to the review follows from `renderScene` memoising by World. Bind the effective display revision alongside `SceneRevisions` per resolved request, including overrides on the same World. Use existing dirty rectangles, block addresses and implicit tree/building identities. No new map-wide feature-ID registry is needed. [Retained scene](../web/src/v2/renderScene.ts) · [Immutable edits](../web/src/v2/networkEdits.ts) · [Local edit bounds](../web/src/v2/localEditRegion.ts)

| Source owner | Revision and dependencies |
|---|---|
| Terrain / biome service | Relief, natural cover, potential stands, species and density depend on map/seed and effective climate. Height seats meshes and supplies contours. Effective vegetation also reads land-use, town and corridor occupation and water. |
| Land-use generator/editor | `world.landuse` owns fields, parcel rings/holes, strips, orchards, hedges, holdings and rural reserves. Crops replace natural cover within accepted rings. Preserve a planted orchard even where wild roots are excluded. Both the vector plan and holding raster read this source. |
| Settlement index and native town plan/editor | Settlement membership and per-city revisions own native streets, lots, buildings, walls, gardens and yard plants. Accepted footprints, entrances and wall clearances reshape forest and cut rural cover. A garden can supply its own tree. A town street referenced by the regional editor keeps town ownership. |
| Hydrology service | Retained network and regime own lakes, banks, reaches, physical width and wet/dry/ice state. Read terrain and effective climate. Join local urban moat geometry for cuts. Feed water ink/material, clearance, road crossings and export. |
| Regional network and road editor | Accepted roads, rank, width and bridge approaches supply route geometry and clearance. Join relief, local water and native street endpoints at crossings. A drawn lane can change ink without changing its corridor. |
| Naming and annotation model | Names, pin edits and referenced anchors feed label layout. A moved feature updates its anchor. Renaming a town changes text and collision neighbours while ground, plan and meshes stay resident. |

### What changes on an edit

| Change | Keep | Invalidate locally |
|---|---|---|
| Display biome or season | DEM, unchanged networks/structures, season-invariant roots | Update the effective field, leaf/crop/water state and only consumers encoding the change. Recolour uniform-driven trees with zero instance uploads. |
| Extend a field over woodland | Other parcels and distant stands | Old and new rings, holes and filter/overhang margins → holding raster, natural stand exclusion, affected ground/drape and trees. Publish compatible surfaces together. |
| Convert a garden to a building or move a wall/street | Other towns, unchanged lot surfaces and DEM | Use old + new dirty rectangles for the plan, clearance/yard plants, soil cuts, roof raster, shadows and seated meshes that read the edit. Preserve street access. Undo follows the same dependency path. |
| Change road ink, contour interval or label font | Geometry, DEM and unrelated modules | Rebind the affected draw state and redo only raster tiles or text layout encoding it. Zero links when the program set is unchanged. |
| Move the sun or the camera | Source products and placement | Update live lighting or demand. Invalidate stored shadow images only when their baked direction changes. |

### Three interfaces implement the common rules

| Interface | What callers can rely on |
|---|---|
| `VegetationSnapshot` | Immutable field, final occupation, water mask, height, seed, effective zone/climate and season/calendar. One request per key, one result shared by ground, 3D and export. Coarse stand summaries and deterministic cell evaluation preserve the overview without enumerating trees. Distinguish an empty region from one still loading. |
| `Retained` | Request or join a key, advance a candidate within a time/byte budget, read the shown value and its status (empty, held, current, failed), then promote a complete compatible candidate. Report draw submission and settled state separately. Late jobs cannot displace newer requests. Pin old GPU storage until submission is safe, release cancelled allocations, and rebuild residency after context loss. |
| `CoverageQuery` | A frame/pose-scoped revision and coverage of a rectangle for a content class, calculated from this frame’s budgeted draw ranges. Extend `TreeCoverageQuery` to yards, grass and buildings. Flat contributors keep `DrapeSource`’s key, dirty bounds, ready/prepare/paint. Use the same frozen selection for the draw. |

The compositor owns projection, fixed layer order, depth/stencil, isolation, sampling, budgets, scheduling and readback. Each mechanism owns its cache, format, program set and paint dependencies. Charge shown + candidate + scratch at peak. Prioritise coarse coverage, visible holes and exact detail before prefetch. Use separate LOD enter/leave thresholds. A quiet view stops scheduling frames. PNG waits for current coverage and finished fades, tiled PNG uses gutters and one global placement, SVG requests paths/glyphs, and mesh export uses the same content snapshot. [Live contract](../web/src/render/live/contract.ts) · [Drape contract](../web/src/render/world/contract.ts) · [Pass keys](../web/src/v2/passes/pass.ts)

| Handover | Rule at the point of replacement |
|---|---|
| Crowns, yards and grass ↔ standing trees | After culling, budget and arrival fade, every intersecting part must actually be covered. Else keep flat plants and their shadows there. Blend locally with complementary coverage and one depth/shadow owner. Keep far stand colour and any hedge without a standing form. |
| Ground or drape tier ↔ requested tier | Use the exact tile, then the sharpest compatible recently shown cover, then a parent for newly exposed ground. Pin the root, retain both sides across reversal and defer promotion on failed upload. A known-empty tile is valid. A missing tile cannot clear the picture. |
| Parcel vectors ↔ baked field/draped plan | Match land-use revision, clipped rings and holes, slot order and adequate projected resolution. Replace the fill only where ready. Retain the recipe’s survey lines, field substrate and any independent farm building or orchard. |
| Town plan ↔ drape/volumes, regional roads ↔ drape | Keep lots, gardens and native streets on the relief. Far roofs own roofs only. Transfer flat roofs/walls/yard trees only across covered blocks with matching plan, seats, water cuts and shadows. Planar Cadastre/Minimal retain footprints in tilt. Regional strokes require matching network, wet cuts, width and projection. Never freeze a flat road over moving relief. |

**Per-mechanism recipe delta.** Diff the resolved slot, inputs, baked paint, uniforms, program set and dependent coverage. A label tint can redraw text alone. A stroke tint also invalidates drape tiles containing that ink. A ground-family or placement change can couple ground, canopy and standing trees. Prepare that group while other compatible layers remain responsive, then reveal it together. Incompatible whole-map changes retain the prior coherent frame. Counters must distinguish a link, a first-draw warmup, a rebind, a tile bake and a held presentation. [Current whole-picture hold](../web/src/v2/display/mapView.ts) · [Presentation](../web/src/v2/display/composedView.ts)

## Evidence and representation choices

The figures below come from fb3–fb5 on the reported hardware. They establish the cost to investigate. Lot 0 supplies the acceptance baseline. [Independent review](../web/out/fb5/FABLE-PLAN-REVIEW.md) · [Display audit](DISPLAY_AUDIT_2026-11-28.md) · [Earlier backend target](RENDER_BACKEND_PLAN.md) · [Style design](STYLE_ARCHITECTURE_DESIGN.md)

| Symptom or risk | Primary cause | Status and implication |
|---|---|---|
| A biome changes tree colour while old woods remain | Key/invalidation | fb5 switched to displayed climate and retained a compatible pair. A field took roughly 1–3 s on the reported map. Lot 1 fixes the remaining pending-key/listener gap. [GROUND2](../web/out/fb4/GROUND2-report.md) · [GROUND3](../web/out/fb5/GROUND3-report.md) |
| Moving a river without changing its point count can hit an old key | Key/invalidation | Verified code risk in forest and river/estuary material inputs. Add an equal-count test. [Forest request](../web/src/v2/displayForest.ts) · [Material key](../web/src/v2/display/materialTiles.ts) |
| Trees or grass pop, leave holes or double at their range edge | Lifecycle | fb5 tests submitted ranges and applies a 480 ms per-root arrival fade. Budgeted grass, partial tiles and the owner’s brown mountain overview still need capture. [TREES](../web/out/fb3/TREES-report.md) · [ASTRA-TREES](../web/out/fb5/ASTRA-TREES-report.md) · [BILLBOARD](../web/out/fb5/BILLBOARD-report.md) |
| White first zoom-out or blurred peripheral patches | Lifecycle | fb5 added a provisional root and pinned coarse coverage. Root stand-ins fell from two to zero in the reported burst. Capture missed about 2.4 s during motion, so the white frame remains unverified. [GROUND3](../web/out/fb5/GROUND3-report.md) · [ASTRA-VTILES](../web/out/fb5/ASTRA-VTILES-report.md) |
| Simple pans repeat tile or town preparation | Lifecycle | Wrong-tier baking and discarded mesh work contributed. Resuming building jobs cut buildings meshed over two Painted map pans from 590 to 246. [GROUND-SCHED](../web/out/fb3/GROUND-SCHED-report.md) · [TOWN](../web/out/fb3/TOWN-report.md) |
| Woods, winter, yards and export disagree between views | Duplicate placement/inputs | Placement mirrors, guessed seasonal zone and separate assets diverged. fb5 shares specimen masks and shading. Snapshot and placement parity still matter for yards and export. [TREES2](../web/out/fb4/TREES2-report.md) · [ASSETS](../web/out/fb4/ASSETS-report.md) · [ASSETS2](../web/out/fb5/ASSETS2-report.md) |
| Roads soften in motion or develop seams at joins | Sampling | Native geometry was present. A motion-time smoothing change and overlapping class coverage caused distinct defects. Coarse street frames fell from 79/148 to 0/152. Keep sharp sampling and class unions. [VEC](../web/out/fb3/VEC-report.md) · [ASTRA-VEC](../web/out/fb4/ASTRA-VEC-report.md) · [ASTRA-VTILES](../web/out/fb5/ASTRA-VTILES-report.md) |
| Fields, banks, lake edges and snowy woods lose their shape | Sampling | Coarse masks, footprint-dependent widths or material classification changed visible edges. Check high relief and holes in crop polygons. The land-use vectors already share a source. [GROUND-LOOK](../web/out/fb3/GROUND-LOOK-report.md) · [LOOK2](../web/out/fb4/LOOK2-report.md) |
| Contours are ready but a style switch still takes seconds | Hold/compile | Topographic ground programs ready at 2,002 ms, complete contours visible at 2,452 ms. Atlas submitted contours 2.26 s before the building presentation mark. Marks locate waits without attributing the entire interval to compilation. [ASTRA-VTILES](../web/out/fb5/ASTRA-VTILES-report.md) |
| Painted satellite first switch stalls | Hold/compile | An earlier separate family cost about 19 s cold. The present shared Satellite bake uses a lighting wash. Charge every new program variant to cold switch. [GROUND-SCHED](../web/out/fb3/GROUND-SCHED-report.md) · [GROUND2](../web/out/fb4/GROUND2-report.md) |
| Missing plan/relief, roof colour, mistaken contour visibility or detail choices | Recipe gap | Recent recipes restored Minimal parcels/relief, cultural roofs and independent contour visibility. Reported missing Cadastre land use and a Parchment → Satellite crash were unreproduced on the fixture. [STYLES](../web/out/fb3/STYLES-report.md) · [STYLES2](../web/out/fb4/STYLES2-report.md) |

Eleven symptom groups, counted once by primary cause: **2** key/invalidation, **3** lifecycle, **1** duplicated placement/inputs, **2** sampling, **2** hold/compile and **1** recipe gap. These counts include the equal-count key risk and unconfirmed reports. They measure neither frequency nor severity.

| Content | Choice and cost |
|---|---|
| Painted canopy | Today a hit on a lit ground tile needs no extra blend. A separate layer saves crowned/bare rebakes on tilt or local edits, but adds samples at rest and in gestures, and needs its own coarse coverage at first zoom-out. Give it a regional vegetation/season/paint/tier key and neighbouring shadows. Remove crown and crown-shadow inputs from the base key. A field, snow or clearing that really changes substrate still invalidates the base. Plane 0 already holds canopy coverage in alpha. Try the existing lighting resolve first. [Plane encoding](../web/src/render/ground/glsl/planes.glsl) · [Bake measurements](../web/out/fb3/GROUND-SCHED-report.md) |
| Canopy storage estimate | At 536² texels, an RGBA8 plane costs 1.10 MiB. A separate one- or two-plane canopy breaks even in raw storage when more than one or two thirds respectively of the same occupied addresses would otherwise retain an extra three-plane base, before mips, lighting and scratch. One full-screen RGBA8 fetch at 3,255 × 2,018 represents 26.3 MB of logical reads. Whole-tile medians of 0.97 ms physical and 1.74 ms Painted map measure the entire bake. Use the Lot 8 counters before projecting savings. [Page allocation](../web/src/render/live/groundPages.ts) |
| Roads | Keep retained regional strokes overhead and a separate drape in tilt, with physical lane substrate in the occupation material. fb4 moving-frame regional GPU work was 0.02 ms Satellite/Painted map, 0.16 Parchment and 0.21 Topographic. Baked roads save a rest draw on hits but tax pan/zoom misses, first overview and network/snow edits, and can blur thin lines. Native town street unions cost 0.29 ms Painted map and 1.58 ms Cadastre. Preserve water cuts, bridges and junction order. [Vector timings](../web/out/fb4/ASTRA-VEC-report.md) |
| Raster cache for vectors | Cadastre land use cost 2.09 ms GPU, Parchment land use 1.38 ms and symbols 1.08 ms on the fb4 board. Cache a contiguous static band only if **build + upload + repeated sampling + eviction/rebuild** costs less than repeated replay. Key by bounds/tier, contributing revisions, baked paint, clip/blend order, resolution and gutters. Admit only within a measured projected sharpness band with hysteresis. Keep live geometry for changing widths and text. [Per-feature GPU samples](../web/out/fb4/ASTRA-VEC-report.md) |
| Contours | Use the elevation-field pass in every style enabling contours, including drape/PNG. The 1 m survey previously sent 64,485 vertices and 810,105 bytes of path text. fb5 prepared the DEM in 86.75 ms cold and 0.01 ms resident. Topographic selection-to-visible fell from 5,733 to 2,452 ms, while Atlas and Parchment still took 3,279 and 1,933 ms. Keep recipe intervals/ink and on-demand paths for SVG/software. [Contour measurements](../web/out/fb5/ASTRA-VTILES-report.md) |

**Two implementation details checked against the review.** Painted’s current placement test checks shader tokens and CPU lattice behaviour. Lot 6 adds direct numerical comparisons between GPU and CPU results. The engine’s forest adapter already calls the displayed-river helper, so Lot 7 redirects that call as a reader of the shared product. [Painted tests](../web/tests/groundPainted.test.ts) · [Engine adapter](../web/src/v2/engine.ts)

## Appendix · What V2 draws today

This inventory describes the worktree at base `68626e88` with fb5 edits. Arrows run from overhead to tilt. “Drape” means projecting cached cartography onto relief. The table is hand-checked for this plan. Lot 2 makes it a generated view of the recipe data. [Preset registry](../web/src/render/style/index.ts) · [Resolved stack](../web/src/render/style/spec.ts) · [Volume selection](../web/src/v2/display/worldVolumes.ts)

| Preset | Ground, land use, water | Woods → tilt | Regional roads / contours | Town → tilt | Names |
|---|---|---|---|---|---|
| Satellite | Physical tiles, holdings, natural water | Stand mean/crowns → meshes | Strokes → drape / off | Native streets, far roofs → volumes | Haloed sans |
| Painted satellite | Same tiles, lighting wash | Same crowns → meshes | Strokes → drape / off | Painted palette, silhouette → volumes | Palette text |
| Painted map | Gouache tiles, crop rows, material water | Top sprites → billboards, separate yard stamps | Ink → drape / off | Native ink streets, far roofs → culture-coloured volumes | Off by default |
| Parchment | Direct paper → baked paper, field washes, ink water | Paper marks or vector stamps → eligible standing forms | Road wash → drape / fixed | Native streets, blocks, shadows → volumes | Serif |
| Atlas | Hypsometric paper → tiles, land fills, ink water | Forest tint | Ink → drape / on | Streets and roofs, installations hidden | Sans |
| Topographic | Survey paper, field strips, ink water | Field signs | Ink → drape / fixed 1 m | Survey streets, footprints → eligible volumes | Dense names/pins |
| Cadastre | Paper → tiles, rural/urban polygons, ink water | Class symbols | Ink → drape / sparse if enabled | Streets, lots and footprints stay planar | City, landmarks, pins |
| Minimal | Hillshade, pale land fills, simple ink water | Pale forest polygon | Ink → drape / off | Blocks, lots, footprints and neutral shadows stay planar | Place names |
| Illustration (hidden) | Baked brush wash, ink water | Atlas stamps after roads → drape | Ink → drape / off | Subtle plan/blocks → eligible volumes | Palette text |

Light/Auto can reduce crowns, standing trees and complex roads. Satellite diagnostics, Neural Earth and multiscale/brush variants change material modules. Painted satellite uses `parchment-render`. Illuminated and Engraving change paper marks. Watabou/Blueprint change Cadastre ink and roofs. Minimal is day-only. Illustration has colour/ink variants. Underdark uses cavern fields or paper ink, with fungi, roof, ornaments and lamps in tilt. Current outputs include PNG, tiled PNG, SVG and mesh export. [Live layer order](../web/src/render/live/contract.ts) · [Ground families](../web/src/render/ground/README.md)

### Mechanisms, caches, keys and readiness in the current tree

Use the row for each mechanism named in the preset table. A drawable previous result and a visibly current result are separate states.

| Mechanism / content | Files | Cache and key today | While the replacement prepares |
|---|---|---|---|
| Forest field and occupation | `v2/displayForest.ts`, `ui/forestOccupation.ts` | Up to three fields per terrain. Forest/climate, seed, clearing, grids and segment count. Occupation uses land-use identity plus roads, activities, nodes and town layouts | Reuse compatible field/occupation. Sync/async callers still assemble separately. |
| Material field → ground tile, crowns and crop rows | `v2/display/{groundProducts,materialTiles,materialInputs}.ts`, `render/ground/baker.ts`, `render/live/{groundLayer,groundPages,materialLight}.ts` | Three RGBA8 planes, optional lit copy. Key includes material, geometry/land/river inputs, tier/x/y and bare/crowned state | Double-buffered 128 px root, pinned coarse tiers, 512 px tile interiors. Hold compatible material while refining. |
| Holding detail and building clearance | `ui/{landDetail,occupationPreparation,forestOccupation}.ts`, `render/ground/modules/crops.glsl` | Land-use object + culture, grid limit and cell size. Worker caches occupation by revision and can merge accepted building surfaces locally | Occupation and holding detail arrive separately. Keep compatible ground until required planes draw. |
| Direct paper, pen marks and flat fills | `render/live/{directGround,directCache}.ts`, `render/ground/modules/paper/` | World-aligned colour grid by shown context, uniforms, extent, light and footprint | A linked program fills exposed pan strips. Retain prior compatible grid. Tilt and engraved scallops use tiles. |
| Vector land use, parcels, roads, bridges and farmsteads | `render/cartography/{landuse,landRecording,roadRecording}.ts`, `render/live/overlayLayer.ts`, `render/gpu/replay.ts` | Retained lists and buffers by scene/world, brushes, recording transform, visible classes, detail, paint and clearances. Seasonal ink slots can rebind | Replay installed geometry during recording/upload. Drape only when ordered contributors are ready. Fields stay on relief. Raised farm buildings follow the mesh row. |
| Wood/orchard signs and Illustration stamps | `render/cartography/{woods,penTiles,symbols}.ts`, `render/live/stampLayer.ts` | Spatial pen tiles or atlas batches by layer, density, source, options and holdings | Retain installed batch, or draw direct marks within budget. Ground-owned woods suppress duplicate signs. |
| Water ink and contours | `v2/display/{waterProducts,contours}.ts`, `render/live/{waterInk,waterLayer,contourInk}.ts`, `render/world/heightTexture.ts` | Water buffers by network, regime, widths and cuts. Contours use per-context R32F DEM by array identity, plus look and zoom band | Keep old ink or DEM until upload/link completes. Field draw covers the visible extent. |
| Relief mesh and vector drape | `render/world/{terrainMesh,drapedGround,mapDrape,tilePyramid,drapeAtlas}.ts` | RGBA overlay atlas by tier/x/y, paint key, source revisions, dirty regions and generation | Recently presented sharp patches, then coarse parents, cover missing tiles. Bake into a spare slot. |
| Town streets, lots, buildings, walls and gardens | `render/city/gl/frame.ts`, `render/city/live/{townLayer,farRasters,houseShadows,nightLamps}.ts` | Native plan/LOD buffers and class-union strokes. Drape by plan, padded town boxes, water/moat, yard and shadow state. Far roof raster by building set + roof paint/shadow | Replay previous prepared plan until tables, uploads and required extras are ready. Far raster replaces matching roofs only. |
| Buildings, enclosures, farms, bridges and groves in 3D | `v2/display/worldVolumes.ts`, `render/city3d/{display,yards}.ts`, `render/world/{buildingsLayer,buildingsCache,groveLayer}.ts` | Scene/block, level, seats, shaped ground and paint. Eight interrupted building jobs can resume. Groves keep shared geometry and scene instances | Previous ready mesh level until the new draw is admissible. Keep planar lots and gardens below volumes. |
| Forest meshes, painted billboards, yards and banks | `render/terrain3dTrees.ts`, `render/world/{treesLayer,treesBlocks,treesFade,paintedTrees3d,bankPlantsLayer}.ts`, `render/city/live/treeStamps.ts` | 96 m blocks by field, occupation, seed, water/height, yards and placement. Yard stamps also read biome/season. Banks have their own slots | Draw submitted ranges with distance/arrival fade. Only current full coverage can displace flat crowns. |
| Labels, special features and furniture | `render/live/{textLayer,glyphAtlas}.ts`, `render/world/caveLayer.ts`, `render/cartography/furniture.ts`, `v2/display/composedView.ts` | Label layout, DPR, relief and atlas. Fungi stream by cell, settings and heights. Frame/scale/legend/cartouche use a separate overhead canvas | Previous labels remain drawable. Cave can report ready while fungi stream. Furniture throttles during motion. |

**Boundaries.** Keep V2’s single visible WebGL2 compositor, camera/projection, art, cultures, quality controls, editor/picking semantics, no-WebGL fallback and export formats. Generation, settlement design, simulation, transport and persistence stay with their owners. Land-use and town edit/undo remain test cases in this plan. A new land-boundary or town-edit pipeline, universal feature receipts, GPU-uploaded root blocks and furniture migration are parked until a reproduced defect or measured cost justifies them. Start any root-block experiment on the CPU side, where 3D already enumerates roots. [Local occupation reuse](../web/src/v2/displayForest.ts) · [Live renderer](../web/src/render/live/README.md) · [Tilted world](../web/src/render/world/README.md)

**Terms.** A *source* owns map facts. A *product* is an immutable result from those facts. A *revision* identifies its inputs. A *recipe* chooses what a style draws. A *mechanism* draws it. A *kernel* is its specialised implementation. *Coverage* is the area it can draw this frame. A *handover* changes which mechanism draws that area.


## Addendum · Layers and shared tree placement (R-5, 11 December 2026)

This addendum responds to the owner’s request for modular layers reusable across styles and shared tree placement. It refines Lots 1, 2 and 6. Lot 0 (`web/scripts/style_matrix.mjs`) and Lot 3 (`render/live/retained.ts`, nine layers) have landed. The status table above the cards gives the state of the other lots.

**Layer model.** A layer draws one input product with one output mechanism under recipe parameters. It never assembles its own inputs, so styles reuse it by changing parameters. Lot 2’s `passes` entries gain `input` and `output` kinds.

- **Inputs.** *Raster*: DEM, forest field, occupation, holding grid, material planes. *Vector*: land-use rings, roads, water, town plan, anchors. *Multi-source compute*: products that join owners, such as occupation, water regime and the vegetation snapshot. *Noise*: seeded lattice hashes, `forestHash`, `paintWash` and `clumpNoise`.
- **Outputs.** *Raster*: ground tiles, direct grid, drape atlas, far roofs. *Vector*: fills, strokes, text. *Brush*: atlas stamps, marks and billboards. *3D*: relief, volumes, instanced trees.

| Layer today | Input → output | Shared / duplicated |
|---|---|---|
| Ground material, direct paper, contours | raster + noise → raster | Shared bakers; one family per style |
| Water | multi-source → vector, raster, clearance | Product started; readers still extract segments (Lot 7) |
| Land use, roads, towns, labels | vector → vector, drape, raster holding/roofs, 3D | Shared sources |
| Forest occupation (`v2/displayForest.ts`, `ui/forestOccupation.ts`) | multi-source → raster + exact rooms | Shared product; sync/async assembly duplicated (Lot 1) |
| **Trees** | raster + noise → brush, raster, 3D, export | **Placement exists in five forms** |

| Lot (each: no slower cell on `style_matrix.mjs` in any preset, render-board before/after, a deletion and a test) | Implements |
|---|---|
| **R5-1** Move the stand gate and samplers to `render/vegetation/placement.ts`. CPU families call it. Golden cells keep their roots. | Lot 6 (CPU) |
| **R5-2** Encode families as data and generate their GLSL lattice and gate. Check numeric CPU/GPU parity on fixed cells, negative coordinates, a clearing and winter. | Lot 6 (GPU) |
| **R5-3** Share one root-block cache, keyed by snapshot revision, for 3D, export and vector stamps, with dirty-rectangle invalidation. | Lots 1, 6 |
| **R5-4** `cartography/woods.ts` reads family roots instead of polygon lattices. This needs a look review. | Lot 6 |
| **R5-5** Add input/output kinds to the resolved recipe and generate the bilingual table. | Lot 2 |
| **R5-6** (optional) Use one root set: painted and paper marks aggregate physical roots. | Owner decision |

### Shared tree placement

`vegetationAtlas.ts` and `vegetationMix.ts` are already shared: 32 specimens with plan and elevation, plus brush choice by zone. Placement is not.

| Family | Overhead | 3D (export) | Lattice · density · scale |
|---|---|---|---|
| Physical: Satellite, Painted satellite | `crowns.glsl`, port of Rust `forest.rs` | CPU port `terrain3dTrees.ts` → meshes (physical) | 7 levels, 2–16 m · stand τ table · radius from height |
| Painted map | `paintedTrees.glsl` | `paintedPlacement.ts` mirror → billboards (**physical**) | Turned lattice, 0.6 × `crownSpacing` · cover × cluster wash |
| Parchment family | `paperMarks.glsl` | `paintedTrees3d.ts` `marks()` mirror → billboards (**physical**) | 6 m square · density + glades · 3.2–7.8 m symbols; LOD doubles per octave |
| Vector canopy, Illustration | `cartography/woods.ts` `canopyMarks` | none | 6 m, 4.5 m crowding · **land-use polygons**, not the field |
| Orchards, gardens, yards | `orchardRows.ts`, `sheetTreeMarks`, `cityGrove.ts` → `treeStamps.ts` | same; `TreeYards` | Planted anchors, kept |

Verified divergences:

- The samplers are duplicated: `bilinear` in `terrain3dTrees.ts`, and `byteBilinear` and `occupationAt` in `paintedTrees3d.ts`.
- Only physical placement checks the exact way and clearing room.
- Export forces `procedural-canopy` (`v2/exportTrees.ts`).
- Vector woods ignore the forest field.

**Per style versus common.** A `PlacementFamily` spec keeps each style’s lattice, density law, size law, species/brush law and overhead LOD. It takes recipe parameters such as `crownSpacing`, paper density and the conifer, palm and larch shares. All families share the stand gate: field cover and height, treeline, occupation class, rootlessness, woods distance, exact rooms, beach, cliff, water and defined height. They also share samplers, block enumeration, cache, IDs and invalidation.

**API.** `render/vegetation/placement.ts` provides:

- `family(id, params)` returns a spec whose `key` covers placement only.
- `rootsInBlock(snapshot, family, bx, by)` is a stepwise generator for the 96 m `TREE_VOLUME_BLOCK`. It returns `TREE_STRIDE` records for x, y, radius, brush or species, pigment, leaf-fall draw and flags, with stable `ids`.
- `gate(snapshot, x, y, cellHash)` is the only CPU gate.
- `familyGlsl(family)` generates the per-pixel lattice and gate, with its uniforms.

**Determinism.** A root is a pure function of seed, family salt, integer cell and snapshot samples at that root. `forestHash` is identical in TS and GLSL. Roots never depend on view, zoom, block order or date. Season remains a draw uniform. The larch share moves from the placement key to species. The paper LOD keeps a deterministic subset of level-0 cells. CPU roots use `Math.fround`. Parity tolerates a different result only for a trunk within one texel of a raster edge.

**Caching and invalidation.** Blocks are cached per family key and snapshot revision, with LRU eviction by bytes. One in-flight job serves 3D, export and stamps. Ground shaders evaluate procedurally and upload no roots. `treesLayer`’s `TreeSamples` check remains the fine filter. A field change, such as biome, climate or seed, drops every block. An occupation change drops blocks in the edit rectangles, grown by the family’s largest reach plus clearing setback. Those rectangles are `localEditRegions`, old ∪ new road corridors and building-merge rectangles. A recipe parameter drops that family only. A season change drops nothing.

**Wave 4 boundaries.** `displayForest.ts` still produces the field and the network-current occupation (R-2). The module reads `ForestOccupation` as an opaque product and imports `ForestRoom` and `ForestClearingRoom` without editing `forestClearance.ts` or `ui/forestOccupation.ts`. The R-4 per-pixel crown/no-crown cut at the 3D reach stays in `treesLayer.ts`, `groundLayer.ts` and `terrainShader.ts`. The module guarantees that the cut swaps a crown for the same tree.

**Consumption.** Satellite, Painted map and Parchment draw their family overhead, stand the same roots in 3D and export them. Illustration and vector canopy stamp roots from the chosen family after R5-4. Atlas, Topographic, Cadastre and Minimal keep their tints and signs, and use the physical family in 3D and export.

**Open questions.**

1. Should styles share the same trees (R5-6), or the same rules on per-style lattices? Shared rules are recommended first because they keep the look and speed.
2. Should Painted map and Parchment export their own trees?
3. Should vector woods follow the forest field? This would change Atlas and Illustration.
4. Should every family use exact road and clearing tests? Slightly fewer trees would stand along roads.

**Owner decisions (11 December 2026).**

1. Same rules for every style for now. Each style keeps its own lattice, density and brush. R5-6 (one shared root set) stays optional, for later.
2. Painted map and Parchment will export their own trees (R5-3).
3. Vector woods will follow the forest field (R5-4).
4. Exact road and clearing gates apply in every style, under a width rule: the narrower the way, the more crowns may overhang it. Trunks stay off the way's half width (`roadCorridor`: `max(1, width / 2)` for a covered footpath, track or lane; `width / 2 + 2.5` m for a cleared road). A crown may reach `WAY_CROWN_SLACK` = 1 m past that line. A 1.5 m footpath is fully covered, a 3 m track about two thirds per side, a 5 m lane about 40 %. A cleared road keeps its bed and a 1.5 m margin open. Before this rule, Satellite let crowns overhang a cleared road by their radius less 2.5 m.

**R5-1 and R5-2 (landed, 11 December 2026).** `render/vegetation/placement.ts` holds the samplers (`gridBilinear`, `gridByte`, `occupationAt`, `forestBeachAt`), the cliff and beach draw (`woodsCliffShare`, `rockRooted`), the exact rooms (`wayRoomOf`, `clearingRoomOf`, `wayKeeps` on `ForestRoom.keepsCrown`) and the shared CPU `gate`. The families are data in `PLACEMENT_FAMILIES`: rejected occupation classes, open-ground rule and beach draw. `familyGlsl` generates each family's `placement<Family>Gate(Occupation o, float radius)`, appended to `landUse.glsl`. The occupation now carries the root exclusion distance `room`. `crowns.glsl` uses the gate with the stand radius, `paintedTrees.glsl` with the stamp radius, and `paperMarks.glsl` with the mark's true radius. `terrain3dTrees.ts` and `paintedTrees3d.ts` call the same module. Their duplicated samplers and gates are removed. `tests/render.treePlacement.test.ts` evaluates the generated expression on CPU against the CPU gate on a real occupation raster (cleared road, covered track, defensive clearing, negative coordinates). The season never enters the gate. Lattices remain per family. Generating them is left to R5-3 and R5-4.

**R5-5 (landed, 11 December 2026).** Each resolved pass now carries `input` and `output` kinds (`render/style/layerKinds.ts`), derived from its inputs and the material modules: for example, Atlas and Illustration land use reads vector, raster, multi-source and noise and draws vector and brush once woods follow the forest field. `tests/render.styleLayerKinds.test.ts` generates the bilingual table ([English](STYLE_LAYER_KINDS.md), [French](STYLE_LAYER_KINDS_FR.md)) from the recipes of every style and fails when the stored table drifts. No visual change.

**R-5 perf gate (11 December 2026).** ff0bd1fa3 against 109fa4625, RTX 4090, one page, two decors (`city-temperate-river-s`, forested `city-09-boreal-river-s`), nine styles: 2D pan, 2D zoom, 3D entry and 3D pan show no slower style beyond run-to-run noise (2D CPU frame within 0.1 ms, no slow frames). Probe and results: `web/out/todo-1211/R5-34/` (`perf_gate.mjs`, `gate2d-*.json`, `compare.mjs`).
