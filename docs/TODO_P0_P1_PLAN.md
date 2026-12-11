# TODO P0 + P1 — attack plan (2026-12-11)

Source: `TODO.md` (sections above "Macro Backlog"). Scope: the 5 P0 items and the 31 P1 items. P2 and the macro backlog are out of scope.

Owners: **Opus** = Claude Opus 5.5 high (Agent tool). **Sol** = Codex CLI `gpt-6.2-sol` high. Rough split: Opus for Rust generation, algorithms, diagnosis and GPU; Sol for contained web/UI lots. Every Sol lot gets a short Opus review before it lands.

## Ground rules (apply to every lot)

- Work in the main checkout `D:/workspace/self/magna-urbis` on `main`; lots in one wave touch **disjoint files** (listed per lot). A file owned by another lot of the same wave is read-only.
- **Agents do not compile or run tests** (no `cargo`, no `npm run prepare:v2`, no browser). They write the code and the test, then stop and report "written" with the exact test commands. Exception: the street lane (below), which needs replays in its loop.
- Supervisor, per wave: register the batch in `BUILD_COORDINATION.md` → one build (native engine `magna-urbis-local` + `cargo test --no-run` for the touched crates; WASM mono + threads only if `rust/bridge` contracts or WASM-reachable Rust changed) → run each lot's tests once → one correction batch → one fix build → commit to `main` as dunkean → add user-visible bullets to `docs/DESKTOP_RELEASE_NOTES.md` under the upcoming version → status point to the owner before the next wave.
- Fix rule: change, one compile, the covering test, report. No sweeps, no proof-that-it-failed, one correction max then report the root cause.
- Time box: 45 min per agent. GPU work on the RTX 4090 only (`VK_LOADER_DEVICE_ID_FILTER=0x2684`), one page.
- Repro codes from the TODO stay attached to their lot. If an MU3 code does not reproduce, ask the owner for the exported project.

Sol launch template (prompt written to a file first; run from a bypass-permission shell):

```bash
codex exec -m gpt-6.2-sol -c model_reasoning_effort='"high"' -c approval_policy='"never"' \
  -s danger-full-access -C D:/workspace/self/magna-urbis \
  -o web/out/todo-1211/<lot>/result.md - < web/out/todo-1211/<lot>/prompt.md
```

## Wave 0 — preparation (supervisor, ~15 min)

1. `git fetch` + check `main` is level with `origin/main` (done 2026-12-11: 0/0).
2. Copy `web/out/roads-2026-11-20/roads_metrics.py` into `tools/roads_metrics.py` (it is not in git; the street lane needs it).
3. Freeze a **before** build: copy `magna-urbis-local.exe` and the `urban_case_replay` / `moat_probe` / `landuse_replay` examples to `web/out/todo-1211/baseline/` for before/after replays.
4. Create `web/out/todo-1211/<lot>/` with one `prompt.md` per lot of wave 1.

## Wave 1 — P0 (5 lots in parallel)

| Lot | Owner | TODO item |
| --- | --- | --- |
| P0-1 Biome kept + Relief reroll | Sol | Generation keeps the chosen biome; explicit reroll in Relief |
| P0-2 District and building editing | Opus | Fort without effect, houses not regenerating, height ignored, selection sync |
| P0-3 Orchards back | Opus | Orchards vanished from land use |
| P0-4 Save / reopen | Opus | Save and reopen keep every edit |
| P0-5 OSM import path | Sol | Overpass 502, timeouts (+ P1 "simplify the flow", same files) |

**P0-1 — Sol.** Files: `web/src/v2/fullGeneration.ts`, `web/src/v2/page/stageChain.ts` (only `runFullGeneration`/`regenerateBiome`), `web/src/v2/terrainControls.ts`, `web/src/v2/displayBiome.ts`, `web/src/v2/stageChain.ts` (`displayBiomeNote`).
Known cause: after a map exists, a biome pick only sets `appearance.biome`, which is not in the `relief-source` validity key, so full generation reuses the old terrain. Fix: make the chosen biome part of the relief key (a biome change marks the relief stale and full generation regenerates it). Add a permanent **Reroll relief** button in the Relief tab (next seed, same biome); drop the conditional "regenerate for this biome" note if it becomes redundant.
Test: extend `web/tests/v2FullGeneration.test.ts` — pick biome B after a map in biome A, run full generation, assert the terrain request carries B. Command: `cd web && npx vitest run tests/v2FullGeneration.test.ts tests/v2TerrainControls.test.ts`.

**P0-2 — Opus.** Files: `web/src/v2/localUrbanEditor.ts`, `web/src/v2/page/houseInspector.ts`, `web/src/v2/page/subdivisionInspector.ts`, `web/src/v2/urbanEditOptions.ts`, `rust/bridge/urbanHouseEdits.ts`, `rust/crates/core/src/urban/edits/parcel_edits.rs`, `rust/crates/core/src/urban/kinds/fort/urban.rs`.
Leads from the code map: (a) the quick district select offers `garrison`, but Rust builds a fort only for `fortified-garrison` — offer the right role, and when no block is free make the warning `garrison_no_site` visible in the panel; (b) height: `isMassingEdit` accepts only `roof`, `floors`, `roof_pitch_deg` and the native path hides Height — wire height (or floors-from-height) through; (c) houses not regenerating: check the `forced_use` / `building_seed` salt in `parcel_edits.rs:452-520`, a reroll must change the salt; (d) on building selection, refresh the entity sheet and the Edit tab fields from the selected building. First reproduce each symptom through `?test=1` reading (no browser run), state the cause in the report.
Tests: one Rust unit test per Rust fix in `urban::edits::` (fort role builds a fort court; reroll changes the house); vitest for role list and selection sync in `web/tests/v2UrbanEditOptions.test.ts` / `v2Edits.test.ts`. Commands: `cargo-sync.ps1 test -p magna-urbis-core --lib urban::edits::`, `cargo-sync.ps1 test -p magna-urbis-core --lib urban::kinds::fort`, `npx vitest run tests/v2Edits.test.ts tests/v2UrbanEditOptions.test.ts`; then `web/scripts/v2_subdivision_editing_check.mjs` once on the built page.

**P0-3 — Opus.** Files: `rust/crates/core/src/landuse/rural.rs`, `allocation.rs`, `tests.rs`.
Leads: re-scoring at `rural.rs:990-1064` (garden wins first; orchard needs `watered` `dw<250` from `e85281d22` and `hq-0.13g>0.77`), then the class-agnostic `rank()` added in `d6eb5fa56` may drop small orchard patches. Restore a credible orchard share on temperate/mediterranean maps (do not start the landuse diversity work — the owner wants that afterwards). Check the render side still maps class 5 (`web/src/render/cartography/landuse.ts`, `landUse.glsl`) — read only, report if broken.
Test: new `landuse::tests::temperate_farmland_keeps_orchards` asserting `n.orchard > 0` and a minimum area share on a temperate case; existing `landuse::` suite stays green. Command: `cargo-sync.ps1 test -p magna-urbis-core --lib landuse::`. Then one `landuse_replay` before/after on a temperate case (supervisor).

**P0-4 — Opus.** Files: `web/src/v2/project.ts`, `projectBinary.ts`, `projectJson.ts`, `web/src/v2/page/projects.ts`, `web/src/v2/autosave.ts`, `web/src/v2/page/exports.ts` (save path only).
Leads: autosave stores settings + mods, not the world, so world-only edits (e.g. the local road of `connectLocally`) are lost on resume; `applyDirectMapEdit` clears `state.mods`. Inventory every edit kind (relief/contours, rivers, roads, settlements add/move, quarters, blocks, parcels, buildings, labels/names/visibility, toponyms, appearance) and make each one survive save → reopen and autosave → resume.
Test: a round-trip test `web/tests/v2ProjectRoundTrip.test.ts` that builds a project with one edit of each kind, serialises (JSON and binary), reloads, and compares. Command: `npx vitest run tests/v2ProjectRoundTrip.test.ts tests/v2Autosave.test.ts tests/v2ProjectBinary.test.ts`.

**P0-5 — Sol.** Files: `web/src/v2/osm/osmDialog.ts`, `osmSources.ts`, `browserSources.ts`, `osmFile.ts`.
Leads: "Open Query in Overpass" sends the whole query as a GET `?Q=` URL (likely too long → 502): open overpass-turbo with a short query or copy the query to the clipboard with instructions; raise `OVERPASS_IMPORT_TIMEOUT_SECONDS` (45 s) and `FIRST_RESPONSE_WAIT_MS` (25 s), rotate the `OVERPASS_ENDPOINTS` on timeout and fall back to POST. Same lot (P1 OSM, same files): remove the shell-script step from the flow, say exactly what to export from Overpass and which formats to import, add a "?" help on the query, repair the relief preview at import (`osmDialog.ts:509`). English text plus French translation in the locale files.
Test: `npx vitest run tests/v2/osmDownload.test.ts tests/v2/osmFile.test.ts`; supervisor runs `web/scripts/osm_probe.mjs` once.

End of wave 1: build, tests, one fix batch, commit, changelog, **status point to the owner** (P0 closed before any P1 lands).

## Wave 2 — P1 generation flow + terrain (6 lots)

| Lot | Owner | TODO items |
| --- | --- | --- |
| G-1 Settlement distribution | Opus | Default distribution by biome/size/relief, population in labels, manual placements counted, reroll next seed, full generation follows the panel; archipelagos |
| G-2 Three-step generation + City tab | Opus | Cities → roads → villages/hamlets; visible "Add settlement + population"; City tab all vs one, reroll whole city |
| G-3 Move settlements 2D/3D | Sol | Place/move after generation in 2D and 3D; roads prompt with "don't ask again / always yes / always no (default)" |
| G-4 Relief steepness | Opus | Softer procedural relief, mountains in the sea; check the 0.5–0.6 talus |
| G-5 Basin lake vs sea | Sol | Basin rendered lake at the bottom, sea at the rim |
| G-6 Advanced parameters | Sol | Reorder, always show value or checkbox, layout |

**G-1 — Opus.** Files: `rust/crates/core/src/settlements/placement.rs` (`class_requests`, `zipf_requests`, `LandMasses`), `web/src/v2/regionalPopulation.ts`, `regionalPopulationEdits.ts`, `settlementDefaults.ts`, `settlementPopulationPanel.ts`. Add a biome term per category (none today), show `plan.classSizes` (mean population) in each category label, make the "Placed" totals and the class inputs come from the same source including manual places, adjust totals when a placed settlement changes size/category, reroll uses the next seed, full generation reads the displayed config. Archipelagos: review `MAINLAND_SHARE=0.4` and the border-entry rule for 1000+ places so islands get a proportional share. Tests: `settlements::placement::` (new: archipelago share per island; biome changes counts), `npx vitest run tests/v2RegionalPopulation*.test.ts tests/v2SettlementDefaults.test.ts`.

**G-2 — Opus.** Files: `web/src/v2/stageRegistry.ts`, `web/src/v2/page/generation.ts`, `web/src/v2/page/stageChain.ts`, `web/src/v2/engine.ts` + `engine.worker.ts` (region actions), `web/src/v2/smallPlaces.ts`, `web/src/v2/page/places.ts`, `web/src/v2/page/townInspector.ts`, `web/src/v2/page/settlementAdd.ts`, `rust/crates/core/src/settlements/mod.rs` (`generate`). Split region generation into towns (above the village class) → roads between them → villages/hamlets filled in and connected. The Add-settlement button with a population field is visible from the start (before any generation). City tab: one explicit choice "all cities / selected city", and keep the whole-city reroll. Tests: `settlements::` Rust test that phase 3 never moves phase-1 towns; vitest `tests/v2/settlementAdd.test.ts tests/v2UrbanSeeds.test.ts`; supervisor runs `v2_region_stages_check.mjs`, `check_v2_city_pipeline_ui.mjs`.

**G-3 — Sol.** Files: `web/src/v2/townMoveEditor.ts`, `townMove.ts`, `web/src/v2/page/mapEditing.ts` (move commit section only, lines ~239-290), `web/src/v2/page/editingToolbar.ts`. Picking must use the 3D view when tilted (today `screenToWorld` 2D only). After a move: dialog "Regenerate roads?" with Yes / No and a "Don't ask again" box; a persistent preference Ask / Always yes / Always no, set from the dialog and editable in settings. Default value: **Ask** (owner, 2026-12-11). The roads pass must be roads-only, not a full `region` rerun that resets cities (coordinate with G-2's roads action name — G-2 exports it, G-3 calls it). Tests: `npx vitest run tests/v2TownMove.test.ts tests/v2/townMoveEditor.test.ts`; supervisor `v2_move_check.mjs`.

**G-4 — Opus.** Files: `rust/crates/terrain/src/lib.rs` (`relief_mountain_parameters`, talus), `engine.rs` (`cut_zone_sea`, `coast_talus`), `coast.rs`. Mixed-relief talus = `0.2 + 0.65*mix` ≈ 0.525 at the default mix; Hills ×2.1 since `88600438b`. Soften steep slopes and taper relief to the shore so mountains do not stand in the sea. Test: `-p magna-urbis-terrain --lib` new test bounding the max slope on a mixed-relief seed and the shore slope; before/after heightmap shots on 3 seeds (supervisor, 4090).

**G-5 — Sol.** Files: `web/src/render/ground/modules/waterBase.glsl`, `waterCompose.glsl`, `web/src/v2/terrainProjection.ts`, the uniform/texture plumbing that already carries `seaMask` (`rust/bridge/hydrology.ts:176`). The shader decides sea from height ≤ 0 only; use the hydrology sea mask so an enclosed below-zero basin draws as lake. Repro `cyb1fa4278h_bo1qm` at commit `0f1e6ca6`. Test: vitest on `terrainProjection` (basin below 0 not connected to the border → lake); supervisor shot of the repro.

**G-6 — Sol.** Files: `web/src/v2/advancedPanel.ts`, `urbanControlSchema.ts`, `urbanControls.ts`, `parameterForm.ts`. Order sections and fields by importance, show a value readout or a checkbox for every field, tidy the layout. No parameter semantics change. Test: `npx vitest run tests/v2UrbanControls.test.ts`; supervisor `v2_workbench_layout_check.mjs`.

## Wave 3 — P1 editing + land use quality (5 lots)

| Lot | Owner | TODO items |
| --- | --- | --- |
| E-1 Edit tab: city content | Opus | Three-section Edit tab; keep the selected city; open controls on selection; reroll quarters/houses; Shift multi-select; merge contiguous elements |
| E-2 Edit tab: tracés | Opus | Road/river editing, control points, river from a source, road between two points, easier selection for deletion |
| E-3 Edit tab: names + eye | Sol | Select/rename/show-hide every nameable object; name peaks, islands, coves; check sea/lake coverage; fix the eye toggle |
| E-4 Building view / Generated Building window | Sol | Incomplete display, 3D preview, Generate changes the house |
| L-1 Land use quality | Opus | Farm ground spilling onto fields; staircase field contours and inner noise by map scale (Manhattan); design note for land use by biome/culture/style |

**E-1 — Opus.** Files: `web/src/v2/page/elements.ts` (dock markup), `web/src/v2/editingTools.ts`, `web/src/v2/urbanEditScope.ts`, `urbanEditMerge.ts`, `subdivisionEdits.ts`, plus `rust/crates/core/src/urban/edits/blocks.rs` if merging needs it. Owns the dock skeleton: three sections **City content / Paths / Names**; E-2 and E-3 fill their section bodies (E-1 defines the mount points first and lists them in its prompt output). Tests: `npx vitest run tests/v2SubdivisionEdits.test.ts tests/cityEdits.test.ts`, `urban::edits::` for merge; supervisor `v2_parcel_merge_check.mjs`, `v2_editor_levels_check.mjs`.

**E-2 — Opus.** Files: `web/src/v2/networkEditor.ts`, `networkEdits.ts`, `roadEditing.ts`, `riverWaypoints.ts`, `web/src/v2/page/mapEditing.ts` (road/river editor sections). Tests: `npx vitest run tests/v2NetworkEdits.test.ts tests/v2/roadControls.test.ts tests/v2/roadGestures.test.ts`; supervisor `v2_road_editor_check.mjs`, `v2_road_ux_check.mjs`.

**E-3 — Sol.** Files: `web/src/v2/mapLabelEditor.ts`, `drawnLabels.ts`, `placeRename.ts`, `toponymOverrides.ts`, `nameVisibilityControls.ts`, toponym generation for peaks/islands/coves (locate in `web/src/v2` or `rust/crates/*/toponym*`). Eye cause (verified): three paint states, off-screen "shown" paints as "undrawn" with the hidden icon, so the next click re-sends "show". Fix: two states driven by the stored `hidden` flag, icon updated on click, redraw queued (not dropped) when `state.busy`. Tests: `npx vitest run tests/mapLabelEdits.test.ts tests/v2LabelPersistence.test.ts tests/v2ToponymOverrides.test.ts`.

**E-4 — Sol.** Files: `web/src/v2/page/buildingWindow.ts`, `web/src/v2/buildingPreview.ts`, `web/src/v2/page/entitySheet.ts`, `entityFacts.ts`. Generate must draw a new seed (today it reruns the same seed, deterministic → same house); give city-volume / TS-backend buildings a 3D volume or a clear message; fix the truncated panel. Test: new `web/tests/v2/buildingWindow.test.ts` (Generate changes the seed); supervisor `houses_render_check.mjs`.

**L-1 — Opus.** Files: `rust/crates/core/src/landuse/rural.rs` (clip and vectorize sections), `rural_farms.rs`, `raster.rs`, `allocation.rs`. Fields are clipped against settlements/roads/water but never against farm `lot` polygons — add that clip. Staircase: `room()` is 0 near raw water, warp `ws=cell/19.2` and pattern spacing `max(2*cell,56)` scale with the map — make contour smoothing and inner noise scale-independent (Manhattan repro `hner7q00ffh-00ff00z3q0z4d00_o30o40o51:reyJuYW1lcyI6eyJ0aXRsZSI6Ik1hbmhhdHRhbiJ9fQ`). Write `docs/LANDUSE_BY_BIOME_CULTURE_DESIGN.md` (one page) for "rethink land use by biome, culture and style" — **owner validates before any code**. Tests: `landuse::` (new: no field polygon overlaps a farm lot; contour step count bounded at two cell sizes).

## Wave 4 — P1 render, performance, OSM data (7 lots)

| Lot | Owner | TODO items |
| --- | --- | --- |
| R-1 Farm plinth + 3D motifs | Sol | Isolated farms with a storey-like plinth; 3D equivalents of 2D motifs (trees, silos) |
| R-2 Trees vs roads | Sol | Recompute trees after a road move; remove 2D riverside trees crossed by roads |
| R-3 Modern roads | Sol | Modern roads rendered as stacked circles |
| R-4 Far tiles + side trees | Opus | Degraded far tiles at max dezoom (45°, 0°, alpine satellite); 2D tree colour jumps on view sides |
| P-1 Edit speed | Opus | Footprint-limited recompute for building / block / parcel edits |
| P-2 Land use speed | Opus | Land use cost: logic, code, parallelism |
| O-1 OSM data | Opus | Fragmented coastline and sea; keep imported rivers, no new ones; imported buildings take priority |

(R-1..R-3 are small — run them as one Sol session if the machine is busy.)

- **R-1 — Sol.** `web/src/render/farmRoofs.ts` (`farmPlacedBuildings`: `ground_z_m = platformTop` + `heightM ?? 1.5`), `web/src/render/city3d/terrainSeat.ts`. Repro `hner7q00ffh-…` (Manhattan code above). Test: `npx vitest run tests/farms.test.ts`.
- **R-2 — Sol.** `web/src/v2/displayForest.ts` (`v2Corridors`, occupation key, `localEditRegions` reuse path), `web/src/render/world/bankPlants.ts`, `web/src/render/forestRoom.ts`. Tests: `tests/render.forest-roads.test.ts tests/v2/roadForestEdits.test.ts`.
- **R-3 — Sol.** `web/src/render/roadSurface.ts` (round joins per vertex → single-cover join or stencil), `web/src/render/cartography/roads.ts`. Test: `tests/render.roadSurface.test.ts`. Perf check in every style (no regression rule).
- **R-4 — Opus.** `web/src/render/world/tilePyramid.ts`, `cityFarRaster.ts`, `mapDrape.ts`, `drapeAtlas.ts`, `world/treeSelection.ts`. Tests: `tests/world.tilePyramid.test.ts tests/cityFarRaster.test.ts`; supervisor `render_tile_seams_check.mjs` + before/after at max dezoom 0° and 45°, satellite alpine.
- **P-1 — Opus.** `rust/crates/core/src/urban/edits/quarter_splice.rs`, `edits/blocks.rs`, `edits/parcel_edits.rs`, `urban/pipeline/parcels.rs`, `web/src/v2/rustUrban.ts` (`scopedBlockEdit` bail-outs). Today a quarter edit lays out the town twice and any block/parcel shape edit reruns the whole parcel chain. Goal: footprint-scoped recompute + model replacement for building/parcel/block edits; measure before/after time on one city edit of each kind. Tests: `urban::edits::`, `tests/v2Edits.test.ts`.
- **P-2 — Opus** (after L-1 landed). `landuse/par.rs` and serial hot spots (`access_field`, `rank`, `remove_islands`, `fields::partition`, `vectorize`); profile with `ms.lu.*` stats and `landuse_replay` on the 200 km repro (see memory "large map repro"). Output must stay visually equivalent; report times before/after.
- **O-1 — Opus.** `web/src/v2/osm/osmImport.ts` (query `natural=coastline`, build coastline + sea mask instead of `coastline: []`, `seaFraction: 0`), `osmBuildings.ts` (imported buildings override Magna Urbis rules), the import hydrology options (keep imported waterways, disable river generation and, if it causes the fragmentation, hydraulic erosion). Test: `tests/v2/osmFile.test.ts` + supervisor `osm_probe.mjs` on a coastal square.

## Wave 5 — P1 render layers (1 lot, last)

**R-5 — Opus.** "Organise rendering in modular, reusable layers… share tree placement between Satellite, Parchment and Painted Map." Continue `docs/RENDER_PIPELINES_PLAN.md` rather than a new design. Step 1: a short addendum (inputs raster/vector/multisource/noise, outputs raster/vector/brush/3D) and the shared tree-placement module (`displayForest.ts`, `cartography/woods.ts`, `painted/paintedPlacement.ts`, `vegetationAtlas.ts`, `terrain3dTrees.ts`) — owner validates. Step 2: implement in structure lots gated on equal speed in every style (no perf regression; render board before/after).

## Street lane — P1 towns, roads, walls (serial, Opus, from wave 2 on)

The owner's rule for street generation: **one lot at a time**, replay and metrics in the loop, each lot shows its gain and no slowdown before the next starts. This lane runs beside the waves with one Opus agent at a time, allowed to build the replay examples through `cargo-sync` (the only agent with build rights; it registers each build in `BUILD_COORDINATION.md` and does not run during the wave builds). Fixed replay set: ~20 towns captured once (walled/unwalled, river/coast, 600–1000 villages, 3 cultures), with `urban_case_replay`, `moat_probe`, `street_probe`, `tools/roads_metrics.py`.

1. **S-1 Walls vs roads and bridges** — `urban/fortification/crossings.rs` (`stop_at_curtains`, `close_crossings_at`: `water_way` streets pass untouched), `dead_gates.rs`. Remove orphan roads and useless bridges cut off by a wall; a road cut by a wall either gets a gate or stops short on both sides. Castles inside citadels (with some outside, `composition/curtains.rs`, `fortification/options.rs`); forts more often on heights (`kinds/fort.rs` `prefer_height`). Tests `urban::fortification::`, `urban::kinds::`.
2. **S-2 Gates: angle and count** — `fortification/gate_budget.rs` (`fit_passages`). Enforce ≥ 35° between road and wall; under that, run the road along the wall then turn at a right angle with a smoothed join. Gate count from population (`gate_budget`), other local/regional roads join a main road that serves a gate, or are shortened when secondary streets already reach a gate. Tests `urban::fortification::gate_budget_tests`.
3. **S-3 Junction cleanup** — `urban/network/junctions.rs`, `parallel.rs`, `ends.rs`. Trim overshoots, merge very acute or close parallel roads, study simplifying dense cliques near coasts and ports. Tests `urban::network::`; `street_probe` overshoot/near-parallel counts must drop.
4. **S-4 Regional junctions** — `settlements/roads/network.rs`, `urban/network/exits.rs`. Major roads stop at the town entrance or converge on an identifiable place (market, palace, town hall). Tests `settlements::roads::`, `urban::network::`.
5. **S-5 Organic villages, no V streets** — `urban/kinds.rs` (`village_form`), `kinds/small_layout.rs`, `kinds_street_village.rs`, `parcels/organic.rs`. 600–1000 villages: organic forms; internal streets avoid unmotivated V shapes (Y, U, |_| instead; V allowed on steep terrain). First locate where the V comes from. Tests `urban::kinds::`.

Each S lot: before/after metrics table + 2D sheet of the replay set (one style, 20k-town rule for shots), owner looks before the next lot.

## Model split

| | Opus | Sol |
| --- | --- | --- |
| Wave 1 | P0-2, P0-3, P0-4 | P0-1, P0-5 |
| Wave 2 | G-1, G-2, G-4 | G-3, G-5, G-6 |
| Wave 3 | E-1, E-2, L-1 | E-3, E-4 |
| Wave 4 | R-4, P-1, P-2, O-1 | R-1, R-2, R-3 |
| Wave 5 | R-5 | |
| Street lane | S-1 … S-5 | |
| Reviews | one Opus review per Sol lot | |

≈ 19 Opus lots + 10 Sol lots + 10 short Opus reviews.

## Dependencies and order

- Wave 1 lands and is checked by the owner before any P1 lot starts (P0-2 and P0-4 change the edit and save paths that waves 3–4 build on).
- G-2 defines the roads-only action that G-3 calls; G-3's prompt names it as a contract.
- E-1 owns the Edit dock skeleton; E-2/E-3 only fill their sections.
- P-1 after E-1 (both touch urban edits); P-2 after L-1 (same land-use files).
- R-5 last (touches the tree placement R-2 and R-4 fix).
- Street lane S-1 can start with wave 2; it shares no files with the waves except `settlements/roads/` (S-4 runs after G-2 has landed).
