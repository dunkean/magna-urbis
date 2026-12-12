//! Street ends a curtain cut resolve to a plausible end.

use crate::urban::{Block, Enclosure, Point, Street, geometry as g};
use super::super::geometry::{dist, pt};
use super::super::test_fixtures::{N, surface};
use super::{resolve_decks, resolve_ends};
use crate::urban::Layout;
use super::super::wall_index::WallIndex;

fn street(points: &[(f64, f64)], role: &str) -> Street {
    Street { path: points.iter().map(|&(x, y)| pt(x, y)).collect(), widths: vec![5.0; points.len()], rank: 2, role: role.into() }
}

fn block(x0: f64, y0: f64, x1: f64, y1: f64) -> Block {
    Block { shape: g::rectangle(x0, y0, x1, y1), quarter: 0, kind: "block".into(), axis: pt(1.0, 0.0), zone: "core".into(), phase: None }
}

/// A square curtain 100..500 with one gate on its east face at y = 300.
fn wall() -> Enclosure {
    let path = [(100.0, 100.0), (500.0, 100.0), (500.0, 500.0), (100.0, 500.0), (100.0, 100.0)].iter().map(|&(x, y)| pt(x, y)).collect();
    Enclosure { path, kind: "wall".into(), style: "curtain".into(), gates: vec![pt(500.0, 300.0)], ..Default::default() }
}

fn meets(streets: &[Street], i: usize, p: Point) -> bool {
    streets.iter().enumerate().any(|(j, s)| j != i && s.path.windows(2).any(|w| g::distance(p, w[0], w[1]).0 < 0.6))
}

/// Outside, a stub the wall left pointing at nothing runs along the wall to the gate road when that is
/// short, else goes back to its last junction; a dead end that serves its blocks keeps its end.
#[test]
fn a_street_cut_by_a_wall_reaches_a_gate_road_a_junction_or_its_lots() {
    let (height, water) = (vec![0.0_f32; N * N], vec![0_u8; N * N]);
    let surface = surface(&height, &water);
    let mut streets = vec![
        // The gate road, out of the east gate.
        street(&[(400.0, 300.0), (800.0, 300.0)], "regional"),
        // Outside, 40 m from the gate road: a stub ending 12 m off the face, serving nothing.
        street(&[(512.0, 340.0), (700.0, 340.0)], "street"),
        // Outside, far from any gate road, off a junction on a ring road at x = 700.
        street(&[(700.0, 100.0), (700.0, 220.0)], "street"),
        street(&[(512.0, 160.0), (600.0, 160.0), (700.0, 160.0)], "lane"),
        // Inside, between two blocks, ending 12 m off the north face.
        street(&[(300.0, 300.0), (300.0, 112.0)], "lane"),
        street(&[(200.0, 300.0), (400.0, 300.0)], "street"),
    ];
    let blocks = vec![block(250.0, 120.0, 296.0, 296.0), block(304.0, 120.0, 350.0, 296.0)];
    let walls = [wall()];
    resolve_ends(&mut streets, &WallIndex::new(&walls, &[]), &walls, &blocks, surface, None, 0.0);
    // The stub near the gate road now meets it.
    let s = streets.iter().position(|s| s.path.iter().any(|p| dist(*p, pt(700.0, 340.0)) < 1e-6)).expect("stub kept");
    let end = streets[s].path.iter().copied().min_by(|a, b| a.x.total_cmp(&b.x)).unwrap();
    assert!(meets(&streets, s, *streets[s].path.first().unwrap()) || meets(&streets, s, end), "stub not joined: {:?}", streets[s].path);
    // The lane off the ring road went back to its junction (or joined a street along the wall).
    if let Some(l) = streets.iter().position(|s| s.role == "lane" && s.path.iter().any(|p| (p.y - 160.0).abs() < 1e-6)) {
        let ends = [streets[l].path[0], *streets[l].path.last().unwrap()];
        assert!(ends.iter().all(|&p| meets(&streets, l, p)), "lane still hangs: {:?}", streets[l].path);
    }
    // The inner lane serves its blocks: it keeps its end.
    assert!(streets.iter().any(|s| s.path.iter().any(|p| dist(*p, pt(300.0, 112.0)) < 1e-6)), "inner close trimmed");
}

fn town(streets: Vec<Street>, gates: bool) -> Layout {
    let mut layout: Layout = serde_json::from_value(serde_json::json!({
        "key": "decks", "culture": "european-organic", "center": {"x": 300.0, "y": 300.0},
        "streets": [], "quarters": [], "blocks": [], "warnings": []
    }))
    .unwrap();
    let mut e = wall();
    if !gates {
        e.gates.clear();
    }
    layout.streets = streets;
    layout.enclosures = vec![e];
    layout
}

/// A bridge whose approach a wall shut spans to nothing: it goes, with the street left hanging on it and
/// a stub-and-bridge piece cut off between the wall and the water; a bridge joined on both banks stays.
#[test]
fn a_bridge_cut_off_at_a_wall_goes_with_its_stub() {
    let (height, water) = (vec![0.0_f32; N * N], vec![0_u8; N * N]);
    let mut layout = town(
        vec![
            street(&[(150.0, 300.0), (450.0, 300.0)], "street"),
            street(&[(0.0, 600.0), (300.0, 600.0)], "regional"),
            street(&[(300.0, 600.0), (360.0, 600.0)], "bridge"),
            street(&[(360.0, 600.0), (800.0, 600.0)], "regional"),
            // Shut at the wall: loose beside the curtain, landing on a street of the network.
            street(&[(510.0, 200.0), (560.0, 200.0)], "bridge"),
            street(&[(560.0, 600.0), (560.0, 200.0)], "approach"),
            // A stub and its bridge, joined to nothing else.
            street(&[(520.0, 300.0), (560.0, 300.0)], "lane"),
            street(&[(560.0, 300.0), (620.0, 300.0)], "bridge"),
        ],
        false,
    );
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    resolve_decks(&mut layout, &walls, &[], surface(&height, &water));
    let roles: Vec<&str> = layout.streets.iter().map(|s| s.role.as_str()).collect();
    assert_eq!(roles, ["street", "regional", "bridge", "regional"], "{roles:?}");
}

/// A bridge that lands on a short lane between the wall and the water is led along the wall to the gate
/// road on its side: its landing reaches the network, nothing crosses the curtain.
#[test]
fn a_deck_on_the_strip_by_the_wall_is_led_to_the_gate_road() {
    let (height, water) = (vec![0.0_f32; N * N], vec![0_u8; N * N]);
    let mut layout = town(
        vec![
            // The gate road out of the east gate, and the town inside.
            street(&[(200.0, 300.0), (800.0, 300.0)], "regional"),
            street(&[(300.0, 150.0), (300.0, 450.0)], "street"),
            // The strip: a lane 30 m long, 15 m off the east face, and its bridge over the water.
            street(&[(515.0, 250.0), (545.0, 250.0)], "lane"),
            street(&[(545.0, 250.0), (545.0, 180.0)], "bridge"),
            street(&[(545.0, 180.0), (545.0, 0.0), (900.0, 0.0), (900.0, 300.0), (800.0, 300.0)], "street"),
        ],
        true,
    );
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    resolve_decks(&mut layout, &walls, &[], surface(&height, &water));
    assert!(layout.streets.iter().any(|s| s.role == "bridge"), "the bridge went");
    let lead = layout.streets.iter().find(|s| s.path.len() == 2 && s.role == "street" && s.path[1].y == 300.0).expect("no way to the gate road");
    assert!(lead.path.iter().all(|p| p.x > 500.0), "the way crosses the curtain: {:?}", lead.path);
}
