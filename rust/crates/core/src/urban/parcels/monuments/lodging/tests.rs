use super::super::super::{occupation::Frame, standalone};
use super::super::islamic;
use super::*;
use crate::urban::{
    Point,
    geometry::{bbox, rectangle},
};

const EAST: Point = Point { x: 1.0, y: 0.0 };
const INWARD: Point = Point { x: 0.0, y: 1.0 };

fn site(shape: &Shape) -> Site<'_> {
    let (s0, ta, s1, t1) = bbox(shape);
    Site { b: &shape.outer, f: Frame { u: EAST, n: INWARD, t0: ta }, s0, s1, ta, t1, out: vec![] }
}

fn brief(role: &'static str, family: &'static str) -> Brief<'static> {
    Brief { role, family, culture: "", zone: "village", function: "collective", wealth: 0.5, landmark: true }
}

// Check the final footprints after the same cleaning used on a free plot and
// in isolated activities. No handedness, roof or seed enters the classification.
#[test]
fn four_inns_keep_a_carriage_lane_and_all_uses() {
    for (w, d) in [(26.0, 30.0), (30.0, 34.0)] {
        let centre = Point { x: w / 2.0, y: d / 2.0 };
        let mut counts = [0; 4];
        for i in 0..100 {
            let parts = standalone::parts(
                "commerce.inn",
                "european-organic",
                centre,
                EAST,
                INWARD,
                w,
                d,
                0.5,
                &format!("road/{i}"),
            )
            .unwrap();
            let count = |key| parts.iter().filter(|p| p.1 == key).count();
            assert_eq!(count("stable-range"), 1);
            let stable = &parts.iter().find(|p| p.1 == "stable-range").unwrap().0;
            let (x0, y0, x1, y1) = bbox(stable);
            counts[match (count("inn-front"), count("inn-range")) {
                (2, 2) => 0,
                (1, 1) if x1 - x0 > y1 - y0 => 1,
                (1, 1) => 2,
                (1, 2) => 3,
                other => panic!("missing ranges {other:?}"),
            }] += 1;

            // Project the whole journey up to mid court onto the frontage.
            let mut obstacles: Vec<_> = parts.iter().map(|p| bbox(&p.0)).filter(|b| b.1 < d * 0.5).collect();
            obstacles.sort_by(|a, b| a.0.total_cmp(&b.0));
            let (mut end, mut clear) = (0.0_f64, 0.0_f64);
            for (lo, _, hi, _) in obstacles {
                clear = clear.max(lo - end);
                end = end.max(hi);
            }
            assert!(clear.max(w - end) >= 3.199, "blocked lane {i}");
        }
        assert!(counts.iter().all(|n| (1..=45).contains(n)), "{counts:?}");
    }
}

#[test]
fn old_inns_replay_on_narrow_and_clipped_land_and_on_the_coaching_draw() {
    let q = brief("commerce.inn", "western");
    let mut clipped = rectangle(0.0, 0.0, 26.0, 30.0);
    clipped.outer = vec![
        Point { x: 0.0, y: 0.0 },
        Point { x: 26.0, y: 0.0 },
        Point { x: 17.0, y: 30.0 },
        Point { x: 0.0, y: 30.0 },
    ];
    let large = rectangle(0.0, 0.0, 26.0, 30.0);
    let narrow = rectangle(0.0, 0.0, 12.0, 26.0);
    let mut seen = false;
    for i in 0..64 {
        let seed = Rng::new(&format!("coaching/{i}"));
        let coach = inn_plan(&q, &seed) == Inn::Coaching;
        seen |= coach;
        for lot in [&narrow, &clipped].into_iter().chain(coach.then_some(&large)) {
            let (mut old, mut current) = (site(lot), site(lot));
            let (mut a, mut b) = (seed.clone(), seed.clone());
            assert!(utility::inn(&mut old, &mut a));
            assert!(utility::build(&mut current, &q, &mut b));
            assert_eq!(old.out, current.out);
            assert_eq!(a.next_u32(), b.next_u32());
        }
    }
    assert!(seen);
}

#[test]
fn khan_yards_have_open_axial_routes_and_local_towers() {
    let lot = rectangle(0.0, 0.0, 44.0, 65.0);
    for family in ["maghreb", "persian", "western"] {
        let q = brief("commerce.caravanserai", family);
        let mut seen = [false; 4];
        for i in 0..100 {
            let mut seed = Rng::new(&format!("khan/{i}"));
            let plan = khan_plan(&q, 64.0, &seed);
            if seen[plan as usize] {
                continue;
            }
            seen[plan as usize] = true;
            let mut x = site(&lot);
            if family == "western" {
                assert_eq!(utility::build(&mut x, &q, &mut seed), plan != Khan::Traditional);
            } else {
                assert!(islamic::build(&mut x, &q, &mut seed));
                if plan == Khan::Traditional {
                    let mut old = site(&lot);
                    assert!(islamic::khan(&mut old, family == "persian"));
                    assert_eq!(x.out, old.out);
                }
            }
            if plan == Khan::Traditional {
                continue;
            }
            let count = |key| x.out.iter().filter(|p| p.2 == key).count();
            assert_eq!(count("iwan"), usize::from(family == "persian"));
            assert_eq!(count("khan-gate"), usize::from(family != "western"));
            assert_eq!(count("stable-range"), usize::from(plan == Khan::Service));
            assert_eq!(
                count("khan-tower"),
                if family == "western" {
                    0
                } else if plan == Khan::Forecourt {
                    2
                } else {
                    4
                }
            );
            let boxes: Vec<_> = x
                .out
                .iter()
                .map(|(ring, _, label)| {
                    if *label == "khan-tower" {
                        assert_eq!(ring.len() > 4, family == "persian");
                    }
                    bbox(&Shape { outer: ring.clone(), holes: vec![] })
                })
                .collect();
            for (j, &(a, c, b, e)) in boxes.iter().enumerate() {
                assert!(a >= 0.0 && b <= 44.0 && c >= 0.0 && e <= 65.0);
                assert!(a >= 23.999 || b <= 20.001 || c >= 56.999, "blocked gate {plan:?}");
                for &(s, t, u, v) in &boxes[j + 1..] {
                    assert!(b.min(u) - a.max(s) < 0.001 || e.min(v) - c.max(t) < 0.001);
                }
            }
        }
        assert!(seen.into_iter().all(|b| b));
    }
}

#[test]
fn no_second_court_on_a_short_or_urban_site() {
    let caravan = brief("commerce.caravanserai", "persian");
    let funduq = brief("commerce.funduq", "maghreb");
    for i in 0..32 {
        let seed = Rng::new(&format!("short/{i}"));
        assert!(matches!(khan_plan(&caravan, 33.0, &seed), Khan::Traditional | Khan::Forecourt));
        assert_ne!(khan_plan(&caravan, 58.0, &seed), Khan::Double);
        assert_ne!(khan_plan(&funduq, 64.0, &seed), Khan::Double);
    }
}
