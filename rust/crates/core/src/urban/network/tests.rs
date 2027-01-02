//! Fixtures for street network tests.

use crate::urban::{Point, Street};

#[path = "access_tests.rs"]
mod access_tests;
#[path = "junction_tests.rs"]
mod junction_tests;
#[path = "water_tests.rs"]
mod water_tests;

fn street(points: &[(f64, f64)], role: &str) -> Street {
    Street {
        path: points.iter().map(|&(x, y)| Point { x, y }).collect(),
        widths: vec![5.0; points.len()],
        rank: 2,
        role: role.into(),
    }
}
#[test]
fn an_end_that_goes_back_over_its_own_leg_is_put_straight_and_keeps_its_junction() {
    let p = |x: f64, y: f64| Point { x, y };
    let way = |path: Vec<Point>| Street { widths: (0..path.len()).map(|i| 3.0 + i as f64).collect(), path, rank: 1, role: "street".into() };
    let mut streets = vec![
        way(vec![p(0.0, 0.0), p(50.0, 0.0), p(70.0, 0.0), p(58.0, 0.0)]),
        way(vec![p(12.0, 0.0), p(0.0, 0.0), p(50.0, 0.0), p(50.0, 40.0)]),
        way(vec![p(0.0, 0.0), p(50.0, 0.0), p(50.0, 40.0), p(52.0, 0.0)]),
    ];
    let bend = streets[2].path.clone();
    assert_eq!(super::straighten_retraced_ends(&mut streets), 2);
    assert_eq!(streets[0].path, vec![p(0.0, 0.0), p(50.0, 0.0), p(58.0, 0.0), p(70.0, 0.0)]);
    assert_eq!(streets[0].widths, vec![3.0, 4.0, 6.0, 5.0]);
    assert_eq!(streets[1].path, vec![p(0.0, 0.0), p(12.0, 0.0), p(50.0, 0.0), p(50.0, 40.0)]);
    assert_eq!(streets[2].path, bend, "a hairpin beside its own way is another matter");
    assert_eq!(super::straighten_retraced_ends(&mut streets), 0);
}
