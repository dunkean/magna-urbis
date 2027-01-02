//! Fortification styles, curtain traces, defensive works and their fit to the town layout.

/// Refit and estate traces lack a growth-phase ordinal. Key their unedited source ring
/// independently of its starting vertex and the number of neighbouring circuits.
pub(super) fn trace_key(purpose: &str, path: &[super::Point]) -> String {
    let ring = if path.first() == path.last() && !path.is_empty() { &path[..path.len()-1] } else { path };
    // FNV-1a in ring order, starting at its lexicographically smallest point.
    let start = ring.iter().enumerate().min_by(|(_, a), (_, b)| a.x.total_cmp(&b.x).then(a.y.total_cmp(&b.y))).map_or(0, |(i, _)| i);
    let mut hash = 0xcbf29ce484222325u64;
    for p in ring[start..].iter().chain(&ring[..start]) {
        for coord in [p.x, p.y] {
            for byte in ((coord * 1000.0).round() as i64).to_le_bytes() {
                hash = (hash ^ u64::from(byte)).wrapping_mul(0x100000001b3);
            }
        }
    }
    format!("{purpose}-{hash:016x}")
}

mod build;
mod connect;
pub(super) use connect::{on_main_network, DECK_GAP, open_for_street, stop_at_curtain, reconnect_growth};
pub(super) mod canal_moat;
mod cave;
mod crossings;
mod cut_ends;
mod dead_gates;
pub(super) use dead_gates::include_frontages;
mod derive;
mod extension;
mod faubourg;
mod gate_budget;
mod gate_edits;
mod gate_works;
mod gates;
mod geometry;
mod heights;
mod moat;
mod moat_audit;
mod moat_line;
mod obey;
mod options;
mod outworks;
mod parameters;
mod pockets;
mod reconcile;
mod reserve;
mod settle;
mod shore;
mod street_clearance;
mod style;
mod towers;
mod trace;
mod wall_audit;
mod wall_index;
mod water;

pub(super) use build::{build, build_beside};
pub(super) use cave::cave_circuits;

/// Walls first: the ground between the curtain of `e` and a road laid round it (`approach`, the
/// diversion of a road shut at the wall) is the wall's cleared ground, not a block. Each stretch of
/// such a road within `APPROACH_STRIP` m of the curtain reserves the strip down to the wall.
pub(super) fn reserve_approaches(e: &mut crate::urban::Enclosure, laid: &[crate::urban::Street]) {
    use crate::urban::geometry as g;
    const APPROACH_STRIP: f64 = 45.0;
    let foot = |p: crate::urban::Point| e.path.windows(2).map(|w| g::distance(p, w[0], w[1])).min_by(|a, b| a.0.total_cmp(&b.0)).filter(|f| f.0 < APPROACH_STRIP).map(|f| f.2);
    let mut strips = vec![];
    for s in laid.iter().filter(|s| s.role == "approach") {
        for w in s.path.windows(2) {
            if let (Some(a), Some(b)) = (foot(w[0]), foot(w[1])) {
                let strip = g::normalized(crate::urban::Shape { outer: vec![w[0], w[1], b, a], holes: vec![] });
                if g::area(&strip) > 1.0 {
                    strips.push(strip);
                }
            }
        }
    }
    e.reserve.extend(strips);
}

/// The moat bands of the circuits: per run, the land inside its outer lip and, for a closed run, the
/// town inside the curtain to leave out. Water standing there is the moat's (a stream it takes in): a
/// street crossing it is a moat crossing, not a street on natural water.
pub(super) fn moat_bands(enclosures: &[crate::urban::Enclosure]) -> Vec<(crate::urban::Shape, Option<crate::urban::Shape>)> {
    enclosures
        .iter()
        .flat_map(|e| {
            let town = (e.path.len() >= 4).then(|| crate::urban::geometry::normalized(crate::urban::Shape { outer: e.path[..e.path.len() - 1].to_vec(), holes: vec![] }));
            e.moat.iter().flat_map(|m| m.runs.iter()).map(move |r| (moat_line::outer_fill(r), r.closed.then(|| town.clone()).flatten())).collect::<Vec<_>>()
        })
        .collect()
}

/// After a stage that may open or close gates: the gate records follow it (`gates::track`), and
/// with `URBAN_PROFILE` the gates of every circuit are traced.
pub(super) fn trace_gates(stage: &str, layout: &mut crate::urban::Layout) {
    gates::track(layout, stage);
    if std::env::var("URBAN_PROFILE").is_err() {
        return;
    }
    // A street that turns back on its own line: no stage may leave one.
    for (i, s) in layout.streets.iter().enumerate() {
        for w in s.path.windows(3) {
            let (u, v) = ((w[1].x - w[0].x, w[1].y - w[0].y), (w[2].x - w[1].x, w[2].y - w[1].y));
            if u.0 * v.0 + u.1 * v.1 < -0.999 * u.0.hypot(u.1) * v.0.hypot(v.1) {
                eprintln!("  fold[{stage}] {} {} street {i} {} at ({:.1},{:.1}), back {:.2} m", layout.key, layout.culture, s.role, w[1].x, w[1].y, v.0.hypot(v.1));
            }
        }
    }
    for e in layout.enclosures.iter().filter(|e| !e.style.is_empty()) {
        // `!`: no street crosses the curtain within 2 m of the gate point any more.
        let crossings = crate::urban::composition::gates(&e.path, &layout.streets);
        let gates: Vec<String> = e.gates.iter().enumerate().map(|(i, g)| format!("({:.0},{:.0}){}{}", g.x, g.y, e.gatehouses.iter().find(|gh| gh.gate == i).map_or("-".into(), |gh| format!(":{}", gh.kind)), if crossings.iter().any(|&c| geometry::dist(c, *g) < 2.0) { "" } else { "!" })).collect();
        eprintln!("  gates[{stage}] {} {} ({} v): {}", e.edit_key, e.gates.len(), e.path.len(), gates.join(" "));
    }
}
pub(super) use derive::{Stage, derive_wall_works};
pub(super) use gate_edits::{edit_gates, edits_gates, without_drawn_curtains, without_gate_edits};
pub use derive::WallSource;
pub(super) use extension::{attach, dedupe_shared, drop_twins, inner_gates, lopsided, retained, shared_length, trim_shared};
pub(super) use gate_budget::{Circuit, GATE_GAP, VILLAGE, decide_with_gates, old_gates, decide_reached, divert, reach_through};
pub(super) use gates::{carried, plan_records, resume};
pub(super) use geometry::{ribbon_half, terrain};
pub(super) use heights::{heights_castle, wrap_castle};
pub(super) use moat_line::add_regional_spans;
pub(super) use options::{castle_at_centre, castle_in_citadel, castle_role, citadels, finish_options, keeps_citadel, prepare_options, seat_forced_centre, seat_ward, seat_ward_min_area, service_cost};
pub(super) use parameters::{parameter_trace, port_walls, valid_parameters, wall_extension};
pub(super) use pockets::{Credibility, closed_built_bays, credible, straight_across};
pub(super) use reserve::{circuit_ground, works_ground, yield_reserve};
pub(super) use settle::settle;
pub use moat_audit::{MoatAudit, Uncovered, moat_audit, roads_without_gate};
pub use wall_audit::{Counters as WallCounters, WallAudit, wall_audit};
pub(in crate::urban) use wall_audit::WATERSIDE;
pub(super) use street_clearance::Predicted;
pub(super) use wall_index::{CellMap, Near};
pub(super) use style::{Inputs, STYLES, family, resolve};
pub(super) use trace::{
    bastioned_trace, curtain_trace, edited_curtain, hill_trace, square_trace, trace_enclosures, village_trace, without_scrap,
};
pub(super) use water::{audit_layout as water_audit, kept_fronts, over_inlets, parted_by_water, walled_on_water, water_fronts};

/// A defensible precinct with an existing gate and approach, independent of town walls.
pub(super) fn defend_precinct(e: &mut super::Enclosure, layout: &mut super::Layout, pop: u32, surface: super::Surface<'_>, rng: &crate::rng::Rng) {
    let cfg = layout.config.as_ref().cloned().unwrap_or_default();
    let shape = super::Shape { outer: e.path[..e.path.len() - 1].to_vec(), holes: vec![] };
    let (relief, _) = terrain(&[shape], surface);
    let city = e.urban_garrison.as_ref();
    let culture = city.map_or(layout.culture.as_str(), |site| site.culture.as_str());
    let inputs = Inputs { culture, pop, period: &cfg.programme.period, state: &cfg.programme.state, archetype: "spur", forced: &cfg.fortification_style, relief };
    let mut style = resolve("wall", &inputs, rng, &mut layout.warnings);
    style.options(&cfg);
    style.attached = 0.0;
    if city.is_some() {
        style.ditch = "none".into();
        style.ditch_p = 0.0;
        style.outworks.clear();
    }
    if style.kind == "wall" {
        let garrison = (f64::from(pop) / 1_000.0).sqrt().clamp(0.25, 1.65);
        if cfg.wall_tower_spacing.is_none() {
            style.tower_spacing = Some([25.0 + 2.0 * garrison, 34.0 + 6.0 * garrison]);
        }
        style.curtain_width *= 0.77 + 0.23 * garrison;
        style.height *= 0.83 + 0.17 * garrison;
        style.tower_height = style.tower_height.max(7.5 + 2.5 * garrison);
    }
    e.edit_key = trace_key(&e.purpose, &e.path);
    // The precinct's gate is part of its plan: it takes its record (the wall works that follow keep it).
    if e.gate_records.is_empty() {
        gates::plan_records(e, &[], false);
    }
    let predicted = Predicted { widths: [9.0, 8.0, 5.0, 3.5, 3.0], arterial: 1, dwelling: [5.0; 2] };
    build(e, e.gates.len(), &[], &layout.streets, surface, &style, pop, &predicted, rng);
    derive::cross_precinct(e, &layout.streets);
}

#[cfg(test)]
mod edit_tests;
#[cfg(test)]
mod reserve_tests;
#[cfg(test)]
mod settle_tests;
#[cfg(test)]
mod style_tests;
#[cfg(test)]
mod test_fixtures;
#[cfg(test)]
mod trace_tests;
#[cfg(test)]
mod works_tests;
