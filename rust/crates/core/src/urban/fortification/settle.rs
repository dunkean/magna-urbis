//! Reconcile fortifications, streets and buildable land after the layout is drawn.

use crate::rng::Rng;
use crate::urban::{Layout, Point, Shape, Street, Surface, Work, composition, geometry as g};
use crate::urban::profile::Lap;
use super::build::build;
use super::crossings::{close_at_works, fixed_gates, stop_at_curtains};
use super::gate_budget::{self, Circuit};
use super::geometry::{Box2, Cut, closed, pt, terrain};
use super::moat;
use super::reconcile::{guard_main_gates, reconcile_gates};
use super::reserve::{fronted, gate_masses, release_gate_reserve, trim_blocks};
use super::street_clearance::{Predicted, near_streets};
use super::water::kept_fronts;
use super::style::{Inputs, resolve};
use super::wall_index::WallIndex;

/// Last word on the gates, once every later stage has moved streets
/// (bridges, walkways, trims): `settle`'s rule against the final network.
/// A gatehouse whose gate closed goes with it. The gate set is closed: a street laid since the
/// plan, a main road too, ends at the wall away from a gate (`close_at_works` holds every street),
/// and only a bridge head opens one (`reconcile_gates`).
pub(in super::super) fn sync_gates(layout: &mut Layout, surface: Surface<'_>) {
    let mut laps = Lap::new("sync_gates");
    let old_masses = gate_masses(layout);
    // Late streets (bridgeheads, bank links, main roads) obey the same crossing rule.
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    close_at_works(&mut layout.streets, &walls, &layout.enclosures, &layout.blocks, true, surface, layout.config.as_ref());
    stop_at_curtains(&mut layout.streets, &walls, &mut layout.enclosures, surface, true);
    laps.lap("close_minor_crossings");
    let streets = std::mem::take(&mut layout.streets);
    for c in &walls.curtains {
        let e = &mut layout.enclosures[c.enclosure];
        let fixed = fixed_gates(e, layout.config.as_ref());
        let remap = reconcile_gates(e, walls.crossings(c, &streets), &streets, fixed, "sync_gates");
        e.gatehouses = std::mem::take(&mut e.gatehouses)
            .into_iter()
            .filter_map(|mut gh| {
                gh.gate = remap.get(gh.gate).copied().flatten()?;
                Some(gh)
            })
            .collect();
    }
    layout.streets = streets;
    laps.lap("reconcile");
    release_gate_reserve(layout, old_masses);
    laps.lap("release");
    super::trace_gates("sync_gates", layout);
}

/// Last of the layout, once the dead gates are closed: every moat's crossings, dams, sluices and
/// pieces follow the final streets and gates (a closed gate leaves no crossing record).
pub(in super::super) fn resolve_moats(layout: &mut Layout, surface: Surface<'_>) {
    let state = layout.config.as_ref().map(|c| c.programme.state.clone()).unwrap_or_default();
    let built: Vec<(Box2, &Shape)> = layout.blocks.iter()
        .filter(|b| matches!(b.kind.as_str(), "block" | "place"))
        .map(|b| (g::bbox(&b.shape), &b.shape)).collect();
    for e in layout.enclosures.iter_mut().filter(|e| e.moat.is_some()) {
        moat::resolve(e, &layout.streets, &built, &state, surface);
    }
}

/// Final pass, once streets, blocks and access lanes are final
/// (`generate_quarters`): `build`'s rules against the final town, so they
/// hold on the layout that is drawn, whatever later stages added or pruned.
/// - Gates are the real crossings of the final network: a pruned street
///   closes its gate (and its gatehouse), a later street crossing the curtain
///   opens a plain gate; water gates stay.
/// - Rule 2: every structure keeps off the final street ribbons (+1 m);
///   towers, gatehouse masses, bastions and lean-tos keep 60 % of their area
///   in one piece or are dropped, glacis and outworks are cut, and a land
///   gatehouse keeps its passage on a street. The ditch is never cut: the
///   streets cross it (`moat::resolve`).
/// - The reserve is what the fortification still holds; blocks give it up
///   (pieces under `MIN_BLOCK_PIECE` m² return to open land).
pub(in super::super) fn settle(layout: &mut Layout, surface: Surface<'_>) {
    let old_masses = gate_masses(layout);
    // Ribbons of the diversions laid here, which the blocks give up like the reserve.
    let mut extra_mural: Vec<Shape> = vec![];
    // Forced footprint circuits enter from the macroplan without detailed
    // works. They obey the same water, reserve and gate rules as historical ones.
    if layout.enclosures.iter().any(|e| e.style.is_empty() && e.path.len()>=4) {
        let cfg = layout.config.clone().unwrap_or_default();
        // A circuit without works (a forced footprint, a refit, a join) obeys the water rule of the
        // trace before it is built: dry land behind its wall walk, one ring per bank of a wide
        // water. A circuit that already does is not moved; a gate point off the new line goes.
        let occupied: Vec<Shape> = layout.quarters.iter().map(|q| q.shape.clone()).collect();
        let harbour = composition::harbour_fronts(layout);
        layout.enclosures = std::mem::take(&mut layout.enclosures).into_iter().flat_map(|e| -> Vec<crate::urban::Enclosure> {
            if !e.style.is_empty() || e.path.len() < 4 { return vec![e]; }
            let ring = Shape { outer: e.path[..e.path.len() - 1].to_vec(), holes: vec![] };
            let rings = kept_fronts(vec![ring.clone()], &occupied, &harbour, surface, 0.0);
            if rings.len() == 1 && rings[0] == ring { return vec![e]; }
            let single = rings.len() == 1;
            rings.into_iter().map(|r| {
                let path = closed(&r.outer);
                let (gates, gate_records) = super::gates::carried(&e, &path, "settle.kept_fronts");
                crate::urban::Enclosure { edit_key: if single { e.edit_key.clone() } else { String::new() }, path, gates, gate_records, kind: e.kind.clone(), purpose: e.purpose.clone(), ..Default::default() }
            }).collect()
        }).collect();
        let pop = layout.structure.as_ref().map_or_else(|| layout.phases.iter().map(|p|p.population).sum(),
            |s|s.metrics.planned_population).max(500.0).round() as u32;
        let predicted = Predicted {widths:[9.0,8.0,5.0,3.5,3.0],arterial:1,dwelling:[5.0;2]};
        for (i,e) in layout.enclosures.iter_mut().enumerate().filter(|(_,e)|e.style.is_empty() && e.path.len()>=4) {
            if e.edit_key.is_empty() { e.edit_key = super::trace_key("trace", &e.path); }
            let edit = cfg.overrides.walls.get(&e.edit_key);
            if edit.is_some_and(|v| v.present == Some(false)) { continue; }
            let circuit = g::normalized(Shape {outer:e.path[..e.path.len()-1].to_vec(),holes:vec![]});
            let (relief,_) = terrain(&[circuit],surface);
            let rng = Rng::new(&layout.key).fork(&format!("final-circuit:{i}"));
            let mut style = resolve(&e.kind,&Inputs {culture:&layout.culture,pop,period:&cfg.programme.period,
                state:"",archetype:&layout.archetype,forced:&cfg.fortification_style,relief},&rng,&mut layout.warnings);
            style.options(&cfg);
            if let std::borrow::Cow::Owned(own) = style.for_wall(edit, &cfg, &layout.culture, pop) { style = own; }
            if let Some(id) = edit.and_then(|v| v.style.as_deref()) { e.kind = super::family(id).into(); }
            // Its land gates are decided like those of a traced circuit, on the streets as they
            // stand: the streets are built on, so a passage stays oblique in its straight curtain. A gate
            // point it came with that is no street crossing (a regional road ending on it) stays.
            let previous = gate_budget::old_gates(e, &e.path);
            let reopen = super::gates::left_behind(e);
            let squared = !matches!(style.id.as_str(),"bastioned"|"wengcheng") && e.path.len()>6;
            let (wall,kept,dropped) = gate_budget::decide_with_gates(&Shape {outer:e.path[..e.path.len()-1].to_vec(),holes:vec![]},&mut layout.streets,
                &Circuit {pop,gates:edit.and_then(|v| v.gates),purpose:&e.purpose,kind:&e.kind,curtain_width:style.curtain_width,moat:style.ditch_width[1],
                    grade:cfg.max_street_grade,squared,streets_turn:false,key:&layout.key,improvisation:cfg.street_improvisation,style:&style.id,reopen}, &previous, &[], surface);
            e.path = closed(&wall.outer);
            e.gates = kept.iter().map(|p| p.at).collect();
            // A circuit with gates keeps its set (`gate_budget::choose`): a gate that found no crossing
            // and no dry stretch closes, recorded; a circuit that came with none is planned afresh.
            if previous.is_empty() && reopen == 0 {
                super::gates::plan_records(e, &kept, edit.is_some_and(|v| v.gates.is_some()));
            } else {
                for k in kept.iter().filter(|k| previous.iter().all(|&q| super::geometry::dist(k.at, q) >= gate_budget::STRAIGHT)) {
                    super::gates::reopened(e, k.at, "settle");
                }
            }
            for &q in &previous {
                match kept.iter().map(|k| k.at).min_by(|a, b| super::geometry::dist(*a, q).total_cmp(&super::geometry::dist(*b, q))).filter(|&a| super::geometry::dist(a, q) < gate_budget::STRAIGHT) {
                    Some(at) => super::gates::moved(e, q, at, "settle", "moved onto its street crossing"),
                    None => super::gates::closed(e, q, "settle", "no street crossing and no dry curtain at the gate"),
                }
            }
            let land = e.gates.len();
            let banks = composition::water_gates(&e.path,surface);
            // Access lanes added this late would change the road network.
            style.attached = 0.0;
            build(e,land,&banks,&layout.streets,surface,&style,pop,&predicted,&rng);
            let laid = layout.streets.len();
            gate_budget::divert(e,&kept,&dropped,&mut layout.streets,surface,cfg.max_street_grade,&layout.blocks);
            // The blocks give up each diversion and the strip between it and the moat (4 m + margin):
            // no unbuildable sliver is left against the reserve; the land beyond fronts the new road.
            extra_mural.extend(layout.streets[laid..].iter().flat_map(|s|g::ribbon(&s.path,&vec![s.widths[0]+10.0;s.path.len()])));
        }
        if !cfg.overrides.walls.is_empty() {
            layout.enclosures.retain(|e| !cfg.overrides.walls.get(&e.edit_key).is_some_and(|v| v.present == Some(false)));
        }
    }
    if layout.enclosures.iter().all(|e| e.style.is_empty()) {
        return;
    }
    // The gates are decided: a street that crosses a curtain elsewhere ends at the wall.
    let walls = if super::derive::derived(layout) {
        super::derive::hold_plan(layout, surface)
    } else {
        let walls = WallIndex::new(&layout.enclosures, &layout.streets);
        close_at_works(&mut layout.streets, &walls, &layout.enclosures, &layout.blocks, true, surface, layout.config.as_ref());
        stop_at_curtains(&mut layout.streets, &walls, &mut layout.enclosures, surface, true);
        walls
    };
    #[cfg(not(target_arch = "wasm32"))]
    let tick = std::time::Instant::now();
    #[cfg(not(target_arch = "wasm32"))]
    let blocks_before = layout.blocks.len();
    let streets: Vec<&Street> = layout
        .streets
        .iter()
        .filter(|s| s.role != "wall-lane")
        .collect();
    let mut reserve_all: Vec<(Shape, Box2)> = vec![];
    let culture = layout.culture.clone();
    let town_state = layout.config.as_ref().map(|c| c.programme.state.clone()).unwrap_or_default();
    let pop = layout.structure.as_ref().map_or_else(|| layout.phases.iter().map(|p| p.population).sum(),
        |s| s.metrics.planned_population).max(500.0).round() as u32;
    for c in &walls.curtains {
        let e = &mut layout.enclosures[c.enclosure];
        // Reach of the structures from the curtain (the citadel, the glacis).
        let reach = e
            .towers_detail
            .iter()
            .map(|t| &t.footprint)
            .chain(e.gatehouses.iter().flat_map(|gh| gh.masses.iter()))
            .chain(e.bastions.iter().map(|w| &w.shape))
            .chain(e.outworks.iter().map(|w| &w.shape))
            .chain(e.ditch.iter().map(|w| &w.shape))
            .chain(e.attached.iter().map(|w| &w.shape))
            .chain(e.reserve.iter())
            .flat_map(|s| s.outer.iter())
            .map(|&p| {
                e.path
                    .windows(2)
                    .map(|w| g::distance(p, w[0], w[1]).0)
                    .fold(f64::INFINITY, f64::min)
            })
            .fold(0.0, f64::max)
            + 5.0;
        let (ribbons, segs) = near_streets(&e.path, &streets, reach, &c.ring);
        let ribbons = Cut::new(ribbons);
        let on_street = |p: Point, slack: f64| {
            segs.iter()
                .any(|&(a, b, hw)| g::distance(p, a, b).0 < hw + slack)
        };
        // --- gates
        let fixed = fixed_gates(e, layout.config.as_ref());
        let remap = reconcile_gates(e, walls.crossings(c, &layout.streets), &layout.streets, fixed, "settle");
        // --- structures
        let keep_most = |s: &Shape| -> Option<Shape> {
            let full = g::area(s);
            let best = ribbons
                .from(vec![s.clone()])
                .into_iter()
                .max_by(|a, b| g::area(a).total_cmp(&g::area(b)))?;
            (g::area(&best) >= 0.6 * full).then_some(best)
        };
        let cut = |list: Vec<Work>, min: f64| -> Vec<Work> {
            list.into_iter()
                .flat_map(|w| {
                    ribbons
                        .from(vec![w.shape.clone()])
                        .into_iter()
                        .filter(|p| g::area(p) >= min)
                        .map(|shape| Work { shape, ..w.clone() })
                        .collect::<Vec<_>>()
                })
                .collect()
        };
        e.towers_detail = std::mem::take(&mut e.towers_detail)
            .into_iter()
            .filter_map(|mut t| {
                t.footprint = keep_most(&t.footprint)?;
                Some(t)
            })
            .collect();
        e.towers = e.towers_detail.iter().map(|t| t.anchor).collect();
        e.gatehouses = std::mem::take(&mut e.gatehouses)
            .into_iter()
            .filter_map(|mut gh| {
                gh.gate = remap.get(gh.gate).copied().flatten()?;
                gh.masses = gh
                    .masses
                    .iter()
                    .flat_map(|m| ribbons.from(vec![m.clone()]))
                    .filter(|m| g::area(m) >= 4.0)
                    .collect();
                if matches!(gh.kind.as_str(), "water" | "shore") {
                    return Some(gh);
                }
                let mid = pt(
                    (gh.passage[0].x + gh.passage[1].x) * 0.5,
                    (gh.passage[0].y + gh.passage[1].y) * 0.5,
                );
                (!gh.masses.is_empty() && on_street(mid, 0.5)).then_some(gh)
            })
            .collect();
        guard_main_gates(e, &streets, &ribbons, &culture, pop, surface);
        e.bastions = std::mem::take(&mut e.bastions)
            .into_iter()
            .filter_map(|mut b| {
                b.shape = keep_most(&b.shape)?;
                Some(b)
            })
            .collect();
        e.attached = std::mem::take(&mut e.attached)
            .into_iter()
            .filter_map(|mut a| {
                a.shape = keep_most(&a.shape)?;
                Some(a)
            })
            .collect();
        let (continuous, works): (Vec<_>, Vec<_>) = std::mem::take(&mut e.outworks).into_iter()
            .partition(|w| matches!(w.kind.as_str(), "outer-wall" | "antemural"));
        e.outworks = cut(works, 10.0);
        e.outworks.extend(continuous);
        // The ditch is never cut: the final streets cross it, a run the town has grown round dries.
        // Only the completed cadastre dries pools. Blocks here may still be refitted or removed.
        moat::resolve(e, &layout.streets, &[], &town_state, surface);
        e.reserve = ribbons
            .from(std::mem::take(&mut e.reserve))
            .into_iter()
            .filter(|s| g::area(s) > 0.5)
            .collect();
        reserve_all.extend(e.reserve.iter().map(|s| (s.clone(), g::bbox(s))));
        // Reserve exception (faubourg against the wall): an outer lean-to
        // with a street edge (an edge of at least 3 m whose middle lies
        // within 2 m of a final street ribbon) leaves the reserve and becomes
        // a lot (`parcels::lean_to_lots`). Blocks still give its land up.
        let served: Vec<Shape> = e
            .attached
            .iter()
            .filter(|a| a.side == "out" && fronted(&a.shape, &segs))
            .map(|a| a.shape.clone())
            .collect();
        if !served.is_empty() {
            let freed = Cut::new(served);
            e.reserve = freed
                .from(std::mem::take(&mut e.reserve))
                .into_iter()
                .filter(|s| g::area(s) > 0.5)
                .collect();
        }
    }
    if super::derive::derived(layout) {
        super::derive::cross_gates(layout, &walls);
    }
    let freed = release_gate_reserve(layout, old_masses);
    let reserve_all: Vec<_> = Cut::new(freed).from(reserve_all.into_iter().map(|(s, _)| s).collect()).into_iter()
        .map(|s| { let bb = g::bbox(&s); (s, bb) }).collect();
    // Blocks give up the diversions too (their houses would stand on them).
    let mut reserve_all = reserve_all;
    reserve_all.extend(extra_mural.into_iter().map(|s| { let bb = g::bbox(&s); (s, bb) }));
    if reserve_all.is_empty() {
        return;
    }
    trim_blocks(layout, reserve_all);
    #[cfg(not(target_arch = "wasm32"))]
    if std::env::var("URBAN_PROFILE").is_ok() {
        eprintln!(
            "  fortification settle: blocks {blocks_before} -> {}, {:.0} ms",
            layout.blocks.len(),
            tick.elapsed().as_secs_f64() * 1000.0
        );
    }
}
