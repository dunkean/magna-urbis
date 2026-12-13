//! Match gates to street crossings and guard new main gates.

use crate::urban::{Enclosure, Gatehouse, Point, Shape, Street, Surface, geometry as g};
use crate::urban::GateOrigin;
use crate::urban::types::GatePurpose;
use super::crossings::{BRIDGE_GATE, BRIDGE_GATE_SPACING};
use super::gate_works::gate_params;
use super::geometry::{Cut, V, add, cross, dir, dist, dot, normals, quad, ribbon_half};
use super::style::styled;
use super::wall_index::tol;

/// Invariant (a main road enters through a gatehouse): a land gate whose
/// street is a main street (rank 0–1) or a regional road, and which no
/// gatehouse guards yet (a crossing opened after `build`), gets the culture's
/// gate block, square to its street, off the street ribbons (`clear`) and off
/// the other structures. Where no such block fits (water, a tower) the
/// opening stays as it is. A gate a wall edit placed gets its gatehouse on
/// whatever street passes it: the culture's minor gate, the main one only on a
/// main street and never for a postern. The far end of a water gate's passage is no land gate: a main
/// road along the bank beside it raises no gatehouse there.
pub(super) fn guard_main_gates(e: &mut Enclosure, streets: &[&Street], clear: &Cut, culture: &str, pop: u32, surface: Surface<'_>) {
    if e.style.is_empty() || e.path.len() < 4 {
        return;
    }
    let style = styled(&e.style, culture, pop);
    let main_kind = if pop >= style.gate_min_pop { style.gate_major.clone() } else { style.gate_minor.clone() };
    let c = if e.curtain_width_m > 0.0 { e.curtain_width_m } else { style.curtain_width };
    let h = ribbon_half(&e.kind);
    let ns = normals(&e.path);
    // A gate outranks a flanking or corner tower: those give way to its gatehouse (removed below).
    let mut held = Cut::new(
        e.towers_detail
            .iter()
            .filter(|t| !matches!(t.kind.as_str(), "flank" | "corner"))
            .map(|t| t.footprint.clone())
            .chain(e.gatehouses.iter().flat_map(|gh| gh.masses.iter().cloned()))
            .chain(e.bastions.iter().map(|w| w.shape.clone()))
            .collect(),
    );
    let moat = Cut::new(e.ditch.iter().map(|d| d.shape.clone()).collect());
    let guarded: Vec<usize> = e.gatehouses.iter().map(|gh| gh.gate).collect();
    let passage_ends: Vec<Point> = e.gatehouses.iter().filter(|gh| matches!(gh.kind.as_str(), "water" | "shore")).flat_map(|gh| gh.passage).collect();
    for gi in 0..e.gates.len() {
        let q = e.gates[gi];
        if guarded.contains(&gi) || passage_ends.iter().any(|&p| dist(p, q) < 1.0) {
            continue;
        }
        let user = super::gates::record_at(e, q).filter(|r| r.origin == GateOrigin::User).map(|r| r.kind);
        let k = e
            .path
            .windows(2)
            .enumerate()
            .min_by(|a, b| g::distance(q, a.1[0], a.1[1]).0.total_cmp(&g::distance(q, b.1[0], b.1[1]).0))
            .map_or(0, |(k, _)| k);
        let tangent = dir(e.path[k], e.path[k + 1]);
        // The main street through this gate: (along the curtain, rank, width, direction). A street that
        // crosses the curtain (over 30°) wins over one that only meets the gate point along the wall.
        let mut best: Option<(usize, usize, f64, V)> = None;
        for st in streets {
            let deck = matches!(st.role.as_str(), "bridge" | "ford" | "causeway" | "quay" | "pier" | "boardwalk" | "landing" | "mole" | "wall-lane");
            let main = (matches!(st.role.as_str(), "regional" | "approach") || st.rank <= 1) && !deck;
            if !main && (user.is_none() || deck) {
                continue;
            }
            let rank = if matches!(st.role.as_str(), "regional" | "approach") { 0 } else { st.rank };
            for (i, w) in st.path.windows(2).enumerate() {
                // Through the gate point, or ending on it (a regional road entering from the network).
                if g::distance(q, w[0], w[1]).0 >= st.widths.get(i).copied().unwrap_or(6.0) * 0.5 + 2.0 || dist(w[0], w[1]) <= 0.1 {
                    continue;
                }
                let along = usize::from(cross(dir(w[0], w[1]), tangent).abs() < 0.5);
                if best.is_none_or(|b| (along, rank) < (b.0, b.1)) {
                    best = Some((along, rank, st.widths.get(i).copied().unwrap_or(6.0), dir(w[0], w[1])));
                }
            }
        }
        let Some((_, rank, width, mut s)) = best else { continue };
        let kind = match user {
            Some(crate::urban::GateKind::Postern) => &style.gate_minor,
            Some(_) if rank > 1 => &style.gate_minor,
            _ => &main_kind,
        };
        let Some((depth, mass)) = gate_params(kind, c) else { continue };
        let n = ns[k];
        if dot(s, n) < 0.0 {
            s = (-s.0, -s.1);
        }
        if dot(s, n) < 0.25 {
            s = n;
        }
        let pw = width + 1.0;
        let across = (-s.1, s.0);
        let back = h / dot(s, n).max(0.3) + 0.5;
        let half = pw * 0.5 + mass;
        // The block keeps off the street ribbons, to the dry land (on a bank, a bridge approach) and out
        // of the ditch, which runs on in front of it (the gate street crosses it: `resolve_moats`
        // records that crossing): the deepest block that keeps masses there, else none. The street can
        // end just past the curtain, its ribbon then clears only the mouth of the gatehouse: the masses
        // are the two sides of the full passage.
        let Some((depth, block, masses)) = [depth, depth * 0.5, c - h + 1.0].into_iter().find_map(|d| {
            let block = quad(q, s, across, [-back, d], [-half, half]);
            if block.outer.iter().any(|&p| surface.wet(p)) {
                return None;
            }
            let sides = [[-half, -pw * 0.5], [pw * 0.5, half]].map(|span| quad(q, s, across, [-back, d], span));
            let masses: Vec<Shape> = moat.from(clear.from(Vec::from(sides))).into_iter().filter(|m| g::area(m) >= 4.0).collect();
            (!masses.is_empty()).then_some((d, block, masses))
        }) else {
            continue;
        };
        if masses.iter().any(|m| held.hits(m) > 0.5) {
            continue;
        }
        let block_cut = Cut::new(masses.clone());
        e.towers_detail.retain(|t| !matches!(t.kind.as_str(), "flank" | "corner") || block_cut.hits(&t.footprint) <= 0.5);
        e.towers = e.towers_detail.iter().map(|t| t.anchor).collect();
        for m in &masses {
            held.add(m.clone());
            e.reserve.push(m.clone());
        }
        e.gatehouses.push(Gatehouse {
            gate: gi,
            kind: kind.clone(),
            shape: block,
            masses,
            passage: [add(q, s, -back), add(q, s, depth)],
            passage_width_m: pw,
            height_m: e.height_m.max(style.height) + 2.0,
        });
    }
}

/// The gate set is closed (docs/WALLS_ROADS_AUDIT.md §6.1): a gate stays while a street crosses the
/// curtain at it (`crossings`: the real crossings of `streets`, `WallIndex::crossings`), it is a water
/// gate or the end of its passage, or a regional road ends on it. A gate whose street now crosses
/// within `gate_budget::STRAIGHT` m moves onto that crossing; a gate no street crosses any more
/// closes. Both are recorded with the `stage`. No crossing opens a gate here, but the street of a bridge head
/// (`crossings::BRIDGE_GATE`): a bridge never leads to a blank wall, so its crossing, kept by
/// `close_crossings`, opens a plain gate recorded as a connection. Returns the old gate index -> new
/// index map (for the gatehouses).
pub(super) fn reconcile_gates(e: &mut Enclosure, crossings: Vec<Point>, streets: &[Street], fixed: bool, stage: &str) -> Vec<Option<usize>> {
    let water_ends: Vec<Point> = e
        .gatehouses
        .iter()
        .filter(|gh| matches!(gh.kind.as_str(), "water" | "shore"))
        .flat_map(|gh| gh.passage)
        .collect();
    let bank = |p: Point| water_ends.iter().any(|&q| dist(p, q) < 1.0);
    let mut remap: Vec<Option<usize>> = vec![None; e.gates.len()];
    let mut gates: Vec<Point> = vec![];
    let referenced: Vec<usize> = e
        .gatehouses
        .iter()
        .filter(|gh| matches!(gh.kind.as_str(), "water" | "shore"))
        .map(|gh| gh.gate)
        .collect();
    for (i, q) in e.gates.clone().into_iter().enumerate() {
        let access = streets.iter().filter(|s| s.role == "regional")
            .any(|s| s.path.first().into_iter().chain(s.path.last()).any(|&p|
                dist(p,q)<s.widths.iter().copied().fold(0.0,f64::max)*0.5+2.0));
        // A gate a wall edit placed stays where it was put: it moves only onto a crossing within reach of
        // it, and without one it stays to be served (`connect::serve_placed`).
        let user = super::gates::placed(e, q);
        let shift = if user { tol::GATE_REACH } else { super::gate_budget::STRAIGHT };
        if crossings.iter().any(|&c| dist(c, q) < tol::GATE_LINE) || referenced.contains(&i) || bank(q) || access {
            remap[i] = Some(gates.len());
            gates.push(q);
        } else if let Some(c) = crossings.iter().copied().filter(|&c| dist(c, q) < shift
            && e.gates.iter().chain(&gates).all(|&o| dist(o, c) >= tol::GATE_LINE)).min_by(|a, b| dist(*a, q).total_cmp(&dist(*b, q))) {
            // Its street now crosses a few metres off: the gate moves onto that crossing with its stretch.
            remap[i] = Some(gates.len());
            gates.push(c);
            super::gates::moved(e, q, c, stage, "moved onto its street crossing");
        } else if user || super::gates::record_at(e, q).is_some_and(|r| r.origin == GateOrigin::Connect) {
            // Connections are retired by the final destination walk, which also removes their stubs.
            remap[i] = Some(gates.len());
            gates.push(q);
        } else {
            super::gates::closed(e, q, stage, "no street crosses the curtain at the gate");
        }
        if remap[i].is_none() && std::env::var("URBAN_PROFILE").is_ok() {
            let crossing = crossings.iter().map(|&c| dist(c, q)).fold(f64::INFINITY, f64::min);
            let near: Vec<String> = streets.iter().filter_map(|s| {
                let d = s.path.windows(2).map(|w| crate::urban::geometry::distance(q, w[0], w[1]).0).fold(f64::INFINITY, f64::min);
                (d < 30.0 && s.path.len() >= 2).then(|| format!("{} {:.0} m, ends ({:.0},{:.0}) ({:.0},{:.0})", s.role, d, s.path[0].x, s.path[0].y, s.path[s.path.len() - 1].x, s.path[s.path.len() - 1].y))
            }).collect();
            eprintln!("  gates: ({:.0},{:.0}) of {} closes, nearest crossing {crossing:.0} m; streets: {}", q.x, q.y, e.edit_key, near.join("; "));
        }
    }
    let heads: Vec<Point> = streets.iter().filter(|s| s.role == "bridge").flat_map(|s| s.path.first().into_iter().chain(s.path.last()).copied()).collect();
    for c in crossings.into_iter().filter(|_| !fixed) {
        let landing = heads.iter().copied().filter(|&b| dist(b, c) < BRIDGE_GATE).min_by(|&a, &b| dist(a, c).total_cmp(&dist(b, c)));
        if let Some(landing) = landing
            && gates.iter().all(|&q| dist(c, q) >= BRIDGE_GATE_SPACING)
            && !super::gates::retired_connection(e, c)
        {
            gates.push(c);
            super::gates::connected(e, c, GatePurpose::Bridge { landing }, stage, "bridge head: the street of a bridge crosses the curtain");
        }
    }
    e.gates = gates;
    remap
}
