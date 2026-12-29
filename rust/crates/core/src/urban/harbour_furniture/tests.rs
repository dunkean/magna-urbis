use super::*;

const N: usize = 64;
const WIDTH: f64 = 256.0;

/// Flat ground with water of kind `code` for `x` in `[from, to)` (4 m cells).
fn raster(code: u8, from: f64, to: f64) -> (Vec<f32>, Vec<u8>) {
    let water = (0..N * N)
        .map(|i| {
            let x = ((i % N) as f64 + 0.5) * WIDTH / N as f64;
            if x >= from && x < to { code } else { 0 }
        })
        .collect();
    (vec![1.0; N * N], water)
}
fn ground<'a>(height: &'a [f32], water: &'a [u8]) -> Surface<'a> {
    Surface { geometry: None, width: WIDTH, n: N, height, water, interpolation: Default::default() }
}
fn rectangle(x0: f64, y0: f64, x1: f64, y1: f64) -> Shape {
    Shape { outer: vec![Point { x: x0, y: y0 }, Point { x: x1, y: y0 }, Point { x: x1, y: y1 }, Point { x: x0, y: y1 }], holes: vec![] }
}
/// A quay street along `x`, from y = 40 to y = 216, with its platform.
fn quay(x: f64) -> (Vec<Street>, Vec<Quay>) {
    let street = Street { path: vec![Point { x, y: 40.0 }, Point { x, y: 216.0 }], widths: vec![6.0; 2], rank: 2, role: "quay".into() };
    let platform = Quay { kind: "quay".into(), shape: rectangle(x - 3.0, 40.0, x + 3.0, 216.0), deck_z_m: 2.0, material: "stone".into() };
    (vec![street], vec![platform])
}
fn count(found: &Plan, kind: &str) -> usize {
    found.items.iter().filter(|q| q.kind == kind).count()
}

/// Sea for x < 128: a merchant quay gets its quay wall, its cranes and its
/// boats, every hull on the water and clear of the existing pier; the
/// same seed gives the same harbour.
#[test]
fn a_sea_quay_is_furnished_on_clear_water() {
    let (height, water) = raster(1, 0.0, 128.0);
    let surface = ground(&height, &water);
    let (mut streets, mut platforms) = quay(132.0);
    streets.push(Street { path: vec![Point { x: 132.0, y: 100.0 }, Point { x: 100.0, y: 100.0 }], widths: vec![5.0; 2], rank: 3, role: "pier".into() });
    platforms.push(Quay { kind: "pier".into(), shape: rectangle(100.0, 97.5, 132.0, 102.5), deck_z_m: 2.0, material: "timber".into() });
    let harbour = plan("seed", "hanseatic", 10_000, "merchant-quay", &streets, &platforms, surface);
    assert_eq!(harbour.site, "sea");
    assert_eq!(harbour.family, "north-european");
    assert_eq!(harbour.types, vec!["merchant-quay"]);
    assert!(count(&harbour, "kerb") >= 10, "quay wall: {} kerbs", count(&harbour, "kerb"));
    assert!(count(&harbour, "crane") >= 1 && count(&harbour, "crane") == count(&harbour, "crane-jib"), "cranes {}", count(&harbour, "crane"));
    assert!(count(&harbour, "boat") <= MAX_BOATS);
    for item in harbour.items.iter().filter(|q| q.kind == "boat") {
        for p in &item.shape.outer {
            assert!(surface.wet(*p), "hull vertex on land: {p:?}");
            assert!(!(p.x > 100.0 && p.y > 97.5 && p.y < 102.5), "hull across the pier: {p:?}");
        }
        assert!(item.deck_z_m.is_finite());
    }
    let again = plan("seed", "hanseatic", 10_000, "merchant-quay", &streets, &platforms, surface);
    assert_eq!(harbour.items.len(), again.items.len());
    assert!(harbour.items.iter().zip(&again.items).all(|(a, b)| a.kind == b.kind && a.material == b.material && a.shape == b.shape));
}

/// The type is drawn with the town seed: stable for one town, varied
/// between towns of the same culture, always one the family builds on
/// that water; the planner reads the same draw for its moles.
#[test]
fn the_harbour_type_is_seeded_and_varies_between_towns() {
    let (height, water) = raster(1, 0.0, 128.0);
    let surface = ground(&height, &water);
    let (streets, platforms) = quay(132.0);
    assert_eq!(site_of("hanseatic", &streets, surface), Some("sea"));
    let family = &data()["families"]["north-european"]["types"];
    let mut seen = std::collections::BTreeSet::new();
    for town in 0..40 {
        let seed = format!("seed\u{1}settlement:town-{town}");
        let harbour = plan(&seed, "hanseatic", 10_000, "auto", &streets, &platforms, surface);
        assert!(!harbour.types.is_empty() && harbour.types.len() <= 2);
        for name in &harbour.types {
            assert!(family[*name].is_number(), "{name} is not a type of the family");
        }
        let choice = choose(&seed, "hanseatic", 10_000, "auto", "sea");
        assert_eq!(harbour.types, choice.types);
        assert_eq!(keeps_moles(&seed, "hanseatic", 10_000, "auto", &streets, surface), choice.moles);
        if choice.moles {
            assert!(num(&data()["types"][choice.types[0]], "moles", 0.0) > 0.0, "{} never keeps the moles", choice.types[0]);
        }
        seen.insert(harbour.types[0]);
    }
    assert!(seen.len() >= 3, "types drawn over 40 towns: {seen:?}");
    // A river-only type is never drawn on the sea, nor a village-only one in a town.
    assert!(!seen.contains("staithe") && !seen.contains("ferry-landing"));
    // `bare` and a quay away from the water keep the planner's works.
    assert!(keeps_moles("seed", "hanseatic", 10_000, "bare", &streets, surface));
    assert!(keeps_moles("seed", "hanseatic", 10_000, "auto", &quay(210.0).0, surface));
}

/// A 24 m river is a landing: two or three small boats alongside the bank
/// (parallel to the flow), no stage, crane, slip or raft, nothing past
/// the near half of the channel. Whatever the type asks for (a fishing
/// harbour moors stern-to on the sea).
#[test]
fn a_river_staithe_keeps_the_channel_free() {
    let (height, water) = raster(3, 116.0, 140.0);
    let surface = ground(&height, &water);
    let (streets, platforms) = quay(144.0);
    for wanted in ["staithe", "fishing-harbour"] {
        let harbour = plan("seed", "hanseatic", 4000, wanted, &streets, &platforms, surface);
        assert_eq!(harbour.site, "river");
        assert_eq!(harbour.types, vec![wanted]);
        assert!(count(&harbour, "basin") == 0 && count(&harbour, "breakwater") == 0);
        for kind in ["jetty", "crane", "slip", "raft", "boat-ashore"] {
            assert_eq!(count(&harbour, kind), 0, "{kind} on a 24 m river ({wanted})");
        }
        let boats: Vec<&Quay> = harbour.items.iter().filter(|q| q.kind == "boat").collect();
        assert!(!boats.is_empty() && boats.len() <= 3, "{} boats on a 24 m river ({wanted})", boats.len());
        for boat in boats {
            let (x0, y0, x1, y1) = bbox(&boat.shape.outer);
            assert!(y1 - y0 > x1 - x0, "boat square to the bank ({wanted})");
            assert!(boat.shape.outer.iter().all(|p| p.x > 127.0), "boat across the channel ({wanted})");
        }
    }
}

/// On an open sea front each forced type builds what its name says: a
/// mole harbour its breakwater, a fishing harbour its jetties, a shipyard
/// its slips, a small-craft basin its pontoon comb.
#[test]
fn each_harbour_type_builds_its_own_works_on_a_sea_front() {
    let (height, water) = raster(1, 0.0, 128.0);
    let surface = ground(&height, &water);
    let (streets, platforms) = quay(132.0);
    let built = |wanted: &str| plan("seed", "hanseatic", 10_000, wanted, &streets, &platforms, surface);
    assert!(count(&built("mole-harbour"), "breakwater") >= 2, "a mole harbour without its mole");
    assert!(count(&built("fishing-harbour"), "jetty") >= 3, "a fishing harbour without its jetties");
    assert!(count(&built("shipyard"), "slip") >= 3, "a shipyard without its slips");
    assert!(count(&built("small-craft-basin"), "jetty") >= 6, "a small-craft basin without its comb");
    assert_eq!(count(&built("merchant-quay"), "breakwater"), 0);
}

/// A town on a 56 m river with a bridge and no quay lands its boats: a
/// plain landing strip, three posts and small boats alongside the town bank,
/// parallel to the flow and clear of the bridge.
#[test]
fn a_river_town_without_quay_lands_its_boats_beside_its_bridge() {
    let (height, water) = raster(3, 84.0, 140.0);
    let surface = ground(&height, &water);
    let mut layout: Layout = serde_json::from_value(serde_json::json!({
        "key": "village", "culture": "hanseatic", "center": {"x": 200.0, "y": 128.0},
        "quarters": [], "warnings": [], "structure": {},
        // The town's own bridge: a block stands 30 m from its town end.
        "blocks": [{"shape": {"outer": [{"x": 160.0, "y": 150.0}, {"x": 200.0, "y": 150.0}, {"x": 200.0, "y": 180.0}, {"x": 160.0, "y": 180.0}], "holes": []}, "quarter": 0, "kind": "core", "axis": {"x": 1.0, "y": 0.0}}],
        "streets": [{"path": [{"x": 160.0, "y": 128.0}, {"x": 60.0, "y": 128.0}], "widths": [5.0, 5.0], "rank": 2, "role": "bridge"}]
    }))
    .unwrap();
    furnish("seed", &mut layout, 2500, &LayoutConfig::default(), surface, &[]);
    let items = &layout.structure.as_ref().unwrap().quays;
    let of = |kind: &str| items.iter().filter(|q| q.kind == kind).collect::<Vec<_>>();
    assert_eq!(of("landing").len(), 1, "one plain landing strip");
    assert!(of("kerb").is_empty() && of("jetty").is_empty() && of("shiphouse").is_empty());
    assert_eq!(of("post").len(), 3);
    let boats = of("boat");
    assert!(!boats.is_empty() && boats.len() <= 3, "{} boats at the landing", boats.len());
    for boat in boats {
        let (x0, y0, x1, y1) = bbox(&boat.shape.outer);
        assert!(y1 - y0 > x1 - x0, "boat square to the river");
        assert!(x0 > 127.0 && x1 < 140.0, "boat off the town bank: {x0}..{x1}");
        assert!(y1 < 120.0 || y0 > 136.0, "boat under the bridge");
    }
    // Idempotent.
    furnish("seed", &mut layout, 2500, &LayoutConfig::default(), surface, &[]);
    assert_eq!(layout.structure.as_ref().unwrap().quays.iter().filter(|q| q.kind == "post").count(), 3);
}

/// A 512 m map of 4 m cells, sea all round an island of radius 90 m
/// centred on (256, 256), with a cove 28 m wide cut 46 m into its east
/// shore; `streets` are the settlement's own.
fn island_village(streets: serde_json::Value) -> ((Vec<f32>, Vec<u8>), Layout) {
    let n = 128;
    let water = (0..n * n)
        .map(|i| {
            let (x, y) = (((i % n) as f64 + 0.5) * 4.0, ((i / n) as f64 + 0.5) * 4.0);
            let land = (x - 256.0).hypot(y - 256.0) < 90.0 && !(x > 300.0 && (y - 256.0).abs() < 14.0);
            u8::from(!land)
        })
        .collect();
    let layout = serde_json::from_value(serde_json::json!({
        "key": "isle", "culture": "hanseatic", "center": {"x": 256.0, "y": 256.0},
        "quarters": [], "blocks": [], "warnings": [], "structure": {}, "streets": streets
    }))
    .unwrap();
    ((vec![1.0; n * n], water), layout)
}
fn isle<'a>(height: &'a [f32], water: &'a [u8]) -> Surface<'a> {
    Surface { geometry: None, width: 512.0, n: 128, height, water, interpolation: Default::default() }
}
fn of<'a>(layout: &'a Layout, kind: &str) -> Vec<&'a Quay> {
    layout.structure.as_ref().unwrap().quays.iter().filter(|q| q.kind == kind).collect()
}

#[test]
fn an_inland_village_on_a_large_island_trades_on_the_coast_not_its_pond() {
    let ((height, mut water), mut layout) = island_village(serde_json::json!([
        {"path": [{"x": 236.0, "y": 256.0}, {"x": 256.0, "y": 256.0}], "widths": [4.0, 4.0], "rank": 3, "role": "street"}
    ]));
    for (i, code) in water.iter_mut().enumerate() {
        let (x, y) = (i % 128, i / 128);
        *code = if !(10..118).contains(&x) || !(10..118).contains(&y) { 1 }
            else if (68..76).contains(&x) && (58..70).contains(&y) { 2 }
            else { 0 };
    }
    let surface = isle(&height, &water);
    furnish("island-trade", &mut layout, 300, &LayoutConfig::default(), surface, &[]);
    let pier = of(&layout, "pier");
    assert_eq!(pier.len(), 1);
    assert!(pier[0].shape.outer.iter().all(|&p| surface.classify_water(p) == 1));
    assert_eq!(of(&layout, "cargo").len(), 1);
    assert!(!of(&layout, "boat").is_empty());
    assert!(layout.streets.iter().any(|s| s.role == "track" && s.path.iter().all(|&p| !surface.wet(p))));
}

#[test]
fn an_island_town_above_an_impassable_scarp_keeps_the_berth_without_a_false_track() {
    let ((mut height, water), mut layout) = island_village(serde_json::json!([
        {"path": [{"x": 246.0, "y": 256.0}, {"x": 256.0, "y": 256.0}], "widths": [4.0, 4.0], "rank": 3, "role": "street"}
    ]));
    for (i, h) in height.iter_mut().enumerate() {
        let (x, y) = (((i % 128) as f64 + 0.5) * 4.0, ((i / 128) as f64 + 0.5) * 4.0);
        if (x - 256.0).hypot(y - 256.0) < 24.0 { *h = 120.0; }
    }
    let surface = isle(&height, &water);
    furnish("scarp", &mut layout, 3000, &LayoutConfig::default(), surface, &[]);
    assert_eq!(of(&layout, "landing").len(), 1);
    assert_eq!(of(&layout, "cargo").len(), 1);
    assert!(!layout.streets.iter().any(|s| s.role == "track"));
}

#[test]
fn an_island_village_keeps_its_working_quay() {
    let (height, mut water) = raster(1, 0.0, 128.0);
    for (i, code) in water.iter_mut().enumerate() {
        if i % N >= N - 4 || !(4..N - 4).contains(&(i / N)) { *code = 1; }
    }
    let (streets, platforms) = quay(132.0);
    let mut layout: Layout = serde_json::from_value(serde_json::json!({
        "key": "isle", "culture": "hanseatic", "center": {"x": 180.0, "y": 128.0},
        "quarters": [], "blocks": [], "warnings": [], "structure": {"quays": platforms}, "streets": streets
    })).unwrap();
    furnish("island-port", &mut layout, 300, &LayoutConfig::default(), ground(&height, &water), &[]);
    assert!(layout.streets.iter().any(|s| s.role == "quay"));
    assert!(!of(&layout, "quay").is_empty());
    assert!(of(&layout, "landing").is_empty());
}

/// A village in the middle of a small island, its streets 40 m from any
/// shore, gets a detached landing in the island's cove: one plain strip,
/// its posts, boats on the water, and a track to the village.
#[test]
fn an_island_village_away_from_its_shore_gets_a_detached_landing_in_a_cove() {
    let ((height, water), mut layout) = island_village(serde_json::json!([
        {"path": [{"x": 236.0, "y": 256.0}, {"x": 256.0, "y": 256.0}], "widths": [4.0, 4.0], "rank": 3, "role": "street"}
    ]));
    let surface = isle(&height, &water);
    furnish("seed", &mut layout, 300, &LayoutConfig::default(), surface, &[]);
    let kerbs = of(&layout, "landing");
    assert_eq!(kerbs.len(), 1, "one landing");
    assert!(of(&layout, "kerb").is_empty() && of(&layout, "jetty").is_empty() && of(&layout, "shiphouse").is_empty());
    let c = mean(&kerbs[0].shape.outer);
    assert!(c.x > 288.0 && c.x < 350.0 && (c.y - 256.0).abs() < 20.0, "the landing is not in the cove: {c:?}");
    let boats = of(&layout, "boat");
    assert!(!boats.is_empty() && boats.len() <= 3, "{} boats", boats.len());
    assert!(boats.iter().all(|b| b.shape.outer.iter().all(|&p| surface.wet(p))), "a boat on land");
    assert!(of(&layout, "breakwater").is_empty() && of(&layout, "crane").is_empty());
    let track = layout.streets.iter().find(|s| s.role == "track").expect("no track to the landing");
    let ends = [track.path[0], *track.path.last().unwrap()];
    assert!(ends.iter().any(|&p| dist(p, Point { x: 256.0, y: 256.0 }) < 1.0), "the track misses the village: {ends:?}");
    assert!(ends.iter().any(|&p| dist(p, c) < 8.0), "the track misses the landing: {ends:?}");
    // Idempotent: a second pass adds nothing.
    furnish("seed", &mut layout, 300, &LayoutConfig::default(), surface, &[]);
    assert_eq!(of(&layout, "landing").len(), 1);
    assert_eq!(layout.streets.iter().filter(|s| s.role == "track").count(), 1);
}

/// An island village whose streets reach the water lands its boats on its
/// own waterfront (the west shore).
#[test]
fn an_island_village_on_its_shore_lands_on_its_own_waterfront() {
    let ((height, water), mut layout) = island_village(serde_json::json!([
        {"path": [{"x": 256.0, "y": 256.0}, {"x": 176.0, "y": 256.0}], "widths": [4.0, 4.0], "rank": 3, "role": "street"}
    ]));
    let surface = isle(&height, &water);
    furnish("seed", &mut layout, 300, &LayoutConfig::default(), surface, &[]);
    let kerbs = of(&layout, "landing");
    assert_eq!(kerbs.len(), 1);
    assert!(mean(&kerbs[0].shape.outer).x < 200.0, "the landing left its waterfront");
    assert!(of(&layout, "shiphouse").is_empty());
}

/// Fifteen islanders: one small structure (a landing strip) and at most
/// three boats; no jetty, shed, crane or breakwater.
#[test]
fn a_tiny_island_settlement_gets_one_small_landing() {
    let ((height, water), mut layout) = island_village(serde_json::json!([
        {"path": [{"x": 246.0, "y": 256.0}, {"x": 256.0, "y": 256.0}], "widths": [3.0, 3.0], "rank": 4, "role": "lane"}
    ]));
    let surface = isle(&height, &water);
    furnish("seed", &mut layout, 15, &LayoutConfig::default(), surface, &[]);
    let structures: usize = ["landing", "kerb", "jetty", "slip", "shiphouse", "quay", "breakwater", "crane"].iter().map(|k| of(&layout, k).len()).sum();
    assert_eq!(structures, 1, "{:?}", layout.structure.as_ref().unwrap().quays.iter().map(|q| &q.kind).collect::<Vec<_>>());
    assert!(of(&layout, "boat").len() + of(&layout, "boat-ashore").len() <= 3);
}

/// A village's quay and an Underdark town's quay become one plain landing
/// on the waterline: the planner's platforms and stages go, no kerb,
/// jetty, crane, breakwater or shed; a strip, its posts, two or three
/// boats on the water. A town of the surface keeps its quays.
#[test]
fn villages_and_underdark_ports_land_on_one_plain_strip() {
    let (height, water) = raster(1, 0.0, 128.0);
    let surface = ground(&height, &water);
    let built = |culture: &str, population: u32| {
        let (streets, platforms) = quay(132.0);
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "port", "culture": culture, "center": {"x": 180.0, "y": 128.0},
            "quarters": [], "blocks": [], "warnings": [], "structure": {"quays": platforms}, "streets": streets
        }))
        .unwrap();
        layout.streets.push(Street { path: vec![Point { x: 132.0, y: 100.0 }, Point { x: 110.0, y: 100.0 }], widths: vec![3.0; 2], rank: 3, role: "landing".into() });
        furnish("seed", &mut layout, population, &LayoutConfig::default(), surface, &[]);
        layout
    };
    for (culture, population) in [("hanseatic", 600), ("drow-enclave", 10_000)] {
        let layout = built(culture, population);
        let kinds: Vec<&str> = layout.structure.as_ref().unwrap().quays.iter().map(|q| q.kind.as_str()).collect();
        assert_eq!(kinds.iter().filter(|&&k| k == "landing").count(), 1, "{culture}: {kinds:?}");
        for kind in ["quay", "kerb", "jetty", "crane", "breakwater", "shiphouse", "slip", "pier", "basin"] {
            assert!(!kinds.contains(&kind), "{culture}: {kind} in a plain landing");
        }
        let boats: Vec<&Quay> = layout.structure.as_ref().unwrap().quays.iter().filter(|q| q.kind == "boat").collect();
        assert!(!boats.is_empty() && boats.len() <= 3, "{culture}: {} boats", boats.len());
        assert!(boats.iter().all(|b| b.shape.outer.iter().all(|&p| surface.wet(p))));
        assert!(!layout.streets.iter().any(|s| s.role == "landing"), "{culture}: the stage street stays");
        assert!(!layout.streets.iter().any(|s| s.role == "quay"), "{culture}: quay paving on the bank");
        let deck = layout.structure.as_ref().unwrap().quays.iter().find(|q| q.kind == "landing").unwrap().deck_z_m;
        assert!(layout.structure.as_ref().unwrap().quays.iter().filter(|q| q.kind == "post").all(|q| (q.deck_z_m - (deck - 0.1)).abs() < 1e-9), "{culture}: posts a metre above the deck");
        // The strip lies on the waterline.
        let strip = layout.structure.as_ref().unwrap().quays.iter().find(|q| q.kind == "landing").unwrap();
        let (x0, _, x1, _) = bbox(&strip.shape.outer);
        assert!(x0 < 128.0 && x1 > 126.0 && x1 - x0 < 3.0, "{culture}: strip at x {x0}..{x1}");
        // Idempotent.
        let mut again = layout.clone();
        furnish("seed", &mut again, population, &LayoutConfig::default(), surface, &[]);
        assert_eq!(again.structure.as_ref().unwrap().quays.len(), layout.structure.as_ref().unwrap().quays.len());
    }
    // A town: one quay band on the waterline (4.5 m on the bank, 1 m over
        // the water), no kerb, finger piers out of it, its boats beside them;
        // its quay street stays.
    let town = built("hanseatic", 10_000);
    let quays = &town.structure.as_ref().unwrap().quays;
    let bands: Vec<&Quay> = quays.iter().filter(|q| q.kind == "quay").collect();
    assert_eq!(bands.len(), 1, "{:?}", quays.iter().map(|q| q.kind.as_str()).collect::<Vec<_>>());
    let (x0, _, x1, _) = bbox(&bands[0].shape.outer);
    assert!(x0 > 125.5 && x0 < 128.0 && (x1 - x0 - 5.5).abs() < 0.6, "band at x {x0}..{x1}");
        assert!(!quays.iter().any(|q| q.kind == "kerb"));
    assert!(town.streets.iter().any(|s| s.role == "quay"));
        assert!(!town.streets.iter().any(|s| s.role == "landing"));
        let (streets, platforms) = quay(132.0);
        let mut port: Layout = serde_json::from_value(serde_json::json!({
            "key": "port", "culture": "hanseatic", "center": {"x": 180.0, "y": 128.0},
            "quarters": [], "blocks": [], "warnings": [], "structure": {"quays": platforms}, "streets": streets
        }))
        .unwrap();
        furnish("seed", &mut port, 10_000, &LayoutConfig { port_type: "merchant-quay".into(), ..LayoutConfig::default() }, surface, &[]);
        let piers = of(&port, "jetty").into_iter().filter(|q| bbox(&q.shape.outer).0 < 116.0).count();
        assert!(piers >= 2, "{piers} finger piers");
        assert!(of(&port, "boat").len() >= 3);
}

/// A port town on a plateau 40 m above the sea (x < 100), its streets 110 m
/// from the shore, with the coast profile `rise(x)` (m above the water).
fn cliff_port(rise: impl Fn(f64) -> f64) -> ((Vec<f32>, Vec<u8>), Layout) {
    let water = (0..N * N).map(|i| u8::from(((i % N) as f64 + 0.5) * 4.0 < 100.0)).collect();
    let height = (0..N * N).map(|i| { let x = ((i % N) as f64 + 0.5) * 4.0; if x < 100.0 { 0.0 } else { rise(x).min(40.0) as f32 } }).collect();
    let layout = serde_json::from_value(serde_json::json!({
        "key": "cliff", "culture": "hanseatic", "center": {"x": 225.0, "y": 128.0},
        "quarters": [], "blocks": [], "warnings": [], "structure": {},
        "streets": [{"path": [{"x": 210.0, "y": 128.0}, {"x": 240.0, "y": 128.0}], "widths": [5.0, 5.0], "rank": 2, "role": "street"}]
    }))
    .unwrap();
    ((height, water), layout)
}
fn port_cfg() -> LayoutConfig {
    LayoutConfig { site_archetype: "harbor".into(), ..LayoutConfig::default() }
}

#[test]
fn a_plain_seaside_place_lands_its_boats_even_with_a_clipped_quay() {
    for (population, clipped) in [(150, false), (800, true), (5000, false)] {
        let ((height, water), mut layout) = cliff_port(|_| 1.0);
        let surface = ground(&height, &water);
        let cfg = LayoutConfig { site_archetype: "plain".into(), ..Default::default() };
        if clipped { layout.streets[0].role = "quay".into(); }
        for _ in 0..2 {
            furnish("seed", &mut layout, population, &cfg, surface, &[]);
            assert_eq!(of(&layout, "landing").len(), 1);
            assert!(!of(&layout, "boat").is_empty());
            assert!(layout.streets.iter().any(|s| s.role == "track"));
            assert!(!layout.streets.iter().any(|s| s.role == "quay"));
        }
    }
}

#[test]
fn a_sea_jetty_crosses_the_vector_bank_and_moors_its_boats_in_open_water() {
    // Sea runs to x=97.3. A narrow tributary on the beach also reads wet
    // and lies in a cell labelled sea. It cannot serve as the sea front.
    let (_, water) = raster(1, 0.0, 120.0);
    let height: Vec<_> = (0..N * N).map(|i| ((i % N) as f32 * 4.0 + 2.0 - 97.3) * 0.025).collect();
    let geography = crate::urban::Geography::new(crate::urban::VectorGeography {
        land: vec![rectangle(97.3, 0.0, WIDTH, WIDTH).outer],
        water: vec![vec![rectangle(112.0, 100.0, 116.0, 150.0).outer]],
        ..Default::default()
    }, WIDTH).unwrap();
    let surface = Surface { geometry: Some(&geography), ..ground(&height, &water) };
    for (population, archetype) in [(70, "plain"), (200, "harbor"), (400, "plain"), (5000, "plain")] {
        let (_, mut layout) = cliff_port(|_| 1.0);
        let cfg = LayoutConfig { site_archetype: archetype.into(), ..Default::default() };
        if population == 200 {
            layout.streets = quay(122.0).0;
        }
        // A fenced block covers the shortest approach. The landing must
        // move along the front, not take a path through the enclosure.
        layout.blocks.push(serde_json::from_value(serde_json::json!({
            "shape": rectangle(97.5, 96.0, 110.0, 160.0), "quarter": 0, "kind": "core", "axis": {"x": 1.0, "y": 0.0}
        })).unwrap());
        furnish("seed", &mut layout, population, &cfg, surface, &[]);
        let decks = of(&layout, "landing");
        assert_eq!(decks.len(), 1, "{population}");
        let (x0, y0, x1, y1) = bbox(&decks[0].shape.outer);
        assert!(x0 < 89.3 && (97.3..100.0).contains(&x1) && y1 - y0 < 4.0);
        assert!(y1 < 96.0 || y0 > 160.0);
        let foot = Point { x: x1, y: (y0 + y1) * 0.5 };
        assert!(layout.streets.iter().any(|s| s.path.iter().any(|&p| dist(p, foot) < 1.0)));
        let boats = of(&layout, "boat");
        assert!(boats.len() >= if population < 150 { 1 } else { 2 });
        for boat in boats {
            assert!(boat.shape.outer.iter().all(|&p| p.x < 97.3 && surface.wet(p)));
            assert!(surface.raw_height_at(mean(&boat.shape.outer)) < -0.2);
        }
    }
}

/// p4 Burntisland. Replay the two banks, abutments and programme lot by
/// the crossing (captured V2 quarters request, coordinates in metres).
/// The only nearby street leads straight to the bridge. Its nearest
/// raster water is therefore in the bridge exclusion zone.
#[test]
fn fishing_from_a_mountain_bridge_uses_the_dry_shoulder() {
    let points = |xy: &[(f64, f64)]| xy.iter().map(|&(x,y)| Point { x, y }).collect::<Vec<_>>();
    let river = points(&[
        (6964.681,3898.080), (6960.969,3902.277), (6957.199,3906.459), (6953.336,3910.595),
        (6949.362,3914.669), (6945.273,3918.683), (6941.063,3922.640), (6936.752,3926.580),
        (6932.347,3930.539), (6927.851,3934.551), (6924.496,3930.787), (6928.990,3926.786),
        (6933.377,3922.852), (6937.652,3918.955), (6941.808,3915.059), (6945.854,3911.146),
        (6949.783,3907.178), (6953.613,3903.142), (6957.372,3899.039), (6961.101,3894.889),
    ]);
    let bank = points(&[(6955.236,3937.036), (6954.045,3936.958), (6960.727,3902.546),
        (6960.969,3902.277), (6964.681,3898.080), (6965.676,3899.825)]);
    let bridge = points(&[(6955.989,3897.591), (6959.062,3900.779), (6962.134,3903.967)]);
    let mut water = vec![0; 512 * 512];
    for i in [102244, 102755, 103266] { water[i] = 3; }
    let height: Vec<f32> = (0..512 * 512).map(|i| 756.0 + ((i % 512) as f32 - (i / 512) as f32) * 1.4).collect();
    for zone in ["temperate", "mediterranean"] {
        let mut geo = crate::urban::Geography::new(crate::urban::VectorGeography {
            land: vec![rectangle(0.0, 0.0, 10000.0, 10000.0).outer], water: vec![vec![river.clone()]], ..Default::default()
        }, 10000.0).unwrap();
        geo.set_climate_zone(zone);
        let surface = Surface { geometry: Some(&geo), width: 10000.0, n: 512, height: &height, water: &water, interpolation: Default::default() };
        let (_, mut layout) = cliff_port(|_| 1.0);
        layout.center = bridge[2];
        layout.blocks.push(serde_json::from_value(serde_json::json!({
            "shape": {"outer": bank, "holes":[]}, "quarter": 0, "kind": "reserve:programme", "axis": {"x":1.0,"y":0.0}
        })).unwrap());
        layout.streets = vec![
            Street { role: "bridge".into(), rank: 2, widths: vec![4.05; 3], path: bridge.clone() },
            Street { role: "approach".into(), rank: 2, widths: vec![4.05; 2], path: vec![bridge[2], Point { x: 6969.67, y: 3904.43 }] },
        ];
        fishing_landings("p4", &mut layout, 920, surface, &[]);
        if zone == "mediterranean" {
            assert!(layout.structure.unwrap().quays.is_empty());
            continue;
        }
        let decks = of(&layout, "landing");
        assert_eq!(decks.len(), 1);
        assert!(decks[0].shape.outer.iter().all(|&p| dist(p, bridge[1]) >= 15.0));
        assert!(decks[0].shape.outer.iter().any(|&p| surface.wet(p)));
        assert_eq!(of(&layout, "boat-ashore").len(), 1);
        assert!(of(&layout, "quay").is_empty());
        let track = layout.streets.last().unwrap();
        assert_eq!(track.role, "track");
        assert!(track.path.windows(2).all(|w| geo.segment_dry(w[0], w[1])
            && crate::urban::routing::segment_clear(surface, w[0], w[1], FOOTPATH_GRADE)));
    }
}

#[test]
fn a_routed_sea_approach_reserves_its_walk_and_reaches_the_jetty_foot() {
    let ((height, water), mut layout) = cliff_port(|x| if x < 112.0 { 1.0 } else { 1.0 + (x - 112.0) * 0.557 });
    let geo = crate::urban::Geography::new(crate::urban::VectorGeography {
        land: vec![rectangle(100.0, 0.0, WIDTH, WIDTH).outer], ..Default::default()
    }, WIDTH).unwrap();
    let surface = Surface { geometry: Some(&geo), ..ground(&height, &water) };
    layout.blocks.push(serde_json::from_value(serde_json::json!({
        "shape": rectangle(150.0, 1.0, 180.0, 255.0), "quarter": 0, "kind": "reserve", "axis": {"x":1.0,"y":0.0}
    })).unwrap());
    furnish("seed", &mut layout, 200, &port_cfg(), surface, &[]);
    let deck = of(&layout, "landing")[0];
    let (x0, _, x1, _) = bbox(&deck.shape.outer);
    assert!(x0 < 90.0 && x1 > 100.0);
    assert_eq!(of(&layout, "boat").len(), 2);
    let path = &layout.streets.iter().find(|s| s.role == "track").unwrap().path;
    assert!((path[0].x - x1).abs() < 0.01);
    for w in path.windows(2) {
        assert!(geo.segment_dry(w[0], w[1]));
        let steps = dist(w[0], w[1]).ceil().max(1.0) as usize;
        for k in 0..=steps {
            let p = Point { x: w[0].x + (w[1].x - w[0].x) * k as f64 / steps as f64, y: w[0].y + (w[1].y - w[0].y) * k as f64 / steps as f64 };
            assert!(layout.blocks.iter().all(|b| !magna_urbis_geom::contains(&b.shape, p)));
        }
    }
}

#[test]
fn a_bridge_village_can_walk_to_a_perennial_bank_beyond_25_metres() {
    let (height, water) = raster(3, 156.0, 164.0);
    for zone in ["temperate", "desert"] {
        let mut geography = crate::urban::Geography::new(crate::urban::VectorGeography {
            land: vec![rectangle(0.0, 0.0, WIDTH, WIDTH).outer],
            water: vec![vec![rectangle(156.0, -10.0, 164.0, WIDTH + 10.0).outer]],
            ..Default::default()
        }, WIDTH).unwrap();
        geography.set_climate_zone(zone);
        let surface = Surface { geometry: Some(&geography), ..ground(&height, &water) };
        let (_, mut layout) = cliff_port(|_| 1.0);
        let cfg = LayoutConfig { site_archetype: "bridge".into(), ..Default::default() };
        furnish("seed", &mut layout, 300, &cfg, surface, &[]);
        if zone == "desert" {
            assert!(layout.structure.unwrap().quays.is_empty());
        } else {
            assert_eq!(of(&layout, "landing").len(), 1);
            assert!(!of(&layout, "boat").is_empty() || !of(&layout, "boat-ashore").is_empty());
            assert!(layout.streets.iter().any(|s| s.role == "track"));
        }
    }
}

/// A shelf at the water (12 m at 1 m) under a 30° slope: a landing at the
/// foot and a path up to the town whose every leg keeps a footpath grade.
#[test]
fn a_plateau_port_lands_at_the_foot_of_its_slope_with_a_climbing_path() {
    let ((height, water), mut layout) = cliff_port(|x| if x < 112.0 { 1.0 } else { 1.0 + (x - 112.0) * 0.557 });
    let surface = ground(&height, &water);
    furnish("seed", &mut layout, 1200, &port_cfg(), surface, &[]);
    let items = &layout.structure.as_ref().unwrap().quays;
    let strip = items.iter().find(|q| q.kind == "landing").expect("no landing at the foot");
    assert!(bbox(&strip.shape.outer).0 < 101.0, "the landing is not at the water");
    assert!(items.iter().filter(|q| q.kind == "boat").all(|b| b.shape.outer.iter().all(|&p| surface.wet(p))));
    let track = layout.streets.iter().find(|s| s.role == "track").expect("no path up to the town");
    for w in track.path.windows(2) {
        let (run, climb) = (dist(w[0], w[1]), (surface.height_at(w[1]) - surface.height_at(w[0])).abs());
        assert!(climb <= FOOTPATH_GRADE * run + 0.5, "a leg climbs {climb:.1} m over {run:.1} m");
    }
    let (start, end) = (track.path[0], *track.path.last().unwrap());
    assert!(surface.height_at(start).min(surface.height_at(end)) < 3.0 && surface.height_at(start).max(surface.height_at(end)) > 35.0, "the path does not join the foot to the plateau");
}

/// A sheer cliff (35 m within 10 m of the water) lands nothing.
#[test]
fn a_sheer_cliff_lands_nothing() {
    let ((height, water), mut layout) = cliff_port(|x| (x - 100.0) * 3.5);
    let surface = ground(&height, &water);
    furnish("seed", &mut layout, 1200, &port_cfg(), surface, &[]);
    assert!(layout.structure.as_ref().unwrap().quays.is_empty());
    assert!(!layout.streets.iter().any(|s| s.role == "track"));
}

/// A steep bank (35°) with no shelf: no landing, a few boats moored at its
/// foot, a path down.
#[test]
fn a_steep_bank_without_shelf_gets_boats_only() {
    let ((height, water), mut layout) = cliff_port(|x| (x - 100.0) * 0.7);
    let surface = ground(&height, &water);
    furnish("seed", &mut layout, 1200, &port_cfg(), surface, &[]);
    let items = &layout.structure.as_ref().unwrap().quays;
    assert!(!items.iter().any(|q| q.kind == "landing" || q.kind == "post"), "a landing on a steep bank");
    let boats: Vec<&Quay> = items.iter().filter(|q| q.kind == "boat").collect();
    assert!(!boats.is_empty() && boats.iter().all(|b| b.shape.outer.iter().all(|&p| surface.wet(p))));
    assert!(layout.streets.iter().any(|s| s.role == "track"), "no path down to the boats");
}

/// A mainland village inland (the land reaches the map edge, no fishing
/// economy) gets no landing.
#[test]
fn a_mainland_inland_village_gets_no_landing() {
    let n = 128;
    let water: Vec<u8> = (0..n * n).map(|i| u8::from(((i % n) as f64 + 0.5) * 4.0 < 40.0)).collect();
    let height = vec![1.0; n * n];
    let surface = isle(&height, &water);
    let mut layout: Layout = serde_json::from_value(serde_json::json!({
        "key": "inland", "culture": "hanseatic", "center": {"x": 300.0, "y": 256.0},
        "quarters": [], "blocks": [], "warnings": [], "structure": {},
        "streets": [{"path": [{"x": 290.0, "y": 256.0}, {"x": 310.0, "y": 256.0}], "widths": [4.0, 4.0], "rank": 3, "role": "street"}]
    }))
    .unwrap();
    furnish("seed", &mut layout, 300, &LayoutConfig::default(), surface, &[]);
    assert!(layout.structure.as_ref().unwrap().quays.is_empty());
    assert!(!layout.streets.iter().any(|s| s.role == "track"));
}

/// A wide river (60 m) keeps its staithe stages and boats, all short of a
/// quarter of the channel, every boat alongside the bank.
#[test]
fn a_wide_river_staithe_stays_along_its_bank() {
    let (height, water) = raster(3, 84.0, 140.0);
    let surface = ground(&height, &water);
    let (streets, platforms) = quay(144.0);
    let harbour = plan("seed", "hanseatic", 6000, "staithe", &streets, &platforms, surface);
    assert_eq!(harbour.site, "river");
    assert!(count(&harbour, "boat") >= 3, "{} boats on a 60 m river", count(&harbour, "boat"));
    for item in harbour.items.iter().filter(|q| matches!(q.kind.as_str(), "boat" | "jetty" | "raft" | "slip")) {
        assert!(item.shape.outer.iter().all(|p| p.x > 140.0 - 0.25 * 56.0 - 0.5), "{} reaches past a quarter of the river", item.kind);
        if item.kind == "boat" {
            let (x0, y0, x1, y1) = bbox(&item.shape.outer);
            assert!(y1 - y0 > x1 - x0, "boat square to the bank");
        }
    }
}

/// `bare` keeps the planner's quays alone; a quay away from any water gets nothing.
#[test]
fn a_bare_port_and_a_dry_quay_get_no_furniture() {
    let (height, water) = raster(1, 0.0, 128.0);
    let surface = ground(&height, &water);
    let (streets, platforms) = quay(132.0);
    assert!(plan("seed", "hanseatic", 10_000, "bare", &streets, &platforms, surface).items.is_empty());
    let (dry, dry_platforms) = quay(210.0);
    assert_eq!(site_of("hanseatic", &dry, surface), None);
    let inland = plan("seed", "hanseatic", 10_000, "auto", &dry, &dry_platforms, surface);
    assert!(inland.items.is_empty() && inland.types.is_empty());
}

/// The catalogue is closed: families name known types, boat classes and
/// cultures; contributed cultures inherit the harbour family of their base.
#[test]
fn the_harbour_catalogue_is_consistent() {
    let (types, boats) = (&data()["types"], &data()["boats"]);
    let cultures = &super::super::catalogue()["cultures"];
    let mut listed = std::collections::BTreeMap::new();
    for (name, family) in data()["families"].as_object().unwrap() {
        for (kind, weight) in family["types"].as_object().unwrap() {
            assert!(types[kind].is_object() && weight.as_f64().is_some_and(|w| w > 0.0), "{name}: type {kind}");
        }
        for role in ["merchant", "lighter", "fishing", "small", "war", "ferry"] {
            let class = family["boats"][role].as_str().unwrap_or("");
            assert!(boats[class]["length"].as_f64().is_some_and(|l| l > 0.0), "{name}: boat {role} = {class}");
        }
        for culture in family["cultures"].as_array().unwrap() {
            let culture = culture.as_str().unwrap();
            assert!(cultures[culture].is_object(), "{name}: unknown culture {culture}");
            assert!(listed.insert(culture, name.as_str()).is_none(), "{culture} is in two families");
        }
    }
    for (kind, recipe) in types.as_object().unwrap() {
        assert_eq!(recipe["label"].as_array().map(Vec::len), Some(2), "{kind}: label");
        assert!((0.0..=1.0).contains(&num(recipe, "moles", 0.0)), "{kind}: moles is a probability");
        for role in recipe["boats"].as_object().unwrap().keys() {
            assert!(["merchant", "lighter", "fishing", "small", "war", "ferry"].contains(&role.as_str()), "{kind}: role {role}");
        }
    }
    for culture in cultures.as_object().unwrap().keys() {
        let base = super::super::contributor_cultures::base(culture);
        let family = listed.get(base).unwrap_or_else(|| panic!("{culture} has no harbour family"));
        assert!(std::ptr::eq(family_of(culture), family_of(base)), "{culture}: harbour family differs from its declared base");
        assert_eq!(choose("catalogue", culture, 10_000, "auto", "sea").family, *family, "{culture}");
    }
}

/// A declared port (`programme.navigableAccess`: an FMG port burg) on a dry stream bed 2 m wide, too narrow for a
/// quay, a landing stage or a boat afloat, still gets its port: a few planks on the bank and a boat drawn up beside
/// them. An undeclared town there gets nothing.
#[test]
fn a_declared_port_on_a_two_metre_dry_stream_gets_a_landing() {
    // The planning raster marks the stream's 4 m cell; the drawn bed is x in [139, 141), between the coarse
    // samples of `shore_landing`.
    let (height, water) = raster(3, 137.0, 140.0);
    let geography = crate::urban::Geography::new(crate::urban::VectorGeography {
        land: vec![rectangle(0.0, 0.0, WIDTH, WIDTH).outer],
        water: vec![vec![rectangle(139.0, -10.0, 141.0, WIDTH + 10.0).outer]],
        ..Default::default()
    }, WIDTH).unwrap();
    let surface = Surface { geometry: Some(&geography), ..ground(&height, &water) };
    let landed = |declared: bool| {
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "brook", "culture": "hanseatic", "center": {"x": 180.0, "y": 128.0},
            "quarters": [], "blocks": [], "warnings": [], "structure": {},
            "streets": [{"path": [{"x": 160.0, "y": 128.0}, {"x": 220.0, "y": 128.0}], "widths": [5.0, 5.0], "rank": 2, "role": "street"}]
        }))
        .unwrap();
        let mut cfg = LayoutConfig::default();
        cfg.programme.navigable_access = declared;
        furnish("seed", &mut layout, 3000, &cfg, surface, &[]);
        layout.structure.unwrap().quays
    };
    let items = landed(true);
    let kinds: Vec<&str> = items.iter().map(|q| q.kind.as_str()).collect();
    assert_eq!(kinds.iter().filter(|&&k| k == "landing").count(), 1, "{kinds:?}");
    assert!(kinds.iter().any(|&k| k == "boat" || k == "boat-ashore"), "no boat at the landing: {kinds:?}");
    let strip = items.iter().find(|q| q.kind == "landing").unwrap();
    let (x0, _, x1, _) = bbox(&strip.shape.outer);
    assert!(x0 < 141.5 && x1 > 140.5, "planks off the bank: x {x0}..{x1}");
    assert!(landed(false).is_empty(), "a landing for an undeclared town");
}

/// A village on a river bed over x in [x0, 140) (raster and vector ribbons) under the climate `zone`: a street along
/// x = 160 and one towards the water at y = 128. The items its furniture lays, twice (idempotent).
fn river_village(x0: f64, zone: &str, population: u32) -> Vec<Quay> {
    let (height, water) = raster(3, x0, 140.0);
    let mut geography = crate::urban::Geography::new(crate::urban::VectorGeography {
        land: vec![rectangle(0.0, 0.0, WIDTH, WIDTH).outer],
        water: vec![vec![rectangle(x0, -10.0, 140.0, WIDTH + 10.0).outer]],
        ..Default::default()
    }, WIDTH).unwrap();
    geography.set_climate_zone(zone);
    let surface = Surface { geometry: Some(&geography), ..ground(&height, &water) };
    let mut layout: Layout = serde_json::from_value(serde_json::json!({
        "key": "river", "culture": "hanseatic", "center": {"x": 170.0, "y": 128.0},
        "quarters": [], "blocks": [], "warnings": [], "structure": {},
        "streets": [
            {"path": [{"x": 160.0, "y": 20.0}, {"x": 160.0, "y": 236.0}], "widths": [5.0, 5.0], "rank": 2, "role": "street"},
            {"path": [{"x": 160.0, "y": 128.0}, {"x": 145.0, "y": 128.0}], "widths": [4.0, 4.0], "rank": 3, "role": "street"}
        ]
    }))
    .unwrap();
    furnish("seed", &mut layout, population, &LayoutConfig::default(), surface, &[]);
    let items = layout.structure.as_ref().unwrap().quays.clone();
    // Every landing is on the network: a street ends on it (`lead_to_landings`).
    for stage in items.iter().filter(|q| q.kind == "landing") {
        let ring = &stage.shape.outer;
        let reach = |p: Point| (0..ring.len()).map(|i| shore::segment_distance(p, ring[i], ring[(i + 1) % ring.len()])).fold(f64::INFINITY, f64::min);
        assert!(layout.streets.iter().any(|s| s.path.iter().any(|&p| reach(p) < 1.5)), "a landing with no street at {:?}", mean(ring));
    }
    furnish("seed", &mut layout, population, &LayoutConfig::default(), surface, &[]);
    assert_eq!(layout.structure.as_ref().unwrap().quays.len(), items.len(), "a second pass adds landings");
    items
}

/// A hamlet and a village on an 8 m perennial river, too narrow for a port (`river_navigable`), still keep their
/// fishing boats: one landing for the hamlet, one or two for the village, each a short timber stage on the town
/// bank with one or two small boats; no quay, jetty or crane.
#[test]
fn a_village_on_a_small_perennial_river_gets_fishing_landings() {
    for (population, most) in [(100, 1), (600, 2)] {
        let items = river_village(132.0, "", population);
        let of = |kind: &str| items.iter().filter(|q| q.kind == kind).collect::<Vec<_>>();
        let stages = of("landing");
        assert!((1..=most).contains(&stages.len()), "{population}: {} landings", stages.len());
        for stage in &stages {
            let (x0, y0, x1, y1) = bbox(&stage.shape.outer);
            assert!(x0 > 139.0 && x1 < 143.0, "{population}: a stage off the town bank: x {x0}..{x1}");
            assert!((3.9..=8.1).contains(&(y1 - y0)) && stage.material == "timber", "{population}: stage {:.1} m of {}", y1 - y0, stage.material);
        }
        for pair in stages.windows(2) {
            assert!(dist(mean(&pair[0].shape.outer), mean(&pair[1].shape.outer)) >= 40.0, "{population}: landings side by side");
        }
        let boats = of("boat").len() + of("boat-ashore").len();
        assert!((stages.len()..=2 * stages.len()).contains(&boats), "{population}: {boats} boats at {} landings", stages.len());
        assert!(of("boat").iter().all(|b| b.shape.outer.iter().all(|p| p.x > 132.0 && p.x < 140.0)), "{population}: a boat out of the river");
        assert!(["quay", "jetty", "crane", "kerb", "basin"].iter().all(|k| of(k).is_empty()), "{population}: harbour works on a small river");
    }
}

/// The same bed in a desert is a wadi with no water all year: no landing, no boat.
#[test]
fn a_dry_river_bed_gets_no_fishing_landing() {
    assert!(river_village(132.0, "desert", 600).is_empty());
}

/// A town on a 100 m navigable river keeps its quay band and works; a fishing landing, if any, stands clear of them.
#[test]
fn a_navigable_river_town_keeps_its_quays() {
    let (height, water) = raster(3, 40.0, 140.0);
    let surface = ground(&height, &water);
    let (streets, platforms) = quay(144.0);
    let mut layout: Layout = serde_json::from_value(serde_json::json!({
        "key": "port", "culture": "hanseatic", "center": {"x": 180.0, "y": 128.0},
        "quarters": [], "blocks": [], "warnings": [], "structure": {"quays": platforms}, "streets": streets
    }))
    .unwrap();
    furnish("seed", &mut layout, 10_000, &LayoutConfig::default(), surface, &[]);
    let bands = of(&layout, "quay");
    assert!(!bands.is_empty(), "the quay band is gone");
    assert!(layout.streets.iter().any(|s| s.role == "quay"));
    for stage in of(&layout, "landing") {
        let c = mean(&stage.shape.outer);
        let ring = |b: &Quay| (0..b.shape.outer.len()).map(|i| shore::segment_distance(c, b.shape.outer[i], b.shape.outer[(i + 1) % b.shape.outer.len()])).fold(f64::INFINITY, f64::min);
        assert!(bands.iter().all(|b| !inside(&b.shape.outer, c) && ring(b) > 20.0), "a landing on the quay band at {c:?}");
    }
}
