# Walls, roads and bridges: implementation plan (2026-12-11)

Sources: `docs/WALLS_ROADS_AUDIT.md` (design, lots 0–6, invariants W1–W9, hot spots P1–P8) and
`docs/PROFILE_V2_PLAIN_VS_MOUNTAINS_2026-12-11.md` §7 (town cost in the mountains). This plan orders the
audit lots, places every profile item either inside the refactor or in a parallel perf stream, and adds the
TODO street track (TODO.md, "Plans de ville" P1 items) that the TODO session handed over.

## 1. Ownership (agreed with the TODO session on 2026-12-11)

| Owner | Files |
|---|---|
| This session (refactor) | `urban/fortification/**`, `urban/network/**`, `urban/footprint/crossings*`, `bridge_*`, `settlements/roads/**`, `urban/composition/curtains.rs`, `urban/composition/built_circuits.rs`, the wall stages of `urban/pipeline/{plan,finish,complete}.rs`, wall/gate/bridge render files; profile streams below: `urban/surface.rs`, `terrain/shore_detail*`, `urban/springs.rs`, `urban/quarters/service.rs`, `urban/routing*`, `urban/geography.rs`, `urban/par.rs`, `urban/parcels/seams*`, `urban/parcels/lot_envelopes*`, `web/src/render/forestClearance.ts` + occupation worker |
| TODO session | `urban/edits/**`, `urban/pipeline/parcels.rs`, `landuse/**`, `web/src/v2/{rustUrban,localEditRegion,localEditIntern,urbanEditMerge}.ts`, `web/src/v2/displayForest.ts`, `render/world/bankPlants.ts`, `render/forestRoom.ts`, `render/farmRoofs.ts`, `render/city3d/terrainSeat.ts`, `render/roadSurface.ts`, `render/cartography/roads.ts`, far-tile files, `web/src/v2/osm/**` |

Engines: TODO session on :8795, this session on :8797. Builds go through `BUILD_COORDINATION.md` and
`cargo-sync`; agents do not compile (a quick `cargo check` on their own change at most); one batch build and
one test run by the supervisor per wave. Commits on `main`, pulled before each build.

## 2. Where each profile item goes

| Profile item (§7.2) | Decision | Stream |
|---|---|---|
| 1 Town height field instead of shore noise per query | parallel, outside the refactor | B1 |
| 2 Springs and feeder streets: do not search impossible routes | parallel | B2 |
| 3 Dry clipping prefilter, `exact_wet` binning | parallel (shared service; walls are its first consumer: 3.7 s of the 6.9 s of fortification in the mountains) | B3 |
| 4 Forest clearing distance in the occupation worker | parallel (web) | B4 |
| 5 Parcels: memoize `seams::joined`, `rect_within_chunks` | parallel | B5 |
| 6 Land-use booleans | TODO session (P-2) | — |
| 7 Rayon grain sizes | parallel | B3 |
| 8 `i_overlay` panic input | refactor (the catch sites are in `composition/curtains.rs` and `built_circuits.rs`): log the input, fix the degenerate source | A2 |
| Fortification hot functions: `square_trace` 0.7 s, `curtains::closing` 0.3–0.7 s, `water::over_slits` 0.3 s, `built_circuits::street_ribbons` 0.35 s (mountains) | refactor, lot P | A2 |
| Network hot functions: `banks::join_bank_networks` 1.5 s (mountains), `analysis::Graph::new` 0.2 s, `Curtains::near_edges`, `Near::visit`, `obey::new` | `join_bank_networks` in lot P (A3); the per-pass indices in lot 1 | A3, lot 1 |

Audit perf items: P2, P3 → A2; P4 → A3; P1 → lot 1; P5 → lot 3; P6 → lot 5; P7 → after lot 3; P8 → lot 6.

## 3. Waves

### Wave A (now, no behaviour change except speed)

| Stream | Content | Agent | Files |
|---|---|---|---|
| A0 | Replay captures: the `/urban` quarters and parcels requests of the two profile scenarios (flat, high mountains), saved for Rust replay; baseline `URBAN_PROFILE` laps with the existing `walls_audit_probe.exe` | Opus | `web/out/walls-refactor/captures/**` only |
| A1 | **Lot 0**: `fortification::wall_audit(layout) -> WallAudit` (W2–W9 of the audit) plus the street counters of section 4 (S1–S4) and the gate angle counter W10; columns in `wall_roads_probe`; `walls_audit_probe` folded into it; repro capture added to the replay set; baseline recorded | Opus | new `fortification/wall_audit.rs` (+ tests), one line in `fortification/mod.rs`, `examples/wall_roads_probe.rs`, `examples/walls_audit_probe.rs` (removed), `web/out/todo-1211/S-1/cases.json` |
| A2 | **Lot P, walls**: P2 (`dry_circuits`: wet polygons read once, kept for `kept_fronts`, overlays clipped to the water-band box, laps per round), P3 (skip the gate decision of an inner trace with no candidate; `reach_through` once for all circuits), plus the fortification hot functions of section 2 when the fix is local | Opus | `fortification/water.rs`, `fortification/gate_budget.rs`, `fortification/trace.rs`, `composition/curtains.rs`, `composition/built_circuits.rs`, `fortification/settle.rs` (only `kept_fronts`) |
| A3 | **Lot P, network**: P4 outliers (`resolve_exits` 0.7–0.8 s, the lap ending at `clean.join_crossings` 1.3 s, the end of `quarters.generate` 1.4 s on medina), `join_bank_networks` closure 1.5 s | Opus | `network/exits.rs`, `network/crossing_approaches.rs`, `network/banks.rs`, `urban/profile.rs` (laps only), the quarters stage that ends `quarters.generate` (not `quarters/service.rs`) |
| B1 | Town height field (profile item 1) | Opus | `urban/surface.rs`, `magna-urbis-terrain` `shore_detail*` |
| B2 | Impossible routes: springs reachability test, feeder (target, grade) pairs skipped by lattice components, one planner per quarter (item 2) | Opus | `urban/springs.rs`, `urban/quarters/service.rs`, `urban/routing*` |
| B3 | Dry clipping prefilter and `exact_wet` binning (item 3), rayon grains (item 7) | Codex Sol high | `urban/geography.rs`, `urban/par.rs` |
| B4 | Forest clearing: raster + exact distance transform, exact polygon distance only near edges (item 4) | Codex Sol high | `web/src/render/forestClearance.ts`, the occupation worker's clearing code |
| B5 | Parcels memoization (item 5) | Codex Sol high | `urban/parcels/seams*`, `urban/parcels/lot_envelopes*` |

End of wave A: one build (native dev + probe examples + `magna-urbis-local`), one `--lib` test run of the
touched modules, then replay of the 24 + 1 walled towns and the two profile captures: audit counters equal
(lot P must not change a counter), `URBAN_PROFILE` stage table before/after. Then one profile run per scenario
(`web/scripts/v2_profile_run.mjs`, MODE=clean) for wall time. Commit and push.

### Owner rule on outside quarters (2026-12-11)

Faubourgs and other quarters outside the walls are wanted and must stay possible; what is not acceptable is a
quarter cut off from the network. So W6 is fixed by **connecting** an outside quarter (to a gate or a regional
road), and only an unreachable one is released; a lobe cut off by the credibility rule becomes a faubourg with
its gate, not removed land.

### Wave B (launched 2026-12-11): lot 1, credibility, river policy in parallel; then lot 2 core

- B-L1 (Opus): lot 1 below.
- B-C (Opus): `credible()` of §3b in `pockets.rs`, per-style `regularity` in `fortifications.json`, applied after
  the trace and the water fronts and in place of the stopgap in `fit_to_built`.
- B-R (Fable): the river policy of §3c (edge / crossing / bridgehead by culture, size, river width), quays outside
  the curtain on an edge, water gates where the curtain crosses a river, counter W12.
- Then lot 2 core (gate identity, closed gate set, gate count by population) on top of lot 1.

### Lot 1 then lot 2

- **Lot 1** `WallIndex` + one street grid shared by the wall passes (replaces `crossings::Zone`,
  `cut_ends::Wall`, `network::Curtains`, `obey::Works`, the `dead_gates` grid, `street_clearance::Near`, the
  hand-written grids, `analysis::Graph::new` per call where a shared graph fits), one tolerance set. Gate: no
  counter worse, wall stages faster. Opus.
- **Lot 2** gates with identity (`GateId`, kind Land/Water/Postern/PassageEnd, origin, state), closed gate set,
  dead-gate tests by graph. Street track folded in: **gate count by population** (the budget in `choose`
  scales with population; other local and regional roads are joined to a main road that serves a gate, or
  shortened when secondary streets already reach a gate). Gate: W4, W5 at 0; W3 not worse. Opus, Fable review.

### Wave C: lot 3 (`derive_wall_works`)

Fable (the hardest step), with the audit's switch `wallWorks: classic | derived`. Street track folded in:
**gate angle ≥ 35°** belongs to step 4 (serve every land gate): when the through street meets the curtain
at less than 35°, the street runs along the wall lane and turns at a right angle with a smoothed fillet
(W10). Gate: W2, W3, W6, W8, W9, W10 at 0 on the 25 towns, before/after sheet, time not above lot 1.

### Wave D: lots 4 and 5, then P7

Lot 4 (wall-aware decks, W7) and lot 5 (`revise_walls`, removes `refit_built_circuits` and `retrim`), then P7
(ladders reuse the wall plan and the uncut network). Opus; escalate to Fable if stuck.

### Wave E: lot 6 (wall editing) and the street track

- Lot 6: `WallOverride.path` and `.gates`, partial re-run, V2 tool. Engine Opus, page Codex Sol.
- Street track, on the derived network, one lot at a time with replay and counters in the loop
  (memory rule for street work):
  - **Junction cleanup**: cut overshooting stubs, merge very acute or parallel close streets, simplify dense
    cliques near coasts and ports (`network/junctions.rs`). Counters S1, S2.
  - **Regional junctions**: stop the main axes at the town entrance or converge them on an identifiable place
    (market, palace, town hall). Counter S3.
  - **No V streets**: inner streets do not form an unexplained acute V (except in the mountains): Y, U or
    `|_|`. Counter S4.

## 3b. Wall credibility (owner request, 2026-12-11)

Some curtains make extreme invaginations that no military architect would build. Today the only rule is
`fortification::pockets::without_invaginations` (`fortifications.json` `invaginations`: depth/mouth ≤ 0.4,
depth ≥ 12 m, fold gap 10 m), and it is applied **only to the first trace** (`trace.rs`). The later stages that
move the curtain — `water_fronts`/`closed_at_mouth` (`water.rs`) and above all `fit_enclosures` /
`refit_built_circuits` (`built_circuits.rs`, which draws the curtain back to the built lots) — do not apply it,
so they can re-create deep bays, pinched necks and narrow lobes.

Design: **credibility is a property of the wall plan, checked wherever the curtain changes**, by one function
`credible(curtain, ground, style) -> Curtain` (grown from `pockets.rs`) and one counter W11.

Rules (an architect's, all measurable on the curtain):

| Rule | Measure | Fix |
|---|---|---|
| No deep narrow bay | pocket depth / mouth width, depth against the tower spacing | replace the bay by its chord, or by two segments with an obtuse angle; the land of the bay becomes intramural gardens or fields (common in real towns) |
| No pinched neck or thin lobe | two curtain points closer than ~40 m that are far apart along the curtain | a bay: close it; a lobe: cut it at the neck and leave its quarter outside as a faubourg with its gate |
| No unflankable re-entrant angle | re-entrant turn sharper than 90° | open the angle (move the vertex out) |
| No zigzag | alternating turns on stretches shorter than the tower spacing | straighten within a tolerance of about a quarter of the tower spacing |
| Overall compactness | perimeter / hull perimeter, area / hull area | reported; thresholds per style |

Exceptions, because they are what makes a wall credible: a bay whose chord would cross water, a ravine, a cliff
(slope above what the wall can stand on) or leave the site stays: the wall follows the natural defence. Water
fronts keep following the bank. User-drawn curtains (lot 6) are never changed, only flagged in the editor.

Strictness is a parameter, not a fix (variants as parameters): a per-style/culture `regularity` (planned towns,
bastides and star forts strict; organic towns more tolerant), exposed later in the advanced style options.

Stopgap (owner's go, 2026-12-11, wave A): `fit_to_built` passes each refitted front through the existing
`pockets::without_invaginations` before `over_inlets`, so the refit obeys the first trace's pocket rule. No new
code path; it disappears into `credible` at lot 5.

Lots: W11 counters in lot 0 now (baseline, report only) and a sheet of the flagged pockets for the owner to set the
thresholds on images; `credible` applied in `plan_walls` after the trace and the water fronts (lot 2), and as the
constraint of `revise_walls` in lot 5: the revision may draw the curtain back to the built lots only as far as the
result stays credible. This replaces `fit_enclosures`' free refit, the main source of the bays, without adding a
pass.

## 3c. Rivers through walled towns (owner request, 2026-12-11)

Symptom: a walled town astride a river often gets one circuit that follows **both banks inwards** with a port on
each bank: a double invagination of curtain along the river. Real fortified towns did not do this.

What real towns did (from general knowledge of the period; to confirm on examples when the sheet is made):

| Pattern | Description | Examples |
|---|---|---|
| **Edge** (river on one side) | The curtain runs along the bank, a little back from it; quays, landing stages and the river port lie **outside** the wall, between wall and water, reached through water gates and posterns. True of small towns and of most large ones too. | Cologne (Rhine front), Bordeaux, Rouen, Seville (the Arenal outside the wall), Avignon |
| **Crossing** (river through the town) | One circuit takes both banks; the curtain **crosses the river** upstream and downstream with water gates (arches with grilles), chain towers or a barrage; inside, the banks are quays or houses backing onto the water, with no curtain along them. | Paris (Philippe Auguste: chains between towers), Strasbourg (Ponts Couverts), Nuremberg (Pegnitz), Florence (Arno), Seoul (Ogansumun on the Cheonggyecheon), Suzhou (Pan Gate water gate) |
| **Bridgehead** | The town is walled on one bank (edge pattern); the far bank has a fortified bridge, a barbican or a small separate enclosure of its own. | Cahors (Valentré), Prague (Malá Strana walled apart), Cologne–Deutz, Avignon–Villeneuve, Buda–Pest |
| **Harbour basin** (sea or large estuary) | The port is enclosed by moles or sea walls with a chain across the mouth; that is the only case where a port is inside a defended line. | La Rochelle, Genoa, Marseille, Constantinople (Golden Horn chain; its quays outside the sea wall) |

By culture (data, weights in `fortifications.json`, overridable per culture):

- European, Byzantine, Russian kremlin towns: edge for small towns; bridgehead or crossing for large ones;
  harbour basin for sea ports.
- Islamic / medina: edge (the river as a moat, gardens and quays outside); crossing when a small river runs through
  (Fez), with water gates.
- Chinese, Korean: a regular rectangle; a river is a moat or runs outside; canals and streams **cross** the wall
  through water gates; no bank-following curtain.
- Cultures without town walls keep none (unchanged).

Design (fits the refactor, no new pass): the river policy is part of the wall plan (`plan_walls`, lot 2). For a
circuit that meets a river, the plan chooses edge, crossing or bridgehead from the culture weights, the town size,
the river width and where the built land lies. `water_fronts` stops tracing dry circuits round both banks:
- edge: the curtain is set back from the bank on the town side; the harbour/quay quarter is generated **outside**
  the curtain and served by water gates (the existing water-gate passages);
- crossing: the curtain crosses the river at two points with water gates (existing gate works) and the bank-side
  pockets are not walled; quays inside;
- bridgehead: edge on the main bank plus a fortified bridge, and a small enclosure only when the far bank carries a
  faubourg of its own.
The credibility rule of 3b then forbids any remaining bank-following bay. Counter **W12**: curtain length that runs
along a river bank inside the town's hull (bank-following invagination), per circuit; target 0 except for
documented cases. Touches `fortification/water.rs`, `gate_works.rs`, `composition/curtains.rs` and the quay
quarter (`roles/quays.rs`), which no other session owns today.

**Navigable rivers only (owner request, 2026-12-11).** Towns get river ports on dried-up or small rivers, and walls
bend around those ports. Rule: only a navigable reach (real flow, wide or deep enough, never dry or ephemeral)
carries a port role, quays, a harbour basin or port walls; sea and lake ports unchanged. Thresholds live in data.
Stream B-N.

## 4. Counters (added to the audit in lot 0)

W2–W9 as in the audit, plus:

| Id | Counter |
|---|---|
| W10 | Land gates whose through street meets the curtain at less than 35° (within 15 m of the gate) |
| W11 | Wall credibility: unjustified bays (depth/mouth > 0.4, depth > 12 m), necks (< 40 m apart, > 4× along the curtain), re-entrant angles < 90°; per-circuit perimeter and area against the hull |
| W12 | Curtain length following a river bank inside the town's hull (bank-following invagination), per circuit (§3c) |
| S1 | Dangling stubs under 12 m at a junction (overshoots) |
| S2 | Street pairs at a junction under 20°, and parallel streets under 8 m apart over 30 m |
| S3 | Regional roads that end inside the town away from a place, a gate or another regional road |
| S4 | Inner street vertices with a turn sharper than 120° (a V) on slopes under 10 %, outside a junction |

Thresholds are first guesses, reported only; they become acceptance rules when the owner validates the
images of the street track.

## 5. Replay set and measurement

- Walled towns: `web/out/todo-1211/S-1/cases.json` (24) + `web/out/walls-audit/v2-quarters-main.json` (repro,
  with its physical plane).
- Perf: the two profile captures of A0 and the four towns of the audit §9 (`eu-river-20k`, `byz-river-12k`,
  `persian-citadel-40k`, `medina-citadel-30k`), three runs back to back.
- Look: one before/after sheet per behaviour lot (20k towns, one 2D style, a few 3D views, the repro town);
  the owner judges the images.

## 6. Final crossings and FMG replay (Kullervola)

The plan can reserve a road near a future gate. Once the wall is built, the following checks apply.

| Object | Evidence required | Where to check |
| --- | --- | --- |
| Land crossing | The street ribbon fits one opening through both faces. Its width and bends count. The clear span is the gatehouse passage or a 6 m plain opening, with 0.25 m clearance on each side. | Rust `CurtainOpenings`, final street cuts and W2. The web projection is in `curtainPlan.ts`. |
| Automatic gate | The record identifies the proposed bridge landing or quarter. Follow the final streets on the served side to a landing, road, quay, other served gate or occupied frontage. A through road ending at the entrance can also serve it. | `close_connection_gates` records retirements and removes abandoned branches. `WallSource` retains those cuts across edits. User gates remain under user control. |
| Bridge | A ramp reaches a deck at a landing, possibly via another ramp. Removing a gate can invalidate that path. | The final derivation rechecks decks and ramps after cuts. The V2 replay checks both ends of each displayed deck. |
| FMG line | Each highlighted segment belongs to a visible regional road, street or crossing. Decks connect only at their ends. Banks and solid wall runs interrupt the graph. | `fmgRoadInk.ts` routes between the import's endpoints. A disconnected route retains only surviving pieces of the imported road. |

With the current WASM packages and V2 running, run the following from `web`. Set `V2_BASE` for another server.

```sh
node --import ./scripts/shaderModuleStubs.mjs --import tsx scripts/v2_kullervola_check.mjs --capture
```

The fixture in `scripts/fixtures/kullervola.json` contains the original burg and network.
The check uses a fresh browser profile, measures the generated plan and inspects the actual SVG.
It checks the five retired gate locations, western access, the castle, deck endpoints, occupied
openings and the southeast route. The optional capture writes the geometry and six views to
`out/kullervola-fix`. The coordinates are fixture assertions only. Generation uses no seed-specific rules.

### Checking what a gate serves

The replay above checks intersections. It can pass even when a gate opens onto an 8 m dead end.
For a complete inventory, run both commands from `web` with V2 running, Chrome on the RTX 4090,
Python 3.10+, Shapely 2 and NetworkX 3.

```sh
node --import ./scripts/shaderModuleStubs.mjs --import tsx scripts/v2_kullervola_openings.mjs
python scripts/v2_kullervola_audit.py --check
```

The first command captures the rendered curtain runs, every break, all decks and the five original
riverbank sites. The second writes CSV and JSON tables under `out/kullervola-openings`. It clips the
street network at the drawn perimeter and water, measures reachable exterior branches and checks
road axes against the full curtain thickness. Distances to homes use real domestic footprints within
15 and 30 m. Proximity alone cannot establish that a gate is necessary.

The optional `--check` returns 1 for any item requiring review. Local-only access, less than 150 m of
local streets, pairs within 150 m in a straight line, and loose ends within 40 m of a wall or deck can
overlap. These thresholds guide inspection of this fixture. A courtyard entrance, for example, can
legitimately terminate inside the courtyard. Review the images and measurements before editing.
