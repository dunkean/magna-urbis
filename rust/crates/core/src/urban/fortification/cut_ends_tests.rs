//! Street ends a curtain cut resolve to a plausible end.

use crate::urban::{Block, Enclosure, Point, Street, geometry as g};
use super::super::geometry::{dist, pt};
use super::super::test_fixtures::{N, surface};
use super::resolve_cut_ends;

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
    resolve_cut_ends(&mut streets, &super::super::wall_index::WallIndex::new(&walls, &[]), &walls, &blocks, surface);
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
