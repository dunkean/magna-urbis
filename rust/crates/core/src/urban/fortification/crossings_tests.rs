//! Street ends at the walls: decks and pieces cut off by a curtain.

use crate::urban::{Enclosure, Street};
use super::super::geometry::pt;
use super::drop_cut_off;

fn street(points: &[(f64, f64)], role: &str) -> Street {
    Street { path: points.iter().map(|&(x, y)| pt(x, y)).collect(), widths: vec![5.0; points.len()], rank: 2, role: role.into() }
}

fn square_wall() -> Enclosure {
    let path = [(100.0, 100.0), (500.0, 100.0), (500.0, 500.0), (100.0, 500.0), (100.0, 100.0)].iter().map(|&(x, y)| pt(x, y)).collect();
    Enclosure { path, kind: "wall".into(), style: "curtain".into(), ..Default::default() }
}

/// A bridge whose approach a wall shut spans to nothing: it goes, with the street left hanging on it and
/// a stub-and-bridge piece cut off between the wall and the water; a bridge joined on both banks stays.
#[test]
fn a_bridge_cut_off_at_a_wall_goes_with_its_stub() {
    let mut streets = vec![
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
    ];
    drop_cut_off(&mut streets, &super::super::wall_index::WallIndex::new(&[square_wall()], &[]));
    let roles: Vec<&str> = streets.iter().map(|s| s.role.as_str()).collect();
    assert_eq!(roles, ["street", "regional", "bridge", "regional"], "{roles:?}");
}

/// A street cut at a curtain away from any gate stops `STOP_SHORT` m short of the face on both sides:
/// no two stubs meet under the wall as if its gate were missing.
#[test]
fn a_street_cut_at_a_wall_stops_short_on_both_sides() {
    let (height, water) = (vec![0.0_f32; super::super::test_fixtures::N * super::super::test_fixtures::N], vec![0_u8; super::super::test_fixtures::N * super::super::test_fixtures::N]);
    let surface = super::super::test_fixtures::surface(&height, &water);
    let wall = square_wall();
    let half = super::super::geometry::ribbon_half(&wall.kind).max(wall.curtain_width_m * 0.5);
    let mut streets = vec![street(&[(300.0, 300.0), (700.0, 300.0)], "lane")];
    let walls = std::slice::from_ref(&wall);
    super::close_crossings_at(&mut streets, &super::super::wall_index::WallIndex::new(walls, &[]), walls, true, surface, &[], |_| false);
    assert_eq!(streets.len(), 2);
    for s in &streets {
        let face = [s.path[0], *s.path.last().unwrap()].iter().map(|p| (p.x - 500.0).abs()).fold(f64::INFINITY, f64::min);
        assert!(face >= half + super::STOP_SHORT, "end at {face:.1} m from the curtain");
    }
}
