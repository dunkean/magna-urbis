//! Wall and street invariants of a final layout (docs/WALLS_ROADS_AUDIT.md §6.2 and §8,
//! docs/WALLS_ROADS_PLAN.md §4): a pure read of the streets, blocks and circuits, ported from
//! `web/out/walls-audit/audit.py`. Not called by the pipeline: `examples/wall_roads_probe.rs` calls it.
//!
//! `Counters` carries the audit's own summary keys (`I1_ungated` …),
//! which count the far end of a water-gate passage as a land gate as the script does, and the W counters,
//! which tell land gates, water gates and passage ends apart. W10 and S1–S4 are reported only, with
//! first-guess thresholds.
//!
//! The request's regional roads join pieces of the layout without being layout streets: they enter the
//! street list with role `request` (they connect, they are never reported).

use super::gate_budget::{VILLAGE, gate_budget};
use super::gates::{SILENT, record_at};
use crate::urban::{GateKind, GateOrigin};
use super::pockets::kept_by_nature;
use super::wall_index::CurtainOpenings;
use crate::urban::{Layout, Point, Shape, Street, Surface};
use serde::Serialize;
use std::collections::{HashMap, HashSet};

/// Two streets meet when one has a vertex within this (m) of the other.
const JOIN: f64 = 0.6;
/// Street segment grid cell (m).
const CELL: f64 = 16.0;
/// Horizontal band (m) of the ring index for the inside test.
const BAND: f64 = 8.0;
const DECK: [&str; 3] = ["bridge", "ford", "causeway"];
pub(in crate::urban) const WATERSIDE: [&str; 5] = ["quay", "pier", "boardwalk", "landing", "mole"];
/// Search radius for a gate's street (W3, W8, W10).
const THROUGH: f64 = 8.0;
/// Loose ends this near (m) a gate stop at it.
const ENDS_AT_GATE: f64 = 14.0;
/// An outside leg shorter than this (m) that reaches no regional road and no other gate is a stub (W3).
const STUB: f64 = 150.0;
/// Land gates nearer than this (m) along one circuit (W5).
const GATE_GAP: f64 = 50.0;
/// A gate point this near (m) the passage end of a water gate is that passage's far end, not an opening.
const PASSAGE_END: f64 = 1.0;
/// Loose ends within this (m, + 3 m of curtain) of a curtain are wall ends (W9); a wall end serves
/// frontage when a block lies within half its width + `FRONTAGE` along its last `SERVED` m.
const WALL_END: f64 = 30.0;
const FRONTAGE: f64 = 4.0;
const SERVED: f64 = 15.0;
/// A deck lands on a dead end when the network it meets holds this little street (m), on an island under
/// `DECK_WALK` m off the main network (W7).
const DECK_DEAD_END: f64 = 60.0;
const DECK_WALK: f64 = 400.0;
/// W10: a gate's through street meets the curtain at less than this angle (°), measured over this
/// length (m) on each side of the crossing.
const GATE_ANGLE: f64 = 35.0;
const GATE_ARM: f64 = 15.0;
/// S1: a loose stub shorter than this (m) beyond a junction.
const OVERSHOOT: f64 = 12.0;
/// S2: two streets leave a junction at less than this angle (°), measured over `BRANCH` m; two streets
/// run within `PARALLEL_GAP` m and `PARALLEL_ANGLE`° of each other over `PARALLEL_RUN` m.
const ACUTE: f64 = 20.0;
const BRANCH: f64 = 10.0;
const PARALLEL_GAP: f64 = 8.0;
const PARALLEL_ANGLE: f64 = 15.0;
const PARALLEL_RUN: f64 = 30.0;
const PARALLEL_STEP: f64 = 5.0;
/// S3: a regional road ends this near (m) a place or a gate.
const REGIONAL_END: f64 = 25.0;
/// S4: an inner street turns by more than this (°) over `VEE_ARM` m on each side of a vertex, on ground
/// under `VEE_GRADE`, with no other street within `VEE_JUNCTION` m.
const VEE_TURN: f64 = 120.0;
const VEE_ARM: f64 = 5.0;
const VEE_GRADE: f64 = 0.10;
const VEE_JUNCTION: f64 = 3.0;
/// S5: a loose end of a street (rank 2 or under) on dry ground whose ground `WATER_AHEAD` m further along its
/// last direction is wet, with no deck end within `WATER_DECK` m: a road stopped at the bank of a missing deck.
const WATER_AHEAD: f64 = 8.0;
const WATER_DECK: f64 = 15.0;
/// W11: a bay deeper than `BAY_DEPTH` m with depth / mouth above `BAY_RATIO`; a neck under `NECK_GAP` m
/// across and more than `NECK_RATIO` times that along the curtain (curtain resampled every `NECK_STEP` m,
/// one neck per `NECK_SAME` m); a re-entrant corner turning by more than `SHARP_TURN`° over `SHARP_ARM` m.
pub(super) const BAY_DEPTH: f64 = 12.0;
pub(super) const BAY_RATIO: f64 = 0.4;
const NECK_GAP: f64 = 40.0;
const NECK_RATIO: f64 = 4.0;
const NECK_STEP: f64 = 4.0;
const NECK_SAME: f64 = 30.0;
const SHARP_TURN: f64 = 90.0;
const SHARP_ARM: f64 = 8.0;
/// W12: a curtain sample (one every `BANK_STEP` m) frames a river when it stands on dry ground with river
/// water (class 3: not the sea, a lake or the edge of the map) within `BANK_REACH` m of its outer face,
/// and the land across that water, at most `FRAME_REACH` m away, is walled within `FAR_BANK` m of its bank
/// (a quay and its yard may lie before the far curtain): the wall runs along a river whose two banks are
/// walled. A town on one bank, its far bank outside every wall, counts nothing; the samples in the water
/// are crossings.
const BANK_STEP: f64 = 4.0;
const BANK_REACH: f64 = 25.0;
const FRAME_REACH: f64 = 150.0;
const FAR_BANK: f64 = 60.0;

/// A point rounded to the metre, as the findings report it.
type At = [f64; 2];
fn at(p: Point) -> At {
    [p.x.round(), p.y.round()]
}

#[derive(Clone, Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WallAudit {
    /// Streets audited (layout streets with two points or more, then the request's roads).
    pub streets: usize,
    pub walls: usize,
    pub components: usize,
    pub main_length_m: f64,
    /// W2: land street crossings whose width does not fit the curtain opening.
    pub ungated: Vec<Ungated>,
    /// W3, W8, W10, one record per point of `Enclosure::gates`.
    pub gates: Vec<GateAudit>,
    /// W4 per circuit.
    pub budgets: Vec<GateBudget>,
    /// W5 (passage ends included, as the audit script counts them; `passageEnd` marks those pairs).
    pub close_gates: Vec<ClosePair>,
    /// W7.
    pub decks: Vec<DeckAudit>,
    /// W6: street pieces off the main network (waterside-only pieces aside).
    pub pieces: Vec<Piece>,
    /// W9: loose ends within 30 m of a curtain, away from gates.
    pub wall_ends: Vec<WallEnd>,
    /// S1.
    pub stubs: Vec<Finding>,
    /// S2.
    pub acute: Vec<Finding>,
    pub parallel: Vec<Finding>,
    /// S3.
    pub regional_ends: Vec<Finding>,
    /// S4.
    pub vees: Vec<Finding>,
    /// S5.
    pub water_ends: Vec<Finding>,
    /// W11 and W12 per circuit.
    pub shapes: Vec<WallShape>,
}

/// W11, the credibility of a curtain's outline, and W12, its length along a river inside the town.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WallShape {
    pub wall: String,
    /// Perimeter over the convex hull's, area over the hull's.
    pub perimeter_ratio: f64,
    pub area_ratio: f64,
    /// Re-entrant bays between two hull vertices.
    pub bays: Vec<Bay>,
    /// Two curtain points under `NECK_GAP` m apart, more than `NECK_RATIO` times that apart along the curtain.
    pub necks: Vec<Neck>,
    /// Re-entrant corners sharper than `SHARP_TURN`° (value: the turn, °).
    pub sharp: Vec<Finding>,
    /// W12: curtain length (m) along a river whose far bank is walled too (docs/WALLS_ROADS_PLAN.md §3c);
    /// 0 without a surface.
    pub bank_m: f64,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Bay {
    /// Middle of the mouth.
    pub at: At,
    pub depth_m: f64,
    pub mouth_m: f64,
    pub ratio: f64,
    /// Deep (`BAY_DEPTH`) and narrow (`BAY_RATIO`).
    pub flagged: bool,
    /// A natural defence the curtain keeps (`pockets::kept_by_nature`: no curtain stands across the mouth,
    /// or the bay holds water); unknown without a surface.
    pub justified: Option<bool>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Neck {
    pub a: At,
    pub b: At,
    pub gap_m: f64,
    pub along_m: f64,
    /// The stretch between the two points holds land (a lobe) rather than a bay.
    pub lobe: bool,
    /// As `Bay::justified`; a lobe is also justified when it is no thin lobe (over `lobeShare` of the circuit).
    pub justified: Option<bool>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Ungated {
    pub role: String,
    pub wall: String,
    pub at: At,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum GateClass {
    Land,
    Water,
    /// The far end of a water-gate passage, listed in `Enclosure::gates` but not an opening.
    PassageEnd,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GateAudit {
    pub wall: String,
    pub gate: usize,
    pub at: At,
    /// The gate's record (`Enclosure::gate_records`): id, origin and the reason it stands beyond the budget.
    pub id: Option<u32>,
    pub origin: Option<GateOrigin>,
    pub reason: String,
    /// Gatehouse kind, `plain` without one.
    pub kind: String,
    pub class: GateClass,
    /// Roles of the streets through the gate, sorted.
    pub through: Vec<String>,
    /// Roles of the loose ends stopping at the gate, inside and outside.
    pub ends_inside: Vec<String>,
    pub ends_outside: Vec<String>,
    /// Street length (m) reached outside the circuit from the gate, without passing the wall again.
    pub outside_m: f64,
    pub reaches_regional: bool,
    pub reaches_other_gate: bool,
    /// W8: a moat band lies on the gate's axis (`derive::bands_ahead`); `moat_near`: a run within
    /// 2.5 ditch widths (20 m at least) of the gate point, on its axis or beside it.
    pub moat_in_front: bool,
    pub moat_near: bool,
    pub moat_crossing: Option<String>,
    /// W10: smallest angle (°) between a through street and the curtain over 15 m each side.
    pub angle_deg: Option<f64>,
    pub problems: Vec<String>,
    /// The rules (`W3`, `W10`) the derivation could not hold at this gate, each with its recorded
    /// reason (`Enclosure::wall_notes`).
    pub excepted: Vec<(String, String)>,
}

impl GateAudit {
    fn opening(&self) -> bool {
        self.class == GateClass::Land
    }
    fn no_street(&self) -> bool {
        self.opening() && self.through.is_empty()
    }
    fn led(&self) -> bool {
        self.reaches_regional || self.reaches_other_gate
    }
    fn stub(&self) -> bool {
        self.opening() && !self.through.is_empty() && !self.led() && self.outside_m < STUB
    }
    fn noted(&self, rule: &str) -> bool {
        self.excepted.iter().any(|e| e.0 == rule)
    }
    fn oblique(&self) -> bool {
        self.opening() && self.angle_deg.is_some_and(|a| a < GATE_ANGLE)
    }
    fn pocket(&self) -> bool {
        self.opening() && !self.through.is_empty() && !self.led() && self.outside_m >= STUB
    }
    fn uncrossed(&self) -> bool {
        self.opening() && self.moat_in_front && self.moat_crossing.is_none()
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GateBudget {
    pub wall: String,
    pub land_gates: usize,
    pub plain: usize,
    /// `gate_budget` of the population, purpose and style; none for a village (a gate on each road).
    pub budget: Option<usize>,
    /// Land gates the records call posterns, reach gates or user gates (allowed besides the budget), and
    /// gates beyond the budget whose record gives a reason.
    pub posterns: usize,
    pub reach_or_user: usize,
    pub excepted: usize,
    /// Gate changes after the plan that no stage declared (`gates::SILENT`): opened, closed, moved.
    pub silent: [usize; 3],
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClosePair {
    pub wall: String,
    pub gates: [usize; 2],
    pub m: f64,
    pub at: At,
    pub passage_end: bool,
    /// Both gates were placed by a wall edit: W5 does not hold for them.
    pub placed: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeckAudit {
    pub role: String,
    pub from: At,
    pub to: At,
    pub m: f64,
    pub problems: Vec<String>,
    pub near_wall: bool,
    /// The reason the derivation recorded for this deck (`Enclosure::wall_notes`, rule `W7`).
    pub excepted: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Piece {
    pub length_m: f64,
    pub streets: usize,
    pub at: At,
    pub inside: bool,
    pub to_wall_m: f64,
    pub roles: std::collections::BTreeMap<String, usize>,
    pub regional: bool,
    /// A block lies along one of its streets (half width + 4 m): a built piece.
    pub built: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WallEnd {
    pub role: String,
    pub rank: usize,
    pub at: At,
    pub inside: bool,
    pub to_wall_m: f64,
    pub serves_block: bool,
    /// Rank 1 or less, or a regional, approach or outbound road.
    pub main_road: bool,
    /// The reason the derivation recorded for this end (`Enclosure::wall_notes`, rule `W9`).
    pub excepted: Option<String>,
}

/// A street finding: where, which role, and a measure (length or angle) when it has one.
#[derive(Clone, Debug, Serialize)]
pub struct Finding {
    pub role: String,
    pub at: At,
    pub value: f64,
}

/// The counters of a town. The `I…` keys are `audit.py`'s summary, same names and meanings.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Counters {
    #[serde(rename = "I1_ungated")]
    pub i1_ungated: usize,
    #[serde(rename = "I2_gateProblems")]
    pub i2_gate_problems: usize,
    pub gates: usize,
    #[serde(rename = "I4_deckProblems")]
    pub i4_deck_problems: usize,
    pub decks: usize,
    #[serde(rename = "I5_islands")]
    pub i5_islands: usize,
    #[serde(rename = "I5_islandsOver150m")]
    pub i5_islands_over_150m: usize,
    #[serde(rename = "I6_wallEndsServingNothing")]
    pub i6_wall_ends_serving_nothing: usize,
    #[serde(rename = "I6_mainRoadEndsAtWall")]
    pub i6_main_road_ends_at_wall: usize,
    #[serde(rename = "I7_closeGates")]
    pub i7_close_gates: usize,
    pub w2_ungated: usize,
    /// Land gates with no street through, with an outside stub under 150 m, serving only an outside pocket.
    pub w3_no_street: usize,
    pub w3_stub: usize,
    /// Of the cases of W3 (stub), W9 (main road ends) and W10, those the derivation recorded with a
    /// reason (`Enclosure::wall_notes`): the counters themselves count the unexplained ones.
    pub w3_stub_excepted: usize,
    pub w7_excepted: usize,
    pub w9_excepted: usize,
    pub w10_excepted: usize,
    /// W8 by the former measure: a run near the gate point (`GateAudit::moat_near`) and no record.
    pub w8_near_uncrossed: usize,
    pub w3_pocket: usize,
    pub w4_land_gates: usize,
    pub w4_plain: usize,
    /// Land gates over the budget, summed over the circuits that have one.
    pub w4_over: usize,
    /// Land gates over the budget, posterns, reach and user gates aside, that no recorded reason explains.
    pub w4_unrecorded: usize,
    /// Gate changes after the plan that no stage declared: opened, closed, moved.
    pub gates_silent_open: usize,
    pub gates_silent_close: usize,
    pub gates_silent_move: usize,
    pub w5_close_gates: usize,
    pub w6_pieces: usize,
    pub w6_over_150m: usize,
    pub w6_built: usize,
    pub w6_built_m: f64,
    pub w7_decks: usize,
    pub w8_uncrossed: usize,
    pub w9_serving_nothing: usize,
    pub w9_main_road_ends: usize,
    pub w10_oblique_gates: usize,
    pub s1_stubs: usize,
    pub s2_acute: usize,
    pub s2_parallel: usize,
    pub s3_regional_ends: usize,
    pub s4_vees: usize,
    pub s5_water_ends: usize,
    /// Unjustified flagged bays plus unjustified necks; the two parts and the sharp re-entrant corners.
    pub w11: usize,
    pub w11_bays: usize,
    pub w11_necks: usize,
    pub w11_sharp: usize,
    /// Curtain length (m) along a river whose far bank is walled too, summed over the circuits.
    pub w12_bank_m: f64,
}

impl WallAudit {
    pub fn counters(&self) -> Counters {
        let count = |f: fn(&GateAudit) -> bool| self.gates.iter().filter(|g| f(g)).count();
        let built = self.pieces.iter().filter(|p| p.built);
        let bays = self.shapes.iter().flat_map(|s| &s.bays).filter(|b| b.flagged && b.justified != Some(true)).count();
        let necks = self.shapes.iter().flat_map(|s| &s.necks).filter(|n| n.justified != Some(true)).count();
        Counters {
            w11: bays + necks,
            w11_bays: bays,
            w11_necks: necks,
            w11_sharp: self.shapes.iter().map(|s| s.sharp.len()).sum(),
            w12_bank_m: self.shapes.iter().map(|s| s.bank_m).sum(),
            i1_ungated: self.ungated.len(),
            i2_gate_problems: count(|g| !g.problems.is_empty()),
            gates: self.gates.len(),
            i4_deck_problems: self.decks.iter().filter(|d| !d.problems.is_empty()).count(),
            decks: self.decks.len(),
            i5_islands: self.pieces.len(),
            i5_islands_over_150m: self.pieces.iter().filter(|p| p.length_m >= STUB).count(),
            i6_wall_ends_serving_nothing: self.wall_ends.iter().filter(|w| !w.serves_block).count(),
            i6_main_road_ends_at_wall: self.wall_ends.iter().filter(|w| w.main_road).count(),
            i7_close_gates: self.close_gates.len(),
            w2_ungated: self.ungated.len(),
            w3_no_street: count(GateAudit::no_street),
            w3_stub: count(|g| g.stub() && !g.noted("W3")),
            w3_stub_excepted: count(|g| g.stub() && g.noted("W3")),
            w7_excepted: self.decks.iter().filter(|d| !d.problems.is_empty() && d.excepted.is_some()).count(),
            w9_excepted: self.wall_ends.iter().filter(|w| w.main_road && w.excepted.is_some()).count(),
            w10_excepted: count(|g| g.oblique() && g.noted("W10")),
            w8_near_uncrossed: count(|g| g.opening() && g.moat_near && g.moat_crossing.is_none()),
            w3_pocket: count(GateAudit::pocket),
            w4_land_gates: self.budgets.iter().map(|b| b.land_gates).sum(),
            w4_plain: self.budgets.iter().map(|b| b.plain).sum(),
            w4_over: self.budgets.iter().filter_map(|b| b.budget.map(|n| b.land_gates.saturating_sub(n))).sum(),
            w4_unrecorded: self.budgets.iter().filter_map(|b| b.budget.map(|n| b.land_gates.saturating_sub(n + b.posterns + b.reach_or_user + b.excepted))).sum(),
            gates_silent_open: self.budgets.iter().map(|b| b.silent[0]).sum(),
            gates_silent_close: self.budgets.iter().map(|b| b.silent[1]).sum(),
            gates_silent_move: self.budgets.iter().map(|b| b.silent[2]).sum(),
            w5_close_gates: self.close_gates.iter().filter(|c| !c.passage_end && !c.placed).count(),
            w6_pieces: self.pieces.len(),
            w6_over_150m: self.pieces.iter().filter(|p| p.length_m >= STUB).count(),
            w6_built: built.clone().count(),
            w6_built_m: built.map(|p| p.length_m).sum(),
            w7_decks: self.decks.iter().filter(|d| !d.problems.is_empty() && d.excepted.is_none()).count(),
            w8_uncrossed: count(GateAudit::uncrossed),
            w9_serving_nothing: self.wall_ends.iter().filter(|w| !w.serves_block).count(),
            w9_main_road_ends: self.wall_ends.iter().filter(|w| w.main_road && w.excepted.is_none()).count(),
            w10_oblique_gates: count(|g| g.oblique() && !g.noted("W10")),
            s1_stubs: self.stubs.len(),
            s2_acute: self.acute.len(),
            s2_parallel: self.parallel.len(),
            s3_regional_ends: self.regional_ends.len(),
            s4_vees: self.vees.len(),
            s5_water_ends: self.water_ends.len(),
        }
    }
}

// ---- geometry (the script's, to keep its results) ----

fn dist(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}
pub(super) fn seg_dist(p: Point, a: Point, b: Point) -> f64 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let l2 = dx * dx + dy * dy;
    let t = if l2 == 0.0 { 0.0 } else { (((p.x - a.x) * dx + (p.y - a.y) * dy) / l2).clamp(0.0, 1.0) };
    (p.x - a.x - t * dx).hypot(p.y - a.y - t * dy)
}
fn seg_hit(a: Point, b: Point, c: Point, d: Point) -> Option<Point> {
    let (rx, ry) = (b.x - a.x, b.y - a.y);
    let (sx, sy) = (d.x - c.x, d.y - c.y);
    let den = rx * sy - ry * sx;
    if den.abs() < 1e-12 {
        return None;
    }
    let t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
    let u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
    ((0.0..=1.0).contains(&t) && (0.0..=1.0).contains(&u)).then(|| Point { x: a.x + t * rx, y: a.y + t * ry })
}
fn contains(ring: &[Point], p: Point) -> bool {
    let n = ring.len();
    let mut inside = false;
    for i in 0..n {
        let (a, b) = (ring[i], ring[(i + 1) % n]);
        if (a.y > p.y) != (b.y > p.y) && p.x < a.x + (p.y - a.y) / (b.y - a.y) * (b.x - a.x) {
            inside = !inside;
        }
    }
    inside
}
fn path_len(path: &[Point]) -> f64 {
    path.windows(2).map(|w| dist(w[0], w[1])).sum()
}
fn to_path(path: &[Point], p: Point) -> f64 {
    path.windows(2).map(|w| seg_dist(p, w[0], w[1])).fold(f64::INFINITY, f64::min)
}
fn lerp(a: Point, b: Point, t: f64) -> Point {
    Point { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}
/// Angle (°, 0–180) between two directions.
fn angle(u: (f64, f64), v: (f64, f64)) -> f64 {
    let n = u.0.hypot(u.1) * v.0.hypot(v.1);
    if n < 1e-12 {
        return 0.0;
    }
    ((u.0 * v.0 + u.1 * v.1) / n).clamp(-1.0, 1.0).acos().to_degrees()
}
fn dir(a: Point, b: Point) -> (f64, f64) {
    (b.x - a.x, b.y - a.y)
}
/// The point `len` m along `path` from `p` on segment `k` (`k`→`k+1`, or back towards 0), clamped at the end.
fn walk(path: &[Point], k: usize, p: Point, len: f64, forward: bool) -> Point {
    let (mut here, mut left) = (p, len);
    let mut next = if forward { k + 1 } else { k };
    loop {
        let q = path[next];
        let d = dist(here, q);
        if d >= left {
            return lerp(here, q, left / d.max(1e-12));
        }
        left -= d;
        here = q;
        if forward {
            if next + 1 >= path.len() {
                return here;
            }
            next += 1;
        } else {
            if next == 0 {
                return here;
            }
            next -= 1;
        }
    }
}
/// As `walk` on a closed ring (`ring` without its closing vertex), never stopping.
fn walk_ring(ring: &[Point], k: usize, p: Point, len: f64, forward: bool) -> Point {
    let n = ring.len();
    let (mut here, mut left) = (p, len);
    let mut next = if forward { (k + 1) % n } else { k % n };
    for _ in 0..=n {
        let q = ring[next];
        let d = dist(here, q);
        if d >= left {
            return lerp(here, q, left / d.max(1e-12));
        }
        left -= d;
        here = q;
        next = if forward { (next + 1) % n } else { (next + n - 1) % n };
    }
    here
}

// ---- indices ----

/// Segments of a set of paths on a square grid: `(path, segment)` per cell.
struct SegmentGrid {
    cells: HashMap<(i64, i64), Vec<(usize, usize)>>,
}

fn cell(v: f64) -> i64 {
    (v / CELL).floor() as i64
}

impl SegmentGrid {
    fn new<'a>(paths: impl Iterator<Item = &'a [Point]>) -> Self {
        let mut cells: HashMap<(i64, i64), Vec<(usize, usize)>> = HashMap::new();
        for (i, path) in paths.enumerate() {
            for (k, w) in path.windows(2).enumerate() {
                for x in cell(w[0].x.min(w[1].x) - 1.0)..=cell(w[0].x.max(w[1].x) + 1.0) {
                    for y in cell(w[0].y.min(w[1].y) - 1.0)..=cell(w[0].y.max(w[1].y) + 1.0) {
                        cells.entry((x, y)).or_default().push((i, k));
                    }
                }
            }
        }
        Self { cells }
    }

    /// `(path, segment)` pairs registered in the cells the box of `a`–`b` (± 1 m) meets, sorted.
    fn along(&self, a: Point, b: Point) -> Vec<(usize, usize)> {
        let mut out = vec![];
        for x in cell(a.x.min(b.x) - 1.0)..=cell(a.x.max(b.x) + 1.0) {
            for y in cell(a.y.min(b.y) - 1.0)..=cell(a.y.max(b.y) + 1.0) {
                out.extend(self.cells.get(&(x, y)).into_iter().flatten());
            }
        }
        out.sort_unstable();
        out.dedup();
        out
    }
}

/// The street list, its segment grid and its components.
struct Net<'a> {
    s: Vec<Line<'a>>,
    grid: SegmentGrid,
}

#[derive(Clone, Copy)]
struct Line<'a> {
    path: &'a [Point],
    role: &'a str,
    rank: usize,
    widths: &'a [f64],
}

impl Line<'_> {
    fn is(&self, roles: &[&str]) -> bool {
        roles.contains(&self.role)
    }
    fn half(&self) -> f64 {
        self.widths.first().copied().unwrap_or(4.0) * 0.5
    }
}

impl Net<'_> {
    /// Streets with a segment within `reach` (strictly) of `p`, sorted.
    fn near(&self, p: Point, reach: f64) -> Vec<usize> {
        let r = (reach / CELL).floor() as i64 + 1;
        let (cx, cy) = (cell(p.x), cell(p.y));
        let mut out = vec![];
        for x in cx - r..=cx + r {
            for y in cy - r..=cy + r {
                for &(i, k) in self.grid.cells.get(&(x, y)).into_iter().flatten() {
                    let path = self.s[i].path;
                    if seg_dist(p, path[k], path[k + 1]) < reach {
                        out.push(i);
                    }
                }
            }
        }
        out.sort_unstable();
        out.dedup();
        out
    }
    fn joined(&self, i: usize, p: Point, reach: f64) -> bool {
        self.near(p, reach).iter().any(|&j| j != i)
    }
    /// An end of street `i` that meets no other street and no inner vertex of its own.
    fn loose(&self, i: usize, p: Point) -> bool {
        let path = self.s[i].path;
        !self.joined(i, p, JOIN) && !path[1..path.len() - 1].iter().any(|&q| dist(q, p) < JOIN)
    }
}

/// A circuit: its curtain path, the ring (path without the closing vertex) banded for the inside test,
/// and the inside flag of every street vertex.
struct Wall<'a> {
    key: &'a str,
    path: &'a [Point],
    ring: &'a [Point],
    bands: HashMap<i64, Vec<usize>>,
    inside: Vec<Vec<bool>>,
}

impl<'a> Wall<'a> {
    fn new(key: &'a str, path: &'a [Point], net: &Net<'_>) -> Self {
        let ring = &path[..path.len() - 1];
        let n = ring.len();
        let mut bands: HashMap<i64, Vec<usize>> = HashMap::new();
        for i in 0..n {
            let (a, b) = (ring[i], ring[(i + 1) % n]);
            for band in (a.y.min(b.y) / BAND).floor() as i64..=(a.y.max(b.y) / BAND).floor() as i64 {
                bands.entry(band).or_default().push(i);
            }
        }
        let mut wall = Self { key, path, ring, bands, inside: vec![] };
        let inside = net.s.iter().map(|s| s.path.iter().map(|&p| wall.contains(p)).collect()).collect();
        wall.inside = inside;
        wall
    }
    fn contains(&self, p: Point) -> bool {
        let n = self.ring.len();
        let mut inside = false;
        for &i in self.bands.get(&((p.y / BAND).floor() as i64)).into_iter().flatten() {
            let (a, b) = (self.ring[i], self.ring[(i + 1) % n]);
            if (a.y > p.y) != (b.y > p.y) && p.x < a.x + (p.y - a.y) / (b.y - a.y) * (b.x - a.x) {
                inside = !inside;
            }
        }
        inside
    }
    /// Street `i` crosses the ring (two consecutive vertices on either side).
    fn crosses(&self, i: usize) -> bool {
        self.inside[i].windows(2).any(|w| w[0] != w[1])
    }
}

/// Blocks with their boxes, for the frontage test.
struct Fronts<'a> {
    rings: Vec<(&'a [Point], [f64; 4])>,
}

impl Fronts<'_> {
    fn fronted(&self, p: Point, reach: f64) -> bool {
        self.rings.iter().any(|&(r, b)| {
            !(p.x < b[0] - reach || p.x > b[2] + reach || p.y < b[1] - reach || p.y > b[3] + reach)
                && ((0..r.len()).map(|k| seg_dist(p, r[k], r[(k + 1) % r.len()])).fold(f64::INFINITY, f64::min) <= reach || contains(r, p))
        })
    }
}

/// The audit of `layout`. `roads` are the request's roads (the map's regional network), `population` the
/// site's (gate budget, W4); `surface`, when given, limits S4 to gentle ground.
pub fn wall_audit(layout: &Layout, roads: &[Street], population: u32, surface: Option<Surface<'_>>) -> WallAudit {
    let layout_streets = layout.streets.iter().filter(|s| s.path.len() >= 2).map(|s| Line { path: &s.path, role: &s.role, rank: s.rank, widths: &s.widths });
    let request = roads.iter().filter(|r| r.path.len() >= 2).map(|r| Line { path: &r.path, role: "request", rank: 9, widths: &[] });
    let s: Vec<Line<'_>> = layout_streets.chain(request).collect();
    let grid = SegmentGrid::new(s.iter().map(|l| l.path));
    let net = Net { s, grid };
    let enclosures: Vec<_> = layout.enclosures.iter().filter(|e| !e.style.is_empty() && e.path.len() >= 4).collect();
    let walls: Vec<Wall<'_>> = enclosures.iter().map(|e| Wall::new(&e.edit_key, &e.path, &net)).collect();
    let curtains = SegmentGrid::new(walls.iter().map(|w| w.path));
    let n = net.s.len();

    // Components: streets meeting at a vertex or a T (within JOIN); the main one holds the most layout street.
    let mut parent: Vec<usize> = (0..n).collect();
    fn find(parent: &mut [usize], mut i: usize) -> usize {
        while parent[i] != i {
            parent[i] = parent[parent[i]];
            i = parent[i];
        }
        i
    }
    // `touch[i][k]`: the other streets within JOIN of vertex `k` of street `i`.
    let touch: Vec<Vec<Vec<usize>>> = (0..n).map(|i| net.s[i].path.iter().map(|&p| net.near(p, JOIN).into_iter().filter(|&j| j != i).collect()).collect()).collect();
    for i in 0..n {
        for &j in touch[i].iter().flatten() {
            let (a, b) = (find(&mut parent, i), find(&mut parent, j));
            if a != b {
                parent[a] = b;
            }
        }
    }
    let comp: Vec<usize> = (0..n).map(|i| find(&mut parent, i)).collect();
    let mut order: Vec<usize> = vec![];
    let mut length: HashMap<usize, f64> = HashMap::new();
    for (i, l) in net.s.iter().enumerate() {
        if !length.contains_key(&comp[i]) {
            order.push(comp[i]);
        }
        *length.entry(comp[i]).or_default() += if l.role == "request" { 0.0 } else { path_len(l.path) };
    }
    // The first component of greatest length, as Python's `max` over the dict.
    let main = order.iter().copied().fold(None, |best: Option<usize>, c| match best {
        Some(b) if length[&b] >= length[&c] => Some(b),
        _ => Some(c),
    });

    let near_gate = |p: Point, r: f64| {
        enclosures.iter().any(|e| e.gates.iter().any(|&q| dist(q, p) < r) || e.gatehouses.iter().any(|gh| seg_dist(p, gh.passage[0], gh.passage[1]) < r))
    };
    let inside_any = |p: Point| walls.iter().any(|w| w.contains(p));
    let to_wall = |p: Point| walls.iter().map(|w| to_path(w.path, p)).fold(1e9, f64::min);
    let mut out = WallAudit { streets: n, walls: walls.len(), components: order.len(), main_length_m: main.map_or(0.0, |m| length[&m]).round(), ..Default::default() };

    // W2: use the same physical openings and street widths as the wall cuts.
    let openings: Vec<_> = enclosures.iter().map(|e| CurtainOpenings::new(e)).collect();
    for (i, l) in net.s.iter().enumerate().filter(|(_, l)| !l.is(&["wall-lane", "request"]) && !l.is(&WATERSIDE) && !l.is(&["bridge", "ford"])) {
        for (k, w) in l.path.windows(2).enumerate() {
            for (e, c) in curtains.along(w[0], w[1]) {
                let path = walls[e].path;
                if let Some(x) = seg_hit(w[0], w[1], path[c], path[c + 1])
                    && !(l.role == "causeway" && surface.is_some_and(|s| s.wet(x)))
                    && !openings[e].water_at(c, path[c], x)
                    && openings[e].fitting_gate(c, path[c], x, l.path, l.widths, k).is_none()
                    && ![(k == 0, w[0]), (k + 2 == l.path.len(), w[1])].into_iter()
                        .any(|(end, p)| end && dist(p, x) < JOIN && net.loose(i, p))
                    && out.ungated.iter().all(|u| dist(Point { x: u.at[0], y: u.at[1] }, x) > 4.0)
                {
                    out.ungated.push(Ungated { role: l.role.into(), wall: walls[e].key.into(), at: [x.x, x.y] });
                }
            }
        }
    }
    for u in &mut out.ungated {
        u.at = [u.at[0].round(), u.at[1].round()];
    }

    // W3, W8, W10: the gates.
    for (wi, (e, wall)) in enclosures.iter().zip(&walls).enumerate() {
        let moat = e.moat.as_ref();
        let water = |gi: usize| e.gatehouses.iter().any(|gh| gh.gate == gi && matches!(gh.kind.as_str(), "water" | "shore"));
        let passage_ends: Vec<Point> = e.gatehouses.iter().filter(|gh| matches!(gh.kind.as_str(), "water" | "shore")).flat_map(|gh| gh.passage).collect();
        let silent = |change: &str| e.gate_records.iter().flat_map(|r| &r.history).filter(|h| h.change == change && h.reason == SILENT).count();
        let mut budget = GateBudget {
            wall: e.edit_key.clone(), land_gates: 0, plain: 0, budget: (!(e.purpose.is_empty() && population < VILLAGE)).then(|| gate_budget(population, &e.purpose, &e.style)),
            posterns: 0, reach_or_user: 0, excepted: 0, silent: [silent("open"), silent("close"), silent("move")],
        };
        let ahead = super::derive::bands_ahead(e);
        for (gi, &q) in e.gates.iter().enumerate() {
            let house = e.gatehouses.iter().find(|gh| gh.gate == gi);
            let kind = house.map_or("plain", |gh| gh.kind.as_str()).to_string();
            let record = record_at(e, q);
            let class = if water(gi) {
                GateClass::Water
            } else if house.is_none() && passage_ends.iter().any(|&p| dist(p, q) < PASSAGE_END) {
                GateClass::PassageEnd
            } else {
                GateClass::Land
            };
            let mut rec = GateAudit {
                wall: e.edit_key.clone(), gate: gi, at: at(q), id: record.map(|r| r.id), origin: record.map(|r| r.origin), reason: record.map_or(String::new(), |r| r.reason.clone()),
                kind, class, through: vec![], ends_inside: vec![], ends_outside: vec![], outside_m: 0.0,
                reaches_regional: false, reaches_other_gate: false, moat_in_front: false, moat_near: false, moat_crossing: None, angle_deg: None, problems: vec![],
                excepted: e.wall_notes.iter().filter(|n| dist(n.at, q) < 2.0).map(|n| (n.rule.clone(), n.reason.clone())).collect(),
            };
            if class == GateClass::Water {
                out.gates.push(rec);
                continue;
            }
            if class == GateClass::Land {
                budget.land_gates += 1;
                budget.plain += usize::from(house.is_none());
                match record {
                    Some(r) if r.kind == GateKind::Postern => budget.posterns += 1,
                    Some(r) if matches!(r.origin, GateOrigin::Reach | GateOrigin::User) => budget.reach_or_user += 1,
                    Some(r) if !r.reason.is_empty() => budget.excepted += 1,
                    _ => {}
                }
            }
            let ins = &wall.inside;
            // Streets through: a segment with its ends on either side of the ring, within THROUGH of the gate.
            let mut through = vec![];
            let mut angle_deg: Option<f64> = None;
            for i in net.near(q, THROUGH) {
                let l = net.s[i];
                if l.is(&["wall-lane", "request"]) {
                    continue;
                }
                if let Some(k) = (0..l.path.len() - 1).find(|&k| ins[i][k] != ins[i][k + 1] && seg_dist(q, l.path[k], l.path[k + 1]) < THROUGH) {
                    through.push(i);
                    // W10: the street and the curtain over GATE_ARM each side of their crossing.
                    let hit = curtains.along(l.path[k], l.path[k + 1]).into_iter().filter(|&(w, _)| w == wi).find_map(|(_, c)| seg_hit(l.path[k], l.path[k + 1], wall.path[c], wall.path[c + 1]).map(|x| (c, x)));
                    if let Some((c, x)) = hit {
                        let street = dir(walk(l.path, k, x, GATE_ARM, false), walk(l.path, k, x, GATE_ARM, true));
                        let c = c % wall.ring.len();
                        let curtain = dir(walk_ring(wall.ring, c, x, GATE_ARM, false), walk_ring(wall.ring, c, x, GATE_ARM, true));
                        let a = angle(street, curtain);
                        let a = a.min(180.0 - a);
                        angle_deg = Some(angle_deg.map_or(a, |b: f64| b.min(a)));
                    }
                }
            }
            rec.angle_deg = angle_deg.map(|a| a.round());
            let mut roles: Vec<String> = through.iter().map(|&i| net.s[i].role.to_string()).collect();
            roles.sort();
            roles.dedup();
            rec.through = roles;
            // Loose ends stopping at the gate, by side.
            for i in net.near(q, ENDS_AT_GATE) {
                let l = net.s[i];
                if l.is(&["wall-lane", "request"]) || through.contains(&i) {
                    continue;
                }
                let m = l.path.len();
                for (p, body) in [(l.path[0], 1), (l.path[m - 1], m - 2)] {
                    if dist(p, q) < ENDS_AT_GATE && net.loose(i, p) {
                        (if ins[i][body] { &mut rec.ends_inside } else { &mut rec.ends_outside }).push(l.role.to_string());
                    }
                }
            }
            // Walk outside from the gate over streets that never enter the circuit again.
            let mut seen: HashSet<usize> = through.iter().copied().collect();
            let mut frontier = through.clone();
            let (mut outside, mut regional, mut other_gate) = (0.0, false, false);
            while let Some(i) = frontier.pop() {
                let l = net.s[i];
                if l.role == "regional" {
                    regional = true;
                }
                if l.role == "request" {
                    regional = true;
                    continue;
                }
                outside += l.path.windows(2).zip(ins[i].windows(2)).filter(|(_, f)| !f[0] && !f[1]).map(|(w, _)| dist(w[0], w[1])).sum::<f64>();
                for k in 0..l.path.len() {
                    if ins[i][k] {
                        continue;
                    }
                    for &j in &touch[i][k] {
                        if seen.contains(&j) {
                            continue;
                        }
                        if net.s[j].role == "request" {
                            regional = true;
                            seen.insert(j);
                            continue;
                        }
                        if wall.crosses(j) {
                            other_gate = true;
                            continue;
                        }
                        if ins[j].iter().any(|&f| f) {
                            continue;
                        }
                        seen.insert(j);
                        frontier.push(j);
                    }
                }
            }
            rec.outside_m = outside.round();
            rec.reaches_regional = regional;
            rec.reaches_other_gate = other_gate;
            // A moat run in front of the gate, and its crossing record.
            let width = moat.map_or(0.0, |m| m.width_m);
            rec.moat_near = moat.is_some_and(|m| m.runs.iter().any(|run| run.inner.iter().map(|&p| dist(q, p)).fold(1e9, f64::min) < (2.5 * width).max(20.0)));
            rec.moat_in_front = ahead.iter().any(|&(g, band)| g == gi && band);
            rec.moat_crossing = moat.and_then(|m| m.crossings.iter().find(|c| c.gate == Some(gi)).map(|c| c.kind.clone()));
            let led = regional || other_gate;
            if through.is_empty() {
                rec.problems.push("no street through".into());
            } else if !led && outside < STUB {
                rec.problems.push(format!("outside dead end ({} m)", outside.round()));
            } else if !led {
                rec.problems.push(format!("outside island ({} m, no regional road, no other gate)", outside.round()));
            }
            if rec.moat_in_front && rec.moat_crossing.is_none() {
                rec.problems.push("opens on the moat without a crossing".into());
            }
            out.gates.push(rec);
        }
        out.budgets.push(budget);
        // W5: land gates (passage ends included, flagged) nearer than GATE_GAP.
        let land: Vec<(usize, Point)> = e.gates.iter().copied().enumerate().filter(|&(gi, _)| !water(gi)).collect();
        for (a, &(ga, pa)) in land.iter().enumerate() {
            for &(gb, pb) in &land[a + 1..] {
                let d = dist(pa, pb);
                if d < GATE_GAP {
                    let end = |gi: usize| out.gates.iter().any(|g| g.wall == e.edit_key && g.gate == gi && g.class == GateClass::PassageEnd);
                    let passage_end = end(ga) || end(gb);
                    let placed = super::gates::placed(e, pa) && super::gates::placed(e, pb);
                    out.close_gates.push(ClosePair { wall: e.edit_key.clone(), gates: [ga, gb], m: d.round(), at: at(pa), passage_end, placed });
                }
            }
        }
    }

    // W7: decks.
    for (i, l) in net.s.iter().enumerate() {
        if !l.is(&DECK) {
            continue;
        }
        let (first, last) = (l.path[0], l.path[l.path.len() - 1]);
        let noted = layout.enclosures.iter().flat_map(|e| &e.wall_notes).find(|n| n.rule == "W7" && (dist(n.at, first) < 3.0 || dist(n.at, last) < 3.0)).map(|n| n.reason.clone());
        let mut rec = DeckAudit { role: l.role.into(), from: at(first), to: at(last), m: path_len(l.path).round(), problems: vec![], near_wall: false, excepted: noted };
        for (p, others) in [(first, &touch[i][0]), (last, &touch[i][l.path.len() - 1])] {
            if others.is_empty() {
                rec.problems.push(format!("loose end at ({},{})", p.x.round(), p.y.round()));
                continue;
            }
            // What the deck lands on must lead on: walk at most DECK_WALK m from the landing, without the deck.
            let mut seen: HashSet<usize> = HashSet::from([i]);
            let mut frontier = others.clone();
            let mut total = 0.0;
            while let Some(j) = frontier.pop() {
                if !seen.insert(j) {
                    continue;
                }
                total += path_len(net.s[j].path);
                if total > DECK_WALK {
                    break;
                }
                frontier.extend(touch[j].iter().flatten().copied().filter(|k| !seen.contains(k)));
            }
            if total <= DECK_DEAD_END {
                rec.problems.push(format!("lands on a dead end of {} m at ({},{})", total.round(), p.x.round(), p.y.round()));
            } else if total <= DECK_WALK && Some(comp[i]) != main {
                rec.problems.push(format!("lands on an island of {} m at ({},{})", total.round(), p.x.round(), p.y.round()));
            }
        }
        if Some(comp[i]) != main {
            rec.problems.push("not on the main network".into());
        }
        rec.near_wall = !walls.is_empty() && to_wall(first).min(to_wall(last)) < 40.0;
        out.decks.push(rec);
    }

    // W6: pieces off the main network.
    let fronts = Fronts {
        rings: layout
            .blocks
            .iter()
            .map(|b| b.shape.outer.as_slice())
            .filter(|r| r.len() >= 3)
            .map(|r| (r, r.iter().fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |b, p| [b[0].min(p.x), b[1].min(p.y), b[2].max(p.x), b[3].max(p.y)])))
            .collect(),
    };
    let mut pieces: HashMap<usize, Vec<usize>> = HashMap::new();
    for i in 0..n {
        pieces.entry(comp[i]).or_default().push(i);
    }
    for r in &order {
        if Some(*r) == main {
            continue;
        }
        let members: Vec<usize> = pieces[r].iter().copied().filter(|&i| net.s[i].role != "request").collect();
        if members.is_empty() || members.iter().all(|&i| net.s[i].is(&WATERSIDE)) {
            continue;
        }
        let pts: Vec<Point> = members.iter().flat_map(|&i| net.s[i].path.iter().copied()).collect();
        let c = Point { x: pts.iter().map(|p| p.x).sum::<f64>() / pts.len() as f64, y: pts.iter().map(|p| p.y).sum::<f64>() / pts.len() as f64 };
        let mut roles = std::collections::BTreeMap::new();
        for &i in &members {
            *roles.entry(net.s[i].role.to_string()).or_insert(0) += 1;
        }
        let built = members.iter().any(|&i| {
            let l = net.s[i];
            l.path.windows(2).any(|w| [w[0], lerp(w[0], w[1], 0.5), w[1]].into_iter().any(|p| fronts.fronted(p, l.half() + FRONTAGE)))
        });
        out.pieces.push(Piece {
            length_m: length[r].round(), streets: members.len(), at: at(c), inside: inside_any(c), to_wall_m: pts.iter().map(|&p| to_wall(p)).fold(1e9, f64::min).round(),
            roles, regional: pieces[r].iter().any(|&i| net.s[i].is(&["regional", "request"])), built,
        });
    }
    out.pieces.sort_by(|a, b| b.length_m.total_cmp(&a.length_m));

    // W9: loose ends near a curtain away from gates, and whether they serve frontage.
    for (i, l) in net.s.iter().enumerate() {
        if l.is(&DECK) || l.is(&WATERSIDE) || l.is(&["wall-lane", "request"]) {
            continue;
        }
        let reversed: Vec<Point> = l.path.iter().rev().copied().collect();
        for (p, rest) in [(l.path[0], l.path), (l.path[l.path.len() - 1], reversed.as_slice())] {
            if !net.loose(i, p) || near_gate(p, 12.0) {
                continue;
            }
            let d = to_wall(p);
            if d > WALL_END + 3.0 {
                continue;
            }
            let reach = l.half() + FRONTAGE;
            let mut serves = false;
            let mut walked = 0.0;
            for w in rest.windows(2) {
                let len = dist(w[0], w[1]);
                let steps = (len / 2.0).ceil().max(1.0) as usize;
                for m in 0..=steps {
                    let t = m as f64 / steps as f64;
                    if walked + len * t > SERVED {
                        break;
                    }
                    if fronts.fronted(lerp(w[0], w[1], t), reach) {
                        serves = true;
                        break;
                    }
                }
                walked += len;
                if serves || walked > SERVED {
                    break;
                }
            }
            let main_road = l.rank <= 1 || l.is(&["regional", "approach", "outbound"]);
            out.wall_ends.push(WallEnd { role: l.role.into(), rank: l.rank, at: at(p), inside: inside_any(p), to_wall_m: d.round(), serves_block: serves, main_road, excepted: layout.enclosures.iter().flat_map(|e| &e.wall_notes).find(|n| n.rule == "W9" && dist(n.at, p) < 3.0).map(|n| n.reason.clone()) });
        }
    }

    street_counters(&net, layout, &near_gate, surface, &mut out);
    if let Some(surface) = surface {
        water_ends(&net, surface, &mut out);
    }
    // Built land: a bay holding it is walled in across steep ground (`pockets::kept_by_nature`).
    let built: Vec<Shape> = layout.blocks.iter().filter(|b| b.kind == "block").map(|b| b.shape.clone()).collect();
    // A designed precinct (a fort or garrison plan, `defend_precinct`) keeps the re-entrants of its plan.
    let designed = |e: &crate::urban::Enclosure| matches!(e.purpose.as_str(), "castle" | "urban-garrison") && e.edit_key.starts_with(&format!("{}-", e.purpose));
    out.shapes = walls.iter().zip(&enclosures).map(|(w, e)| wall_shape(w, surface, &built, designed(e))).collect();
    if let Some(surface) = surface {
        for (shape, wall) in out.shapes.iter_mut().zip(&walls) {
            shape.bank_m = framed_bank(wall, &walls, surface);
        }
    }
    out
}

/// W12 on one circuit: the length (m) of its curtain that frames a river with a walled far bank.
fn framed_bank(wall: &Wall<'_>, walls: &[Wall<'_>], surface: Surface<'_>) -> f64 {
    let ring = wall.ring;
    let n = ring.len();
    let orient = ring_area(ring).signum();
    let river = |p: Point| surface.wet(p) && !surface.solid(p) && surface.classify_water(p) == 3;
    let mut framed = 0.0;
    for k in 0..n {
        let (a, b) = (ring[k], ring[(k + 1) % n]);
        let len = dist(a, b);
        if len < 1e-9 {
            continue;
        }
        let t = dir(a, b);
        let out = (t.1 * orient, -t.0 * orient);
        let beyond = |p: Point, d: f64| Point { x: p.x + out.0 * d, y: p.y + out.1 * d };
        let steps = (len / BANK_STEP).ceil().max(1.0) as usize;
        for m in 0..steps {
            let p = lerp(a, b, (m as f64 + 0.5) / steps as f64);
            if surface.wet(p) {
                continue;
            }
            let Some(bank) = (1..=5).map(|r| BANK_REACH * f64::from(r) / 5.0).find(|&d| river(beyond(p, d))) else { continue };
            let far = (1..).map(|r| bank + BANK_STEP * f64::from(r)).take_while(|&d| d <= FRAME_REACH).find(|&d| !surface.wet(beyond(p, d)));
            let walled = |d: f64| (1..=6).any(|r| walls.iter().any(|w| w.contains(beyond(p, d + FAR_BANK * f64::from(r) / 6.0))));
            if far.is_some_and(walled) {
                framed += len / steps as f64;
            }
        }
    }
    framed.round()
}

/// Ring vertex indices on the convex hull (monotone chain), counter-clockwise.
pub(super) fn hull(pts: &[Point]) -> Vec<usize> {
    let mut idx: Vec<usize> = (0..pts.len()).collect();
    idx.sort_by(|&a, &b| pts[a].x.total_cmp(&pts[b].x).then(pts[a].y.total_cmp(&pts[b].y)));
    let cross = |o: usize, a: usize, b: usize| (pts[a].x - pts[o].x) * (pts[b].y - pts[o].y) - (pts[a].y - pts[o].y) * (pts[b].x - pts[o].x);
    let mut h: Vec<usize> = vec![];
    for upper in [false, true] {
        let start = h.len();
        let order: Vec<usize> = if upper { idx.iter().rev().copied().collect() } else { idx.clone() };
        for i in order {
            while h.len() >= start + 2 && cross(h[h.len() - 2], h[h.len() - 1], i) <= 0.0 {
                h.pop();
            }
            h.push(i);
        }
        h.pop();
    }
    h
}

fn ring_len(r: &[Point]) -> f64 {
    (0..r.len()).map(|k| dist(r[k], r[(k + 1) % r.len()])).sum()
}
fn ring_area(r: &[Point]) -> f64 {
    (0..r.len()).map(|k| { let (a, b) = (r[k], r[(k + 1) % r.len()]); a.x * b.y - b.x * a.y }).sum::<f64>() * 0.5
}

/// W11 on one circuit (W12, `bank_m`, is filled by `framed_bank`).
fn wall_shape(wall: &Wall<'_>, surface: Option<Surface<'_>>, built: &[Shape], designed: bool) -> WallShape {
    let ring = wall.ring;
    let n = ring.len();
    let h = hull(ring);
    let hull_pts: Vec<Point> = h.iter().map(|&i| ring[i]).collect();
    let area = ring_area(ring);
    let mut shape = WallShape {
        wall: wall.key.into(),
        perimeter_ratio: (ring_len(ring) / ring_len(&hull_pts).max(1e-9) * 1000.0).round() / 1000.0,
        area_ratio: (area.abs() / ring_area(&hull_pts).abs().max(1e-9) * 1000.0).round() / 1000.0,
        bays: vec![],
        necks: vec![],
        sharp: vec![],
        bank_m: 0.0,
    };
    // Bays: the ring between two consecutive hull vertices (in ring order) with vertices off the hull.
    let mut on: Vec<usize> = h.clone();
    on.sort_unstable();
    on.dedup();
    if on.len() >= 3 {
        for t in 0..on.len() {
            let (a, b) = (on[t], if t + 1 < on.len() { on[t + 1] } else { on[0] + n });
            if b - a < 2 {
                continue;
            }
            let (pa, pb) = (ring[a], ring[b % n]);
            let mouth = dist(pa, pb);
            let depth = (a + 1..b).map(|k| seg_dist(ring[k % n], pa, pb)).fold(0.0, f64::max);
            let ratio = depth / mouth.max(1e-9);
            let flagged = depth > BAY_DEPTH && ratio > BAY_RATIO;
            if depth <= BAY_DEPTH {
                continue;
            }
            let chain: Vec<Point> = (a..=b).map(|k| ring[k % n]).collect();
            let justified = if designed { Some(true) } else { surface.map(|s| kept_by_nature(&chain, false, area.abs(), s, built)) };
            shape.bays.push(Bay { at: at(lerp(pa, pb, 0.5)), depth_m: depth.round(), mouth_m: mouth.round(), ratio: (ratio * 100.0).round() / 100.0, flagged, justified });
        }
    }
    // Necks: the curtain resampled, pairs on a grid of NECK_GAP cells, the narrowest first.
    let mut samples: Vec<(Point, f64)> = vec![];
    // The position (m) along the curtain of every vertex.
    let mut stations: Vec<f64> = Vec::with_capacity(n);
    let mut s = 0.0;
    for k in 0..n {
        stations.push(s);
        let (a, b) = (ring[k], ring[(k + 1) % n]);
        let len = dist(a, b);
        let steps = (len / NECK_STEP).ceil().max(1.0) as usize;
        for m in 0..steps {
            let t = m as f64 / steps as f64;
            samples.push((lerp(a, b, t), s + len * t));
        }
        s += len;
    }
    let perimeter = s;
    let key = |p: Point| ((p.x / NECK_GAP).floor() as i64, (p.y / NECK_GAP).floor() as i64);
    let mut cells: HashMap<(i64, i64), Vec<usize>> = HashMap::new();
    for (i, &(p, _)) in samples.iter().enumerate() {
        cells.entry(key(p)).or_default().push(i);
    }
    let mut pairs = vec![];
    for (i, &(p, sp)) in samples.iter().enumerate() {
        let (cx, cy) = key(p);
        for x in cx - 1..=cx + 1 {
            for y in cy - 1..=cy + 1 {
                for &j in cells.get(&(x, y)).into_iter().flatten() {
                    let (q, sq) = samples[j];
                    let gap = dist(p, q);
                    let along = (sq - sp).abs().min(perimeter - (sq - sp).abs());
                    if j > i && gap < NECK_GAP && along > NECK_RATIO * gap {
                        // The shorter arc between the two points: (start, length) along the curtain.
                        let d = (sq - sp).rem_euclid(perimeter);
                        let (arc, ends) = if d <= perimeter * 0.5 { ((sp, d), (p, q)) } else { ((sq, perimeter - d), (q, p)) };
                        pairs.push((gap, p, q, arc, ends));
                    }
                }
            }
        }
    }
    // One neck per pinch: the narrowest pair; a pair whose arc nests with a kept one's (deeper in the same
    // corridor) or whose ends lie within NECK_SAME m of a kept one's is the same neck.
    pairs.sort_by(|a, b| a.0.total_cmp(&b.0));
    let nested = |a: (f64, f64), b: (f64, f64)| (b.0 - a.0).rem_euclid(perimeter) + b.1 <= a.1 + 1e-6;
    let mut kept: Vec<(Point, Point, (f64, f64))> = vec![];
    let orient = area.signum();
    for (gap, p, q, arc, (first, last)) in pairs {
        let same = |&(u, v, k): &(Point, Point, (f64, f64))| {
            nested(k, arc) || nested(arc, k) || (dist(u, p) < NECK_SAME && dist(v, q) < NECK_SAME) || (dist(u, q) < NECK_SAME && dist(v, p) < NECK_SAME)
        };
        if !kept.iter().any(same) {
            kept.push((p, q, arc));
            // The stretch of curtain between the two points, from the one where the arc starts: is it land
            // (a lobe) or a bay, and does the curtain keep it as a natural defence?
            let mut inner: Vec<(f64, Point)> = (0..n).map(|k| ((stations[k] - arc.0).rem_euclid(perimeter), ring[k])).filter(|&(o, _)| o > 0.0 && o < arc.1).collect();
            inner.sort_by(|x, y| x.0.total_cmp(&y.0));
            let chain: Vec<Point> = std::iter::once(first).chain(inner.into_iter().map(|(_, v)| v)).chain(std::iter::once(last)).collect();
            let lobe = ring_area(&chain) * orient > 0.0;
            let justified = if designed { Some(true) } else { surface.filter(|_| chain.len() >= 3).map(|s| kept_by_nature(&chain, lobe, area.abs(), s, built)) };
            shape.necks.push(Neck { a: at(p), b: at(q), gap_m: gap.round(), along_m: arc.1.round(), lobe, justified });
        }
    }
    // Sharp re-entrant corners: a turn against the ring's orientation, over SHARP_ARM m each side.
    let mut last: Option<Point> = None;
    for k in 0..n {
        let p = ring[k];
        if last.is_some_and(|q| dist(q, p) < SHARP_ARM) {
            continue;
        }
        let (u, v) = (dir(walk_ring(ring, k, p, SHARP_ARM, false), p), dir(p, walk_ring(ring, k, p, SHARP_ARM, true)));
        let turn = angle(u, v);
        if turn > SHARP_TURN && (u.0 * v.1 - u.1 * v.0) * orient < 0.0 {
            shape.sharp.push(Finding { role: "curtain".into(), at: at(p), value: turn.round() });
            last = Some(p);
        }
    }
    shape
}

/// S1–S4 on the layout streets (the request's roads only join).
fn street_counters(net: &Net<'_>, layout: &Layout, near_gate: &dyn Fn(Point, f64) -> bool, surface: Option<Surface<'_>>, out: &mut WallAudit) {
    let ordinary = |l: &Line<'_>| !l.is(&DECK) && !l.is(&WATERSIDE) && !l.is(&["wall-lane", "request"]);
    // S1: a loose end whose street meets another within OVERSHOOT m (samples every metre).
    for (i, l) in net.s.iter().enumerate().filter(|(_, l)| ordinary(l)) {
        let m = l.path.len();
        for (p, k, forward) in [(l.path[0], 0, true), (l.path[m - 1], m - 2, false)] {
            if !net.loose(i, p) {
                continue;
            }
            let junction = (1..=OVERSHOOT as usize).map(|s| s as f64).find(|&s| net.joined(i, walk(l.path, k, p, s, forward), JOIN));
            if let Some(s) = junction
                && s < path_len(l.path)
            {
                out.stubs.push(Finding { role: l.role.into(), at: at(p), value: s });
            }
        }
    }
    // S2a: two branches leaving one junction at less than ACUTE degrees. A branch starts at a street end
    // that meets another street; the other street leaves the same point towards one or both of its ends.
    let mut pairs: HashSet<(usize, usize)> = HashSet::new();
    let branch = |path: &[Point], k: usize, p: Point, forward: bool| dir(p, walk(path, k, p, BRANCH, forward));
    for (i, l) in net.s.iter().enumerate().filter(|(_, l)| l.role != "request") {
        let m = l.path.len();
        for (p, k, forward) in [(l.path[0], 0, true), (l.path[m - 1], m - 2, false)] {
            let u = branch(l.path, k, p, forward);
            for j in net.near(p, JOIN) {
                let o = net.s[j];
                if j == i || o.role == "request" || pairs.contains(&(i.min(j), i.max(j))) {
                    continue;
                }
                // The segment of `o` nearest `p`, and its branches from there.
                let Some(c) = nearest_segment(o.path, p) else { continue };
                let foot = nearest_on(p, o.path[c], o.path[c + 1]);
                let mut ways = vec![];
                if dist(foot, o.path[o.path.len() - 1]) > JOIN {
                    ways.push(branch(o.path, c, foot, true));
                }
                if dist(foot, o.path[0]) > JOIN {
                    ways.push(branch(o.path, c, foot, false));
                }
                if let Some(a) = ways.iter().map(|&v| angle(u, v)).filter(|a| *a < ACUTE).reduce(f64::min) {
                    pairs.insert((i.min(j), i.max(j)));
                    out.acute.push(Finding { role: format!("{}/{}", l.role, o.role), at: at(p), value: a.round() });
                }
            }
        }
    }
    // S2b: streets running side by side, PARALLEL_GAP m apart or less over PARALLEL_RUN m (samples every
    // PARALLEL_STEP m, BRANCH m from either end).
    let mut beside: HashMap<(usize, usize), (f64, Point)> = HashMap::new();
    for (i, l) in net.s.iter().enumerate().filter(|(_, l)| ordinary(l)) {
        let mut walked = 0.0;
        let total = path_len(l.path);
        for w in l.path.windows(2) {
            let len = dist(w[0], w[1]);
            let mut s = (PARALLEL_STEP - walked % PARALLEL_STEP) % PARALLEL_STEP;
            while s < len {
                let along = walked + s;
                let p = lerp(w[0], w[1], s / len);
                s += PARALLEL_STEP;
                if along < BRANCH || total - along < BRANCH {
                    continue;
                }
                for j in net.near(p, PARALLEL_GAP) {
                    let o = net.s[j];
                    if j == i || !ordinary(&o) {
                        continue;
                    }
                    let Some(c) = nearest_segment(o.path, p) else { continue };
                    let a = angle(dir(w[0], w[1]), dir(o.path[c], o.path[c + 1]));
                    if a.min(180.0 - a) < PARALLEL_ANGLE {
                        let e = beside.entry((i, j)).or_insert((0.0, p));
                        e.0 += PARALLEL_STEP;
                    }
                }
            }
            walked += len;
        }
    }
    let mut parallel: Vec<((usize, usize), f64, Point)> = beside.iter().filter(|(_, v)| v.0 >= PARALLEL_RUN).map(|(&(i, j), v)| ((i.min(j), i.max(j)), v.0, v.1)).collect();
    parallel.sort_by(|a, b| a.0.cmp(&b.0).then(b.1.total_cmp(&a.1)));
    parallel.dedup_by_key(|p| p.0);
    out.parallel = parallel.into_iter().map(|((i, j), run, p)| Finding { role: format!("{}/{}", net.s[i].role, net.s[j].role), at: at(p), value: run }).collect();
    // S3: regional roads ending inside a quarter, away from a place, a gate and another regional road.
    let places: Vec<&[Point]> = layout.blocks.iter().filter(|b| b.kind == "place" && b.shape.outer.len() >= 3).map(|b| b.shape.outer.as_slice()).collect();
    let near_place = |p: Point| places.iter().any(|r| contains(r, p) || (0..r.len()).any(|k| seg_dist(p, r[k], r[(k + 1) % r.len()]) < REGIONAL_END));
    let in_town = |p: Point| layout.quarters.iter().any(|q| q.shape.outer.len() >= 3 && contains(&q.shape.outer, p));
    for (i, l) in net.s.iter().enumerate().filter(|(_, l)| l.role == "regional") {
        for p in [l.path[0], l.path[l.path.len() - 1]] {
            let regional_on = net.near(p, 2.0).into_iter().any(|j| j != i && net.s[j].is(&["regional", "request"]));
            if !regional_on && in_town(p) && !near_gate(p, REGIONAL_END) && !near_place(p) {
                out.regional_ends.push(Finding { role: l.role.into(), at: at(p), value: 0.0 });
            }
        }
    }
    // S4: an inner street folding into a V on gentle ground, away from junctions.
    let gentle = |p: Point| {
        surface.is_none_or(|s| {
            let dx = s.height_at(Point { x: p.x + 2.0, y: p.y }) - s.height_at(Point { x: p.x - 2.0, y: p.y });
            let dy = s.height_at(Point { x: p.x, y: p.y + 2.0 }) - s.height_at(Point { x: p.x, y: p.y - 2.0 });
            dx.hypot(dy) / 4.0 < VEE_GRADE
        })
    };
    for (i, l) in net.s.iter().enumerate().filter(|(_, l)| ordinary(l) && l.role != "regional") {
        let mut last: Option<Point> = None;
        for k in 1..l.path.len() - 1 {
            let p = l.path[k];
            if last.is_some_and(|q| dist(q, p) < VEE_ARM) {
                continue;
            }
            let a = angle(dir(walk(l.path, k - 1, p, VEE_ARM, false), p), dir(p, walk(l.path, k - 1, p, VEE_ARM, true)));
            if a > VEE_TURN && !net.joined(i, p, VEE_JUNCTION) && gentle(p) {
                out.vees.push(Finding { role: l.role.into(), at: at(p), value: a.round() });
                last = Some(p);
            }
        }
    }
}

/// S5: streets that stop at a bank (`WATER_AHEAD`, `WATER_DECK`).
fn water_ends(net: &Net<'_>, surface: Surface<'_>, out: &mut WallAudit) {
    let decks: Vec<Point> = net.s.iter().filter(|l| l.is(&DECK)).flat_map(|l| [l.path[0], l.path[l.path.len() - 1]]).collect();
    for (i, l) in net.s.iter().enumerate() {
        if l.is(&DECK) || l.is(&WATERSIDE) || l.is(&["wall-lane", "request"]) || l.rank > 2 {
            continue;
        }
        let m = l.path.len();
        for (p, q) in [(l.path[0], l.path[1]), (l.path[m - 1], l.path[m - 2])] {
            let d = dist(p, q);
            if d < 1e-6 || !net.loose(i, p) || surface.wet(p) || decks.iter().any(|&e| dist(e, p) < WATER_DECK) {
                continue;
            }
            let ahead = Point { x: p.x + (p.x - q.x) / d * WATER_AHEAD, y: p.y + (p.y - q.y) / d * WATER_AHEAD };
            if surface.wet(ahead) {
                out.water_ends.push(Finding { role: l.role.into(), at: at(p), value: l.rank as f64 });
            }
        }
    }
}

fn nearest_segment(path: &[Point], p: Point) -> Option<usize> {
    (0..path.len() - 1).min_by(|&a, &b| seg_dist(p, path[a], path[a + 1]).total_cmp(&seg_dist(p, path[b], path[b + 1])))
}

fn nearest_on(p: Point, a: Point, b: Point) -> Point {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let l2 = dx * dx + dy * dy;
    let t = if l2 == 0.0 { 0.0 } else { (((p.x - a.x) * dx + (p.y - a.y) * dy) / l2).clamp(0.0, 1.0) };
    lerp(a, b, t)
}

#[cfg(test)]
#[path = "wall_audit_tests.rs"]
mod tests;
