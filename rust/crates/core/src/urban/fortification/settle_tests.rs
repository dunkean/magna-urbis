//! Gate reconciliation and how final streets meet the curtain.

use crate::urban::{Block, Enclosure, Layout, Point, Shape, Street, composition, geometry as g};
use super::crossings::{close_crossings, stop_at_curtains};
use super::geometry::{Cut, closed, dist, pt};
use super::reconcile::{guard_main_gates, reconcile_gates};
use super::settle::settle;
use super::wall_index::{Near, WallIndex};
use super::test_fixtures::{
    N, W, built, octagon, river, street, streets,
    structures, surface, town, town_on,
};

#[test]
fn review_forced_circuits_gain_water_gates_and_keep_regional_access() {
    let mut layout = town("curtain").remove(0);
    layout.culture = "chinese".into(); layout.blocks.clear();
    let path = closed(&g::rectangle(600.0,600.0,1400.0,1400.0).outer);
    layout.enclosures = vec![Enclosure {path,kind:"wall".into(),gates:vec![pt(600.0,1000.0)],..Default::default()}];
    let mut access = street(&[(600.0,1000.0),(950.0,1000.0)],1,8.0); access.role="regional".into();
    layout.streets = vec![access];
    let height=vec![10.0;N*N];
    // A channel a water gate spans (32 m): across a wider one the circuit would split per bank.
    let water:Vec<_> = river(1100.0,1132.0).into_iter().map(|w|if w>0 {3} else {0}).collect();
    settle(&mut layout,surface(&height,&water));
    assert_eq!(layout.enclosures.len(),1);
    let e=&layout.enclosures[0];
    assert!(!e.style.is_empty() && !e.reserve.is_empty());
    assert!(e.gates.iter().any(|&p|dist(p,pt(600.0,1000.0))<1.0));
    assert_eq!(e.gatehouses.iter().filter(|g|g.kind=="water").count(),2);
}

#[test]
fn wall_override_follows_its_circuit_when_a_sibling_is_removed() {
    use crate::urban::overrides::WallOverride;
    let h = vec![10.0; N * N];
    let w = vec![0; N * N];
    let mut layout = Layout {
        key: "wall-edit".into(), config: None, programme: None, culture: "european-organic".into(),
        center: pt(1000.0,1000.0), streets: vec![], quarters: vec![], blocks: vec![], warnings: vec![],
        enclosures: vec![], phases: vec![], archetype: String::new(), structure: None, claim: Default::default(),
    };
    let circuit = |a: f64, b: f64| Enclosure {
        path: closed(&g::rectangle(a,a,b,b).outer), kind: "wall".into(), ..Default::default()
    };
    layout.enclosures = vec![circuit(200.0,400.0), circuit(600.0,1400.0)];
    layout.streets = vec![street(&[(500.0,1000.0),(1500.0,1000.0)], 3, 4.0)];
    let hidden = super::trace_key("trace", &layout.enclosures[0].path);
    let kept = super::trace_key("trace", &layout.enclosures[1].path);
    let cfg = layout.config.get_or_insert_with(Default::default);
    cfg.overrides.walls.insert(hidden, WallOverride { present: Some(false), ..Default::default() });
    cfg.overrides.walls.insert(kept.clone(), WallOverride { style: Some("palisade".into()), moat: Some("none".into()), gate_count: Some(1), ..Default::default() });
    settle(&mut layout,surface(&h,&w));
    assert_eq!(layout.enclosures.len(), 1);
    let wall = &layout.enclosures[0];
    assert_eq!((&wall.edit_key, wall.style.as_str(), wall.gates.len()), (&kept, "palisade", 1));
    assert!(wall.ditch.is_empty() && wall.moat.is_none());
}

/// Walls review 16/11: a secondary street crossing the curtain away from
/// every gate opens no bare gap: it ends clear of the wall on both sides;
/// a main street keeps its crossing (it is a gate).
#[test]
fn walls16_minor_crossings_end_at_the_wall_on_both_sides() {
    let path = octagon();
    let e = Enclosure { path: path.clone(), kind: "wall".into(), style: "curtain".into(), curtain_width_m: 3.0, ..Default::default() };
    let mut streets = vec![street(&[(1000.0, 1000.0), (1500.0, 1020.0)], 2, 4.0), street(&[(1000.0, 1000.0), (1000.0, 1500.0)], 1, 8.0)];
    let (h, w) = (vec![0.0; N * N], vec![0; N * N]);
    close_crossings(&mut streets, &WallIndex::new(std::slice::from_ref(&e), &[]), std::slice::from_ref(&e), false, surface(&h, &w), None);
    let crosses = |s: &Street| s.path.windows(2).any(|w| path.windows(2).any(|c| g::segment_hit(w[0], w[1], c[0], c[1]).is_some()));
    let minor: Vec<_> = streets.iter().filter(|s| s.rank == 2).collect();
    assert_eq!(minor.len(), 2, "the minor street is split in two");
    assert!(minor.iter().all(|s| !crosses(s)), "a minor street still crosses the curtain");
    let near = Near::new(&path, 20.0);
    assert!(minor.iter().all(|s| s.path.windows(2).all(|w| near.distance(w[0], w[1]) >= 2.0)), "a split end on the wall");
    assert!(streets.iter().filter(|s| s.rank == 1).all(crosses), "the main street lost its crossing");
    // Through a gate it passes.
    let mut through = vec![street(&[(1000.0, 1000.0), (1500.0, 1000.0)], 2, 4.0)];
    let hit = through[0].path.windows(2).flat_map(|w| path.windows(2).filter_map(|c| g::segment_hit(w[0], w[1], c[0], c[1]).map(|h| h.1))).next().unwrap();
    let gated = Enclosure { gates: vec![hit], ..e.clone() };
    close_crossings(&mut through, &WallIndex::new(std::slice::from_ref(&gated), &[]), std::slice::from_ref(&gated), false, surface(&h, &w), None);
    assert_eq!(through.len(), 1);
}

/// Walls review 16/11: bank points of a curtain hugging a river are no
/// gates; only a street crossing or a water passage keeps one.
#[test]
fn walls16_bank_points_without_a_street_are_no_gates() {
    let path = octagon();
    let bank = pt(1296.0, 1100.0);
    let crossing = streets()[0].clone();
    let hit = crossing.path.windows(2).flat_map(|w| path.windows(2).filter_map(|c| g::segment_hit(w[0], w[1], c[0], c[1]).map(|h| h.1))).next().unwrap();
    let mut e = Enclosure { path, kind: "wall".into(), style: "curtain".into(), gates: vec![hit, bank], ..Default::default() };
    let crossings = composition::gates(&e.path, std::slice::from_ref(&crossing));
    let remap = reconcile_gates(&mut e, crossings, &[crossing], false, "test");
    assert_eq!(remap, vec![Some(0), None]);
    assert!(e.gates.iter().all(|&q| dist(q, bank) > 8.0), "a bank point stayed a gate");
}

/// Walls review 16/11: a main road crossing opened after `build` gets the
/// culture's gatehouse; a minor street never does.
#[test]
fn walls16_main_road_crossing_gets_a_gatehouse() {
    let height = vec![10.0f32; N * N];
    let water = vec![0u8; N * N];
    let s = surface(&height, &water);
    let path = octagon();
    let road = street(&[(500.0, 1010.0), (1500.0, 990.0)], 1, 8.0);
    let hits: Vec<Point> = road.path.windows(2).flat_map(|w| path.windows(2).filter_map(|c| g::segment_hit(w[0], w[1], c[0], c[1]).map(|h| h.1)).collect::<Vec<_>>()).collect();
    assert_eq!(hits.len(), 2);
    let mut e = Enclosure { path, kind: "wall".into(), style: "flanked".into(), curtain_width_m: 3.0, height_m: 8.0, gates: hits, ..Default::default() };
    let ribbons = Cut::new(g::ribbon(&road.path, &[9.0, 9.0]));
    guard_main_gates(&mut e, &[&road], &ribbons, "european-organic", 12_000, s);
    assert_eq!(e.gatehouses.len(), 2);
    assert!(e.gatehouses.iter().all(|gh| !gh.masses.is_empty() && gh.masses.iter().all(|m| ribbons.hits(m) < 0.5)));
    let lane = street(&[(500.0, 1010.0), (1500.0, 990.0)], 3, 4.0);
    let mut bare = Enclosure { gatehouses: vec![], ..e.clone() };
    guard_main_gates(&mut bare, &[&lane], &Cut::new(vec![]), "european-organic", 12_000, s);
    assert!(bare.gatehouses.is_empty());
}

#[test]
fn reconciled_medina_gatehouse_keeps_the_passage_open_beyond_a_short_approach() {
    let height = vec![10.0; N * N];
    let water = vec![0; N * N];
    let path = closed(&g::rectangle(600.0, 600.0, 1400.0, 1400.0).outer);
    let gate = pt(600.0, 1000.0);
    let mut enclosure = Enclosure {
        path: path.clone(), gates: vec![gate], kind: "wall".into(),
        style: "rammed-earth".into(), curtain_width_m: 4.0, height_m: 8.0,
        ..Default::default()
    };
    // The Medina's oblique gate street runs only 2.1 m beyond the curtain.
    let mut road = street(&[(603.2, 997.6), (600.0, 1000.0), (598.32, 1001.26)], 1, 4.4);
    road.role = "gate-street".into();
    let ribbons = Cut::new(g::ribbon(&road.path, &[5.4; 3]));
    guard_main_gates(&mut enclosure, &[&road], &ribbons, "medina", 10_000, surface(&height, &water));

    assert_eq!(enclosure.path, path);
    assert_eq!(enclosure.gates, vec![gate]);
    assert_eq!(enclosure.gatehouses.len(), 1);
    let house = &enclosure.gatehouses[0];
    assert_eq!(house.kind, "bab");
    assert_eq!(house.masses.len(), 2);
    let [start, end] = house.passage;
    let direction = super::geometry::dir(start, end);
    let half_width = house.passage_width_m * 0.5;
    let passage = super::geometry::quad(start, direction, (-direction.1, direction.0),
        [0.0, dist(start, end)], [-half_width, half_width]);
    assert!((dist(gate, end) - 16.0).abs() < 0.001);
    assert!((house.passage_width_m - 5.4).abs() < 0.001);
    let sides = Cut::new(house.masses.clone());
    assert!(sides.hits(&passage) < 0.001);
}

/// Invariant (curtains meet the network and the water on its terms): in
/// the final layout a street crosses a curtain only at a gate, and the
/// curtain runs in water only along a water gate's passage.
#[test]
fn final_streets_cross_curtains_only_at_gates_and_water_only_at_water_gates() {
    let water = river(1150.0, 1190.0);
    let height = vec![10.0f32; N * N];
    let s = surface(&height, &water);
    let mut crossings = 0;
    for style in ["curtain", "flanked"] {
        for layout in town_on(style, water.clone()) {
            for e in layout.enclosures.iter().filter(|e| !e.style.is_empty() && e.path.len() >= 4) {
                // The town exercises crossings: through crossings of the curtain, a street across it or
                // two street ends meeting on it from both sides (a street split at its gate).
                crossings += composition::gates(&e.path, &layout.streets).len();
                for st in layout.streets.iter().filter(|st| {
                    !matches!(st.role.as_str(), "wall-lane" | "bridge" | "ford" | "causeway" | "quay" | "pier" | "boardwalk" | "landing" | "mole")
                }) {
                    for w in st.path.windows(2) {
                        for c in e.path.windows(2) {
                            let Some((t, x)) = g::segment_hit(w[0], w[1], c[0], c[1]) else { continue };
                            // A street end resting on the curtain is no crossing.
                            if t * dist(w[0], w[1]) < 0.6 || (1.0 - t) * dist(w[0], w[1]) < 0.6 {
                                continue;
                            }
                            let gate = e.gates.iter().map(|&q| dist(q, x)).fold(f64::MAX, f64::min);
                            assert!(gate <= 8.0, "{style}: {} crosses the curtain {gate:.0} m from a gate", st.role);
                        }
                    }
                }
                let mut wet = 0.0;
                for c in e.path.windows(2) {
                    let k = (dist(c[0], c[1]) / 2.0).ceil().max(1.0) as usize;
                    for j in 0..k {
                        let t = (j as f64 + 0.5) / k as f64;
                        let p = pt(c[0].x + t * (c[1].x - c[0].x), c[0].y + t * (c[1].y - c[0].y));
                        let passage = e.gatehouses.iter().filter(|gh| matches!(gh.kind.as_str(), "water" | "shore")).any(|gh| {
                            g::distance(p, gh.passage[0], gh.passage[1]).0 <= 25.0
                        });
                        // Water a full raster cell deep: the curtain hugs a bank within one cell.
                        let cell = W / N as f64;
                        let deep = (0..8).all(|k| {
                            let a = k as f64 * std::f64::consts::FRAC_PI_4;
                            s.wet(pt(p.x + cell * a.cos(), p.y + cell * a.sin()))
                        });
                        if s.wet(p) && deep && !passage {
                            wet += dist(c[0], c[1]) / k as f64;
                        }
                    }
                }
                assert!(wet <= 10.0, "{style}: {wet:.0} m of curtain in water away from a water gate");
            }
        }
    }
    assert!(crossings > 0, "the town must exercise street crossings");
}

/// Defects 4 and 6: once the town is final, gates are its real crossings,
/// gatehouses stand on its streets, no structure covers a final street and
/// no block keeps land in the reserve.
#[test]
fn settle_follows_the_final_streets_and_blocks() {
    let water = vec![0u8; N * N];
    let height = vec![10.0f32; N * N];
    let s = surface(&height, &water);
    let (e, mut streets) = built("flanked", "wall", &water, 60_000);
    // The diagonal street is pruned, a later minor street crosses the
    // north-east front: it opens no gap, it ends at the wall on both sides.
    streets.remove(2);
    streets.push(street(&[(1000.0, 1000.0), (1400.0, 1400.0)], 2, 5.0));
    let tower = e.towers_detail[e.towers_detail.len() / 2].center;
    let block = Block {
        shape: g::rectangle(
            tower.x - 25.0,
            tower.y - 25.0,
            tower.x + 25.0,
            tower.y + 25.0,
        ),
        quarter: 0,
        kind: "block".into(),
        axis: pt(1.0, 0.0),
        zone: "core".into(),
        phase: None,
    };
    let mut layout = Layout {
        config: None,
        programme: None,
        key: "settle".into(),
        culture: "european-organic".into(),
        center: pt(1000.0, 1000.0),
        quarters: vec![],
        streets: streets.clone(),
        blocks: vec![block],
        warnings: vec![],
        enclosures: vec![e],
        phases: vec![],
        archetype: String::new(),
        structure: None,
        claim: Default::default(),
    };
    settle(&mut layout, s);
    let e = &layout.enclosures[0];
    let later = (pt(1000.0, 1000.0), pt(1400.0, 1400.0));
    assert!(e.gates.iter().all(|&q| g::distance(q, later.0, later.1).0 > 1.0), "the later minor street opened a gate");
    let streets = layout.streets.clone();
    let crossings = composition::gates(&e.path, &streets);
    assert_eq!(e.gates.len(), crossings.len());
    assert!(
        crossings
            .iter()
            .all(|c| e.gates.iter().any(|q| dist(*q, *c) < 8.0))
    );
    let ribbons: Vec<Shape> = streets
        .iter()
        .flat_map(|st| g::ribbon(&st.path, &st.widths))
        .collect();
    for gh in e.gatehouses.iter().filter(|gh| gh.kind != "water") {
        let m = pt(
            (gh.passage[0].x + gh.passage[1].x) * 0.5,
            (gh.passage[0].y + gh.passage[1].y) * 0.5,
        );
        assert!(
            ribbons.iter().any(|r| g::contains(r, m)),
            "gatehouse off street"
        );
    }
    let covered: f64 = structures(e)
        .iter()
        .flat_map(|sh| ribbons.iter().flat_map(move |r| g::intersection(sh, r)))
        .map(|sh| g::area(&sh))
        .sum();
    assert!(covered < 1.0, "{covered:.1} m² of street under structures");
    let in_reserve: f64 = layout
        .blocks
        .iter()
        .flat_map(|b| e.reserve.iter().flat_map(|r| g::intersection(&b.shape, r)))
        .map(|sh| g::area(&sh))
        .sum();
    assert!(
        in_reserve < 1.0,
        "{in_reserve:.1} m² of block in the reserve"
    );
    assert_eq!(e.towers.len(), e.towers_detail.len());
}

/// Gates are through crossings: a lane run up to the curtain opens none,
/// a street through it or two street ends meeting on it from both sides do.
#[test]
fn a_street_ending_on_the_curtain_opens_no_gate() {
    let path = octagon();
    let near = Near::new(&path, 40.0);
    // The east side at y = 1000, where the plain streets cross.
    let on = |y: f64| {
        let a = pt(900.0, y);
        let b = pt(1600.0, y);
        let k = near.crossed(a, b)[0..]
            .iter()
            .copied()
            .find(|&k| g::segment_hit(a, b, path[k], path[k + 1]).is_some())
            .unwrap();
        g::segment_hit(a, b, path[k], path[k + 1]).unwrap().1
    };
    let (p, q) = (on(950.0), on(1050.0));
    let lane = street(&[(900.0, 950.0), (p.x, p.y)], 3, 3.0);
    assert!(composition::gates(&path, std::slice::from_ref(&lane)).is_empty());
    let inner = street(&[(900.0, 1050.0), (q.x, q.y)], 2, 4.0);
    let outer = street(&[(q.x, q.y), (1600.0, 1050.0)], 2, 4.0);
    let through = street(&[(900.0, 1000.0), (1600.0, 1000.0)], 2, 4.0);
    let gates = composition::gates(&path, &[lane, inner, outer, through]);
    assert_eq!(gates.len(), 2, "{gates:?}");
    assert!(
        gates
            .iter()
            .all(|g| (g.y - 1000.0).abs() < 1.0 || dist(*g, q) < 1.0)
    );
}

/// Dead ends stop at the wall face: a street from the town ending on the
/// curtain axis, and one from outside ending in the reserve, are cut back
/// to the inner face and the reserve edge; a street through the curtain
/// (a gate), even one ending in the berm beyond, and a street with a
/// junction on the curtain are untouched.
#[test]
fn dead_ends_stop_at_the_wall_face() {
    let square: Vec<Point> = [
        (0.0, 0.0),
        (200.0, 0.0),
        (200.0, 200.0),
        (0.0, 200.0),
        (0.0, 0.0),
    ]
    .iter()
    .map(|&(x, y)| pt(x, y))
    .collect();
    // Reserve: the curtain body and a 10 m berm outside the east front.
    let reserve = vec![g::rectangle(200.0, -5.0, 210.0, 205.0)];
    let mut enclosures = vec![Enclosure {
        path: square,
        kind: "wall".into(),
        style: "curtain".into(),
        reserve,
        ..Default::default()
    }];
    let mut streets = vec![
        street(&[(100.0, 50.0), (200.0, 50.0)], 2, 4.0),
        street(&[(260.0, 100.0), (204.0, 100.0)], 2, 4.0),
        street(&[(100.0, 150.0), (300.0, 150.0)], 2, 4.0),
        street(&[(100.0, 120.0), (200.0, 120.0)], 2, 4.0),
        street(&[(200.0, 120.0), (200.0, 130.0), (150.0, 130.0)], 3, 3.0),
        // Through the curtain, ending on the causeway in the berm.
        street(&[(100.0, 180.0), (206.0, 180.0)], 2, 4.0),
    ];
    let before = streets.clone();
    let (h, w) = (vec![10.0; N * N], vec![0; N * N]);
    stop_at_curtains(&mut streets, &WallIndex::new(&enclosures, &[]), &mut enclosures, surface(&h, &w), Some(0.0));
    let end = |s: &Street| *s.path.last().unwrap();
    assert!(
        (end(&streets[0]).x - 198.5).abs() < 0.3,
        "{:?}",
        end(&streets[0])
    );
    assert!(
        (end(&streets[1]).x - 210.0).abs() < 0.3,
        "{:?}",
        end(&streets[1])
    );
    assert_eq!(streets[2].path, before[2].path);
    assert_eq!(streets[3].path, before[3].path);
    assert_eq!(streets[4].path, before[4].path);
    assert_eq!(
        streets[5].path, before[5].path,
        "a gate street keeps its gate"
    );
    // The corridor freed on the curtain body is the fortification's again.
    assert!(enclosures[0].reserve.len() > 1);
}

/// A dead end cut back to its mouth goes whole: a close running into an inner berm is not left as a
/// 1 m stub on its host street (medina 10k: closes of 1.1 m beside the gates).
#[test]
fn a_dead_end_cut_back_to_a_stub_goes() {
    let square: Vec<Point> = [(0.0, 0.0), (200.0, 0.0), (200.0, 200.0), (0.0, 200.0), (0.0, 0.0)].iter().map(|&(x, y)| pt(x, y)).collect();
    let mut enclosures = vec![Enclosure { path: square, kind: "wall".into(), style: "curtain".into(), reserve: vec![g::rectangle(185.0, 0.0, 200.0, 200.0)], ..Default::default() }];
    let host = street(&[(184.0, 10.0), (184.0, 190.0)], 2, 4.0);
    let mut streets = vec![host.clone(), street(&[(184.0, 100.0), (196.0, 100.0)], 4, 3.0)];
    let (h, w) = (vec![10.0; N * N], vec![0; N * N]);
    stop_at_curtains(&mut streets, &WallIndex::new(&enclosures, &[]), &mut enclosures, surface(&h, &w), Some(0.0));
    assert_eq!(streets.len(), 1, "a stub is left: {:?}", streets.iter().map(|s| &s.path).collect::<Vec<_>>());
    assert_eq!(streets[0].path, host.path);
}

/// No cul-de-sac beside a gate: a street shut at the wall joins the gate street behind the gatehouse
/// (a shared vertex), and a street ending on another street's segment (a T) is no dead end.
#[test]
fn an_end_shut_at_the_wall_joins_the_gate_street() {
    let square: Vec<Point> = [(0.0, 0.0), (200.0, 0.0), (200.0, 200.0), (0.0, 200.0), (0.0, 0.0)].iter().map(|&(x, y)| pt(x, y)).collect();
    let mut enclosures = vec![Enclosure { path: square, kind: "wall".into(), style: "curtain".into(), reserve: vec![g::rectangle(198.0, 0.0, 202.0, 200.0)], ..Default::default() }];
    // The gate street through the east curtain at y = 100, a street shut at the wall 12 m north
    // of it, and a street ending in the reserve on the gate street's segment.
    let gate = street(&[(100.0, 100.0), (300.0, 100.0)], 1, 6.0);
    let shut = street(&[(150.0, 160.0), (180.0, 112.0), (200.0, 112.0)], 2, 4.0);
    let tee = street(&[(150.0, 60.0), (199.0, 99.7)], 2, 4.0);
    let mut streets = vec![gate.clone(), shut, tee.clone()];
    let (h, w) = (vec![10.0; N * N], vec![0; N * N]);
    stop_at_curtains(&mut streets, &WallIndex::new(&enclosures, &[]), &mut enclosures, surface(&h, &w), Some(0.0));
    let end = *streets[1].path.last().unwrap();
    assert!((end.y - 100.0).abs() < 1e-6 && end.x < 198.0, "the shut street joins the gate street: {:?}", streets[1].path);
    assert!(streets[0].path.contains(&end), "the junction is a vertex of the gate street");
    assert_eq!((streets[0].path[0], *streets[0].path.last().unwrap()), (gate.path[0], gate.path[1]));
    assert_eq!(streets[2].path, tee.path, "a T is no dead end");
}

/// A main road shut at the wall stays out of the moat: its outer piece, ending on the berm, is cut back
/// `LIP_MARGIN` m beyond the outer lip and joins the gate street there at a shared vertex (medina 10k:
/// a regional road crossed the ditch and ended against the wall beside the gate).
#[test]
fn a_road_shut_at_the_wall_stays_out_of_the_moat() {
    use crate::urban::MoatSpec;
    use crate::urban::types::{MoatReach, MoatRun};
    let square: Vec<Point> = [(0.0, 0.0), (200.0, 0.0), (200.0, 200.0), (0.0, 200.0), (0.0, 0.0)].iter().map(|&(x, y)| pt(x, y)).collect();
    let lip = |d: f64| vec![pt(-d, -d), pt(200.0 + d, -d), pt(200.0 + d, 200.0 + d), pt(-d, 200.0 + d)];
    let run = MoatRun {
        closed: true,
        inner: lip(10.0),
        outer: lip(20.0),
        rim: vec![0.0; 4],
        bed: vec![-3.0; 4],
        ends: ["closed".into(), "closed".into()],
        reaches: vec![MoatReach { from: 0, to: 0, supply: "dry".into(), level: None }],
    };
    let moat = MoatSpec { form: "earth".into(), width_m: 10.0, depth_m: 3.0, runs: vec![run], ..Default::default() };
    let mut enclosures = vec![Enclosure { path: square, kind: "wall".into(), style: "curtain".into(), moat: Some(moat), ..Default::default() }];
    let gate = street(&[(100.0, 100.0), (300.0, 100.0)], 1, 6.0);
    let shut = street(&[(300.0, 140.0), (205.0, 140.0)], 1, 4.0);
    let mut streets = vec![gate.clone(), shut];
    let (h, w) = (vec![10.0; N * N], vec![0; N * N]);
    stop_at_curtains(&mut streets, &WallIndex::new(&enclosures, &[]), &mut enclosures, surface(&h, &w), Some(0.0));
    let end = *streets[1].path.last().unwrap();
    assert!((end.y - 100.0).abs() < 1e-6 && end.x > 220.0 && end.x < 224.0, "the shut road joins the gate street beyond the lip: {:?}", streets[1].path);
    assert!(streets[1].path.iter().all(|p| p.x > 220.0), "the shut road enters the moat: {:?}", streets[1].path);
    assert!(streets[0].path.contains(&end), "the junction is a vertex of the gate street");
}

/// Walls and moats first: a street lying in the moat band away from a gate leaves it, and a gate
/// street ending in the ditch runs on beyond the outer lip to the street outside.
#[test]
fn streets_obey_the_moat_band() {
    use crate::urban::MoatSpec;
    use crate::urban::types::{MoatReach, MoatRun};
    let square: Vec<Point> = [(0.0, 0.0), (200.0, 0.0), (200.0, 200.0), (0.0, 200.0), (0.0, 0.0)].iter().map(|&(x, y)| pt(x, y)).collect();
    let lip = |d: f64| vec![pt(-d, -d), pt(200.0 + d, -d), pt(200.0 + d, 200.0 + d), pt(-d, 200.0 + d)];
    let run = MoatRun {
        closed: true,
        inner: lip(10.0),
        outer: lip(20.0),
        rim: vec![0.0; 4],
        bed: vec![-3.0; 4],
        ends: ["closed".into(), "closed".into()],
        reaches: vec![MoatReach { from: 0, to: 0, supply: "dry".into(), level: None }],
    };
    let moat = MoatSpec { form: "earth".into(), width_m: 10.0, depth_m: 3.0, runs: vec![run], ..Default::default() };
    let enclosures = vec![Enclosure { path: square, kind: "wall".into(), style: "curtain".into(), gates: vec![pt(200.0, 100.0)], moat: Some(moat), ..Default::default() }];
    let gate = street(&[(100.0, 100.0), (212.0, 100.0)], 1, 6.0);
    let along = street(&[(215.0, 20.0), (215.0, 60.0)], 2, 4.0);
    let outside = street(&[(250.0, 50.0), (250.0, 150.0)], 1, 6.0);
    let mut streets = vec![gate, along, outside];
    let (h, w) = (vec![10.0; N * N], vec![0; N * N]);
    super::obey::obey_moats(&mut streets, &WallIndex::new(&enclosures, &[]), &enclosures, &[], surface(&h, &w));
    assert_eq!(streets.len(), 2, "the street along the band stays: {:?}", streets.iter().map(|s| &s.path).collect::<Vec<_>>());
    let link = pt(250.0, 100.0);
    assert!(streets[0].path.iter().any(|p| p.x > 222.9 && p.x < 224.1) && streets[0].path.last() == Some(&link), "the gate street is not carried over the ditch: {:?}", streets[0].path);
    assert!(streets[1].path.contains(&link), "the link is no vertex of the street outside");
}
