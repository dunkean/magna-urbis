//! Street ends at the walls: crossings cut at a curtain.

use crate::urban::{Enclosure, Street};
use super::super::test_fixtures::{N, surface};
use super::super::geometry::pt;
use super::super::wall_index::WallIndex;

fn street(points: &[(f64, f64)], role: &str) -> Street {
    Street { path: points.iter().map(|&(x, y)| pt(x, y)).collect(), widths: vec![5.0; points.len()], rank: 2, role: role.into() }
}

fn square_wall() -> Enclosure {
    let path = [(100.0, 100.0), (500.0, 100.0), (500.0, 500.0), (100.0, 500.0), (100.0, 100.0)].iter().map(|&(x, y)| pt(x, y)).collect();
    Enclosure { path, kind: "wall".into(), style: "curtain".into(), ..Default::default() }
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

#[test]
fn a_centered_bridge_access_keeps_the_opening_and_the_off_center_street_is_cut() {
    let wall = Enclosure { gates: vec![pt(500.0, 300.0)], curtain_width_m: 6.0, ..square_wall() };
    let walls = [wall];
    let ramp = street(&[(470.0, 301.0), (500.0, 300.0), (508.0, 300.0)], "approach");
    let deck = street(&[(508.0, 300.0), (550.0, 300.0)], "bridge");
    let stray = street(&[(400.0, 306.0), (600.0, 306.0)], "street");
    let mut streets = vec![ramp.clone(), deck.clone(), stray];
    let (h, w) = (vec![0.0; N * N], vec![0; N * N]);
    let index = WallIndex::new(&walls, &streets);

    assert!(super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
    assert_eq!(streets.len(), 4);
    assert_eq!(streets[0].path, ramp.path);
    assert_eq!(streets[1].path, deck.path);
    assert!(streets[2].path.last().unwrap().x < 490.0);
    assert!(streets[3].path.first().unwrap().x > 510.0);
    assert!(!super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
}

#[test]
fn a_regional_road_keeps_its_axis_until_the_passage_width_is_final() {
    let walls = [Enclosure { gates: vec![pt(500.0, 300.0)], curtain_width_m: 6.0, ..square_wall() }];
    let mut road = street(&[(450.0, 300.0), (495.0, 300.0), (505.0, 300.0), (520.0, 300.0)], "regional");
    road.widths.fill(10.0);
    let mut streets = vec![road.clone()];
    let (h, w) = (vec![0.0; N * N], vec![0; N * N]);
    let index = WallIndex::new(&walls, &streets);
    super::close_at_works(&mut streets, &index, &walls, &[], true, surface(&h, &w), None);
    assert_eq!(streets[0].widths, road.widths);
    assert!(super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
    assert_eq!(streets.len(), 1);
    assert_eq!(streets[0].path, road.path);
    assert_eq!(streets[0].widths, [10.0, 6.0, 6.0, 10.0]);
    assert!(!super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
}

#[test]
fn a_postern_keeps_the_road_to_the_landing_when_it_flares_inside_the_outer_face() {
    let house = crate::urban::Gatehouse {
        gate: 0, kind: "postern".into(), shape: crate::urban::geometry::rectangle(497.0, 291.0, 506.0, 309.0),
        masses: vec![], passage: [pt(498.15, 301.85), pt(504.96, 295.04)], passage_width_m: 5.0, height_m: 6.0,
    };
    let walls = [Enclosure { gates: vec![pt(500.0, 300.0)], gatehouses: vec![house], curtain_width_m: 6.0, ..square_wall() }];
    let mut road = street(&[(470.0, 330.0), (497.5, 302.5), (500.3, 299.7), (500.8, 299.2), (504.9, 295.1), (507.0, 293.0)], "regional");
    road.widths = vec![10.25, 4.0, 4.0, 4.0, 10.25, 9.88];
    let mut streets = vec![road.clone()];
    let (h, w) = (vec![0.0; N * N], vec![0; N * N]);
    let index = WallIndex::new(&walls, &streets);
    assert!(super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
    assert_eq!(streets.len(), 1);
    assert_eq!(streets[0].path, road.path);
    assert_eq!(streets[0].widths[0], road.widths[0]);
    assert!((2.4..=5.0).contains(&streets[0].widths[4]));
    assert!(!super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
}

#[test]
fn a_lead_ending_at_the_gate_does_not_displace_the_through_lane() {
    let walls = [Enclosure { kind: "hedge".into(), style: "hedge".into(), gates: vec![pt(500.0, 300.0)], curtain_width_m: 6.0, ..square_wall() }];
    let mut lane = street(&[(540.0, 322.0), (506.0, 303.3), (497.8, 298.79)], "lane");
    let mut lead = street(&[(497.8, 298.79), (500.0, 300.0)], "gate-street");
    lane.widths.fill(2.5);
    lead.widths.fill(2.5);
    let mut streets = vec![lane, lead];
    let (h, w) = (vec![0.0; N * N], vec![0; N * N]);
    let index = WallIndex::new(&walls, &streets);
    assert!(super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
    assert!(streets[0].path[0].x > 510.0 && streets[0].path.last().unwrap().x < 499.0);
    assert!(streets[0].path.contains(&streets[1].path[0]));
    assert!(!super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
}

#[test]
fn a_crossing_centered_on_the_trace_is_reseated_if_its_width_misses_a_face() {
    let wall = Enclosure { gates: vec![pt(500.0, 300.0)], curtain_width_m: 6.0, ..square_wall() };
    let walls = [wall];
    let oblique = street(&[(400.0, 240.0), (600.0, 360.0)], "street");
    let mut streets = vec![oblique.clone()];
    let (h, w) = (vec![0.0; N * N], vec![0; N * N]);
    let index = WallIndex::new(&walls, &streets);

    assert!(super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
    assert_eq!(streets.len(), 1);
    assert_eq!(streets[0].path.first(), oblique.path.first());
    assert_eq!(streets[0].path.last(), oblique.path.last());
    assert_ne!(streets[0].path, oblique.path);
    assert!(!super::close_final_crossings(&mut streets, &index, &walls, surface(&h, &w), 0.0));
}
