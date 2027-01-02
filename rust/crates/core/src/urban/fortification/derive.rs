//! One derivation of the wall works (docs/WALLS_ROADS_AUDIT.md §6.2, lot 3): the streets, the gates,
//! the moat crossings and the exceptions of a layout, from its wall plan (the circuits with their gate
//! records) and its network before any wall cut.
//!
//! The network is kept beside the plan (`WallSource`): every derivation starts from it, so a curtain
//! that moved since the last one leaves no cut on its old line, and a derivation run on its own
//! output starts from the very same streets. The gate set is closed: the derivation serves a gate, or
//! closes it with a recorded reason; only a quarter cut off from the network or the ramp of a bridge
//! opens one, recorded as a connection.
//!
//! Steps, in the order of the audit:
//! 1. index once (`WallIndex`, shared by the steps below);
//! 2–3. hold every street at the works (`close_at_works`: gate streets on their passage, crossings
//!    away from a gate closed, no street in a moat band) and resolve the ends (`stop_at_curtains`,
//!    at the last stage `cut_ends::resolve_ends`: a main road never ends at a wall, W9);
//! 5. connect the outside (`connect`: W6);
//! 4. serve every land gate: a gate without a crossing or with a leg that leads nowhere closes,
//!    recorded (`reconcile_gates`, `close_dead_gates`), and its street is held at the wall by one more
//!    round of 2–3; a through street under 35° to its curtain is squared (`square_gates`, W10);
//! 6. decks at the walls, before the gates are judged and once more on the final ends
//!    (`cut_ends::resolve_decks`, W7): a deck that lands on the strip between the water and the wall is
//!    led along it to the network, or goes; a deck that meets no street goes, with what hangs on it;
//! 7. one moat crossing record per served land gate with a band on its axis (`cross_moats`, W8);
//! 8. the notes (`Enclosure::wall_notes`) and, with `URBAN_PROFILE`, the audit lines.

use std::collections::HashMap;
use std::sync::Arc;

use super::crossings::{close_at_works, fixed_gates, stop_at_curtains};
use super::geometry::{V, add, cross, dir, dist, dot, pt};
use super::moat_line::{self, CROSS_IN, CROSS_OUT};
use super::reconcile::reconcile_gates;
use super::reserve::{gate_masses, release_gate_reserve};
use super::wall_index::{Curtain, StreetGrid, WallIndex, tol, walled};
use super::{connect, cut_ends, dead_gates, gate_budget, obey};
use crate::urban::profile::Lap;
use crate::urban::types::MoatCrossing;
use crate::urban::{Enclosure, Layout, Point, Shape, Street, Surface, WallNote, geometry as g};

/// Where in the plan a derivation runs.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub(in super::super) enum Stage {
    /// The quarters are drawn, or a circuit was revised (`settle`): the streets end at the walls.
    Plan,
    /// The bridges and the late streets are laid: the outside is connected and the gates follow.
    Bridges,
    /// The network is final: gates that lead nowhere close, the ends resolve, the moats are crossed.
    Final,
}

/// The network of a layout before any wall cut, with what the last derivation made of it.
#[derive(Clone, Debug, Default)]
pub struct WallSource {
    uncut: Vec<Street>,
    derived: Vec<Street>,
    /// Per street of `uncut` the derivation cut, moved or dropped: its index and the indices of its
    /// pieces in `derived`.
    cuts: Vec<(usize, Vec<usize>)>,
    /// Per circuit, its reserve before the derivation and after it (the corridors of the streets it
    /// cut returned to the curtain body).
    reserves: Vec<(Vec<Shape>, Vec<Shape>)>,
    /// The stage of the derivation and the plan it left (`plan_key`): on the same plan and its own
    /// streets, the derivation of that stage is done.
    done: Option<(Stage, u64)>,
}

impl WallSource {
    pub(super) fn passages_set(&self) -> bool {
        self.done.is_some_and(|(stage,_)| stage >= Stage::Bridges)
    }
}

/// What a derivation did beside the layout it wrote.
#[derive(Default)]
pub(in super::super) struct WallWorks {
    /// Rounds of the hold: one, plus one per round that closed a gate.
    pub rounds: usize,
    /// Streets brought back whole from the source before the hold.
    pub restored: usize,
    /// Gates squared to their curtain.
    pub squared: usize,
    /// Moat crossing records built from a gate axis.
    pub crossed: usize,
    /// Exceptions written to `Enclosure::wall_notes`.
    pub notes: usize,
}

/// Rounds of the hold a derivation runs at most: a gate that closes sends its street back to the wall.
const ROUNDS: usize = 3;
/// W10: a through street meets its curtain at this angle (°) at least, measured over `ARM` m on each
/// side of the crossing (the audit's measure).
const GATE_ANGLE: f64 = 35.0;
const ARM: f64 = 15.0;
/// A squared gate street runs square to the curtain to this distance (m) beyond the curtain body on
/// each side, where the lane along the wall runs, and turns there on a fillet of `FILLET` m.
const LANE: f64 = 14.0;
const FILLET: f64 = 5.0;
/// The street joins its old line where that line is `LANE` m from the curtain, within this length (m).
const SQUARE_REACH: f64 = 90.0;
/// A moat crossing record this close (m) to a gate axis is that gate's.
const ON_AXIS: f64 = 6.0;
/// A street with a point this close (m) to a gate leads to it; this close to a curtain axis, it reaches
/// the enclosure (`network::drop_street_loops` keeps it whole).
const GATE_ACCESS: f64 = 20.0;
const CURTAIN_ACCESS: f64 = 10.0;

/// The wall plan as a derivation reads it: the circuits, their gates and gatehouses, the blocks.
fn plan_key(layout: &Layout) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325u64;
    let mut mix = |v: u64| h = (h ^ v).wrapping_mul(0x100_0000_01b3);
    for e in &layout.enclosures {
        mix(e.path.len() as u64);
        for p in e.path.iter().chain(&e.gates).chain(e.gatehouses.iter().flat_map(|gh| gh.passage.iter())) {
            mix(p.x.to_bits());
            mix(p.y.to_bits());
        }
        mix(e.gates.len() as u64);
        mix(e.moat.as_ref().map_or(0, |m| m.runs.len() as u64 + 1));
    }
    mix(layout.blocks.len() as u64);
    h
}

fn same(a: &Street, b: &Street) -> bool {
    a.rank == b.rank && a.role == b.role && a.path == b.path && a.widths == b.widths
}

fn key(s: &Street) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325u64 ^ s.path.len() as u64;
    for p in s.path.first().into_iter().chain(s.path.last()) {
        for v in [p.x, p.y] {
            h = (h ^ v.to_bits()).wrapping_mul(0x100_0000_01b3);
        }
    }
    h
}

/// Index of the street equal to `s` among `streets` (`at`: their keys).
fn find(at: &HashMap<u64, Vec<usize>>, streets: &[Street], s: &Street) -> Option<usize> {
    at.get(&key(s))?.iter().copied().find(|&i| same(&streets[i], s))
}

fn keyed(streets: &[Street]) -> HashMap<u64, Vec<usize>> {
    let mut at: HashMap<u64, Vec<usize>> = HashMap::with_capacity(streets.len());
    for (i, s) in streets.iter().enumerate() {
        at.entry(key(s)).or_default().push(i);
    }
    at
}

/// The network before any wall cut, and how many streets came back whole. On the output of the last
/// derivation: the source it started from. After other stages changed the network: the network as it
/// stands, each street the last derivation cut whole again where every piece of it is still there (a
/// street it removed entirely stays out: the stages since have not seen it).
fn uncut(layout: &mut Layout) -> (Vec<Street>, usize) {
    if let Some(source) = layout.structure.as_ref().and_then(|s| s.wall_source.clone()) {
        // A reserve the last derivation left as it is goes back to what that derivation started from.
        for (e, (before, after)) in layout.enclosures.iter_mut().zip(&source.reserves) {
            if e.reserve == *after {
                e.reserve = before.clone();
            }
        }
    }
    unwound(layout)
}

/// The network before any wall cut, as `uncut` gives it, read without touching the layout.
pub(super) fn source_streets(layout: &Layout) -> Vec<Street> {
    unwound(layout).0
}

/// The streets of `uncut`.
fn unwound(layout: &Layout) -> (Vec<Street>, usize) {
    let Some(source) = layout.structure.as_ref().and_then(|s| s.wall_source.as_ref()) else { return (layout.streets.clone(), 0) };
    let now = &layout.streets;
    if now.len() == source.derived.len() && now.iter().zip(&source.derived).all(|(a, b)| same(a, b)) {
        return (source.uncut.clone(), source.cuts.len());
    }
    let at = keyed(now);
    // Per street as it stands: the source street that takes its place, or gone with its source.
    let mut whole: Vec<Option<usize>> = vec![None; now.len()];
    let mut piece = vec![false; now.len()];
    let mut restored = 0;
    for (u, pieces) in source.cuts.iter().filter(|c| !c.1.is_empty()) {
        let Some(found) = pieces.iter().map(|&d| find(&at, now, &source.derived[d]).filter(|&i| !piece[i])).collect::<Option<Vec<usize>>>() else { continue };
        for &i in &found {
            piece[i] = true;
        }
        whole[found.iter().copied().min().unwrap()] = Some(*u);
        restored += 1;
    }
    let streets = now
        .iter()
        .enumerate()
        .filter_map(|(i, s)| match whole[i] {
            Some(u) => Some(source.uncut[u].clone()),
            None => (!piece[i]).then(|| s.clone()),
        })
        .collect();
    (streets, restored)
}

/// Per street of `uncut` that `derived` no longer holds as it was: its pieces, the streets of
/// `derived` that `uncut` does not hold with two vertices or more on it (the most vertices win). A
/// street with one vertex on it is a link laid to it (`connect`): the next derivation keeps it as laid
/// instead of laying it again.
fn pieces(uncut: &[Street], derived: &[Street]) -> Vec<(usize, Vec<usize>)> {
    let (in_uncut, in_derived) = (keyed(uncut), keyed(derived));
    let changed: Vec<usize> = (0..uncut.len()).filter(|&u| find(&in_derived, derived, &uncut[u]).is_none()).collect();
    let sources: Vec<Street> = changed.iter().map(|&u| uncut[u].clone()).collect();
    let grid = StreetGrid::new(&sources);
    let mut cuts: Vec<(usize, Vec<usize>)> = changed.iter().map(|&u| (u, vec![])).collect();
    let mut score: Vec<(usize, usize)> = vec![];
    for (d, s) in derived.iter().enumerate().filter(|(_, s)| find(&in_uncut, uncut, s).is_none()) {
        score.clear();
        for &p in &s.path {
            let mut on: Vec<usize> = grid.at(p).iter().filter(|sg| g::distance(p, sg.a, sg.b).0 < 1e-6).map(|sg| sg.street).collect();
            on.sort_unstable();
            on.dedup();
            for c in on {
                match score.iter_mut().find(|e| e.0 == c) {
                    Some(e) => e.1 += 1,
                    None => score.push((c, 1)),
                }
            }
        }
        if let Some(&(c, n)) = score.iter().max_by(|a, b| a.1.cmp(&b.1).then(b.0.cmp(&a.0)))
            && n >= 2
        {
            cuts[c].1.push(d);
        }
    }
    cuts
}

/// Keep the final pieces of roads trimmed at a retired connection, even if an edit later
/// unwinds the other wall cuts. Untouched parts of the source still follow the wall plan.
fn keep_connection_cuts(source: &mut Vec<Street>, before: &[Street], after: &[Street]) {
    if before.len() == after.len() && before.iter().zip(after).all(|(a, b)| same(a, b)) {
        return;
    }
    let old = keyed(before);
    let new = keyed(after);
    let remaining: Vec<_> = before.iter().map(|s| find(&new, after, s)).collect();
    let entrance: HashMap<_, _> = pieces(source, before).into_iter().collect();
    // A bypass can share only its endpoints with *different* old streets, so
    // pieces() cannot associate it with a single source. Keep every new link,
    // including the ones that replace a previously derived connection.
    let mut add: Vec<_> = after.iter().map(|s| find(&old, before, s).is_none()).collect();
    let mut index = 0;
    source.retain(|s| {
        let i = index;
        index += 1;
        let same = find(&old, before, s);
        let linked = same.as_slice().iter().chain(entrance.get(&i).into_iter().flatten());
        if !linked.clone().any(|&b| remaining[b].is_none()) {
            return true;
        }
        // Also keep the unchanged siblings of the piece being replaced.
        for j in linked.filter_map(|&b| remaining[b]) {
            add[j] = true;
        }
        false
    });
    let existing = keyed(source);
    let mut replacements: Vec<_> = after.iter().enumerate().filter(|(i, s)| add[*i] && find(&existing, source, s).is_none())
        .map(|(_, s)| s.clone()).collect();
    source.append(&mut replacements);
}

/// Keep the source beside the plan. The street through a gate this derivation opened or squared
/// (`settled`: the gate points) is part of the plan from now on, with the pieces it joins: they enter
/// the source as laid, so the next derivation finds the gate served the same way.
fn keep(layout: &mut Layout, mut uncut: Vec<Street>, reserves: Vec<Vec<Shape>>, settled: &[Point], stage: Stage) {
    if layout.structure.is_none() {
        return;
    }
    let reserves = reserves.into_iter().zip(&layout.enclosures).map(|(before, e)| (before, e.reserve.clone())).collect();
    let derived = layout.streets.clone();
    let mut cuts = pieces(&uncut, &derived);
    if !settled.is_empty() {
        let grid = StreetGrid::new(&derived);
        let mut way = vec![false; derived.len()];
        for &q in settled {
            for sg in grid.around(q, tol::GATE_LINE).filter(|sg| g::distance(q, sg.a, sg.b).0 < tol::GATE_LINE) {
                way[sg.street] = true;
            }
        }
        // The streets that meet an end of a way, and those that end on it (a street that met the old
        // line of a squared way meets the new one), are joined by it.
        let mut joined = way.clone();
        for (i, s) in derived.iter().enumerate() {
            for &p in s.path.first().into_iter().chain(s.path.last()) {
                for j in grid.meeting(i, p) {
                    if way[i] || way[j] {
                        joined[if way[i] { j } else { i }] = true;
                    }
                }
            }
        }
        let held: Vec<bool> = cuts.iter().map(|(_, pieces)| pieces.iter().any(|&d| joined[d])).collect();
        if held.iter().any(|&h| h) || way.iter().any(|&w| w) {
            let gone: Vec<usize> = cuts.iter().zip(&held).filter(|(_, h)| **h).map(|(c, _)| c.0).collect();
            let mut laid: Vec<usize> = cuts.iter().zip(&held).filter(|(_, h)| **h).flat_map(|(c, _)| c.1.iter().copied()).chain((0..derived.len()).filter(|&d| way[d])).collect();
            laid.sort_unstable();
            laid.dedup();
            let mut k = 0;
            uncut.retain(|_| {
                k += 1;
                !gone.contains(&(k - 1))
            });
            let at = keyed(&uncut);
            let fresh: Vec<Street> = laid.into_iter().map(|d| derived[d].clone()).filter(|s| find(&at, &uncut, s).is_none()).collect();
            uncut.extend(fresh);
            cuts = pieces(&uncut, &derived);
        }
    }
    let done = Some((stage, plan_key(layout)));
    if let Some(structure) = layout.structure.as_mut() {
        structure.wall_source = Some(Arc::new(WallSource { uncut, derived, cuts, reserves, done }));
    }
}

/// Steps 2–3: every street is held at the works of the circuits as they stand.
fn hold(layout: &mut Layout, walls: &WallIndex, surface: Surface<'_>) {
    close_at_works(&mut layout.streets, walls, &layout.enclosures, &layout.blocks, true, surface, layout.config.as_ref());
    let improvisation = layout.config.as_ref().map_or(0.0, |c| c.street_improvisation);
    stop_at_curtains(&mut layout.streets, walls, &mut layout.enclosures, surface, Some(improvisation));
}

/// The streets of `layout` end at its walls (stage `Plan`, and the street part of `settle`): the
/// network before any wall cut is held at the works as they stand and kept beside the plan. Returns
/// the index of the circuits.
pub(super) fn hold_plan(layout: &mut Layout, surface: Surface<'_>) -> WallIndex {
    let (source, _) = uncut(layout);
    let reserves = layout.enclosures.iter().map(|e| e.reserve.clone()).collect();
    layout.streets = source.clone();
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    hold(layout, &walls, surface);
    for e in &mut layout.enclosures {
        dedupe(&mut e.reserve);
    }
    keep(layout, source, reserves, &[], Stage::Plan);
    walls
}

/// Step 4, the gates against their crossings (`reconcile_gates`): true when a gate closed or moved.
fn reconcile(layout: &mut Layout, walls: &WallIndex) -> bool {
    let old_masses = gate_masses(layout);
    let streets = std::mem::take(&mut layout.streets);
    let mut changed = false;
    for c in &walls.curtains {
        let fixed = fixed_gates(&layout.enclosures[c.enclosure], layout.config.as_ref());
        let e = &mut layout.enclosures[c.enclosure];
        let before = e.gates.clone();
        let remap = reconcile_gates(e, walls.crossings(c, &streets), &streets, fixed, "derive_wall_works");
        changed |= before.iter().any(|q| !e.gates.contains(q));
        e.gatehouses = std::mem::take(&mut e.gatehouses)
            .into_iter()
            .filter_map(|mut gh| {
                gh.gate = remap.get(gh.gate).copied().flatten()?;
                Some(gh)
            })
            .collect();
    }
    layout.streets = streets;
    release_gate_reserve(layout, old_masses);
    changed
}

/// The derivation of the wall works of `layout`, in place: its circuits and their gate records are
/// the plan, the network kept beside them (`WallSource`, else its streets as they stand) the input,
/// `roads` the regional roads of the request. See the module for the steps.
pub(in super::super) fn derive_wall_works(layout: &mut Layout, roads: &[Street], surface: Surface<'_>, stage: Stage) -> WallWorks {
    let mut works = WallWorks::default();
    if !layout.enclosures.iter().any(walled) {
        return works;
    }
    if stage == Stage::Plan {
        hold_plan(layout, surface);
        works.rounds = 1;
        super::trace_gates("derive_wall_works", layout);
        return works;
    }
    // Its own output on the same plan: the derivation is done.
    let done = layout.structure.as_ref().and_then(|s| s.wall_source.as_ref()).is_some_and(|source| {
        source.done == Some((stage, plan_key(layout))) && layout.streets.len() == source.derived.len() && layout.streets.iter().zip(&source.derived).all(|(a, b)| same(a, b))
    });
    if done {
        return works;
    }
    let profile = std::env::var("URBAN_PROFILE").is_ok();
    let mut laps = Lap::new("derive_wall_works");
    let (mut source, restored) = uncut(layout);
    let reserves = layout.enclosures.iter().map(|e| e.reserve.clone()).collect();
    works.restored = restored;
    layout.streets = source.clone();
    let gates_before: Vec<Point> = layout.enclosures.iter().flat_map(|e| e.gates.iter().copied()).collect();
    for e in &mut layout.enclosures {
        e.wall_notes.clear();
    }
    // Step 1: the curtains do not move in a derivation.
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    laps.lap("source");
    let mut notes: Vec<(usize, WallNote)> = vec![];
    let mut settled: Vec<Point> = vec![];
    loop {
        works.rounds += 1;
        hold(layout, &walls, surface);
        laps.lap("hold");
        // Step 5: no quarter stays cut off; a gate opens for one only in the first round.
        connect::connect_pieces(layout, roads, surface, works.rounds == 1);
        laps.lap("connect");
        // Step 4 for the gates a wall edit placed: one no street passes gets its street.
        if works.rounds == 1 {
            settled.extend(super::options::serve_estates(layout, &walls, surface));
            settled.extend(connect::serve_placed(layout, roads, surface));
        }
        if stage == Stage::Final && works.rounds == 1 {
            connect::lead_to_gates(layout, surface);
            laps.lap("lead");
        }
        // Step 6: the decks on the streets the walls left, so a gate is judged without a deck to nothing.
        cut_ends::resolve_decks(layout, &walls, roads, surface);
        laps.lap("decks");
        if works.rounds == ROUNDS {
            break;
        }
        // Step 4: a gate that lost its street or leads nowhere closes; its street is held next round.
        let mut closed = reconcile(layout, &walls);
        if stage == Stage::Final {
            closed |= dead_gates::close_dead_gates(layout, roads, true).0;
        }
        laps.lap("gates");
        if !closed {
            break;
        }
    }
    if stage == Stage::Final {
        let improvisation = layout.config.as_ref().map_or(0.0, |c| c.street_improvisation);
        // The ends the walls left, on the final blocks; the pieces and the ramps they leave.
        notes.extend(cut_ends::resolve_ends(&mut layout.streets, &walls, &layout.enclosures, &layout.blocks, surface, Some(roads), improvisation));
        let laid = layout.streets.clone();
        connect::connect_pieces(layout, roads, surface, false);
        // Step 6 on the final ends: a deck whose landing they cut off is led on or goes, and its ramps
        // with it (`settle_ramps`).
        let mut decks = cut_ends::resolve_decks(layout, &walls, roads, surface);
        connect::settle_ramps(layout);
        // A deck or a ramp that went, or a street they shortened, leaves the end of the street it met:
        // the ends are resolved again whenever the network changed, not only when it lost or gained a
        // street (a lead laid and a deck dropped leave the count as it was).
        if layout.streets.len() != laid.len() || !layout.streets.iter().zip(&laid).all(|(a, b)| same(a, b)) {
            notes.retain(|n| n.1.rule != "W9");
            notes.extend(cut_ends::resolve_ends(&mut layout.streets, &walls, &layout.enclosures, &layout.blocks, surface, Some(roads), improvisation));
            decks = cut_ends::resolve_decks(layout, &walls, roads, surface);
            connect::settle_ramps(layout);
        }
        // A built piece these cuts left off the network is led back to it (paths only).
        connect::connect_pieces(layout, roads, surface, false);
        reconcile(layout, &walls);
        // The links and leads above leave no spike, no V closing a loop and no glancing tail (S4, S2); the
        // tracks the trim left open their Vs.
        crate::urban::network::drop_street_spikes(&mut layout.streets);
        // A loop street that leads to a gate or reaches the enclosure stays whole.
        let gates: Vec<Point> = layout.enclosures.iter().flat_map(|e| e.gates.iter().copied()).collect();
        let curtains: Vec<&[Point]> = layout.enclosures.iter().map(|e| e.path.as_slice()).collect();
        let carries = |s: &Street| {
            s.role == "gate-street"
                || s.path.iter().any(|&p| gates.iter().any(|&q| dist(p, q) < GATE_ACCESS) || curtains.iter().any(|c| c.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < CURTAIN_ACCESS)))
        };
        crate::urban::network::drop_street_loops(&mut layout.streets, carries);
        crate::urban::network::open_track_vees(&mut layout.streets, surface, improvisation);
        laps.lap("ends");
        let (squared, oblique) = square_gates(layout, &walls, surface);
        works.squared = squared.len();
        settled.extend(squared);
        // A squared gate or a new connection can change which streets fit a passage.
        // Check the final ribbons before following the outside leg. Each gate retirement
        // can in turn remove an approach or leave another street facing solid masonry.
        for _ in 0..ROUNDS {
            let changed = super::crossings::close_final_crossings(&mut layout.streets, &walls, &layout.enclosures, surface, improvisation);
            let retired = dead_gates::close_connection_gates(layout, roads);
            if let Some(before) = &retired {
                keep_connection_cuts(&mut source, before, &layout.streets);
            } else if !changed {
                break;
            }
            decks = cut_ends::resolve_decks(layout, &walls, roads, surface);
            connect::settle_ramps(layout);
            reconcile(layout, &walls);
        }
        // Decide access on the final network. No gate-opening pass may run
        // after the exterior routes have been shared and the old legs cut.
        let before = layout.streets.clone();
        gate_budget::share_regional_access(layout, roads, surface);
        dead_gates::share_suburb_access(layout, roads, surface);
        crate::urban::network::finish_bridge_access(layout, roads, surface);
        keep_connection_cuts(&mut source, &before, &layout.streets);
        super::crossings::clear_outer_corners(layout, &walls, surface);
        notes.extend(oblique.into_iter().filter(|(i, note)| layout.enclosures[*i].gates.iter().any(|&p| dist(p, note.at) < tol::GATE_LINE)));
        notes.extend(decks);
        // The gates that stay on a short leg outside, read on the streets as they are left.
        notes.extend(dead_gates::close_dead_gates(layout, roads, false).1);
        laps.lap("square");
        works.crossed = cross_moats(layout, &walls, surface);
        laps.lap("moats");
        // S3 on the final streets: a regional road these steps left ending inside the town (a stretch
        // the ends, leads or gates cut) stops at its last gate, place or road; the rest is a street.
        crate::urban::network::stop_regional_ends(layout, roads);
        crate::urban::network::straighten_retraced_ends(&mut layout.streets);
        connect::classify_wall_links(layout, &walls);
    }
    // A gate this derivation opened comes with its street.
    settled.extend(layout.enclosures.iter().flat_map(|e| e.gates.iter().copied()).filter(|q| !gates_before.contains(q)));
    for e in &mut layout.enclosures {
        dedupe(&mut e.reserve);
    }
    // Step 8.
    let mut noted: std::collections::HashSet<(String, u64, u64)> = Default::default();
    notes.retain(|(_, n)| noted.insert((n.rule.clone(), n.at.x.to_bits(), n.at.y.to_bits())));
    works.notes = notes.len();
    if profile {
        for (_, n) in &notes {
            eprintln!("  wall note: {} at ({:.0},{:.0}): {}", n.rule, n.at.x, n.at.y, n.reason);
        }
        eprintln!("  derive_wall_works[{stage:?}]: rounds {}, restored {}, squared {}, crossings from the axis {}, notes {}", works.rounds, works.restored, works.squared, works.crossed, works.notes);
    }
    for (ei, note) in notes {
        layout.enclosures[ei].wall_notes.push(note);
    }
    keep(layout, source, reserves, &settled, stage);
    laps.lap("keep");
    super::trace_gates("derive_wall_works", layout);
    works
}

/// Each derivation gives the curtain body back the corridors of the streets it cut: the same shape
/// is kept once.
fn dedupe(shapes: &mut Vec<Shape>) {
    let mut seen: std::collections::HashSet<Vec<(u64, u64)>> = Default::default();
    shapes.retain(|s| seen.insert(s.outer.iter().map(|p| (p.x.to_bits(), p.y.to_bits())).collect()));
}

/// The stretch of a run's ditch on the axis of a gate, from its passage end `b` outwards along `u`:
/// the run and the first and last metre in its outline, within `reach` m.
fn band_ahead(outlines: &[Shape], ring: &Shape, b: Point, u: V, reach: f64) -> Option<(usize, f64, f64)> {
    let mut span: Option<(usize, f64, f64)> = None;
    let mut t = 0.0;
    while t < reach {
        t += 1.0;
        let p = add(b, u, t);
        match span {
            Some((ri, t0, _)) if g::contains(&outlines[ri], p) => span = Some((ri, t0, t)),
            Some(_) => break,
            None if g::contains(ring, p) => {}
            None => span = outlines.iter().position(|o| g::contains(o, p)).map(|ri| (ri, t, t)),
        }
    }
    span
}

/// How far (m) a gate looks along its axis for its ditch.
fn band_reach(width: f64) -> f64 {
    3.0 * width + 30.0
}

/// Per land gate of `e`: a moat band lies on its axis (the definition of "a band in front" of W8,
/// shared with the audit).
pub(super) fn bands_ahead(e: &Enclosure) -> Vec<(usize, bool)> {
    let Some(m) = e.moat.as_ref().filter(|m| !m.runs.is_empty() && e.path.len() >= 4) else { return vec![] };
    let outlines: Vec<Shape> = m.runs.iter().map(moat_line::run_outline).collect();
    let ring = g::normalized(Shape { outer: e.path[..e.path.len() - 1].to_vec(), holes: vec![] });
    obey::land_axes(e).into_iter().map(|(gi, a, b)| (gi, band_ahead(&outlines, &ring, b, dir(a, b), band_reach(m.width_m)).is_some())).collect()
}

/// The street through the gate point `q` of `c`: (street, segment that crosses the curtain), the most
/// important first (`gate_budget::priority`), then the nearest.
fn through(streets: &[Street], grid: &StreetGrid, c: &Curtain, q: Point) -> Option<(usize, usize)> {
    all_through(streets, grid, c, q).first().copied()
}

fn all_through(streets: &[Street], grid: &StreetGrid, c: &Curtain, q: Point) -> Vec<(usize, usize)> {
    let mut found: Vec<(u8, f64, usize, usize)> = grid
        .around(q, tol::GATE_REACH)
        .filter(|sg| g::distance(q, sg.a, sg.b).0 < tol::GATE_REACH && c.contains(sg.a) != c.contains(sg.b) && !gate_budget::water_way(&streets[sg.street], false))
        .map(|sg| (gate_budget::priority(&streets[sg.street]), g::distance(q, sg.a, sg.b).0, sg.street, sg.k))
        .collect();
    found.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.total_cmp(&b.1)).then(a.2.cmp(&b.2)).then(a.3.cmp(&b.3)));
    found.dedup_by(|b, a| a.2 == b.2 && a.3 == b.3);
    found.into_iter().map(|f| (f.2, f.3)).collect()
}

/// Step 7 (W8): the moats follow the final streets and gates (`resolve_moats`), then every served land
/// gate with a band on its axis has exactly one crossing record (`cross_gates`).
fn cross_moats(layout: &mut Layout, walls: &WallIndex, surface: Surface<'_>) -> usize {
    super::settle::resolve_moats(layout, surface);
    cross_gates(layout, walls)
}

/// Every served land gate, and every gate the user placed, with a moat band on its axis has exactly one crossing record: the record
/// of its street (`moat_line::crossings`), else a record without a gate that lies on the axis, else
/// one built from the axis (a regional road that enters at the gate runs on outside the layout, a
/// ramp crosses the curtain just past the end of a run: the span is the gate's). Returns how many
/// records were built from an axis.
pub(super) fn cross_gates(layout: &mut Layout, walls: &WallIndex) -> usize {
    let grid = StreetGrid::new(&layout.streets);
    walls.curtains.iter().map(|c| cross_circuit(&mut layout.enclosures[c.enclosure], c, &layout.streets, &grid)).sum()
}

/// `cross_gates` for a precinct built on its own, beside the layout (`defend_precinct`).
pub(super) fn cross_precinct(e: &mut Enclosure, streets: &[Street]) -> usize {
    if e.moat.as_ref().is_none_or(|m| m.runs.is_empty()) {
        return 0;
    }
    let walls = WallIndex::new(std::slice::from_ref(e), streets);
    walls.curtains.first().map_or(0, |c| cross_circuit(e, c, streets, &StreetGrid::new(streets)))
}

fn cross_circuit(e: &mut Enclosure, c: &Curtain, streets: &[Street], grid: &StreetGrid) -> usize {
    let axes = obey::land_axes(e);
    // A gate the user placed is crossed even before a street is led to it (it never closes: W3 alone notes it).
    let placed: Vec<bool> = e.gates.iter().map(|&q| super::gates::placed(e, q)).collect();
    let Some(m) = e.moat.as_mut().filter(|m| !m.runs.is_empty()) else { return 0 };
    let outlines: Vec<Shape> = m.runs.iter().map(moat_line::run_outline).collect();
    let reach = band_reach(m.width_m);
    let mut built = 0;
    for (gi, a, b) in axes {
        let street = through(streets, grid, c, e.gates[gi]);
        if street.is_none() && !placed[gi] {
            continue;
        }
        let u = dir(a, b);
        let Some((ri, t0, t1)) = band_ahead(&outlines, &c.ring, b, u, reach) else { continue };
        let end = add(b, u, reach);
        let gap = |x: &MoatCrossing| x.path.iter().map(|&p| g::distance(p, b, end).0).fold(0.0, f64::max);
        let mut own: Vec<usize> = (0..m.crossings.len()).filter(|&i| m.crossings[i].gate == Some(gi)).collect();
        own.sort_by(|&i, &j| gap(&m.crossings[i]).total_cmp(&gap(&m.crossings[j])));
        if let Some((_, others)) = own.split_first() {
            // One record per gate: the nearest to its axis.
            for &i in others {
                m.crossings[i].gate = None;
            }
            continue;
        }
        let free = (0..m.crossings.len()).filter(|&i| m.crossings[i].gate.is_none() && m.crossings[i].run == ri && gap(&m.crossings[i]) < ON_AXIS).min_by(|&i, &j| gap(&m.crossings[i]).total_cmp(&gap(&m.crossings[j])));
        if let Some(i) = free {
            m.crossings[i].gate = Some(gi);
            continue;
        }
        let kind = m.crossings.iter().find(|x| x.run == ri).map_or("bridge", |x| x.kind.as_str()).to_string();
        let half = street.map_or(4.0, |(si, k)| streets[si].widths.get(k).or(streets[si].widths.first()).copied().unwrap_or(4.0)) * 0.5 + 0.5;
        m.crossings.push(MoatCrossing { run: ri, path: vec![add(b, u, t0 - 1.0 - CROSS_IN), add(b, u, t1 + CROSS_OUT)], half_width_m: half, kind, gate: Some(gi) });
        built += 1;
    }
    built
}

fn cumulated(path: &[Point]) -> Vec<f64> {
    obey::cumulated(path)
}

/// The point `s` m along `path`.
fn along(path: &[Point], cum: &[f64], s: f64) -> Point {
    let n = path.len();
    let s = s.clamp(0.0, cum[n - 1]);
    let i = (0..n - 1).find(|&i| cum[i + 1] >= s).unwrap_or(n - 2);
    let t = ((s - cum[i]) / (cum[i + 1] - cum[i]).max(1e-12)).clamp(0.0, 1.0);
    pt(path[i].x + (path[i + 1].x - path[i].x) * t, path[i].y + (path[i + 1].y - path[i].y) * t)
}

/// The corner `c` between `from` and `to`, rounded: the two tangent points `FILLET` m from it (less on
/// a short arm) and the middle of the arc between them.
fn fillet(from: Point, c: Point, to: Point) -> Vec<Point> {
    let r = FILLET.min(dist(from, c) * 0.5).min(dist(c, to) * 0.5);
    if r < 0.5 {
        return vec![c];
    }
    let (p, q) = (add(c, dir(c, from), r), add(c, dir(c, to), r));
    vec![p, pt(0.25 * p.x + 0.5 * c.x + 0.25 * q.x, 0.25 * p.y + 0.5 * c.y + 0.25 * q.y), q]
}

/// How far (m) from its end a street that met the old stretch of a squared way is looked along for a
/// crossing of the new way.
const CROSS_BACK: f64 = 30.0;

/// An end of `t` that met the old stretch of a squared way (`met`), on a street that crosses the new
/// `way` before it (within `CROSS_BACK` m), stops where it crosses: it does not hook back onto the way.
/// Returns that junction.
fn stop_at_way(t: &mut Street, way: &[Point], at_end: bool, met: impl Fn(Point) -> bool) -> Option<Point> {
    let n = t.path.len();
    if n < 3 || !met(if at_end { t.path[n - 1] } else { t.path[0] }) {
        return None;
    }
    t.widths.resize(n, t.widths.last().copied().unwrap_or(4.0));
    if at_end {
        t.path.reverse();
        t.widths.reverse();
    }
    let end = t.path[0];
    let mut walked = 0.0;
    let mut stop = None;
    for k in 0..n - 1 {
        let (a, b) = (t.path[k], t.path[k + 1]);
        let hit = way.windows(2).filter_map(|w| g::segment_hit(a, b, w[0], w[1])).filter(|h| dist(h.1, end) > tol::T_JOIN).min_by(|x, y| x.0.total_cmp(&y.0));
        if let Some((_, q)) = hit {
            t.path.drain(..=k);
            t.widths.drain(..k);
            t.path.insert(0, q);
            stop = Some(q);
            break;
        }
        walked += dist(a, b);
        if walked > CROSS_BACK {
            break;
        }
    }
    if at_end {
        t.path.reverse();
        t.widths.reverse();
    }
    stop
}

/// The leg of the square way of street `si` from its first (`at_end`: its last) point to `corner`, a
/// fillet point of the way, when another street joined it there (`joints`, the vertices projected onto
/// the way): the leg is cut back to the joint farthest out. That street carries the way on; the rest of
/// the leg, laid straight from where the old line ran out, is a stub beside it. Only a quay (its end on
/// the water) and short ties (`width` m long at most, joined elsewhere) may meet the part dropped; the
/// ties go with it. Returns the new end and the ties.
fn cut_stub_leg(layout: &mut Layout, si: usize, corner: Point, joints: &[Point], width: f64, at_end: bool) -> Option<(Point, Vec<usize>)> {
    let mut path = layout.streets[si].path.clone();
    if at_end {
        path.reverse();
    }
    let c = path.iter().position(|&p| dist(p, corner) < 1e-6)?;
    let k = (1..c).find(|&k| joints.iter().any(|&q| dist(q, path[k]) < 1e-6))?;
    let cut = path[k];
    let dropped = &path[..=k];
    let grid = StreetGrid::new(&layout.streets);
    let on_dropped = |v: Point| dist(v, cut) > tol::T_JOIN && dropped.windows(2).any(|w| g::distance(v, w[0], w[1]).0 < tol::T_JOIN);
    let joined_elsewhere = |t: usize| layout.streets[t].path.iter().any(|&v| grid.around(v, tol::T_JOIN).any(|sg| sg.street != t && sg.street != si && g::distance(v, sg.a, sg.b).0 < tol::T_JOIN));
    let mut ties = vec![];
    for (t, o) in layout.streets.iter().enumerate().filter(|&(t, o)| t != si && o.path.iter().any(|&v| on_dropped(v))) {
        if matches!(o.role.as_str(), "quay" | "pier" | "landing" | "mole" | "boardwalk") {
            continue;
        }
        if o.path.windows(2).map(|w| dist(w[0], w[1])).sum::<f64>() <= width && joined_elsewhere(t) {
            ties.push(t);
            continue;
        }
        return None;
    }
    let s = &mut layout.streets[si];
    if at_end {
        let n = s.path.len();
        s.path.truncate(n - k);
        s.widths.truncate(n - k);
    } else {
        s.path.drain(..k);
        s.widths.drain(..k);
    }
    Some((cut, ties))
}

/// Step 4 (W10): a through street that meets its curtain at under `GATE_ANGLE` runs along the wall,
/// `LANE` m from it, and turns square through the gate on a fillet, on both sides; its gatehouse
/// turns square with it; the blocks give its ribbon up. Where the square way is not clear (water,
/// another circuit, the far side of the wall) the gate keeps its skew, returned as an exception.
/// Returns the gates squared.
fn square_gates(layout: &mut Layout, walls: &WallIndex, surface: Surface<'_>) -> (Vec<Point>, Vec<(usize, WallNote)>) {
    let (mut squared, mut notes) = (vec![], vec![]);
    let mut grid = StreetGrid::new(&layout.streets);
    for c in &walls.curtains {
        // (gate, n-th street through it): each street through a gate is squared in turn.
        let turns: Vec<(usize, usize)> = (0..layout.enclosures[c.enclosure].gates.len()).flat_map(|gi| (0..3).map(move |nth| (gi, nth))).collect();
        for (gi, nth) in turns {
            let e = &layout.enclosures[c.enclosure];
            let q = e.gates[gi];
            let house = e.gatehouses.iter().position(|gh| gh.gate == gi);
            if house.is_some_and(|h| matches!(e.gatehouses[h].kind.as_str(), "water" | "shore")) {
                continue;
            }
            let Some(&(si, k)) = all_through(&layout.streets, &grid, c, q).get(nth) else { continue };
            let s = &layout.streets[si];
            // The square way passes the gate point on the curtain line, where the wall opens; the street
            // crosses there or beside it (a vertex of the street may lie on the curtain itself).
            let Some((ck, x)) = c.path.windows(2).enumerate().map(|(ck, w)| (ck, g::distance(q, w[0], w[1]))).min_by(|a, b| a.1.0.total_cmp(&b.1.0)).map(|(ck, d)| (ck, d.2)) else { continue };
            let hit = g::segment_hit(s.path[k], s.path[k + 1], c.path[ck], c.path[ck + 1]).map_or(g::distance(x, s.path[k], s.path[k + 1]).2, |h| h.1);
            let cum = cumulated(&s.path);
            let total = cum[cum.len() - 1];
            let cross_at = cum[k] + dist(s.path[k], hit);
            // The audit's measure: the chords of the street and of the curtain over `ARM` m each side.
            let street = dir(along(&s.path, &cum, cross_at - ARM), along(&s.path, &cum, cross_at + ARM));
            let ring_cum = cumulated(&c.path);
            let ring_total = ring_cum[ring_cum.len() - 1];
            let ring_at = ring_cum[ck] + dist(c.path[ck], hit);
            let on_ring = |arc: f64| along(&c.path, &ring_cum, arc.rem_euclid(ring_total));
            let tangent = dir(on_ring(ring_at - ARM), on_ring(ring_at + ARM));
            if cross(street, tangent).abs() >= GATE_ANGLE.to_radians().sin() {
                continue;
            }
            // The square way: `LANE` m beyond the curtain body on each side of the gate, along the normal
            // of the curtain at the gate (the axis of a plain gate, `obey::land_axes`), outwards.
            let n = {
                let face = dir(c.path[ck], c.path[ck + 1]);
                let n = (-face.1, face.0);
                if c.contains(add(x, n, c.body_half + 2.0)) { (-n.0, -n.1) } else { n }
            };
            let inward_first = c.contains(along(&s.path, &cum, (cross_at - c.body_half - 2.0).max(0.0)));
            let wide = c.near(SQUARE_REACH);
            // Outside, the square way ends beyond the outer lip of a ditch.
            let band = band_reach(e.moat.as_ref().map_or(0.0, |m| m.width_m));
            let lip = obey::across(c, add(x, n, c.body_half), n, band).map_or(0.0, |d| d + 1.0);
            let (off_in, off_out) = (c.body_half + LANE, c.body_half + LANE.max(lip));
            let (off_lo, off_hi) = if inward_first { (off_in, off_out) } else { (off_out, off_in) };
            // A street that ends at the gate (a regional road entering from the network, the head of a
            // bridge, a close behind the gate) has no line to square.
            if cross_at < off_lo + FILLET || total - cross_at < off_hi + FILLET {
                let short = (cross_at - c.body_half).min(total - cross_at - c.body_half).max(0.0);
                notes.push((c.enclosure, WallNote { rule: "W10".into(), at: q, reason: format!("the street ends {short:.0} m beyond the gate (a road of the request, a bridge or a close takes over there): no length to turn on") }));
                continue;
            }
            // Where the old line is `off` m from the curtain, walking away from the crossing; else its end.
            let leave = |sign: f64, off: f64| -> f64 {
                let mut d = c.body_half + 2.0;
                while d < SQUARE_REACH {
                    let arc = cross_at + sign * d;
                    if !(0.0..=total).contains(&arc) {
                        break;
                    }
                    if wide.distance(along(&s.path, &cum, arc), along(&s.path, &cum, arc)) >= off {
                        return arc;
                    }
                    d += 2.0;
                }
                (cross_at + sign * d).clamp(0.0, total)
            };
            let (lo, hi) = (leave(-1.0, off_lo), leave(1.0, off_hi));
            let (corner_in, corner_out) = (add(x, n, -off_in), add(x, n, off_out));
            let (first, last) = if inward_first { (corner_in, corner_out) } else { (corner_out, corner_in) };
            let (p_lo, p_hi) = (along(&s.path, &cum, lo), along(&s.path, &cum, hi));
            let mut way = vec![p_lo];
            way.extend(fillet(p_lo, first, last));
            way.extend(fillet(first, last, p_hi));
            way.push(p_hi);
            way.dedup_by(|b, a| dist(*a, *b) < 0.5);
            // Clear: each side on its side of this curtain and off the others, on dry ground.
            let side = |p: Point| c.contains(p);
            let blocked = way.windows(2).find_map(|w| {
                let steps = (dist(w[0], w[1]) / 1.0).ceil().max(1.0) as usize;
                (0..=steps).find_map(|j| {
                    let p = pt(w[0].x + (w[1].x - w[0].x) * j as f64 / steps as f64, w[0].y + (w[1].y - w[0].y) * j as f64 / steps as f64);
                    let gap = wide.distance(p, p);
                    let across = dot((p.x - x.x, p.y - x.y), n);
                    if surface.wet(p) {
                        Some("water lies on the square approach")
                    } else if gap >= c.body_half + 1.0 && side(p) != (across < 0.0) || gap < c.body_half + 1.0 && dist(p, x) >= off_in.min(off_out) {
                        Some("the curtain turns beside the gate: the square approach would meet it again")
                    } else if walls.curtains.iter().any(|o| o.enclosure != c.enclosure && o.near(tol::CROSSING_CELL).distance(p, p) < o.body_half + 1.0) {
                        Some("another circuit stands on the square approach")
                    } else {
                        None
                    }
                })
            });
            if let Some(why) = blocked.or((way.len() < 4).then_some("the street has no length to turn on")) {
                notes.push((c.enclosure, WallNote { rule: "W10".into(), at: q, reason: format!("the street keeps its skew through the gate: {why}") }));
                continue;
            }
            // The street takes the way; the streets that met the old stretch meet the new one.
            let s = &mut layout.streets[si];
            s.widths.resize(s.path.len(), s.widths.last().copied().unwrap_or(4.0));
            let width = s.widths[k];
            let mut old: Vec<Point> = vec![p_lo];
            old.extend((0..s.path.len()).filter(|&i| cum[i] > lo && cum[i] < hi).map(|i| s.path[i]));
            old.push(p_hi);
            let (mut path, mut widths): (Vec<Point>, Vec<f64>) = (vec![], vec![]);
            for i in (0..s.path.len()).filter(|&i| cum[i] < lo - 1e-6) {
                path.push(s.path[i]);
                widths.push(s.widths[i]);
            }
            widths.extend(std::iter::repeat_n(width, way.len()));
            path.extend(way.iter().copied());
            for i in (0..s.path.len()).filter(|&i| cum[i] > hi + 1e-6) {
                path.push(s.path[i]);
                widths.push(s.widths[i]);
            }
            (s.path, s.widths) = (path, widths);
            let to_old = |p: Point| old.windows(2).map(|w| g::distance(p, w[0], w[1]).0).fold(f64::INFINITY, f64::min);
            let mut joints = vec![];
            for (_, t) in layout.streets.iter_mut().enumerate().filter(|(j, _)| *j != si) {
                for at_end in [false, true] {
                    joints.extend(stop_at_way(t, &way, at_end, |p| to_old(p) < tol::T_JOIN));
                }
                for v in t.path.iter_mut().filter(|v| to_old(**v) < tol::T_JOIN) {
                    *v = obey::project(&way, *v);
                    joints.push(*v);
                }
            }
            for &p in &joints {
                obey::insert_vertex(&mut layout.streets[si], p);
            }
            // A leg that ends the street (the old line ran out on that side) gives way to a street joined on it.
            let mut way = way;
            let w = way.len();
            let mut ties = vec![];
            // The corners: the middle of each fillet.
            let (corner_lo, corner_hi) = if w >= 8 { (way[2], way[w - 3]) } else { (way[1], way[w - 2]) };
            if lo <= 1e-6 && let Some((p, t)) = cut_stub_leg(layout, si, corner_lo, &joints, width, false) {
                way[0] = p;
                ties.extend(t);
            }
            if hi >= total - 1e-6 && let Some((p, t)) = cut_stub_leg(layout, si, corner_hi, &joints, width, true) {
                way[w - 1] = p;
                ties.extend(t);
            }
            let mut t = 0;
            layout.streets.retain(|_| {
                t += 1;
                !ties.contains(&(t - 1))
            });
            clear_blocks(layout, &g::ribbon(&way, &vec![width; way.len()]));
            // The gatehouse turns about the gate onto the square axis.
            if let Some(h) = house.filter(|&h| { let gh = &layout.enclosures[c.enclosure].gatehouses[h]; dist(gh.passage[0], gh.passage[1]) > 0.5 }) {
                let old_masses = gate_masses(layout);
                let e = &mut layout.enclosures[c.enclosure];
                let gh = &mut e.gatehouses[h];
                let axis = dir(gh.passage[0], gh.passage[1]);
                let (cos, sin) = (dot(axis, n), cross(axis, n));
                // About the gate, then onto the square way: the passage axis is the street's.
                let about = |p: Point| pt(q.x + (p.x - q.x) * cos - (p.y - q.y) * sin, q.y + (p.x - q.x) * sin + (p.y - q.y) * cos);
                let mid = about(pt((gh.passage[0].x + gh.passage[1].x) * 0.5, (gh.passage[0].y + gh.passage[1].y) * 0.5));
                let aside = cross(n, (mid.x - x.x, mid.y - x.y));
                let turn = |p: Point| add(about(p), (-n.1, n.0), -aside);
                let turned = |shape: &Shape| Shape { outer: shape.outer.iter().map(|&p| turn(p)).collect(), holes: shape.holes.iter().map(|h| h.iter().map(|&p| turn(p)).collect()).collect() };
                gh.shape = turned(&gh.shape);
                gh.masses = gh.masses.iter().map(turned).collect();
                gh.passage = gh.passage.map(turn);
                let masses = gh.masses.clone();
                e.reserve.extend(masses.iter().cloned());
                release_gate_reserve(layout, old_masses);
                clear_blocks(layout, &masses);
            }
            squared.push(q);
            grid = StreetGrid::new(&layout.streets);
        }
    }
    (squared, notes)
}

/// The built blocks give `shapes` up (the ribbon of a squared street, a gatehouse that turned). A
/// block they part stays as two, and the new piece keeps the programme environment of its block.
fn clear_blocks(layout: &mut Layout, shapes: &[Shape]) {
    let boxed: Vec<_> = shapes.iter().map(|m| (g::bbox(m), m)).collect();
    let mut parted = vec![];
    for (bi, block) in layout.blocks.iter_mut().enumerate().filter(|(_, b)| b.kind == "block") {
        let bx = g::bbox(&block.shape);
        if !boxed.iter().any(|m| g::boxes_meet(bx, m.0)) {
            continue;
        }
        let mut pieces = vec![block.shape.clone()];
        for (_, m) in &boxed {
            pieces = pieces.iter().flat_map(|p| g::difference(p, m)).collect();
        }
        pieces.retain(|p| g::area(p) >= 4.0);
        pieces.sort_by(|a, b| g::area(b).total_cmp(&g::area(a)));
        let mut pieces = pieces.into_iter();
        let Some(largest) = pieces.next() else { continue };
        block.shape = largest;
        parted.extend(pieces.map(|shape| (bi, crate::urban::Block { shape, ..block.clone() })));
    }
    let blocks = layout.blocks.len();
    let environment = layout.programme.as_mut().map(|p| &mut p.environment).filter(|e| e.len() == blocks);
    if let Some(environment) = environment {
        let of_parts: Vec<_> = parted.iter().map(|(bi, _)| environment[*bi].clone()).collect();
        environment.extend(of_parts);
    }
    layout.blocks.extend(parted.into_iter().map(|(_, b)| b));
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::{LayoutConfig, UrbanStructure};

    static FLAT: [f32; 256] = [0.0; 256];
    static DRY: [u8; 256] = [0; 256];

    fn flat() -> Surface<'static> {
        Surface { geometry: None, width: 2048.0, n: 16, height: &FLAT, water: &DRY, interpolation: Default::default() }
    }

    fn ring(x1: f64, y1: f64) -> Vec<Point> {
        vec![pt(500.0, 500.0), pt(x1, 500.0), pt(x1, y1), pt(500.0, y1), pt(500.0, 500.0)]
    }

    fn street(points: &[(f64, f64)], role: &str) -> Street {
        Street { path: points.iter().map(|&(x, y)| pt(x, y)).collect(), widths: vec![6.0; points.len()], rank: 1, role: role.into() }
    }

    /// A curtain round (500, 500)–(700, 700) with one gate on the west face, a gate street through it
    /// and a street that crosses the south face away from any gate.
    fn town() -> Layout {
        let wall = Enclosure { edit_key: "outer-0".into(), path: ring(700.0, 700.0), kind: "wall".into(), gates: vec![pt(500.0, 600.0)], style: "curtain".into(), curtain_width_m: 3.0, ..Default::default() };
        Layout {
            key: "derive".into(),
            config: Some(LayoutConfig::default()),
            programme: None,
            culture: "european-organic".into(),
            center: pt(600.0, 600.0),
            streets: vec![street(&[(400.0, 600.0), (600.0, 600.0)], "gate-street"), street(&[(600.0, 600.0), (600.0, 650.0), (600.0, 800.0)], "street")],
            quarters: vec![],
            blocks: vec![],
            warnings: vec![],
            enclosures: vec![wall],
            phases: vec![],
            archetype: String::new(),
            structure: Some(UrbanStructure::default()),
            claim: Default::default(),
        }
    }

    /// The length of street within 1 m of the line x = 600 between `y0` and `y1`.
    fn on_line(layout: &Layout, y0: f64, y1: f64) -> f64 {
        layout.streets.iter().flat_map(|s| s.path.windows(2)).filter(|w| (w[0].x - 600.0).abs() < 1.0 && (w[1].x - 600.0).abs() < 1.0).map(|w| (w[0].y.max(w[1].y).min(y1) - w[0].y.min(w[1].y).max(y0)).max(0.0)).sum()
    }

    #[test]
    fn a_street_ends_at_the_wall_and_the_source_keeps_it_whole() {
        let mut layout = town();
        derive_wall_works(&mut layout, &[], flat(), Stage::Plan);
        assert!(on_line(&layout, 695.0, 705.0) < 1.0, "the street still crosses the south face");
        assert!(on_line(&layout, 600.0, 680.0) > 70.0, "the street inside the wall went");
        let source = layout.structure.as_ref().unwrap().wall_source.clone().unwrap();
        assert!(source.uncut.iter().any(|s| s.path.last() == Some(&pt(600.0, 800.0))), "the source lost the uncut street");
    }

    #[test]
    fn a_second_derivation_changes_nothing() {
        let mut layout = town();
        derive_wall_works(&mut layout, &[], flat(), Stage::Plan);
        let once = layout.streets.clone();
        derive_wall_works(&mut layout, &[], flat(), Stage::Plan);
        assert!(once.len() == layout.streets.len() && once.iter().zip(&layout.streets).all(|(a, b)| same(a, b)), "the second derivation moved a street");
        derive_wall_works(&mut layout, &[], flat(), Stage::Final);
        let last = layout.streets.clone();
        let gates = layout.enclosures[0].gates.clone();
        derive_wall_works(&mut layout, &[], flat(), Stage::Final);
        assert!(last.len() == layout.streets.len() && last.iter().zip(&layout.streets).all(|(a, b)| same(a, b)), "the second final derivation moved a street");
        assert_eq!(gates, layout.enclosures[0].gates);
    }

    #[test]
    fn a_shared_corner_outside_the_trace_stays_outside_the_thick_curtain() {
        let mut layout = town();
        layout.enclosures[0].curtain_width_m = 6.0;
        layout.streets = vec![
            street(&[(499.0, 550.0), (497.0, 555.0), (490.0, 582.0)], "street"),
            street(&[(450.0, 550.0), (499.0, 550.0)], "track"),
        ];
        let walls = WallIndex::new(&layout.enclosures, &layout.streets);
        super::super::crossings::clear_outer_corners(&mut layout, &walls, flat());
        assert_eq!(layout.streets[0].path[0], layout.streets[1].path[1]);
        assert!(layout.streets.iter().all(|s| s.path.iter().all(|p| p.x < 495.5)));
        assert_eq!(layout.streets[0].path[2], pt(490.0, 582.0));
    }

    #[test]
    fn a_new_exterior_link_survives_unwinding_the_wall_cuts() {
        let mut layout = town();
        let left = street(&[(600.0, 660.0), (600.0, 760.0)], "gate-street");
        let right = street(&[(800.0, 660.0), (800.0, 760.0)], "gate-street");
        let mut source = vec![left.clone(), right.clone()];
        let link = street(&[(600.0, 760.0), (800.0, 760.0)], "track");
        layout.streets = vec![link.clone(), right.clone()];
        keep_connection_cuts(&mut source, &[left, right.clone()], &layout.streets);
        keep(&mut layout, source, vec![vec![]], &[], Stage::Final);
        let unwound = source_streets(&layout);
        assert_eq!(unwound.len(), 2);
        assert!(unwound.iter().any(|s| same(s, &link)));
        assert!(unwound.iter().any(|s| same(s, &right)));
    }

    #[test]
    fn a_retired_connection_does_not_restore_its_outer_leg_from_source() {
        let mut layout = town();
        let same_way = |x, y| street(&[(x, y), (x, y + 100.0)], "street");
        let mut source = vec![same_way(600.0, 660.0), same_way(800.0, 660.0)];
        let before = vec![source[0].clone(), source[1].clone()];
        layout.streets = vec![street(&[(600.0, 660.0), (600.0, 695.0)], "street"), before[1].clone()];
        let reserves = vec![vec![]];
        keep_connection_cuts(&mut source, &before, &layout.streets);
        keep(&mut layout, source, reserves, &[], Stage::Final);
        let unwound = source_streets(&layout);
        assert_eq!(unwound.len(), 2);
        assert!(unwound.iter().any(|s| same(s, &layout.streets[0])));
        assert!(unwound.iter().any(|s| same(s, &before[1])));
        assert!(!unwound.iter().any(|s| same(s, &before[0])));
    }

    #[test]
    fn a_curtain_that_moved_leaves_no_cut_on_its_old_line() {
        let mut layout = town();
        derive_wall_works(&mut layout, &[], flat(), Stage::Plan);
        // The circuit grows south: the street that ended at the old face runs on to the new one.
        layout.enclosures[0].path = ring(700.0, 900.0);
        derive_wall_works(&mut layout, &[], flat(), Stage::Plan);
        assert!(on_line(&layout, 650.0, 800.0) > 149.0, "the cut at the old south face stayed");
    }
}
