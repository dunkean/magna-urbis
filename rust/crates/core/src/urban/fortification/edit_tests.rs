//! Wall edits (docs/WALLS_ROADS_AUDIT.md §6.1, lot 6): a drawn curtain and a placed gate set are the
//! plan, and the derivation holds W2–W9 on them.

use std::collections::BTreeMap;

use crate::urban::overrides::{GateEdit, GateEditKind, WallOverride};
use crate::urban::{Enclosure, GateKind, GateOrigin, GateState, Layout, Point};
use super::geometry::{dist, pt};
use super::test_fixtures::{N, surface, town_edited, town_roads};
use super::wall_audit::wall_audit;

fn town(walls: BTreeMap<String, WallOverride>) -> Layout {
    town_edited("walls", "curtain", vec![0u8; N * N], "", walls).remove(0)
}

fn outer(layout: &Layout) -> &Enclosure {
    layout.enclosures.iter().find(|e| e.edit_key == "outer-0").expect("the town wall")
}

/// The open land gates of `e` (posterns included), from their records.
fn land_gates(e: &Enclosure) -> Vec<(Point, GateKind, GateOrigin)> {
    e.gate_records.iter().filter(|r| r.state == GateState::Open && matches!(r.kind, GateKind::Land | GateKind::Postern)).map(|r| (r.at, r.kind, r.origin)).collect()
}

/// W2, W3 (no street, unexplained stub), W4 unrecorded, W5, W6 over 150 m, W7, W8, W9 (main road ends).
fn faults(layout: &Layout) -> [usize; 9] {
    let (height, water) = (vec![10.0f32; N * N], vec![0u8; N * N]);
    let c = wall_audit(layout, &town_roads(), 12_000, Some(surface(&height, &water))).counters();
    [c.w2_ungated, c.w3_no_street, c.w3_stub, c.w4_unrecorded, c.w5_close_gates, c.w6_over_150m, c.w7_decks, c.w8_uncrossed, c.w9_main_road_ends]
}

fn edit(gates: Vec<GateEdit>) -> BTreeMap<String, WallOverride> {
    BTreeMap::from([("outer-0".to_string(), WallOverride { gates: Some(gates), ..Default::default() })])
}

fn placed(at: Point) -> GateEdit {
    GateEdit { at: [at.x, at.y], kind: GateEditKind::Gate }
}

/// The point `s` m along the closed `path` from its point nearest `p`.
fn along(path: &[Point], p: Point, s: f64) -> Point {
    let (k, foot) = path.windows(2).enumerate().map(|(k, w)| (k, crate::urban::geometry::distance(p, w[0], w[1]))).min_by(|a, b| a.1.0.total_cmp(&b.1.0)).map(|(k, d)| (k, d.2)).unwrap();
    let (mut at, mut left, mut k) = (foot, s, k);
    loop {
        let to = path[k + 1];
        let l = dist(at, to);
        if l >= left {
            return pt(at.x + (to.x - at.x) * left / l, at.y + (to.y - at.y) * left / l);
        }
        left -= l;
        at = to;
        k = (k + 1) % (path.len() - 1);
    }
}

/// An edited gate set (the generated one less a gate) is the circuit's land-gate set: every gate stands
/// where it was placed, with a user record and a street through it, and W2–W9 hold.
#[test]
fn an_edited_gate_set_is_kept_and_served() {
    let base = town(BTreeMap::new());
    let gates = land_gates(outer(&base));
    assert!(gates.len() >= 3, "the test town has {} land gates", gates.len());
    let set: Vec<GateEdit> = gates[1..].iter().map(|g| placed(g.0)).collect();
    let layout = town(edit(set.clone()));
    let wall = outer(&layout);
    let user: Vec<_> = land_gates(wall).into_iter().filter(|g| g.2 == GateOrigin::User).collect();
    assert_eq!(user.len(), set.len(), "user gates {user:?}");
    for g in &set {
        assert!(user.iter().any(|u| dist(u.0, pt(g.at[0], g.at[1])) < 8.0), "the gate placed at {:?} is gone: {user:?}", g.at);
    }
    assert_eq!(faults(&layout), [0; 9]);
}

/// A drawn curtain is the circuit's curtain, as drawn, with W2–W9 holding on it.
#[test]
fn an_edited_path_is_the_curtain() {
    let base = town(BTreeMap::new());
    let ring = &outer(&base).path;
    let n = (ring.len() - 1) as f64;
    let c = ring[..ring.len() - 1].iter().fold(pt(0.0, 0.0), |a, p| pt(a.x + p.x / n, a.y + p.y / n));
    // The whole curtain drawn 6 % farther out.
    let drawn: Vec<[f64; 2]> = ring[..ring.len() - 1].iter().map(|p| [c.x + (p.x - c.x) * 1.06, c.y + (p.y - c.y) * 1.06]).collect();
    let walls = BTreeMap::from([("outer-0".to_string(), WallOverride { path: Some(drawn.clone()), ..Default::default() })]);
    let layout = town(walls);
    let wall = outer(&layout);
    let on = |p: Point, line: &[Point]| line.windows(2).map(|w| crate::urban::geometry::distance(p, w[0], w[1]).0).fold(f64::INFINITY, f64::min);
    let mut line: Vec<Point> = drawn.iter().map(|&[x, y]| pt(x, y)).collect();
    line.push(line[0]);
    assert!(wall.path.iter().all(|&p| on(p, &line) < 1.0), "the curtain left the drawn line");
    assert!(line.iter().all(|&p| on(p, &wall.path) < 1.0), "a stretch of the drawn line is not walled");
    assert_eq!(faults(&layout), [0; 9]);
}

/// The round trip of the page: the gates of a generated town, one moved 30 m along its curtain, come back
/// with the moved gate at its new place and the others where they were, and W2–W9 hold.
#[test]
fn a_gate_moved_along_the_curtain_comes_back_there() {
    let base = town(BTreeMap::new());
    let wall = outer(&base);
    let gates = land_gates(wall);
    let (moved, to) = (0..gates.len())
        .map(|i| (i, along(&wall.path, gates[i].0, 30.0)))
        .find(|&(i, to)| gates.iter().enumerate().all(|(j, g)| j == i || dist(g.0, to) >= 50.0))
        .expect("a gate with room to move");
    let set: Vec<GateEdit> = gates.iter().enumerate().map(|(i, g)| GateEdit { at: if i == moved { [to.x, to.y] } else { [g.0.x, g.0.y] }, kind: if g.1 == GateKind::Postern { GateEditKind::Postern } else { GateEditKind::Gate } }).collect();
    let layout = town(edit(set));
    let after = land_gates(outer(&layout));
    assert!(after.iter().any(|g| g.2 == GateOrigin::User && dist(g.0, to) < 8.0), "the moved gate is not at ({:.0},{:.0}): {after:?}", to.x, to.y);
    // The others stay on their street crossings (`reconcile_gates` keeps a placed gate on it).
    assert_eq!(after.len(), gates.len(), "{after:?}");
    for (j, g) in gates.iter().enumerate().filter(|&(j, _)| j != moved) {
        assert!(after.iter().any(|a| a.2 == GateOrigin::User && dist(a.0, g.0) < 8.0), "gate {j} at ({:.0},{:.0}) moved: {after:?}", g.0.x, g.0.y);
    }
    let path = &outer(&layout).path;
    assert!(path.len() >= 4 && dist(path[0], path[path.len() - 1]) < 1e-9, "W1: the curtain is no closed ring");
    assert_eq!(faults(&layout), [0; 9]);
}

/// A gate edit is applied to the town planned without it (§6.4): the plan kept from the town without
/// edits (`pipeline::plan_memo`) and a plan made afresh give the same edited town, byte for byte.
#[test]
fn a_gate_edit_on_the_kept_plan_is_the_full_regeneration() {
    use crate::urban::pipeline::plan_memo;
    use std::sync::atomic::Ordering;
    // A seed of its own: no other test keeps this plan.
    let seeded = |walls| town_edited("walls-kept-plan", "curtain", vec![0u8; N * N], "", walls).remove(0);
    let base = seeded(BTreeMap::new());
    let wall = outer(&base);
    let gates = land_gates(wall);
    let (moved, to) = (0..gates.len())
        .map(|i| (i, along(&wall.path, gates[i].0, 30.0)))
        .find(|&(i, to)| gates.iter().enumerate().all(|(j, g)| j == i || dist(g.0, to) >= 50.0))
        .expect("a gate with room to move");
    let set: Vec<GateEdit> = gates.iter().enumerate().map(|(i, g)| placed(if i == moved { to } else { g.0 })).collect();
    let hits = plan_memo::HITS.load(Ordering::SeqCst);
    let kept = seeded(edit(set.clone()));
    assert!(plan_memo::HITS.load(Ordering::SeqCst) > hits, "the edit did not take the kept plan");
    // The owner moved it: it stands at its new place, a street through it.
    let at = land_gates(outer(&kept)).into_iter().find(|g| g.2 == GateOrigin::User && dist(g.0, to) < 8.0).unwrap_or_else(|| panic!("the moved gate is not at ({:.0},{:.0})", to.x, to.y)).0;
    let served = kept.streets.iter().filter(|s| s.role != "wall-lane").any(|s| s.path.windows(2).any(|w| crate::urban::geometry::distance(at, w[0], w[1]).0 < 4.0));
    assert!(served, "no street passes the moved gate at ({:.0},{:.0})", at.x, at.y);
    plan_memo::clear();
    let fresh = seeded(edit(set));
    assert!(serde_json::to_string(&kept).unwrap() == serde_json::to_string(&fresh).unwrap(), "the kept plan gave another town");
}

/// The main gate moved 40 m along its curtain takes the regional road with it: the road's way outside
/// leads to the new gate with its rank and role, and no main road of the town ends outside at the
/// closed gate.
#[test]
fn a_moved_main_gate_takes_the_regional_road() {
    use crate::urban::geometry::{contains, distance};
    use crate::urban::{Shape, Street};
    let near = |s: &Street, p: Point| s.path.windows(2).map(|w| distance(p, w[0], w[1]).0).fold(f64::INFINITY, f64::min);
    let regional = |l: &Layout| l.streets.iter().filter(|s| s.role == "regional" && s.rank <= 1).cloned().collect::<Vec<Street>>();
    let base = town(BTreeMap::new());
    let wall = outer(&base);
    let gates = land_gates(wall);
    let (main, to) = (0..gates.len())
        .filter(|&i| regional(&base).iter().any(|s| near(s, gates[i].0) < 4.0))
        .map(|i| (i, along(&wall.path, gates[i].0, 40.0)))
        .find(|&(i, to)| gates.iter().enumerate().all(|(j, g)| j == i || dist(g.0, to) >= 50.0))
        .expect("a main gate with room to move");
    let set: Vec<GateEdit> = gates.iter().enumerate().map(|(i, g)| GateEdit { at: if i == main { [to.x, to.y] } else { [g.0.x, g.0.y] }, kind: if g.1 == GateKind::Postern { GateEditKind::Postern } else { GateEditKind::Gate } }).collect();
    let layout = town(edit(set));
    let at = land_gates(outer(&layout)).into_iter().find(|g| g.2 == GateOrigin::User && dist(g.0, to) < 8.0).unwrap_or_else(|| panic!("the moved gate is not at ({:.0},{:.0})", to.x, to.y)).0;
    assert!(regional(&layout).iter().any(|s| near(s, at) < 4.0), "no regional street through the moved gate at ({:.0},{:.0})", at.x, at.y);
    let path = &outer(&layout).path;
    let ring = Shape { outer: path[..path.len() - 1].to_vec(), holes: vec![] };
    let old = gates[main].0;
    let stub: Vec<Point> = layout.streets.iter().filter(|s| s.path.len() >= 2 && super::gate_budget::priority(s) >= 2).flat_map(|s| [s.path[0], s.path[s.path.len() - 1]]).filter(|&p| dist(p, old) < 30.0 && !contains(&ring, p)).collect();
    assert!(stub.is_empty(), "a main road still ends outside at the closed gate ({:.0},{:.0}): {stub:?}", old.x, old.y);
    assert_eq!(faults(&layout), [0; 9]);
}

/// A drawn curtain plans the town again, but the other circuits stay: a town with its wall and a garrison fort,
/// the wall drawn 6 % farther out, keeps the fort where it stood, with the same key.
#[test]
fn a_drawn_curtain_keeps_the_other_circuits() {
    use crate::urban::overrides::{QuarterOverride, UrbanOverrides};
    let garrison = |quarter: usize, walls: BTreeMap<String, WallOverride>| {
        let quarters = BTreeMap::from([(quarter.to_string(), QuarterOverride { role: Some("fortified-garrison".into()), ..Default::default() })]);
        super::test_fixtures::town_overridden("walls-garrison", "curtain", vec![0u8; N * N], "", UrbanOverrides { quarters, walls }).remove(0)
    };
    let (quarter, base) = (0..12).map(|q| (q, garrison(q, BTreeMap::new()))).find(|(_, l)| l.enclosures.len() >= 2).expect("a quarter that takes a garrison fort");
    let ring = &outer(&base).path;
    let n = (ring.len() - 1) as f64;
    let c = ring[..ring.len() - 1].iter().fold(pt(0.0, 0.0), |a, p| pt(a.x + p.x / n, a.y + p.y / n));
    let drawn: Vec<[f64; 2]> = ring[..ring.len() - 1].iter().map(|p| [c.x + (p.x - c.x) * 1.06, c.y + (p.y - c.y) * 1.06]).collect();
    let layout = garrison(quarter, BTreeMap::from([("outer-0".to_string(), WallOverride { path: Some(drawn), ..Default::default() })]));
    let keys = |l: &Layout| l.enclosures.iter().map(|e| e.edit_key.clone()).collect::<Vec<_>>();
    for e in base.enclosures.iter().filter(|e| e.edit_key != "outer-0") {
        let kept = layout.enclosures.iter().find(|k| k.edit_key == e.edit_key).unwrap_or_else(|| panic!("{} is gone after the curtain edit: {:?} -> {:?}", e.edit_key, keys(&base), keys(&layout)));
        assert_eq!(kept.path.len(), e.path.len());
        assert!(kept.path.iter().zip(&e.path).all(|(a, b)| dist(*a, *b) < 1e-6), "{} moved", e.edit_key);
    }
}

/// `gateCount` keeps the meaning of the former `gates` number (now refused): the budget keeps that many
/// land gates, the user's.
#[test]
fn a_gate_count_still_sets_the_number_of_gates() {
    let edit: WallOverride = serde_json::from_value(serde_json::json!({"gateCount": 2, "gates": [{"at": [1.0, 2.0], "kind": "postern"}], "path": [[0.0, 0.0], [10.0, 0.0], [0.0, 10.0]]})).unwrap();
    assert_eq!((edit.gate_count, edit.gates.as_ref().map(|g| g[0].kind)), (Some(2), Some(GateEditKind::Postern)));
    assert!(serde_json::from_value::<WallOverride>(serde_json::json!({"gates": 2})).is_err(), "the former count field is refused");
    let layout = town(BTreeMap::from([("outer-0".to_string(), WallOverride { gate_count: Some(2), ..Default::default() })]));
    let gates = land_gates(outer(&layout));
    assert_eq!(gates.len(), 2, "{gates:?}");
    assert!(gates.iter().all(|g| g.2 == GateOrigin::User));
}
