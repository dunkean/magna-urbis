# Growing a town from an existing plan

V2 implementation plan · [Editing backlog, E35](BACKLOG_EDITION_CARTE_V2_FR.md) · 16 December 2026

The original review used revision `6f64d34d2` and Fable (`claude-fable-5-2` in the Claude Code CLI, read-only). Section 1 records the implemented scope and measurements. Section 2 records the design review. Sections 3 through 8 describe the design goals and remaining tests.

**Visual acceptance criterion.** Alternate two maps at the same scale. The road from the bridge to the square should be recognizable, the blocks beside it should survive and new houses should appear on some of them. At a later stage the same street can lead to a gate and a suburb. The result should also resemble a directly generated town with the same culture, terrain, roads and final population.

## 1. Using settlement history

Without history, enter one population. Enable **Settlement history**, set **Original population** and **Final population**, then choose **Generate with this history**. The endpoints are whole numbers between 1 and 5,000,000. The endpoints must differ. A higher original population starts a decline. The inspector reports the population actually on the map.

Use **History and events** in **Explore growth** to append another population after the final stage. Keeping the original village as the origin allows a different branch. The path 500 → 1,500 → 3,200 → 6,400 can differ from 500 → 6,400 because earlier streets, plots and walls constrain later decisions.

### Exploring a history

Open **Explore growth** in Cities. The marker on the slider and the highlighted stop identify the applied population. Move the slider or enter a number. The compact **Preview** supports zoom, pan and fit. It approximates intermediate growth by travel along streets, with priority for major axes. The map stays interactive. **Apply to town** installs an editable town and folds the preview. Save a project to persist the selected stage. Choosing an earlier stage is reversible.

The [timeline controls](../web/src/v2/page/townTimeline.ts) select [retained plans](../web/src/v2/townTimeline.ts). Earlier drawings have an 8 MiB allowance and the compact destination has 4 MiB. A cold import may contain only the original and selected stages. Opening the timeline then requests the destination quarters once. Slider movement runs no urban generation. If the destination cannot be drawn, the preview identifies the nearest available plan. See [FMG, projects and dated edits](FMG_HISTORY_AND_DATED_EDITS.md).

### Growth along street corridors

The [travel graph](../rust/crates/core/src/urban/street_graph/growth.rs) measures the journey from the occupied center along the inherited streets. Main routes cost less to follow than local lanes. Both expansion strategies use these distances. The [land allocator](../rust/crates/core/src/urban/footprint/growth.rs) checks terrain, water and local access before admitting new frontage. Some minor dead ends can connect to free land. Existing block boundaries constrain changes to the earlier lanes.

### Events and decline

The [history recipe](FMG_HISTORY_AND_DATED_EDITS.md) records each event against a leg and population. Structural milestones are drawings, with one full pipeline for the selected stage. The [decline pass](../web/src/v2/townDecline.ts) replays occupation and exposure from the most recent population peak before projection. Ageing requires an explicit event. The simplified preview estimates the street plan. Apply a stage to inspect the actual condition of its lots.

### First implementation

The [population panel](../web/src/v2/page/townGrowthPanel.ts) writes [per-town settings](../web/src/v2/townGrowth.ts). The [Rust bridge](../web/src/v2/rustUrban.ts) requests origin quarters only when no compatible plan exists. Only the selected stage runs the full parcel, programme and building pipeline. The [transition](../rust/crates/core/src/urban/transition.rs) preserves the old quarters and blocks as array prefixes. It redivides plots where density increases.

The catalog's town threshold promotes eligible automatic village phases to core phases. Existing frontages can take extra plots. Service sites and explicit overrides constrain the change. Small extensions follow street exits and [gates](../rust/crates/core/src/urban/transition/walls.rs). For a gain of four times the town threshold (currently 4,000 people), or a jump from an unwalled village below 1,000 to at least 3,000, [city growth](../rust/crates/core/src/urban/transition/city.rs) clips a regular cultural drawing around the occupied core, then joins streets and adjusts the new plots. Only one of these strategies runs. The threshold is provisional.

A compatible outer wall can surround an existing circuit. After joining the drawings, the [connection pass](../rust/crates/core/src/urban/fortification/connect.rs) looks for isolated groups of streets, including short ones beside blocks. It can reuse gates, take land from new blocks and open a passage in a new circuit. The inherited block prefix, streets and gates are protected. When terrain or distance prevents a connection, isolated new land streets are removed before the final frontage check. A new block needs a surviving street to receive residential plots.

### Comparison at 21,000 inhabitants, 16 December 2026

Plain terrain, seed `e35-plaine`, site `city-temperate-river-s`, culture `european-organic`, automatic `townMainRoad`. The two runs used the same site and regional routes. These figures describe the original comparison before the outer-wall and street reconnection changes.

| Measure | Direct | From 500 |
| --- | ---: | ---: |
| Programme population | 21,000 | 21,000 |
| Quarters | 30 | 34 |
| Blocks | 356 | 336 |
| Buildings in the scene | 6,156 | 5,937 |
| Gates | 5 | 4 |

The same 14 original blocks went from 151 to 190 houses. Their exterior footprint rose from 9,603 to 41,945 m². Of 428 direct streets, 37 retained an identical vertex sequence at millimeter precision. Sampling the 48.6 km of direct streets at intervals of at most one meter showed 92.6% of their length within one meter of a historical street. This length-weighted measure cannot establish connectivity.

### Reproducing the V2 checks

From `web`, set `V2_BASE` to the local production server and run [the V2 growth check](../web/scripts/v2_town_growth_check.mjs) with Node. The earlier single-thread WASM bridge run used `e35-croissance` and stages 500 → 1,500 → 3,200 → 6,400. It retained 20 blocks and 40 streets. The first four densified blocks went from 76 to 83 parcels. Capacity was 1,440 at 1,500. An unsafe wall was deferred.

On the plain case `e35-plaine`, 500 → 3,200 → 6,400, five gates appeared at 3,200. The next step retained the gates and 55 blocks and added seven suburban quarters. Each warm transition requested quarters, parcels, programme and building sites once each. Account separately for cold origin construction and opening a missing destination preview.

### Checks on the event implementation

The following checks used V2 `7da27e525` and Rust `4d829add7` on 16 December 2026. Browser tests used a local production build on an RTX 4090.

- **Infill and street continuity.** In the [flat Rust fixture](../rust/crates/core/src/urban/transition/tests.rs) with seed `growth`, the original blocks kept their shapes from 500 to 21,000 residents. Their parcel count rose from 125 to 220. Of 496 directly generated street paths, 415 appeared unchanged in the historical town of 469 streets. This fixture uses a different site from the earlier comparison.
- **Two visits to 1,500.** Run [the event check](../web/scripts/v2_town_events_check.mjs) with the same `V2_BASE`. Brackenford changed culture at 1,500 with identical street and roof hashes. At 6,000 both cultures had quarters. Decline to 1,500 retained the peak streets and roofs, with 336 vacant homes. Full exposure left 44 vacant homes, 72 partial ruins, 98 ruins and 122 open plots. Reopening the project and revisiting this stage reproduced the counts and hashes. Recovery to 4,500 reused homes. Revisiting the original 6,000 reproduced the peak.
- **Dated edits.** A parish church assigned at 15,000 was absent at 14,999 and returned at 15,000. At 20,000 a successor parcel containing the original point carried the church. A separate check built a first wall, converted it into a boulevard and continued the same burg from an Azgaar import.
- **Fortifications.** On a flat Medina import (seed `12340007`, walls on, no coast or river), growth from 700 to 40,000 produced two circuits with two and six gates. All eight touched streets. The 1,267 urban streets formed one connected component **including the 11 regional roads**, using centerline intersections within 1 cm. This checks geometric contact only. Six blocks lacked frontage and stayed open. In a separate river case the planner retained the original circuit and reported insufficient room for an outer wall around the town and its access roads.
- **Cost.** On `e35-plaine` at 3,200, direct generation took a median 6,996 ms through display. Growth from 500 took 7,714 ms (+10.3%). The town stage took 2,520 and 2,645 ms respectively. Eight runs used a fresh project each time and cleared the result cache. Excluding the first run of each mode left three warm samples per mode. The scenes differed substantially at this population (1,067 buildings direct, 1,588 with history). Check smaller towns separately when tuning visual similarity.

### Follow-up checks on 17 December 2026

The local V2 production build at `4f010b8d5` ran on an RTX 4090. The urban Rust suite passed 1,064 tests with 25 ignored. All 281 tests in the fast web suite passed.

- **Regional history.** The [FMG census check](../web/scripts/v2_fmg_census_check.mjs) reopened a two-town project. One town declined from 1,500 to 600 while the other grew from 800 to 2,400 and adopted Medina culture. The towns kept their positions, terrain and regional roads despite reversing population rank. Repeating the census produced no further update.
- **Culture, decline and recovery.** In Brackenford, 20 new plots in the inherited blocks received 20 buildings after the culture change. The decline from 6,000 to 1,500 left 333 vacant homes. After exposure, reopening and revisiting that stage reproduced its streets, roofs and condition counts. Recovery to 4,500 left 16 ruins and 110 open plots. The preview selected the recovery leg. The dated parish church again passed the 14,999, 15,000 and 20,000 checks.
- **Walls and streets.** The [event check](../web/scripts/v2_town_events_check.mjs) with `--draw-wall` retained a 16-corner outline with seven gates, including two regional approaches. There was no wall at 1,400, one at 1,500 and two at 6,000. The separate flat Medina case at 40,000 retained two circuits and eight gates. All gates touched streets and all 1,278 urban and regional centerlines formed one component within 1 cm. This geometric test does not establish routability.
- **Shape.** At 3,200 on `e35-plaine`, growth retained the 14 original blocks and produced 1,044 buildings against 1,067 direct. The plans still differed in block count (63 versus 92) and gates (three versus four). All 92 historical urban and regional centerlines formed one component. Neither this browser case nor Brackenford exercised a lane bend. The Rust fixtures cover eligible bends and protected streets.

### Short performance review

Each run reopened the same 500-person project and cleared the completed destination cache. The timer started when applying 3,200 and stopped after display settled. One browser kept the Rust plan cache warm. The order was direct, growth, growth, direct, repeated twice. Excluding the first run in each mode left three samples per median. File opening is outside the timer.

| Warm median | Direct | Growth from 500 |
| --- | ---: | ---: |
| Apply through display | 6,838 ms | 6,962 ms |
| Town stage | 2,475 ms | 2,572 ms |
| Quarter request within town stage | 26 ms | 29 ms |

Growth added 1.8% on this repeated request. The [plan cache](../rust/crates/core/src/urban/pipeline/plan_memo.rs) can reuse an identical fortified transition. It skips source plans above 256 blocks or 1,024 streets and keys above 2 MiB. A first visit, a different destination or a larger source can cost more.

The following priorities come from code review. Only the aggregate times above were measured.

1. **Time outside the town stage.** The gap between the two growth medians is about 4.4 seconds. Separate transfers, land processing, scene construction and display before spending more effort on warm quarter requests. The gap alone cannot identify the slowest operation.
2. **Large regional updates.** [Generation](../web/src/v2/page/generation.ts) clones settings for history changes. `checkFmgOrigins` can compare every street and block vertex on the main thread, plus building and roof outlines on first decline. Share immutable terrain where possible. Use a digest shortcut only for equivalent, trusted sources. Keep full validation for other cases, moving it to a worker if needed.
3. **Long histories.** [Event replay](../web/src/v2/townEvents.ts) requests layouts sequentially at structural milestones, passing the previous layout through the bridge each time. It already skips intermediate architecture. Consider retaining the last compatible milestone with a memory bound. Invalidate from the first changed event and on changes to terrain, site, roads or engine.
4. **Many dated edits.** When subdivision breaks an ID match, `datedParcelUses` can scan all parcels for each edit. If these misses become frequent, index parcel bounds once per town and keep the exact containment and hole checks for candidates.

## 2. Decisions from the review

- [Settlement kinds](../rust/crates/core/src/urban/kinds.rs) change with population. The [epoch budget](../rust/crates/core/src/urban/footprint/epochs.rs) cannot reconstruct a particular previous village.
- The [macroplan](../rust/crates/core/src/urban/macroplan.rs) reroutes roads and divides sectors. Supplying every local street as a regional road distorts the next plan.
- [Overrides](../rust/crates/core/src/urban/overrides.rs) and [quarter splicing](../rust/crates/core/src/urban/edits/quarter_splice.rs) need stable references. An array index or approximate overlap alone can attach an edit to a different property.
- Use the existing [land and street claims](../rust/crates/core/src/urban/neighbours.rs) for actual neighboring towns. Model the occupied core explicitly. A fictitious neighbor can displace the center.
- A quarter splice or a full wall path override can run [layout](../rust/crates/core/src/urban/pipeline/mod.rs) twice. Carry the retained plan into one transition and preserve the original geographic anchor. Keep old arrays in order and remap references when topology changes.

## 3. What to retain

| Element | Rule |
| --- | --- |
| Anchors | Retain crossroads, bridge landings, the market, monuments, protected sites and their access. |
| Historic quarters | Preserve an entire contiguous neighborhood and the streets defining it. |
| Intact blocks | Keep boundaries, frontages, courtyard access and identifiable occupied lots. |
| Densifying blocks | Preserve streets and significant buildings. Allow subdivision, infill, replacement of ordinary plots and added floors where the culture permits. |
| Fringe | The first unprotected outer row can change to fit new roads. |
| Extensions | Occupy serviced land and connect each new neighborhood to the existing network. |

Prefer the main square as the anchor, falling back to the closest suitable crossroads. Retain the earliest quarters, the occupied blocks connecting them and the roads to regional entrances. A one-quarter village can expand outside its original boundary. A ribbon village keeps its spine. In later stages a previous extension can become part of the core.

### Local changes to minor streets

Allow bounded lane shifts, straightening, new links through courtyards or the opening of a dead end during densification. Preserve protected buildings and every necessary frontage. Roll back a local change if it severs access or violates protection. Measure how much minor streets change separately from the continuity of main roads. The [lane adjustment](../rust/crates/core/src/urban/transition/streets/bends.rs) can bend one to four suitable minor lanes per expansion by up to 30 cm inside their existing street strips. It keeps intersections, avoids reservations and checks frontage after the change. The growth record lists adjusted lanes to avoid moving them repeatedly. New shortcuts through occupied private land require a separate redevelopment decision.

## 4. Data and transition contract

A proposed transition request identifies the settlement, the two populations, the step and the source. Keep a chronological step distinct from the selected population.

```ts
type TownTransition = {
  town: string
  from: number
  target: number
  step: number
  sourceDigest: string
}
```

- Start from the realized [urban plan](../rust/crates/core/src/urban/mod.rs), using the partition layout when available. Check the buildings, edits, streets, seed, center and surface against the source before mutating anything.
- Supply `growthBase` as a transient input. Strip it before copying configuration, serializing `Layout.config` or creating another transition. Never nest entire ancestral plans.
- Preserve numeric identities for retained elements. Record split and merge ancestry for [parcel identity](../rust/crates/core/src/urban/parcels/identity.rs). Remap overrides, service reservations and edits once. Avoid applying baked edits twice. Protect signatures, positions and access. Reject an ambiguous reassignment.
- Include a compact digest and the chosen milestone in the composition key and [plan memo](../rust/crates/core/src/urban/pipeline/plan_memo.rs). Keep large geometry out of these keys.
- [Project files](../web/src/v2/project.ts) must work offline after the native service restarts. Store the origin, active population, target, step metadata and bounded drawings in the project. Keep the population stops even when a plan is evicted. A short MU3 code alone cannot carry this history.

## 5. Building a stage

### Select the destination form

Enter through `generate_quarters`. Keep growth distinct from a replay of `retained_quarter_plan`. Use the destination population for culture, settlement type, services, tissue and walls. Run the required parts of `pipeline::lay_out` once for the destination. Do not scatter decisions across independent full-town runs.

### Allocate demand to infill and expansion

Estimate the [capacity](../rust/crates/core/src/urban/footprint/capacity.rs) of retained and [densifying blocks](../rust/crates/core/src/urban/parcels/block_preparation.rs). For the proposed household budget, subtract retained dwellings and credible net infill from the target and clamp at zero. A target of 300 households with 100 retained homes and 25 additional homes needs space for 175 more. Include losses at the fringe and space reserved for services. Discount uncertain gains.

Use free plots first. Split suitable large plots next, then consider more intensive building forms. Check occupied capacity independently of the requested population in the programme. A matching population label alone cannot establish that the houses fit.

### Find land without moving the center

Use the [footprint generator](../rust/crates/core/src/urban/footprint/generate.rs) and actual intersections with occupied land, claims and street ribbons. Keep the geographic anchor fixed. Existing built land is a barrier to new plots. Road exits and gates provide starting points for growth. Require an actual bridge to cross water. Report insufficient land instead of inventing a crossing.

### Assemble streets and blocks before allocating uses

Build new sectors with the [composition](../rust/crates/core/src/urban/composition/modern.rs) and [quarter pass](../rust/crates/core/src/urban/quarters/pass.rs). Avoid running `cut_quarters` or `carve_blocks` again on inherited geometry. Join and deduplicate major roads, remap phase and reservation indices and keep age distinct from density.

Check the merged street graph after clipping. Protect retained elements during [finishing](../rust/crates/core/src/urban/pipeline/plan.rs), [pruning](../rust/crates/core/src/urban/trim.rs) and retries. Use [retained programme preparation](../rust/crates/core/src/urban/programme/preparation.rs) to account for existing churches and markets before adding services. Update [neighbor claims](../web/src/v2/townNeighbours.ts) where boundaries change.

## 6. Adding and retaining walls

Use the culture and the site's fortification settings. For the first circuit, test the [curtain](../rust/crates/core/src/urban/composition/curtains.rs) around the occupied blocks. Reserve the strip before subdividing new land, then verify each passage against streets on both sides. A wall must preserve protected buildings and regional routes. Defer an unsafe optional circuit with a warning. A required wall that cannot fit should produce an actionable conflict.

On a later step, preserve the [built circuit](../rust/crates/core/src/urban/composition/built_circuits.rs). Start [suburbs](../rust/crates/core/src/urban/composition_faubourgs.rs) from its gates. Check a proposed larger wall for containment, clearance and access. Reconcile `fortify`, `revise_walls` and [settlement of wall works](../rust/crates/core/src/urban/fortification/settle.rs) with the final street graph. Check the actual object, reserved strip and connections together. The city drawing allows space for the retained town before fitting the outer wall to water and terrain. A circuit that still cuts through the old town is deferred before subdivision. Late conflicts with individual gates or the exact reserve can still leave open space. The planner attempts to reclaim unused land when a circuit fails. A dated event can convert an existing circuit to a boulevard where a connected route fits.

A [dated wall event](FMG_HISTORY_AND_DATED_EDITS.md#culture-and-fortifications) can request an automatic first circuit or an exact hand-drawn outline around the existing town.

## 7. Decline and reoccupation

Revisiting an earlier population and moving forward through a decline have different meanings. Track chronological steps, first appearance, ancestry, protection, capacity and observed occupancy independently of geometry. Never recycle retired IDs. A history of 6,400 → 2,000 → 4,000 should preserve evidence of the larger town.

Begin with the surviving built town. Reduce occupancy first, then vacate coherent groups. Consider recent fringes, weak access and existing vacancies together. [Quarter growth order](../rust/crates/core/src/urban/growth.rs) can provide a comparison. Deleting the youngest quarters would lose the desired traces.

| State | Surviving evidence | Recovery |
| --- | --- | --- |
| Underoccupied | Same building and plot | Fill spare capacity |
| Vacant | Closed building with access | Reoccupy first |
| Deteriorating or ruined | Partial roofs, walls or [ruins](../rust/crates/core/src/urban/parcels/ruins.rs) on the footprint | Restore or rebuild |
| Gone | Garden, empty lot or boundary traces | Reuse the serviced site before extending |

Condition depends on time and maintenance. A population drop alone must never instantly produce ruins. Keep access to occupied buildings, protected sites and monuments. Preserve serviceable streets and lots through recovery.

## 8. Delivery and validation

| Stage | Scope |
| --- | --- |
| 0 | Record direct baselines, stage calls, cost and a same-camera visual comparison. |
| 1 | Prove retention, infill, readable origins and reversible browsing. |
| 2 | Stabilize identity, resolve protected edits and support dated building changes. |
| 3 | Verify first and outer circuits, gate access, deferred walls and dated construction. |
| 4 | Exercise neighbors, slopes, split seeds, unusual cultures, camps, stilt settlements and imported layouts. |
| 5 | Introduce chronological decline, vacancy, ruins and reoccupation. |

### Measures

Use the [V2 test hook](../web/src/v2/testHook.ts) and wait for the display to settle. Compare each transition with both its immediate predecessor and its original settlement. Check repeatability at fixed inputs and compare with a direct plan at the same population.

- Trace the principal routes within two meters with matching direction. Check connected paths and all protected anchors. A nearby parallel lane cannot replace a lost route.
- Record retained counts and areas by category, symmetric differences of block shapes, serviced frontage, plots, occupied dwellings per hectare and [capacity](../rust/crates/core/src/urban/quarters/capacity.rs).
- Check intersections, gate passages, isolated inhabited streets, protected objects, service duplication and references after save and reopen. Exercise earlier stages after editing a later one.

### Cost

Compare median warm and cold times separately on identical inputs. Count engine time and end-to-end time, including transfers. Exclude cache hits that reuse an already completed destination. Count quarter requests, `lay_out`, `generate_once`, [retries](../rust/crates/core/src/urban/pipeline/ladders.rs), splices and redivision. Track peak memory, project size and preview overhead separately. The proposed warm median ceiling is 1.15 times direct generation. The 3,200-resident check met this target. More seeds, terrain types, larger populations and cold reopening still need measurement.
