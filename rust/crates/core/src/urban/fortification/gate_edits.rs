//! A wall edit of the land gates (`WallOverride::gates`, `WallOverride::gate_count`) on a planned town
//! (docs/WALLS_ROADS_AUDIT.md §6.4). The town is planned without it, with the gates of the budget; the
//! edit then sets the land gates of each edited circuit (`edit_gates`), the derivation of the wall works
//! runs again from the network before any wall cut (`derive_wall_works`), and a gate the edit placed
//! takes its gatehouse (`guard_main_gates`). The quarter grammar, the trim, the programme and the plan
//! of the other circuits are not run again: a gate edit costs one derivation, and the planned town can
//! be kept between two requests (`pipeline`). A full generation goes the same way, so a kept plan and a
//! fresh one give the same town.

use std::collections::BTreeMap;

use crate::urban::overrides::{GateEditKind, WallOverride};
use crate::urban::{Enclosure, GateKind, GateOrigin, GateState, Layout, LayoutConfig, Point, Shape, Street, Surface, composition, geometry as g};
use super::derive::{Stage, derive_wall_works, source_streets};
use super::gate_budget::{GATE_GAP, priority, water_way};
use super::geometry::{Cut, dir, dist, pt};
use super::reconcile::guard_main_gates;
use super::reserve::{gate_masses, release_gate_reserve, trim_blocks};
use super::street_clearance::near_streets;
use super::wall_index::tol;

/// A gate the edit sends back this close (m) to a standing land gate is that gate: the page sends the
/// gates it was given, rounded to half a metre.
const SAME_GATE: f64 = 6.0;
/// A tower with a corner this close (m) to a new gate gives way to it.
const TOWER_ROOM: f64 = 10.0;
/// The reserve of a circuit opens on a new gate's axis over this length (m) on each side of the
/// curtain, this wide (m): the passage of the street led to it (`connect::serve_placed`).
const PASSAGE_REACH: f64 = 60.0;
const PASSAGE_WIDTH: f64 = 12.0;
/// Reach (m) of the street ribbons a new gatehouse keeps off.
const GUARD_REACH: f64 = 40.0;
/// The stage the edit's gate changes are recorded under: a gate closed under it is one the edit took
/// away (`connect::serve_placed` leads its main road to the gate that replaces it).
pub(super) const STAGE: &str = "wall edit";

/// Whether `w` edits the land gates of its circuit.
pub(in super::super) fn edits_gates(w: &WallOverride) -> bool {
    w.gates.is_some() || w.gate_count.is_some()
}

/// `config` without its gate edits: the configuration the town is planned with. A circuit edit that
/// only set the gates leaves no entry, so the plan is the one of the town without edits.
pub(in super::super) fn without_gate_edits(config: &LayoutConfig) -> LayoutConfig {
    let mut c = config.clone();
    for w in c.overrides.walls.values_mut() {
        w.gates = None;
        w.gate_count = None;
    }
    c.overrides.walls.retain(|_, w| *w != WallOverride::default());
    c
}

/// `config` without its drawn curtains (`WallOverride::path`): the town whose garrison forts a town with drawn
/// curtains keeps (`kinds::urban_garrison::finish`). None when no curtain is drawn.
pub(in super::super) fn without_drawn_curtains(config: &LayoutConfig) -> Option<LayoutConfig> {
    if !config.overrides.walls.values().any(|w| w.path.is_some()) {
        return None;
    }
    let mut c = config.clone();
    for w in c.overrides.walls.values_mut() {
        w.path = None;
    }
    c.overrides.walls.retain(|_, w| *w != WallOverride::default());
    Some(c)
}

/// The gate edits of `walls` on the town `layout` planned without them, in place. The layout's
/// configuration takes the edits (the derivation and the parcel stage read them).
pub(in super::super) fn edit_gates(layout: &mut Layout, walls: &BTreeMap<String, WallOverride>, roads: &[Street], surface: Surface<'_>) {
    if let Some(c) = layout.config.as_mut() {
        c.overrides.walls = walls.clone();
    }
    let edited: Vec<usize> = (0..layout.enclosures.len())
        .filter(|&i| walls.get(&layout.enclosures[i].edit_key).is_some_and(|w| !layout.enclosures[i].edit_key.is_empty() && edits_gates(w)))
        .collect();
    if edited.is_empty() {
        return;
    }
    // The ground of a closed gate's gatehouse and of a tower that gives way to a new gate goes back to
    // the town before the derivation, so a street may be led there.
    let mut freed = gate_masses(layout);
    let source = source_streets(layout);
    for &i in &edited {
        let edit = &walls[&layout.enclosures[i].edit_key];
        let wanted = match &edit.gates {
            Some(placed) => placed.iter().map(|gate| (on_curtain(&layout.enclosures[i].path, pt(gate.at[0], gate.at[1])), if gate.kind == GateEditKind::Postern { GateKind::Postern } else { GateKind::Land })).collect(),
            None => counted(&layout.enclosures[i], &layout.streets, &source, edit.gate_count.unwrap_or(0), surface),
        };
        freed.extend(set_gates(&mut layout.enclosures[i], &wanted));
    }
    release_gate_reserve(layout, freed);
    super::trace_gates(STAGE, layout);
    derive_wall_works(layout, roads, surface, Stage::Final);
    // A gate the edit placed takes its gatehouse; the blocks give up its masses.
    let culture = layout.culture.clone();
    let pop = layout.structure.as_ref().map_or_else(|| layout.phases.iter().map(|p| p.population).sum(), |s| s.metrics.planned_population).max(500.0).round() as u32;
    let mut masses: Vec<Shape> = vec![];
    {
        let streets: Vec<&Street> = layout.streets.iter().filter(|s| s.role != "wall-lane").collect();
        for &i in &edited {
            let e = &mut layout.enclosures[i];
            if e.path.len() < 4 {
                continue;
            }
            let built = e.gatehouses.len();
            let ring = Shape { outer: e.path[..e.path.len() - 1].to_vec(), holes: vec![] };
            let (ribbons, _) = near_streets(&e.path, &streets, GUARD_REACH, &ring);
            guard_main_gates(e, &streets, &Cut::new(ribbons), &culture, pop, surface);
            masses.extend(e.gatehouses[built..].iter().flat_map(|gh| gh.masses.iter().cloned()));
        }
    }
    if !masses.is_empty() {
        trim_blocks(layout, masses.into_iter().map(|s| { let b = g::bbox(&s); (s, b) }).collect());
    }
    super::trace_gates(STAGE, layout);
}

/// The point of the closed `path` nearest `p`.
fn on_curtain(path: &[Point], p: Point) -> Point {
    path.windows(2).map(|w| g::distance(p, w[0], w[1])).min_by(|a, b| a.0.total_cmp(&b.0)).map_or(p, |d| d.2)
}

/// Whether the gate point `q` of `e` is a land gate (or a postern), not a water gate or the end of a
/// water passage.
fn land(e: &Enclosure, q: Point) -> bool {
    super::gates::record_at(e, q).is_none_or(|r| matches!(r.kind, GateKind::Land | GateKind::Postern))
}

/// The land gates of `e` a gate count keeps: its standing land gates by the rank of their street
/// (`gate_budget::priority`), then, for more, the dry crossings of the network before any wall cut,
/// main roads first, `GATE_GAP` m apart.
fn counted(e: &Enclosure, streets: &[Street], source: &[Street], n: usize, surface: Surface<'_>) -> Vec<(Point, GateKind)> {
    let through = |q: Point, streets: &[Street]| {
        streets.iter().filter(|s| s.path.windows(2).any(|w| g::distance(q, w[0], w[1]).0 < tol::GATE_LINE)).map(priority).max().unwrap_or(0)
    };
    let mut standing: Vec<(u8, Point)> = e.gates.iter().copied().filter(|&q| land(e, q)).map(|q| (through(q, streets), q)).collect();
    standing.sort_by(|a, b| b.0.cmp(&a.0));
    let mut kept: Vec<Point> = standing.into_iter().take(n).map(|s| s.1).collect();
    if kept.len() < n {
        let dry: Vec<Street> = source.iter().filter(|s| !water_way(s, false)).cloned().collect();
        let mut more: Vec<(u8, Point)> = composition::gates(&e.path, &dry).into_iter().filter(|&x| !surface.wet(x)).map(|x| (through(x, &dry), x)).collect();
        more.sort_by(|a, b| b.0.cmp(&a.0));
        for (_, x) in more {
            if kept.len() == n {
                break;
            }
            if kept.iter().all(|&q| dist(q, x) >= GATE_GAP) {
                kept.push(x);
            }
        }
    }
    kept.into_iter().map(|q| (q, GateKind::Land)).collect()
}

/// The land gates of `e` become `wanted`: a standing land gate within `SAME_GATE` m of a wanted one is
/// that gate, the others close (with their gatehouses), each wanted gate with no standing one opens and
/// the towers within `TOWER_ROOM` m of it give way. The gates are the user's (the derivation serves them
/// and never closes them), but a connection gate, which stays the derivation's: it closes when it
/// leads nowhere, and `connect_pieces` opens one where a cut-off piece needs it. Returns the ground given
/// back: the towers that gave way and the passage opened in the reserve.
fn set_gates(e: &mut Enclosure, wanted: &[(Point, GateKind)]) -> Vec<Shape> {
    let standing: Vec<usize> = (0..e.gates.len()).filter(|&i| land(e, e.gates[i])).collect();
    let mut pairs: Vec<(f64, usize, usize)> = wanted.iter().enumerate().flat_map(|(w, (p, _))| standing.iter().map(move |&i| (w, i, *p))).map(|(w, i, p)| (dist(p, e.gates[i]), w, i)).filter(|x| x.0 < SAME_GATE).collect();
    pairs.sort_by(|a, b| a.0.total_cmp(&b.0));
    let (mut found, mut taken) = (vec![None; wanted.len()], vec![false; e.gates.len()]);
    for (_, w, i) in pairs {
        if found[w].is_none() && !taken[i] {
            found[w] = Some(e.gates[i]);
            taken[i] = true;
        }
    }
    // The standing land gates left out close, with their gatehouses.
    for i in standing.into_iter().rev().filter(|&i| !taken[i]) {
        super::gates::remove(e, i, STAGE, "removed by a wall edit");
    }
    let mut freed = vec![];
    for (&(at, kind), standing) in wanted.iter().zip(found) {
        let q = match standing {
            Some(q) => q,
            None => {
                e.gates.push(at);
                super::gates::opened(e, at, GateOrigin::User, STAGE, "placed by a wall edit");
                let (near, kept): (Vec<_>, Vec<_>) = std::mem::take(&mut e.towers_detail).into_iter().partition(|t| t.footprint.outer.iter().any(|&p| dist(p, at) < TOWER_ROOM));
                e.towers_detail = kept;
                freed.extend(near.into_iter().map(|t| t.footprint));
                // The reserve along the curtain opens on the gate's axis, for the street led to it.
                if let Some(w) = e.path.windows(2).min_by(|a, b| g::distance(at, a[0], a[1]).0.total_cmp(&g::distance(at, b[0], b[1]).0)) {
                    let t = dir(w[0], w[1]);
                    let line = [pt(at.x - t.1 * PASSAGE_REACH, at.y + t.0 * PASSAGE_REACH), pt(at.x + t.1 * PASSAGE_REACH, at.y - t.0 * PASSAGE_REACH)];
                    freed.extend(g::ribbon(&line, &[PASSAGE_WIDTH; 2]));
                }
                at
            }
        };
        if let Some(r) = e.gate_records.iter_mut().find(|r| r.state == GateState::Open && dist(r.at, q) < 1e-6 && r.origin != GateOrigin::Connect) {
            r.origin = GateOrigin::User;
            r.kind = kind;
        }
    }
    e.towers = e.towers_detail.iter().map(|t| t.anchor).collect();
    freed
}
