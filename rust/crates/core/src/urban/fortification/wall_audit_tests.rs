//! The wall audit on tiny synthetic layouts.

use super::wall_audit;
use crate::urban::{Block, Enclosure, Layout, Point, Shape, Street};

fn pt(x: f64, y: f64) -> Point {
    Point { x, y }
}

fn street(points: &[(f64, f64)], role: &str) -> Street {
    Street { path: points.iter().map(|&(x, y)| pt(x, y)).collect(), widths: vec![4.0; points.len()], rank: 2, role: role.into() }
}

fn square(x0: f64, y0: f64, x1: f64, y1: f64) -> Vec<Point> {
    vec![pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)]
}

/// A curtain round (0, 0)–(200, 200) with one gate on the west face at (0, 100).
fn walled(streets: Vec<Street>, blocks: Vec<Block>) -> Layout {
    let mut path = square(0.0, 0.0, 200.0, 200.0);
    path.push(path[0]);
    let wall = Enclosure { edit_key: "outer-0".into(), path, kind: "wall".into(), gates: vec![pt(0.0, 100.0)], style: "curtain".into(), curtain_width_m: 3.0, ..Default::default() };
    Layout {
        key: "audit".into(), config: None, programme: None, culture: "european-organic".into(), center: pt(100.0, 100.0), streets, quarters: vec![], blocks, warnings: vec![],
        enclosures: vec![wall], phases: vec![], archetype: String::new(), structure: None, claim: Default::default(),
    }
}

fn block(outer: Vec<Point>) -> Block {
    Block { shape: Shape { outer, holes: vec![] }, quarter: 0, kind: "block".into(), axis: pt(1.0, 0.0), zone: "core".into(), phase: None }
}

#[test]
fn a_gate_with_no_street_through_is_reported() {
    let layout = walled(vec![street(&[(50.0, 50.0), (150.0, 50.0)], "street")], vec![]);
    let c = wall_audit(&layout, &[], 10_000, None).counters();
    assert_eq!((c.gates, c.w3_no_street, c.w3_stub, c.w2_ungated), (1, 1, 0, 0));
    assert_eq!(c.i2_gate_problems, 1);
}

#[test]
fn a_street_crossing_the_curtain_away_from_the_gate_is_ungated() {
    // Through the west gate, then out through the east face where there is no gate.
    let layout = walled(vec![street(&[(-100.0, 100.0), (100.0, 100.0), (300.0, 100.0)], "street")], vec![]);
    let audit = wall_audit(&layout, &[], 10_000, None);
    let c = audit.counters();
    assert_eq!((c.w2_ungated, c.w3_no_street), (1, 0));
    assert_eq!(audit.ungated[0].at, [200.0, 100.0]);
    // The street meets the curtain square on: no oblique gate.
    assert_eq!(audit.gates[0].angle_deg, Some(90.0));
    assert_eq!(c.w10_oblique_gates, 0);
}

#[test]
fn w2_detects_a_missed_outer_face_but_not_a_street_bending_through_the_gap() {
    let oblique = street(&[(-60.0, 76.0), (60.0, 124.0)], "street");
    let bent = street(&[(-10.0, 100.0), (0.0, 100.0), (30.0, 108.0)], "approach");
    let mut layout = walled(vec![oblique, bent], vec![]);
    let audit = wall_audit(&layout, &[], 10_000, None);
    assert_eq!(audit.counters().w2_ungated, 0);

    // The street axis still passes the gate point. The thicker curtain extends outward
    // and catches the street's edge as it leaves the opening at an angle.
    layout.enclosures[0].curtain_width_m = 6.0;
    let audit = wall_audit(&layout, &[], 10_000, None);
    assert_eq!(audit.counters().w2_ungated, 1);
    assert_eq!(audit.ungated[0].role, "street");
    assert_eq!(audit.ungated[0].at, [0.0, 100.0]);
}

#[test]
fn a_deep_narrow_notch_is_one_bay_and_one_neck() {
    let mut layout = walled(vec![], vec![]);
    let mut path: Vec<Point> = [(0.0, 0.0), (200.0, 0.0), (200.0, 200.0), (115.0, 200.0), (115.0, 60.0), (85.0, 60.0), (85.0, 200.0), (0.0, 200.0)].iter().map(|&(x, y)| pt(x, y)).collect();
    path.push(path[0]);
    layout.enclosures[0].path = path;
    let audit = wall_audit(&layout, &[], 10_000, None);
    let c = audit.counters();
    assert_eq!((c.w11_bays, c.w11_necks, c.w11_sharp, c.w11), (1, 1, 0, 2));
    let bay = &audit.shapes[0].bays[0];
    assert_eq!((bay.depth_m, bay.mouth_m, bay.justified), (140.0, 200.0, None));
}

#[test]
fn a_piece_off_the_network_with_frontage_counts_as_built() {
    let main = street(&[(20.0, 20.0), (180.0, 20.0), (180.0, 180.0)], "street");
    let through = street(&[(-100.0, 100.0), (20.0, 100.0), (20.0, 20.0)], "street");
    // Outside, cut off: one piece along a block, one along nothing.
    let built = street(&[(-200.0, 300.0), (-120.0, 300.0)], "lane");
    let bare = street(&[(-200.0, -300.0), (-120.0, -300.0)], "lane");
    let layout = walled(vec![main, through, built, bare], vec![block(square(-200.0, 303.0, -120.0, 340.0))]);
    let audit = wall_audit(&layout, &[], 10_000, None);
    let c = audit.counters();
    assert_eq!((c.w6_pieces, c.w6_built), (2, 1));
    assert!(audit.pieces.iter().any(|p| p.built && p.at == [-160.0, 300.0]));
}
