# Walls, gates, roads, bridges and moats: audit (2026-12-11)

Scope: the Rust urban engine of the working tree on 2026-12-11 (`main` at `b70e260af` plus the
uncommitted work of the day), `rust/crates/core/src/urban/`. Analysis only: no source file was modified.
Every claim is marked **verified** (read in the code and seen in a replay trace), **verified (code)**,
**verified (replay)** or **inferred**.

## 0. Summary

**Decision: refactor, in lots, not more targeted corrections.** The three symptoms of the report are
not three bugs. They are what the current architecture produces by construction: gates are *defined*
as "where a street crosses the curtain" while crossings are *allowed* only "where there is a gate", the
curtain is redrawn after the streets exist, five to eight passes re-apply the wall rules in different
orders and with different flags, and nobody owns the connection of what ends up outside. The S-1
corrections of this week (three more passes) lowered the counters without closing the class: on the
owner's town 5 of the 14 land openings still break a rule a player sees at once. The refactor proposed
here keeps the street generator and the visual result of a correct town; it changes who decides:
**the wall (curtain + gate set) becomes an input that is decided once and can be edited; crossings,
gate streets, moat crossings, bridges at the walls and wall streets are derived by one ordered,
re-runnable pass that ends on checked invariants.** It removes passes, so it does not add cost.

Top findings:

1. **Circular gate definition** (verified). `composition::gates` = crossings of the network with the
   curtain; `close_crossings` cuts every crossing that is not a gate; `reconcile_gates` closes a gate
   no street crosses and opens one at any crossing 50 m from the others. Which rule wins depends on the
   pass and on its `main_too` flag. On the repro the budget is 7 land gates and the town ends with 13
   gatehouses and one plain opening.
2. **The wall moves after the streets** (verified). `fit_enclosures` draws the curtain back to the
   built lots, returns style-less circuits, and `settle` decides their gates again on the built
   network. The three gates that this second decision opened on the repro all lead nowhere.
3. **No owner for outside connectivity** (verified). A faubourg quarter with houses (21 streets,
   1 002 m) is left with no gate: the moat rule cut its gate street, the wall-end rule dropped the
   stub, the gate rule then closed the gate "no street crosses it". Each pass is locally right.
4. **Dead-gate and dead-end tests judge by role name and fixed reaches, not by the graph**
   (verified (code)). An `approach` stub ending on a gate keeps the gate; a dead end that "serves its
   lots" stays; an orphan piece over 150 m stays.
5. **Bridges and moat crossings ignore the wall plan** (verified (code)). `bridge_selection.rs` and
   `bridge_construction.rs` have no reference to an enclosure or a gate; a moat crossing exists only
   where a *layout* street crosses the band, so a gate whose regional road continues outside the layout
   has no bridge record.

Measured hot spots are in section 9. The lots are in section 7.

## 1. Repro

Code `h83e7z2y0f01_0o1by8l000` (decoded with `npx vite-node web/scripts/city_code_decode.mjs`): seed
`h83e7z`, biome forest, relief valley, extent 6 000 m, generation neural (`neural-wasm`), one edit on
the main town: population 45 000 and culture `european-organic` (the region culture is korean).

How it was loaded: `web/out/walls-audit/repro.mjs` serves the built bundle `web/dist-v2` with a Vite
preview it starts and stops itself (the owner's dev server on :5298 reloaded and broke while other
agents edited web files), opens `v2.html?test=1&profile=local&localServer=http://127.0.0.1:8795#city=…`
in one headless Chrome (`launchV2Chrome({ gpu: true, backend: 'd3d11', webgpu: true })`, renderer
checked: RTX 4090), accepts the neural download notice, waits for the page's own run, runs the chain
again with `captureRequests(true)` and saves the captures. Engine: the owner's :8795, build
`0.1.0+55755776-1796993258392`, untouched.

Result: "Little Bredy", 45 000 inhabitants, archetype bridge, centre (1663, 2751), radius 1 325 m, on
a river confluence with a sea inlet to the south-west. One circuit `outer-0` (style flanked, revetted
moat in 9 runs), 24 gate points: 13 land gates with a gatehouse, 1 plain opening, 8 water gates, and
2 points that are the far ends of water-gate passages (#15, #16: not openings).

Replay: `rust/crates/core/examples/walls_audit_probe.rs` replays `v2-quarters-main.json` without a
server. It gives **the same town as the engine**: 1 696 streets, 1 318 blocks, the same circuit and
gates, and the same street list as `cityProbe` of the page (role, first point, vertex count). The
capture's physical height plane (200², B-spline) must be used as the ground; with the planning raster
alone the replay gives another town (1 419 streets, 4 circuits).

| File (under `web/out/walls-audit/`) | Content |
|---|---|
| `v2-quarters-main.json` | the captured `/urban` `quarters` request (9.1 MB) |
| `town-whole.png`, `town-core.png` | page shots of the town |
| `page-n.png`, `page-se.png`, `page-s22.png`, `page-ntip.png`, `page-nw.png`, `page-w.png`, `page-sw.png`, `page-ne.png` | page close-ups of the gate areas |
| `replay/repro/layouts.json`, `profile.txt` | replayed layout, `URBAN_PROFILE` trace (stage laps, `gates[stage]` lines) |
| `replay/repro/town.svg`, `n.svg`, `se.svg`, `s22.svg`, `ntip.svg`, `nw.svg`, `w.svg`, `sw.svg`, `ne.svg` (+ `.png`) | audit drawings: curtain, gates (green ring = no finding, red = finding), streets by role, pieces off the main network in pink |
| `replay/repro/invariants.json` | the invariant report of `audit.py` |

**Limit of the repro.** The compass words of the report do not line up one to one with this capture:
here the disconnected faubourg lies north of the centre, the bulge with two gates and a river-port
gate lies south-east, and the gates that open on the water lie south-east and at the north tip. The
terrain is neural and computed in the browser; the code pins neither the model weights nor the engine
build, and the walls code changed twice today. So either the owner's screen showed another realisation
of the same recipe, or the directions were noted loosely. Every symptom class of the report is present
in the capture and is traced below at the place where the capture shows it. A place-by-place
confirmation needs the exported project of the owner's session.

What the audit counts on this town (`audit.py`, invariants defined in section 8):

| Check | Result |
|---|---|
| Land gates against the budget | 13 gatehouses + 1 plain opening for a budget of 7 |
| Streets crossing a curtain away from a gate | 0 |
| Land openings with a hard finding | 5 of 14: one without any street through (#21), three whose outside leg is a stub of 2 m, 47 m and 109 m in front of the water (#23, #11, #22), one whose regional road meets the moat without a crossing record (#2) |
| Land gates that only serve an outside pocket | 3 (#3: 411 m strip, #10: 658 m, #5: the port, which is correct) |
| Street pieces off the main network | 8, of which 4 over 150 m: 1 002 m (21 streets, a built quarter), 329 m, 294 m, 163 m |
| Main-road loose ends within 30 m of the curtain | 40 |
| Land gates closer than 50 m | 0 (the tool reports #8 and #16 at 36 m; #16 is the far end of a water-gate passage) |

Three other walled towns of the S-1 replay set, same audit: `eu-river-20k` 0 hard findings on 8 land
gates; `byz-river-12k` 2 on 2 (a regional gate on the moat without a crossing record, a plain gate
with no street: the same two classes); `persian-citadel-40k` 0 on 10, one 258 m piece off the network.

## 2. Symptom → root cause

Gate numbers are indices in `outer-0`; coordinates are world metres. Trace quotes come from
`replay/repro/profile.txt`.

| # | Symptom of the report | Where the capture shows it | Stage that causes it | Stage that should repair it and does not | Status |
|---|---|---|---|---|---|
| 1a | A faubourg quarter is completely disconnected; its road is cut by the wall with no handling | Built quarter between the river and the curtain, (1540–1760, 2530–2610), `page-n.png`, `n.svg` | (1) The gate budget keeps gate (1583,2614) for it: "dropped main (1583,2614) … way round blocked". (2) `enforce` → `obey_moats`: "approach cut out of the band of outer-0 at (1563,2574) (15 m)" and three more; `stop_at_curtains`: "wall ends: approach joined to nothing at (1603,2604) dropped". (3) `settle.1` → `reconcile_gates`: "gates: (1583,2614) of outer-0 closes, nearest crossing 100 m". | `divert` only runs for main roads shut by the budget, at decision time. `ensure_regional_access` looks at the largest component only. `drop_cut_off` removes orphans under 150 m. `resolve_cut_ends` keeps a dead end that serves lots. Nobody checks that a built quarter outside has a way in. | verified |
| 1b | Other pieces cut off by the wall or the river | (1058,2311) 329 m across the river from gate #23; (1568,2509) 294 m; (1106,2703) 163 m inside | Same chain: streets cut at the curtain or in the moat band, remainder kept because over the 150 m orphan threshold or serving a block | as 1a | verified (replay), cause inferred from 1a |
| 1c | A road crosses a bridge onto a stretch that ends in the wall; one bridge too many | Deck (1408,3820)–(1411,3828) outside gate #3: it joins a 411 m strip between ditch and stream; an `approach` of that area ends at (1367,3950), 32 m from the curtain, serving no block, `page-se.png`, `se.svg` | `select_bridges_graded` picks decks between "bank networks" (street components with frontage). It does not know the curtain: a strip that the wall cut off from the town is a bank to serve. It runs after the walls cut the network and before the last wall passes cut again. | `bridge_leads` only refuses a rewrite that would meet a curtain; `drop_cut_off` drops an orphan holding a deck only under 150 m | verified (code) for the mechanism, inferred for this deck |
| 2 | The wall makes a bulge with two gates close together; one leads nowhere, with a bridge ending in a house | South-east bulge: gate #3 (1422,3764) twin-tower, water gate #12 44 m away, gate #2 (1536,3611) tower 190 m away, `page-se.png` | Gates stack from independent sources with no common budget: `choose` keeps 7, `reach_through` adds 2 ("reached through (1534,3609) +1 (985,4500) +1"), "way round blocked" keeps 4 more (13 after the first decision, one of them on a water gate), the second decision in `settle` closes 3 and opens 3, `reconcile_gates` keeps a plain opening. Gate #2 carries the regional road; outside there is no layout street, so `moat::resolve` has nothing to build a crossing from. Gate #3 only reaches the strip of 1c. | `drop_dead_gates` keeps both: #2 because a regional street ends on it (`entering`), #3 because its outside leg is longer than `DEAD_END` (80 m) | verified |
| 3 | A gate opens straight onto the moat; inside, the road just ends at the gate | Gate #22 (1306,4128), `page-s22.png`: gatehouse on the river bank, 109 m stub outside. Gate #23 (1216,2284), `ntip.svg`: 2 m stub onto the river. Gate #21 (2056,2385): no street through at all | All three first appear in `gates[fortification.settle.1]`: `fit_enclosures.1` returned the circuit without works, and `settle` decided its gates again (`decide_with_gates` on the built streets, previous gates kept as candidates). A main street that crosses the new line gets a gate; nothing asks where it leads. Later `sync_gates` cut the street of #21 ("!" in the trace) and left the gate. | `drop_dead_gates`: a gate is kept when a `regional` or `approach` street *ends* on it (`entering`, written for a regional road arriving from outside) or when the outside leg exceeds 80 m. `reconcile_gates` has the same `access` exception. Both judge by role, not by where the street goes. | verified |
| 3b | An opening with no gatehouse that leads nowhere | Plain opening #11 (1526,2532), 3.7 m from the passage end of water gate #17: a `ring` street leaves through it to a 47 m stub in front of the moat, `n.svg` | It is what is left of the access of the quarter of 1a: in the last `sync_gates`, `obey_moats` cuts again ("approach cut out of the band of outer-0 at (1549,2567) (30 m)") and `stop_at_curtains` drops the rest ("approach joined to nothing at (1543,2553) dropped") | `reconcile_gates` keeps a gate as long as one street crosses within 2 m; `drop_dead_gates` keeps it because the stub serves a block | verified (replay), cause partly inferred |

Land gates with no finding in the capture: #0 (west, regional road, moat bridge), #1, #4 (south,
regional road), #7, #8, #9. Gate #5 leads to the port quays only, which is right; #3 and #10 lead
only to an outside pocket.

A side finding of the count: `Enclosure.gates` holds land gates, water gates and the far ends of
water-gate passages in one list of points (#15 and #16 lie 0.0 m from the passage ends of water gates
#14 and #6). Every reader has to look the kind up in `gatehouses`; the audit tool first counted the
two points as gates without a street.

## 3. Architecture map

### 3.1 Stage order (one formal plan)

Read from `pipeline/plan.rs`, `pipeline/finish.rs`, `pipeline/complete.rs`, `composition/curtains.rs`
(verified (code)). `W` marks a stage that moves or creates a curtain, `G` one that opens or closes
gates, `S` one that cuts, moves or drops streets because of a wall, `B` one that creates or drops decks.

| # | Stage | File | W | G | S | B |
|---|---|---|---|---|---|---|
| 1 | Macroplan: footprint phases, armature streets (regional roads clipped, main streets) | `composition.rs`, `macroplan/` | | | | |
| 2 | Curtain trace from the phases (`enclosed`, `trace_enclosures`, `parameter_trace`, `water_fronts`, `attach`, `heights_castle`/`wrap_castle`, `cave_circuits`) | `composition/curtains.rs` | W | | | |
| 3 | `reach_through` (main dead ends run through the curtain) then `decide_reached` = `choose` (budget) + `way_round` + `fit_passages` (curtain and streets bend at gates) + `close_crossings_at` | `fortification/gate_budget.rs` | W | G | S | |
| 4 | Inner circuits, `partition` of the quarters along the curtains | `composition/curtains.rs` | W | | | |
| 5 | `build_beside` (towers, gatehouses, moat line, reserve, lean-to lanes), `divert` (shut main road led round to a gate), `reserve_approaches`, `yield_reserve` | `fortification/build.rs`, `gate_budget.rs` | | | S | |
| 6 | `grow_gate_villages` (faubourgs at the gates) | `composition_faubourgs.rs` | | | | |
| 7 | Quarter grammar: streets and blocks of every quarter (`quarters::generate_on`), wall lanes, inner ring (`network/curtains.rs`), `resolve_exits` | `quarters/`, `network/` | | | S | |
| 8 | `access::refine` | `access.rs` | | | | |
| 9 | `fortification::enforce` = `close_at_works(main_too = true)` (`seat_gate_streets`, `close_crossings`, `obey_moats`) + `stop_at_curtains(links)` (+ `drop_cut_off`), then `polish_ends` | `fortification/crossings.rs`, `obey.rs` | | | S | B |
| 10 | `trim::first_run` (unbuilt blocks and their streets go) | `trim.rs` | | | S | |
| 11 | `composition::fit_enclosures` (curtain drawn back to the built lots; the circuit comes back without works), `join_side_by_side` | `composition/built_circuits.rs` | **W** | | | |
| 12 | `fortification::settle`: a circuit without works is decided again (`decide_with_gates` on the built streets, `build`, `divert`); then for all circuits `close_at_works(true)` + `stop_at_curtains(links)`, `reconcile_gates`, `guard_main_gates`, `moat::resolve`, `trim_blocks` | `fortification/settle.rs` | W | **G** | S | B |
| 13 | `retrim` when a circuit was rebuilt: `trim::run`, `fit_enclosures` again, `settle` again | `pipeline/plan.rs` | W | G | S | B |
| 14 | `finish`: `add_regional_spans`, `bridge_water_on_ground`, `polish_ends`, `seat_mouths`, `deep_blocks` | `pipeline/finish.rs` | | | S | B |
| 15 | `prepare_options` / programme / `finish_options` (castle, citadel options) | `fortification/options.rs` | W | | | |
| 16 | `trim::finish` then `refit_built_circuits` → `fit_built_circuits` + `settle` again | `pipeline/finish.rs` | **W** | G | S | B |
| 17 | `join_bank_networks`, `tie_banks_to_road`, `select_bridges_graded`, `trim::bridgeheads`, `bridge_leads`, `protect_navigation` | `network/` | | | S | **B** |
| 18 | `sync_gates` = `close_at_works(main_too = false)` + `stop_at_curtains(links)` + `reconcile_gates` | `fortification/settle.rs` | | G | S | B |
| 19 | `ensure_regional_access`, `trim::footprint`, harbour platforms, lagoon, springs | `network/exits.rs` … | | | S | |
| 20 | `complete`: `clear_water`, `uncross_decks`, `shanty::extend`, harbour furniture | `pipeline/complete.rs` | | | S | B |
| 21 | `sync_gates` again, `drop_dead_gates` (+ `drop_cut_off`), `tidy_wall_ends` = `close_at_works(true)` + `stop_at_curtains(no links)` + `resolve_cut_ends`, `resolve_moats` | `fortification/` | | G | S | B |

The ladders (`ladders::relax_slopes`, `slope_wards`, `house_households`) run stages 1–21 again for
other configurations. On the repro the slope ladder tried three rungs; the first two stop early
(58 ms and 254 ms), the third is the plan that is kept.

### 3.2 Data

- `Layout { streets: Vec<Street { path, widths, rank, role }>, blocks, quarters, enclosures }`. The
  network is a **list of polylines**; its topology is implicit (two streets meet when a vertex of one
  lies within 0.5–0.6 m of the other). `street_graph::StreetGraph` and `network::analysis::Graph` are
  built for one function and thrown away (28 call sites of a `Graph::new`).
- `Enclosure { edit_key, path, gates: Vec<Point>, gatehouses, moat: MoatSpec { runs, crossings }, reserve, ditch, style, … }`.
  A gate is **a point**; its index changes whenever `reconcile_gates` or `drop_dead_gates` rebuilds
  the list (both return an index map to patch the gatehouses). It has no identity, no kind (a land
  gate, a water gate and the far end of a water passage are three points of the same list), no origin
  (budget, reach, water, late crossing, user) and no state.
- `MoatSpec`: the station-line model of 2026-11-27. `moat::resolve` derives `crossings` from the runs,
  the gates and the streets. It is the one part that is already a pure derived record.
- `WallOverride { present, style, moat, gates: Option<usize> }` is the whole edit contract today: a
  circuit can be removed, restyled, or given a gate *count*. Neither the curtain line nor a gate
  position can be given.

### 3.3 Who owns which rule today

| Rule | First decided by | Decided again or patched by |
|---|---|---|
| The gates of a circuit | `gate_budget::choose` inside `decide_reached` (stage 3) | `reach_through`; `decide_with_gates` in `settle` (12, 13, 16) and in `port_walls`; `reconcile_gates` (12, 13, 16, 18, 21); `guard_main_gates`; `drop_dead_gates` (21) |
| A street may cross a curtain only at a gate | `close_crossings_at` (3, `main_too = true`) | `enforce` (9, true), `settle` (12/13/16, true), `sync_gates` (18 and 21, **false**: main streets are held and the gates follow them), `tidy_wall_ends` (21, true) |
| What happens to a street cut at a wall | `stop_at_curtains` (links within 20 m, way out within 60 m) | `polish_ends`, `network::ends`, `resolve_cut_ends` (25 m inside, 60 m outside), `drop_cut_off` (150 m) |
| A shut main road is led round to a gate | `divert` at stage 5 | `divert` in `settle` for a circuit decided again; nothing for a street cut by a later pass |
| No street in the moat band | `obey_moats` inside `close_at_works` | every pass that calls `close_at_works` (five to eight times per plan) |
| Moat crossings | `moat::resolve` | derived, consistent |
| River bridges | `select_bridges_graded` (17) | `bridge_leads`, `clear_water`, `uncross_decks`, `drop_cut_off` |
| The town reaches the regional roads | `resolve_exits` (7) | `ensure_regional_access` (19): largest component only |
| Every built quarter outside has a way to a gate or a regional road | **nobody** | — |

### 3.4 The same machinery, rebuilt per pass

Counted in `urban/` without tests (verified (code)):

- Six private representations of "the wall": `crossings::Zone`, `cut_ends::Wall`, `network::Curtains`,
  `obey::Works`, the grid of `dead_gates`, and `street_clearance::Near` (built at 25 call sites). Each
  normalises the ring again (7 sites) and has its own tolerances: gate reach 8 m, 12 m or 14 m, gate
  line 2 m, join 0.5 m or 0.6 m.
- Nine hand-written street grids (`HashMap<(i64, i64), Vec<…>>`) in `fortification/` and `network/`;
  `drop_cut_off` rebuilds its grid on each of up to 8 rounds.
- `composition::gates(path, streets)`, an all-streets × all-curtain-segments intersection, is called
  from 8 places, among them every `reconcile_gates`, `drop_dead_gates` and each `trace_gates` line.

## 4. Design flaws that make the class recur

1. **Gates and crossings define each other.** There is no gate set to obey, only a fixed point that
   five passes approach from different sides. `sync_gates` holds main streets and lets the gates
   follow (`main_too = false`); `tidy_wall_ends`, which runs last, cuts with `main_too = true` and
   reconciles nothing afterwards. Symptom 3 (a gate left on a street that a later pass cut) is that.
2. **Two-way dependency between wall and streets.** The curtain is traced on the planned footprint,
   the quarters are laid against it, then the curtain is redrawn on the built lots (`VOID_SHARE` 3 %,
   `VOID_MIN` 10 000 m²) and the built network is cut on the new line. This contradicts the owner's
   rule of 2026-11-27 ("walls and moats first, the rest adapts") and it is where symptom 3 is born.
   On the repro the town is 30.8 % short of land, so the refit is large.
3. **Local repairs with fixed reaches, no global invariant.** 20 m, 25 m, 40 m, 60 m, 80 m, 150 m.
   A repair that finds nothing in reach drops the street or leaves it. The only connectivity check is
   on the largest component.
4. **Tests by role name.** "Leads somewhere" means `role` is `regional`, `approach`, `outbound` or a
   deck. `approach` is also the role of armature spokes, diversions and bridge leads, so a 2 m
   `approach` stub passes.
5. **Decks are chosen without the wall.** Bridge selection reads bank components; the wall changes
   those components before and after it runs.
6. **No identity, no origin, no state for a gate.** A pass cannot tell a budget gate from one that a
   late crossing opened, so it cannot apply the budget, and an edit could not pin a gate.
7. **Each correction is a new pass.** S-1 added `drop_cut_off`, `STOP_SHORT`, `resolve_cut_ends`; the
   replay counters improved (dead ends near a wall 19 → 3 on 24 towns) and this town still shows
   every class. Each pass also pays for its own index.

## 5. Decision

Refactor, in lots, behind one switch while both paths exist.

Reasons against more targeted corrections:

- The findings of section 2 are interactions between passes, not errors inside one pass. A correction
  in one pass moves the problem to the next (1a is three passes each doing its job; gate #21 is a
  pass cutting the street that an earlier pass gave a gate to).
- Editing needs what the current design lacks: a wall object that is an input. Today the curtain is
  an output of the footprint and of the built lots, and a gate is a consequence of the streets. An
  editor on top of that would fight every pass.
- Cost: the wall rules run five to eight times per plan with their own indices. One derivation is
  cheaper than the passes it replaces (section 9).

What is kept: the curtain trace, the gate budget and its priorities, the passage fitting, the
gatehouse and tower builders, the moat station line, `divert`, the link and spur geometry of
`stop_at_curtains` and `cut_ends`, the quarter grammar. They become steps of one pass, called once.

Two stopgaps are worth a day if a release must go out before lot 3, because they are shaped like the
future invariants and will be absorbed by it: (a) `drop_dead_gates` and `reconcile_gates` judge a gate
by the graph (the outside leg reaches a regional road, another gate, or a built block farther than
the stub) instead of the role of a street ending on it; (b) a gate does not close while it is the only
way into a built piece of network. Nothing else should be patched.

## 6. Proposed design

### 6.1 The wall plan is an input

```
WallPlan { circuits: Vec<Circuit> }
Circuit  { key, curtain: closed polyline, style, moat choice,
           gates: Vec<Gate { id, at: arc position on the curtain, kind: Land | Water | Postern,
                             origin: Budget | Reach | Water | User, rank }> }
```

- Generated towns: `plan_walls` produces it with today's code (trace, `water_fronts`, `choose`,
  `reach_through`, `fit_passages`). After that step **the gate set is closed**: no later stage opens
  or closes a gate except `revise_walls` (6.3), and each change is recorded with its reason.
- Edited towns: `WallOverride` gains `path` and `gates: [{ at, kind }]`. A circuit with an override
  skips the trace or the budget for the part that is given. Gates keep a stable `id` (the arc
  position on the source trace), so gatehouses, moat crossings and saved edits refer to it.

### 6.2 One derivation pass

`derive_wall_works(plan, network, blocks, surface) -> WallWorks`, a function of its inputs that can
be run again and gives the same result on its own output:

1. **Index once.** `WallIndex`: per circuit the ring, the segment grid, the arc-length parameter, the
   gate windows, the moat band; one street segment grid, updated when a street changes. One set of
   tolerances. It replaces the six representations of 3.4.
2. **Classify** every street/curtain crossing as at a gate or not, and every street stretch as inside,
   outside, in the moat band or in the reserve.
3. **Resolve crossings that are not at a gate**, in one table of cases: lead the street to the nearest
   gate along the wall lane or the outer road when the detour is short (`way_round`, `divert`); else
   cut it and close each side (join to the wall lane, link to a neighbour, or a cul-de-sac that
   serves frontage). This is today's `close_crossings_at`, `stop_at_curtains` and `resolve_cut_ends`,
   with one order.
4. **Serve every land gate**: a street through it, an inside leg on the main network, an outside leg
   that reaches the regional network or the outside component of another gate. A gate that cannot be
   served is not emitted as a gate (a postern, or a blank tower) and the plan records why. No
   gatehouse on nothing.
5. **Connect the outside**: every street component with built frontage outside the circuits reaches a
   gate or a regional road through a link the pass builds (shortest route on the cost field, already
   in `routing`); if none exists within the detour limit, its blocks are released as unbuilt, in the
   same pass, and the streets go with them. This is the missing owner.
6. **Decks at the walls**: bank components are computed with the curtains as barriers; a candidate
   deck whose lead meets a curtain away from a gate is not a candidate. Bridge selection keeps its
   scoring.
7. **Moat**: the station line as today; exactly one crossing record per served land gate with a band
   in front, built from the gate axis, not from whichever street happens to cross; regional spans are
   attached to their gate.
8. **Emit** gatehouses, moat crossings, wall streets, and `WallAudit`: the invariants below, counted.
   In tests and with `URBAN_PROFILE` a violated invariant is an error line with coordinates.

Invariants (the acceptance rules, each with an owner step):

| Id | Invariant | Owner step |
|---|---|---|
| W1 | A curtain is a closed ring; only gates interrupt it | plan |
| W2 | No street crosses a curtain outside a gate window | 3 |
| W3 | A land gate has a through street; inside it reaches the main network; outside it reaches a regional road, another gate's outside, or built frontage beyond 80 m | 4 |
| W4 | Land gates ≤ budget + reach gates + user gates; each exception is recorded | plan, 4 |
| W5 | Two land gates are at least `GATE_GAP` apart unless a user placed them | plan |
| W6 | Every street component with built frontage is on the main network | 5 |
| W7 | Both ends of a deck are on the main network; no deck lead ends at a curtain | 6 |
| W8 | A land gate with a moat band in front has exactly one crossing record; no other street lies in the band | 7 |
| W9 | A loose end within 30 m of a curtain serves frontage; a main road never ends there | 3 |

### 6.3 The curtain no longer moves under the streets

The pass runs at fixed points: after the quarter grammar, after the one curtain revision, after the
river bridges. To make it re-runnable the engine keeps the network **before any wall cut** (the
armature and the quarter streets as generated) beside the wall plan; the derivation starts from that
copy, so running it after a change does not accumulate cuts on cuts.

`fit_enclosures` becomes `revise_walls(plan, built) -> WallPlan`: one explicit revision, after the
first trim, that may move curtain stretches and must keep every gate that is still served (same
`id`), move a gate along the curtain when its stretch moved, and record a closed gate. Then
`derive_wall_works` runs again from the uncut network. `refit_built_circuits` and the `retrim` loop
go: one revision, not up to three.

### 6.4 What a wall edit re-runs

| Edit | Re-run | Not re-run |
|---|---|---|
| Move, add or remove a gate | `derive_wall_works` for that circuit (steps 2–8), then parcels of the blocks whose frontage changed | quarter grammar, trim, other circuits, programme |
| Change style or moat | builders of step 8 and step 7 | streets |
| Move a curtain stretch | the quarters cut by the corridor between the old and the new line are redrawn with the existing quarter-outline edit (`edits/quarter_parts`), then `derive_wall_works` for the circuit, then trim and parcels for the touched blocks | the rest of the town |
| Remove or add a circuit | as a full curtain move for the quarters it touches | the rest of the town |

The derivation is the only code that knows the wall rules, so generation and editing cannot diverge.

## 7. Migration lots

Each lot ships alone, keeps the replay set green and reports the audit counters before and after.
Efforts are for one developer, review and sheet included.

| Lot | Content | Effort | Risk | Gate to pass |
|---|---|---|---|---|
| 0 | **Audit in Rust, no behaviour change.** Port `audit.py` (W2–W9) to `fortification::wall_audit(layout) -> WallAudit`, add its columns to `wall_roads_probe`, add the repro capture to the replay set, record the baseline | 1 day | none | counters reproduce `audit.py` on the 24 + 1 towns |
| 1 | **`WallIndex` and one street grid**, used by the existing passes in place of `Zone`, `Wall`, `Curtains`, `Works`, `Near` and the hand-written grids; one tolerance set | 2 days | low to medium (decisions at the old tolerance edges change) | no counter worse; wall passes faster (section 9 numbers) |
| 2 | **Gates with identity, origin and state; closed gate set.** `reconcile_gates` stops opening gates at crossings and stops closing silently; `settle` re-decision keeps the gate set and may only move a gate with its stretch; `drop_dead_gates` and the `access`/`entering` exceptions judge by the graph | 2–3 days | medium (fewer gates; streets that got a late gate now need the wall-end handling) | W4, W5 at 0; W3 not worse |
| 3 | **`derive_wall_works`** replaces `enforce`, the street part of `settle`, `sync_gates`, `drop_dead_gates`, `tidy_wall_ends`, `resolve_moats`; includes gate service (W3) and outside connectivity (W6); runs from the uncut network; switch `wallWorks: classic | derived` | 5 days | high (the core of the behaviour) | W2, W3, W6, W8, W9 at 0 on the 25 towns; before/after sheet; time not above lot 1 |
| 4 | **Wall-aware decks**: curtains as barriers in the bank components, selection inside the derivation order, W7 | 2 days | medium | W7 at 0; bridge count not above today on unwalled towns |
| 5 | **One curtain revision** (`revise_walls`), `refit_built_circuits` and `retrim` removed | 2–3 days | medium to high (built area against wall area) | at most one revision per plan in the trace; no gate id lost without a recorded reason |
| 6 | **Wall editing**: `WallOverride.path` and `.gates`, partial re-run of 6.4, V2 tool (curtain handles, gate markers) | engine 3 days, page 3–4 days | medium | an edit round trip (move gate, save, reopen) keeps W1–W9 at 0 and re-runs only the listed stages |
| P | **Performance items** of section 9 that do not depend on the lots above (P2, P3, P4) | 1–2 days | low | measured times |

Order: 0, then P and 1 in parallel, then 2, 3, 4, 5, 6. Lots 0–2 already remove symptom 3;
lot 3 removes 1a, 1b, 2 and 3b; lot 4 removes 1c. The classic path is deleted when lot 5 is accepted.

## 8. Tests and metrics

- **Replay set**: the 24 captures of `web/out/todo-1211/S-1/cases.json` plus the repro capture
  (`web/out/walls-audit/v2-quarters-main.json`, to copy into the set with its physical plane).
- **Counters** (per town and summed), today from `audit.py`, from lot 0 from `wall_audit`:
  I1/W2 ungated crossings; W3 gates with no street through, with an outside stub under 150 m, serving
  only an outside pocket (reported, not an error); W4 land gates against the budget; W5 gate pairs
  under 50 m; W6 pieces off the main network and their length, those with built frontage apart;
  W7 decks with a loose end or off the network; W8 gates on a moat band without a crossing record;
  W9 loose ends within 30 m of a curtain, main roads apart. The S-1 columns of `wall_roads_probe`
  (deadNear, orphans, facing, ungated) stay for continuity.
- **Baseline to beat** (repro, today): W3 4 (#21 no street; #11, #22, #23 stubs), W4 13 gatehouses and
  1 plain opening against 7, W5 0, W6 4 pieces over 150 m (1 002 m built), W8 4 (#2, #11, #22, #23),
  W9 40 main-road ends.
- **Unit tests** in the touched module only: for each step of the derivation one small synthetic
  circuit (a gate with no outside street, a quarter outside with one cut street, a street in the
  band, a deck whose lead meets the curtain), asserting the invariant, and one idempotence test
  (derive twice, same layout).
- **Look**: one before/after sheet per behaviour lot on the review set (20 000-inhabitant towns, one
  2D style, a few 3D views), with the repro town on it. The owner judges the images.
- **Time**: `URBAN_PROFILE` stage table of section 9 on the same four towns, three runs back to back.

## 9. Performance

### 9.1 Method

`walls_audit_probe` (dev profile, the profile of the engine binaries used for iteration), one run with
`URBAN_PROFILE=1` for the stage laps, then three runs back to back for the totals
(`web/out/walls-audit/perf.sh`, traces in `web/out/walls-audit/perf/<town>/`). The machine was shared
with other sessions: the totals move by ±5 % and one run of the repro took 30 s instead of 14 s. The
laps are those of the plan attempt that is kept. The native sampler `tools/winsample.py` gave no
symbols for the example binary, so the analysis stops at the stage laps.

Totals of `generate_quarters`, three runs (ms):

| Town | Runs | Streets | Plan attempts |
|---|---|---:|---:|
| `eu-river-20k` | 2 063, 2 003, 1 999 | 500 | 1 |
| `byz-river-12k` | 5 333, 5 638, 5 711 | 1 016 | 1 |
| `persian-citadel-40k` | 7 278, 7 028, 7 271 | 1 390 | 1 |
| `medina-citadel-30k` | 24 710, 23 666, 26 805 | 621 | 3 full attempts (8.2 s, 8.6 s, 6.8 s) |
| repro, physical ground (the engine's town) | 12 694, 30 481, 14 724 | 1 696 | 3 (two stop after 58 ms and 254 ms) |
| repro, planning raster (another town, 4 circuits) | 13 637, 13 989, 14 151 | 1 419 | 3 (same) |

### 9.2 Stage table (ms, kept attempt, profiled run)

| Stage | eu 20k | byz 12k | persian 40k | medina 30k | repro planning | repro physical |
|---|---:|---:|---:|---:|---:|---:|
| Walls, first decision (`fortify.*` inside the composition) | 78 | 63 | 120 | 85 | 4 827 | 3 672 |
| · of which `water_fronts` | 19 | 9 | 1 | 1 | 3 430 | 2 344 |
| · of which `build` | 17 | 13 | 86 | 39 | 492 | 471 |
| · of which `inner+fill` | 18 | 11 | 25 | 36 | 405 | 404 |
| · of which `gates` | 5 | 3 | 5 | 1 | 283 | 164 |
| · of which `trace` | 3 | 6 | 3 | 8 | 159 | 175 |
| `fortification.enforce` | 23 | 39 | 109 | 52 | 743 | 638 |
| `fit_enclosures` + `join_side_by_side` | 23 | 127 | 661 | 232 | 552 | 268 |
| `fortification.settle` | 23 | 44 | 403 | 102 | 191 | 187 |
| `sync_gates` (both calls) | 25 | 49 | 122 | 87 | 192 | 149 |
| `drop_dead_gates` | 35 | 54 | 121 | 96 | 213 | 134 |
| `tidy_wall_ends` | 20 | 28 | 68 | 50 | 109 | 95 |
| `resolve_moats` | 2 | 4 | 0 | 0 | 23 | 17 |
| **All wall stages** | **229** | **408** | **1 604** | **704** | **6 850** | **5 160** |
| share of the kept attempt | 12 % | 8 % | 21 % | 10 % | 49 % | 39 % |
| `quarters.generate` without the wall decision | 846 | 2 498 | 3 098 | 3 609 | 3 534 | 4 326 |
| Trim (`trim.run.N`, `trim.finish`, `trim.footprint`) | 480 | 1 340 | 1 546 | 1 467 | 2 215 | 2 291 |
| River bridges (`join_bank_networks`, `select_bridges_graded`, `bridge_leads` …) | 156 | 421 | 217 | 534 | 647 | 538 |
| `access.refine` | 116 | 99 | 222 | 82 | 188 | 248 |
| `programme.prepare.*` | 62 | 67 | 193 | 50 | 246 | 241 |
| Kept attempt, sum of the stage laps | 1 935 | 5 154 | 7 512 | 6 795 | 13 993 | 13 114 |

Inside `quarters.generate` (differences of its cumulative laps, ms):

| Up to | eu 20k | byz 12k | persian 40k | medina 30k | repro physical |
|---|---:|---:|---:|---:|---:|
| `composition` (footprint, macroplan routes, wall decision) | 471 | 894 | 1 097 | 1 589 | 5 370 |
| `split` | 222 | 569 | 207 | 259 | 736 |
| `clean.join_crossings` (with `bridge_water`) | 17 | 26 | **1 341** | 22 | 177 |
| `clean.resolve_exits` | 12 | **811** | 58 | 24 | **688** |
| `fringe.*` | 44 | 54 | 85 | 44 | 397 |
| `blocks` | 127 | 134 | 342 | 320 | 429 |
| `overrides` … `quarters.planned` | 6 | 22 | 16 | **1 374** | 37 |

### 9.3 Hot spots

1. **`water_fronts` on a town crossed by several waters: 2.3–3.4 s on the repro, under 20 ms
   elsewhere** (verified (replay)). `water::dry_circuits` runs up to four rounds of union, difference
   and buffer of the whole circuit against its water band, the harbour fronts and the founding
   quarters, and reads the water of the circuit as polygons (`wet_in`) inside the loop. The repro
   circuit covers 2.4 km² over three rivers and a sea inlet. `settle` applies the same rule again
   (`kept_fronts`) to each refit circuit.
2. **The ladders run the whole plan again**: three full attempts on `medina-citadel-30k`, 23.6 s for
   a 6.8 s plan (verified (replay)). Every wall stage is paid three times.
3. **The wall rules run as seven separate stages** (`enforce`, `fit_enclosures`, `settle`, `sync_gates`
   twice, `drop_dead_gates`, `tidy_wall_ends`) for 0.15 s to 1.5 s without the first decision; each
   builds its own wall representation and street grid; `settle`, both `sync_gates` and
   `drop_dead_gates` call `composition::gates` (all streets × all curtain segments). `fit_enclosures` + `settle` alone cost 1.06 s on
   `persian-citadel-40k` (verified (replay); the per-pass index cost is inferred from the code).
4. **The first decision repeats work per circuit**: on the repro 25 inner traces each go through the
   gate decision with no candidate; the trace prints the same nine `reach:` probes for each of them
   (`gates` 164–283 ms, `inner+fill` 404 ms, `build` 471–492 ms) (verified (replay)).
5. **Trim is the largest stage after the quarter grammar**: 0.5–2.3 s, 17–26 % of the kept attempt.
   On the repro `trim.run.1` runs three rounds of parcel probes (517, 386, 199 ms) and programme
   preparation (229, 109, 79 ms). It is tied to the walls: the curtain refit waits for it and
   `retrim` runs it again when a circuit was rebuilt.
6. **Outliers inside the quarter grammar, to instrument before anything else**: `resolve_exits` 811 ms
   (`byz-river-12k`) and 688 ms (repro); the lap ending at `clean.join_crossings` 1 341 ms
   (`persian-citadel-40k`); the end of `quarters.generate` 1 374 ms (`medina-citadel-30k`). Each is
   under 60 ms on the other towns, which points at a quadratic path on one configuration (inferred).

### 9.4 Optimisations

| Id | Change | Where it comes | Expected gain (from the table) |
|---|---|---|---|
| P1 | One `WallIndex` and one street grid shared by the wall stages; `composition::gates` computed once per derivation and updated when a street is cut | lot 1 | part of the 0.15–1.5 s of hot spot 3 |
| P2 | `dry_circuits`: read the wet polygons of a circuit once (not per round), keep them with the circuit for `kept_fronts`, clip the overlays to the bounding box of the water band, lap each round under `URBAN_PROFILE` | lot P, independent | most of 2.3–3.4 s on towns like the repro; nothing elsewhere |
| P3 | Skip the gate decision of an inner trace with no candidate crossing; compute `reach_through` once for all circuits | lot P | about 0.3–0.6 s on the repro |
| P4 | Instrument and fix the three outliers of hot spot 6 | lot P | 0.7–1.4 s on the towns that hit them |
| P5 | One derivation instead of seven wall stages | lot 3 | wall stages without the first decision from 0.15–1.5 s to about one pass (the cost of `enforce` today: 23–740 ms), before P1 |
| P6 | One curtain revision: `refit_built_circuits` and `retrim` removed, one trim round before it | lot 5 | `fit_enclosures` + `settle` once (up to 1 s on `persian-citadel-40k`) and a share of the trim |
| P7 | Ladders reuse the wall plan and the uncut network when a rung changes only housing parameters (slope relaxation, households): re-run from the trim, not from the composition | after lot 3 (needs the retained inputs of 6.3) | up to two thirds of 23.6 s on `medina-citadel-30k`; to confirm on which rungs the composition really changes |
| P8 | Editing: a gate edit re-runs the derivation of one circuit (6.4) | lot 6 | an edit costs the wall derivation (tenths of a second), not the 2–14 s of a plan |

None of the lots adds a pass. Lots 3 and 5 remove stages; lot 1 removes per-pass indices. The check
for every lot is the table of 9.2 on the same towns, three runs back to back.

## 10. Throwaway files of this audit

- `rust/crates/core/examples/walls_audit_probe.rs`: replay of one captured request, layout dump,
  `RUNS=n`, `SURFACE=planning`. Not a source change of the engine; to delete or to fold into
  `wall_roads_probe` at lot 0.
- `web/out/walls-audit/`: `repro.mjs` (headless capture and close-ups, `AUDIT_VIEWS`), `audit.py`
  (invariants and SVG), `stages.py` and `laps.py` (stage tables from `URBAN_PROFILE`), `perf.sh`
  (timing runs), the captures, shots, replays and `walls_audit_probe.exe` (a copy of the built example).
- `BUILD_COORDINATION.md` has one entry for the example builds of this audit.
