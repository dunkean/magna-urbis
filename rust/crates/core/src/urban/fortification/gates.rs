//! Gates with identity, origin and state (docs/WALLS_ROADS_AUDIT.md §6.1, lot 2).
//!
//! The wall plan gives every gate a record (`plan_records`): its id (the arc position on the trace it
//! was decided on), its kind, its origin and, beyond the budget, its reason. After the plan the gate set
//! is closed: a stage that opens or closes a gate says why (`opened`, `closed`), and `track`, run after
//! every stage that may touch the gates (`trace_gates`), matches the points of `Enclosure::gates` to the
//! open records. A gate moved along its stretch keeps its record (a `move`); any other change is written
//! down as `silent`, with the stage that made it, so the audit can count it.

use crate::urban::{Enclosure, GateChange, GateKind, GateOrigin, GateRecord, GateState, Layout, Point, geometry as g};
use crate::urban::types::GatePurpose;
use super::gate_budget::{Passage, STRAIGHT, plan_origin};
use super::geometry::dist;

/// A gate point within this distance (m) of an open record is that gate, moved with its stretch.
const MATCH: f64 = 40.0;
/// Under this (m) a gate has not moved.
const STILL: f64 = 0.5;
/// Reason of a change no stage declared.
pub(in super::super) const SILENT: &str = "silent";

/// Arc position (m) of `p` on the closed `path`.
fn arc(path: &[Point], p: Point) -> f64 {
    let mut run = 0.0;
    let mut best = (f64::INFINITY, 0.0);
    for w in path.windows(2) {
        let (d, _, foot) = g::distance(p, w[0], w[1]);
        if d < best.0 {
            best = (d, run + dist(w[0], foot));
        }
        run += dist(w[0], w[1]);
    }
    best.1
}

/// A new record of `e` for a gate at `at`, with an id no other record of `e` holds.
fn record(e: &Enclosure, others: &[GateRecord], at: Point, kind: GateKind, origin: GateOrigin, reason: &str) -> GateRecord {
    let mut id = arc(&e.path, at).round() as u32;
    while e.gate_records.iter().chain(others).any(|r| r.id == id) {
        id += 1;
    }
    GateRecord { id, at, kind, origin, state: GateState::Open, purpose: None, reason: reason.into(), history: vec![] }
}

/// Kind of the gate point `q` of `e` from its works: a water gatehouse, the far end of a water passage,
/// a postern gatehouse; else `fallback`.
fn kind_of(e: &Enclosure, q: Point, fallback: GateKind) -> GateKind {
    let i = e.gates.iter().position(|&p| dist(p, q) < 1e-6);
    let water = |kind: &str| matches!(kind, "water" | "shore");
    if e.gatehouses.iter().any(|gh| Some(gh.gate) == i && water(&gh.kind)) {
        GateKind::Water
    } else if e.gatehouses.iter().filter(|gh| water(&gh.kind)).flat_map(|gh| gh.passage).any(|p| dist(p, q) < 1.0) && !e.gatehouses.iter().any(|gh| Some(gh.gate) == i) {
        GateKind::PassageEnd
    } else if e.gatehouses.iter().any(|gh| Some(gh.gate) == i && gh.kind == "postern") {
        GateKind::Postern
    } else {
        fallback
    }
}

/// The records of the gates the wall plan gives the circuit `e`: each gate point takes the kind, origin
/// and reason of the kept passage it stands on (`gate_budget::plan_origin`); a wall edit's gates are the
/// user's.
pub(in super::super) fn plan_records(e: &mut Enclosure, kept: &[Passage], user: bool) {
    let mut records: Vec<GateRecord> = vec![];
    for &q in &e.gates {
        let passage = kept.iter().filter(|p| dist(p.at, q) < 8.0).min_by(|a, b| dist(a.at, q).total_cmp(&dist(b.at, q)));
        let (kind, origin, reason) = match passage {
            _ if user => (GateKind::Land, GateOrigin::User, ""),
            Some(p) => plan_origin(p),
            None => (GateKind::Land, GateOrigin::Budget, ""),
        };
        let r = record(e, &records, q, kind, origin, reason);
        records.push(r);
    }
    e.gate_records = records;
}

fn change(r: &mut GateRecord, change: &str, at: Point, stage: &str, reason: &str) {
    r.history.push(GateChange { change: change.into(), at, stage: stage.into(), reason: reason.into() });
}

/// Connect an originally planned land gate when development finally
/// reaches its outside. Keep its stable id and the reason it once closed.
pub(in crate::urban) fn resume(e: &mut Enclosure, index: usize, streets: &[crate::urban::Street]) {
    let record = &mut e.gate_records[index];
    let at = record.at;
    record.state = GateState::Open;
    change(record, "open", at, "growth", "the new district now serves both sides of the gate");
    e.gates.push(at);
    super::derive::cross_precinct(e, streets);
}

/// `stage` opened a gate of `e` at `at` (pushed on `e.gates` by the caller), for `reason`.
pub(in super::super) fn opened(e: &mut Enclosure, at: Point, origin: GateOrigin, stage: &str, reason: &str) {
    let mut r = record(e, &[], at, GateKind::Land, origin, reason);
    change(&mut r, "open", at, stage, reason);
    e.gate_records.push(r);
}

/// Open an automatic gate and record the destination which prompted it.
pub(super) fn connected(e: &mut Enclosure, at: Point, purpose: GatePurpose, stage: &str, reason: &str) {
    opened(e, at, GateOrigin::Connect, stage, reason);
    e.gate_records.last_mut().unwrap().purpose = Some(purpose);
}

/// A connection rejected on the final network does not open again on a restored wall source.
pub(super) fn retired_connection(e: &Enclosure, at: Point) -> bool {
    e.gate_records.iter().any(|r| {
        r.state == GateState::Closed
            && dist(r.at, at) < super::wall_index::tol::GATE_REACH
            && r.history.last().is_some_and(|change| match change.stage.as_str() {
                "close_dead_gates" => r.origin == GateOrigin::Connect,
                "share_suburb_access" | "share_regional_access" => true,
                _ => false,
            })
    })
}

/// `stage` moved the gate of `e` from `from` to `to` along its curtain, for `reason`.
pub(in super::super) fn moved(e: &mut Enclosure, from: Point, to: Point, stage: &str, reason: &str) {
    if let Some(r) = e.gate_records.iter_mut().filter(|r| r.state == GateState::Open && dist(r.at, from) < 2.0).min_by(|a, b| dist(a.at, from).total_cmp(&dist(b.at, from))) {
        if dist(r.at, to) >= STILL {
            change(r, "move", to, stage, reason);
        }
        r.at = to;
    }
}

/// `stage` closed the gate of `e` at `at` (taken off `e.gates` by the caller), for `reason`.
pub(in super::super) fn closed(e: &mut Enclosure, at: Point, stage: &str, reason: &str) {
    if let Some(r) = e.gate_records.iter_mut().filter(|r| r.state == GateState::Open && dist(r.at, at) < MATCH).min_by(|a, b| dist(a.at, at).total_cmp(&dist(b.at, at))) {
        r.state = GateState::Closed;
        change(r, "close", at, stage, reason);
    }
}

/// `stage` closes the gate `i` of `e`, for `reason`: off `e.gates`, with its gatehouse, recorded.
pub(in super::super) fn remove(e: &mut Enclosure, i: usize, stage: &str, reason: &str) {
    closed(e, e.gates[i], stage, reason);
    e.gates.remove(i);
    e.gatehouses.retain(|gh| gh.gate != i);
    for gh in e.gatehouses.iter_mut().filter(|gh| gh.gate > i) {
        gh.gate -= 1;
    }
    e.inner_gates.retain(|&gate| gate != i);
    for gate in e.inner_gates.iter_mut().filter(|gate| **gate > i) {
        *gate -= 1;
    }
}

/// The gates of `e` that still lie on the new closed `path` of its circuit, each moved onto it when its
/// stretch moved by up to `STRAIGHT` m, with their records; a gate left farther off closes, recorded.
/// Water gates are rebuilt with the works of the new circuit.
pub(in super::super) fn carried(e: &Enclosure, path: &[Point], stage: &str) -> (Vec<Point>, Vec<GateRecord>) {
    let mut records = e.gate_records.clone();
    let mut gates = vec![];
    for (i, &p) in e.gates.iter().enumerate() {
        let water = e.gatehouses.iter().any(|gh| matches!(gh.kind.as_str(), "water" | "shore") && (gh.gate == i || gh.passage.iter().any(|&q| dist(q, p) < 1.0)));
        let Some((gap, _, at)) = path.windows(2).map(|w| g::distance(p, w[0], w[1])).min_by(|a, b| a.0.total_cmp(&b.0)) else { continue };
        // The record of the gate: `track` leaves a record where it was when its gate moved under `STILL`.
        let r = records.iter_mut().filter(|r| r.state == GateState::Open && dist(r.at, p) < STILL).min_by(|a, b| dist(a.at, p).total_cmp(&dist(b.at, p)));
        if water {
            if let Some(r) = r {
                r.state = GateState::Closed;
                change(r, "close", p, stage, "water passages are rebuilt with the circuit");
            }
            continue;
        }
        if gap < STRAIGHT {
            gates.push(at);
            if let Some(r) = r {
                if dist(r.at, at) >= STILL {
                    change(r, "move", at, stage, "moved with its stretch");
                }
                r.at = at;
            }
        } else if let Some(r) = r {
            r.state = GateState::Closed;
            change(r, "close", p, stage, LEFT);
        }
    }
    (gates, records)
}

/// A gate whose stretch left the new curtain (`carried`), not yet moved to the new line.
const LEFT: &str = "its stretch left the new curtain";

/// How many gates of `e` left the curtain with their stretch at its last rebuild.
pub(in super::super) fn left_behind(e: &Enclosure) -> usize {
    e.gate_records.iter().filter(|r| r.state == GateState::Closed && r.history.last().is_some_and(|h| h.reason == LEFT)).count()
}

/// The gate whose stretch left the curtain, nearest `at`, moves to the street crossing `at` of the new
/// line: same record, a `move`.
pub(in super::super) fn reopened(e: &mut Enclosure, at: Point, stage: &str) {
    match e.gate_records.iter_mut().filter(|r| r.state == GateState::Closed && r.history.last().is_some_and(|h| h.reason == LEFT)).min_by(|a, b| dist(a.at, at).total_cmp(&dist(b.at, at))) {
        Some(r) => {
            r.state = GateState::Open;
            r.at = at;
            change(r, "move", at, stage, "its stretch moved: the gate moved to its street crossing on the new line");
        }
        None => opened(e, at, GateOrigin::Budget, stage, "a circuit decided afresh"),
    }
}

/// Match the gate points of `e` to its open records after `stage`: a point within `MATCH` m of an open
/// record is that gate (moved when it changed place); a point with no record opened silently, an open
/// record with no point closed silently. Kinds follow the works.
fn sync(e: &mut Enclosure, stage: &str) {
    let open: Vec<usize> = (0..e.gate_records.len()).filter(|&r| e.gate_records[r].state == GateState::Open).collect();
    let mut pairs: Vec<(f64, usize, usize)> = vec![];
    for (gi, &q) in e.gates.iter().enumerate() {
        for &r in &open {
            let d = dist(q, e.gate_records[r].at);
            if d < MATCH {
                pairs.push((d, gi, r));
            }
        }
    }
    pairs.sort_by(|a, b| a.0.total_cmp(&b.0));
    let (mut gate_of, mut record_of) = (vec![None; e.gates.len()], vec![None; e.gate_records.len()]);
    for (_, gi, r) in pairs {
        if gate_of[gi].is_none() && record_of[r].is_none() {
            gate_of[gi] = Some(r);
            record_of[r] = Some(gi);
        }
    }
    for &r in &open {
        match record_of[r] {
            Some(gi) => {
                let q = e.gates[gi];
                let kind = kind_of(e, q, e.gate_records[r].kind);
                let rec = &mut e.gate_records[r];
                rec.kind = kind;
                if dist(rec.at, q) >= STILL {
                    rec.at = q;
                    change(rec, "move", q, stage, SILENT);
                }
            }
            None => {
                let at = e.gate_records[r].at;
                let rec = &mut e.gate_records[r];
                rec.state = GateState::Closed;
                change(rec, "close", at, stage, SILENT);
            }
        }
    }
    for gi in (0..e.gates.len()).filter(|&gi| gate_of[gi].is_none()) {
        let q = e.gates[gi];
        let kind = kind_of(e, q, GateKind::Land);
        let mut r = if matches!(kind, GateKind::Water | GateKind::PassageEnd) {
            record(e, &[], q, kind, GateOrigin::Water, "")
        } else {
            let mut r = record(e, &[], q, kind, GateOrigin::Connect, SILENT);
            change(&mut r, "open", q, stage, SILENT);
            r
        };
        r.kind = kind;
        e.gate_records.push(r);
    }
}

/// Every circuit's gate records after `stage` (`sync`).
pub(in super::super) fn track(layout: &mut Layout, stage: &str) {
    for e in layout.enclosures.iter_mut().filter(|e| !e.gates.is_empty() || !e.gate_records.is_empty()) {
        sync(e, stage);
    }
}

/// Whether the gate point `q` of `e` is one a wall edit placed (origin `user`): the derivation serves it
/// and never closes it.
pub(in super::super) fn placed(e: &Enclosure, q: Point) -> bool {
    e.gate_records.iter().any(|r| r.state == GateState::Open && r.origin == GateOrigin::User && dist(r.at, q) < STILL)
}

/// The open record of the gate point `q` of `e`, once `track` has run.
pub(in super::super) fn record_at(e: &Enclosure, q: Point) -> Option<&GateRecord> {
    e.gate_records.iter().find(|r| r.state == GateState::Open && dist(r.at, q) < 1e-6)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::urban::geometry as g;
    use super::super::geometry::{closed as ring, pt};

    /// A gate moved along its stretch keeps its record, a declared close keeps its reason, and a change
    /// no stage declared is written down as silent.
    #[test]
    fn gate_records_follow_the_gates_and_log_every_change() {
        let path = ring(&g::rectangle(0.0, 0.0, 400.0, 400.0).outer);
        let mut e = Enclosure { path, style: "curtain".into(), gates: vec![pt(200.0, 0.0), pt(400.0, 200.0), pt(200.0, 400.0)], ..Default::default() };
        plan_records(&mut e, &[], false);
        let ids: Vec<u32> = e.gate_records.iter().map(|r| r.id).collect();
        assert!(ids.iter().zip(&e.gates).all(|(&id, &q)| id == arc(&e.path, q).round() as u32), "ids are the arc positions on the trace");
        // The first gate moves 12 m with its stretch; the second closes with a reason; the third goes
        // without one; a fourth opens silently.
        e.gates = vec![pt(212.0, 0.0), pt(0.0, 100.0)];
        closed(&mut e, pt(400.0, 200.0), "test", "no street");
        let mut layout = crate::urban::Layout { enclosures: vec![e], ..serde_json::from_value(serde_json::json!({"key": "k", "culture": "c", "center": {"x": 0.0, "y": 0.0}, "quarters": [], "streets": [], "blocks": [], "warnings": []})).unwrap() };
        track(&mut layout, "stage");
        let e = &layout.enclosures[0];
        let first = e.gate_records.iter().find(|r| r.id == ids[0]).unwrap();
        assert!(first.state == GateState::Open && dist(first.at, pt(212.0, 0.0)) < 1e-6 && first.history[0].change == "move");
        let second = e.gate_records.iter().find(|r| r.id == ids[1]).unwrap();
        assert!(second.state == GateState::Closed && second.history[0].reason == "no street");
        let third = e.gate_records.iter().find(|r| r.id == ids[2]).unwrap();
        assert!(third.state == GateState::Closed && third.history[0].reason == SILENT);
        let fourth = record_at(e, pt(0.0, 100.0)).unwrap();
        assert!(fourth.origin == GateOrigin::Connect && fourth.history[0].change == "open" && fourth.history[0].reason == SILENT);
    }
}
