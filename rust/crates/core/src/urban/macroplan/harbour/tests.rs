use super::*;

#[test]
fn a_small_declared_port_can_serve_its_hinterland_without_resizing_the_town() {
    let site = Site { key: "small-port".into(), name: String::new(), population: 530,
        culture: "european-organic".into(), center: Point { x: 500.0, y: 500.0 }, radius: 150.0, neighbours: vec![] };
    let mut cfg = LayoutConfig { site_archetype: "harbor".into(), ..Default::default() };
    let h = params(&site.culture);
    let ordinary = quay_budget(&site, &cfg, h);
    cfg.programme.port_population = Some(2500);
    assert!(quay_budget(&site, &cfg, h) > ordinary * 1.4);
    assert_eq!(site.population, 530);
    let large = Site { population: 10000, ..site.clone() };
    let configured = quay_budget(&large, &cfg, h);
    cfg.programme.port_population = None;
    assert_eq!(quay_budget(&large, &cfg, h), configured);
}

#[test]
fn timber_landings_are_small_and_all_platforms_need_a_bank_connection() {
    let (height, water) = coast(256);
    let surface = Surface { geometry: None, width: 256.0, n: 256, height: &height, water: &water, interpolation: Default::default() };
    let street = |a, b, role: &str| Street { path: vec![a, b], widths: vec![6.0; 2], rank: 3, role: role.into() };
    let streets = vec![
        // A pier joins one offshore quay, a boardwalk joins the other.
        street(Point { x: 140.0, y: 100.0 }, Point { x: 80.0, y: 100.0 }, "pier"),
        street(Point { x: 80.0, y: 90.0 }, Point { x: 80.0, y: 120.0 }, "quay"),
        street(Point { x: 140.0, y: 150.0 }, Point { x: 80.0, y: 150.0 }, "boardwalk"),
        street(Point { x: 80.0, y: 145.0 }, Point { x: 80.0, y: 175.0 }, "quay"),
        // This whole pier/quay component is isolated on the water.
        street(Point { x: 50.0, y: 210.0 }, Point { x: 20.0, y: 210.0 }, "pier"),
        street(Point { x: 20.0, y: 200.0 }, Point { x: 20.0, y: 230.0 }, "quay"),
        street(Point { x: 130.0, y: 185.0 }, Point { x: 130.0, y: 230.0 }, "quay"),
    ];
    for culture in ["stilt-town", "hanseatic"] {
        let mut layout: super::super::super::Layout = serde_json::from_value(serde_json::json!({
            "key": "landing", "culture": culture, "center": {"x": 180.0, "y": 128.0},
            "quarters": [], "streets": streets, "blocks": [], "warnings": [], "structure": {}
        })).unwrap();
        let original = serde_json::to_value(&layout.streets).unwrap();
        platforms(&mut layout, surface);
        assert_eq!(serde_json::to_value(&layout.streets).unwrap(), original, "platform construction preserves the network");
        let quays = &layout.structure.as_ref().unwrap().quays;
        assert_eq!(quays.len(), 4, "two attached stages, a pier and a bank quay; no isolated component: {culture}");
        assert!(quays.iter().all(|q| g::bbox(&q.shape).0 > 60.0));
        let stages: Vec<_> = quays.iter().filter(|q| g::bbox(&q.shape).2 < 100.0).collect();
        assert_eq!(stages.len(), 2, "both pier and boardwalk support a stage");
        if culture == "stilt-town" {
            assert!(quays.iter().all(|q| q.material == "timber"));
            assert!(stages.iter().all(|q| q.kind == "landing" && g::area(&q.shape) <= 32.001));
        } else {
            assert!(stages.iter().all(|q| q.material == "stone" && q.kind == "quay" && g::area(&q.shape) > 100.0));
        }
        // Removing the access decks must also remove their offshore stages.
        layout.streets.retain(|s| s.role == "quay");
        platforms(&mut layout, surface);
        assert_eq!(layout.structure.as_ref().unwrap().quays.len(), 1, "only the bank quay survives without piers");
    }
}

#[test]
fn review_quay_budget_keeps_villages_short_and_ports_larger() {
    let mut site = Site { key:"landing".into(),name:String::new(),population:500,culture:"hanseatic".into(),center:Point{x:180.0,y:128.0},radius:120.0, neighbours: Vec::new() };
    let cfg = LayoutConfig::default();
    let village = quay_budget(&site,&cfg,Harbour::default());
    assert_eq!(village,20.0);
    site.population=10_000;
    let town = quay_budget(&site,&cfg,Harbour::default());
    let port = quay_budget(&site,&LayoutConfig { site_archetype:"harbor".into(),..cfg },Harbour::default());
    assert!(town > village && town <= 350.001 && port > town && port <= 600.0);
}

#[test]
fn quay_frontage_and_landing_works_scale_with_population() {
    let (height,water)=coast(256);
    let surface=Surface {geometry:None,width:256.,n:256,height:&height,water:&water, interpolation: Default::default(),};
    let domain=g::rectangle(128.,4.,254.,252.);
    let cfg=LayoutConfig {site_archetype:"harbor".into(),..Default::default()};
    let mut lengths=vec![];
    let mut counts=vec![];
    let mut building_need=vec![];
    for pop in [500,10_000] {
        let site=Site {key:"scale".into(),name:String::new(),population:pop,culture:"hanseatic".into(),center:Point{x:180.,y:128.},radius:120., neighbours: Vec::new()};
        let mut streets=vec![Street {path:vec![Point{x:180.,y:4.},Point{x:180.,y:252.}],widths:vec![5.;2],rank:1,role:"street".into()}];
        quays(std::slice::from_ref(&domain),&mut streets,surface,&cfg,&site,"hanseatic",true);
        let metres:f64=streets.iter().filter(|s|s.role=="quay").map(|s|length(&s.path)).sum();
        // A village keeps a short landing (quay_budget), a town a real front.
        assert!(metres>if pop==500 {15.} else {50.});
        let works=works(&streets,surface,&site,"hanseatic");
        // Under 40 m a village quay is its own landing; a town adds works.
        assert!(pop==500 || !works.is_empty());
        if pop==500 { assert!(works.iter().all(|s|s.role=="landing")); }
        else { assert!(works.iter().any(|s|s.role=="pier"||s.role=="mole")); }
        lengths.push(metres); counts.push(works.len());
        let layout:super::super::super::Layout=serde_json::from_value(serde_json::json!({
            "key":"scale","culture":"hanseatic","center":site.center,"quarters":[],"streets":streets,"blocks":[],"warnings":[]
        })).unwrap();
        let needs=super::super::super::roles::services_for_layout(&layout,pop,Default::default());
        building_need.push(needs.iter().filter(|n|n.entry.site=="quay").map(|n|n.area*n.sites as f64).sum::<f64>());
    }
    assert!(lengths[1]>lengths[0]*1.3);
    assert!(counts[1]>counts[0]);
    assert!(building_need[1]>building_need[0]*2.0);
}

#[test]
fn ten_thousand_coastal_and_river_towns_have_built_connected_quays() {
    use super::super::super::{generate_quarters, generate_parcels, ParcelConfig};
    for (culture, river) in [("celtic-oppidum", false), ("dwarven", false), ("indian-temple", true), ("swahili-stone-town", true)] {
        let (n, width) = (if river { 96 } else { 192 }, 2800.0);
        let water: Vec<u8> = (0..n*n).map(|i| {
            let x = (i % n) as f64 * width / n as f64;
            let y = (i / n) as f64 * width / n as f64;
            let bank = 1700.0 + if river { 60.0 * (y / 250.0).sin() } else { 0.0 };
            if x >= bank && (!river || x < bank + 200.0) { if river { 3 } else { 1 } } else { 0 }
        }).collect();
        let height: Vec<f32> = (0..n*n).map(|i| 2.0 + if river { ((i / n) as f64 * width / n as f64 * 0.002) as f32 } else { 0.0 }).collect();
        let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default(),};
        let site = Site { key: "port-10k".into(), name: String::new(), population: 10_000, culture: culture.into(),
            center: Point { x: 1500.0, y: 1400.0 }, radius: 480.0,
            neighbours: Vec::new(), };
        let cfg = LayoutConfig { site_archetypes: std::collections::BTreeMap::from([("port-10k".into(), if river { "bridge" } else { "harbor" }.into())]), ..LayoutConfig::default() };
        let roads = [Street { path: vec![Point { x: 100.0, y: 1400.0 }, Point { x: 1690.0, y: 1400.0 }], widths: vec![7.0; 2], rank: 1, role: "regional".into() }];
        let layouts = generate_quarters("port-invariant", &[site], &cfg, surface, &roads).unwrap();
        let l = &layouts[0];
        let platforms = &l.structure.as_ref().unwrap().quays;
        let quays: Vec<_> = l.streets.iter().filter(|s| s.role == "quay").collect();
        eprintln!("{culture} river={river}: {} platforms, {} quay streets", platforms.len(), quays.len());
        assert!(!quays.is_empty(), "{culture}: missing quay street");
        assert!(platforms.iter().any(|q| q.kind == "quay" && q.shape.outer.iter().any(|&p| surface.wet(p))), "{culture}: embankment must touch water");
        for quay in &quays {
            assert!(quay.path.iter().any(|&p| l.streets.iter().filter(|s| s.role != "quay" && !matches!(s.role.as_str(), "pier" | "mole" | "landing"))
                .any(|s| s.path.iter().any(|&q| dist(p, q) < 0.01))), "{culture}: quay disconnected from street graph");
        }
        if river {
            assert!(quays.iter().map(|q| length(&q.path)).sum::<f64>() > 250.0, "continuous river embankment");
            for q in platforms.iter().filter(|q| q.kind == "quay") {
                for &p in q.shape.outer.iter().filter(|&&p| surface.wet(p)) {
                    assert!((q.deck_z_m - surface.height_at(p) - 1.0).abs() < 0.8, "{culture}: quay follows descending water");
                }
            }
        } else {
                assert!(platforms.iter().filter(|q| q.kind == "jetty").count() >= 2, "{culture}: multiple coastal piers");
        }
        for st in &l.streets {
            for w in st.path.windows(2) { for e in &l.enclosures { for edge in e.path.windows(2) {
                if let Some((t, p)) = g::segment_hit(w[0], w[1], edge[0], edge[1]) {
                    if t > 0.01 && t < 0.99 { assert!(e.gates.iter().any(|&q| dist(p, q) < 8.0), "{culture}: street crosses closed wall"); }
                }
            } } }
        }
        let parts = generate_parcels("port-invariant", &layouts, &ParcelConfig::default()).unwrap();
        let programme = parts[0].programme.as_ref().unwrap();
        let requests=super::super::super::building_sites::requests("port-invariant",&layouts,&parts,surface,&height,None).unwrap();
        for role in ["commerce.warehouse", "civic.harbour", "craft.boatshed", "commerce.fishmarket"] {
            assert!(programme.allocations.iter().any(|a| a.role == role), "{culture}: unplaced {role}");
            assert!(requests.iter().any(|r|programme.allocations.iter().any(|a|a.role==role && r["parcel_id"]==a.parcel_id)
                && r["function"]!="open_space" && serde_json::from_value::<Vec<Shape>>(r["preview"].clone()).unwrap_or_default().iter().map(g::area).sum::<f64>()>20.0),
                "{culture}: {role} needs a real building footprint and function");
        }
    }
}

/// Sea to the west of x = 128 m on a 256 m flat map; land elsewhere.
fn coast(n: usize) -> (Vec<f32>, Vec<u8>) {
    let height = vec![1.0; n * n];
    let water = (0..n * n)
        .map(|i| u8::from(((i % n) as f64 + 0.5) * 256.0 / n as f64 / 4.0 < 32.0))
        .collect();
    (height, water)
    }

    /// A town wall passes behind the port yard of its culture's harbours, never deeper than a short
    /// landing is long; a harbour kept inside gives the wall its quay alone.
    #[test]
    fn a_harbour_front_holds_the_port_yard_behind_its_quay() {
        let (height, water) = coast(256);
        let sea = Surface { geometry: None, width: 256.0, n: 256, height: &height, water: &water, interpolation: Default::default() };
        let quay = |l: f64| [Street { path: vec![Point { x: 130.0, y: 0.0 }, Point { x: 130.0, y: l }], widths: vec![6.0; 2], rank: 1, role: "quay".into() }];
        let depth = |l: f64, inside: bool| {
            let shapes = fronts(&quay(l), inside, "hanseatic", 0.0, sea);
            assert_eq!(shapes.len(), 1);
            let (x0, _, x1, _) = g::bbox(&shapes[0]);
            (x1 - x0) * 0.5 - 3.0
        };
        assert!((depth(300.0, false) - super::super::super::harbour_furniture::yard("hanseatic")).abs() < 0.5);
        assert!((depth(24.0, false) - 24.0).abs() < 0.5);
        assert!((depth(300.0, true) - 1.0).abs() < 0.5);
    }

    /// Only a real port shapes the town wall: the landing stages of a 24 m river (a `Small` port) give the curtain
    /// no harbour front to pass behind, the quays of a 100 m navigable river (`Medium`) do.
    #[test]
    fn only_a_real_port_gives_the_wall_a_harbour_front() {
        let n = 256;
        let height = vec![1.0; n * n];
        let quay = [Street { path: vec![Point { x: 130.0, y: 20.0 }, Point { x: 130.0, y: 236.0 }], widths: vec![6.0; 2], rank: 1, role: "quay".into() }];
        let fronts_on = |x0: f64| {
            let water: Vec<u8> = (0..n * n).map(|i| { let x = (i % n) as f64 + 0.5; if (x0..128.0).contains(&x) { 3 } else { 0 } }).collect();
            let surface = Surface { geometry: None, width: 256.0, n, height: &height, water: &water, interpolation: Default::default() };
            (quay_tier(surface, &quay), fronts(&quay, false, "hanseatic", 0.0, surface).len(), fronts(&quay, true, "hanseatic", 0.0, surface).len())
        };
        assert_eq!(fronts_on(104.0), (PortTier::Small, 0, 1));
        assert_eq!(fronts_on(28.0), (PortTier::Medium, 1, 1));
    }

    /// The quays of a plan that already front the town's own water are its harbour; a quay by a pond
    /// beyond its radius is none.
    #[test]
    fn the_quays_of_the_plan_are_the_harbour_of_the_town_on_its_own_water() {
        let (height, water) = coast(256);
        let surface = Surface { geometry: None, width: 256.0, n: 256, height: &height, water: &water, interpolation: Default::default() };
        let cfg = LayoutConfig { site_archetype: "harbor".into(), ..Default::default() };
        let site = |radius: f64| Site { key: "own".into(), name: String::new(), population: 10_000, culture: "hanseatic".into(), center: Point { x: 200.0, y: 128.0 }, radius, neighbours: Vec::new() };
        let quay = [Street { path: vec![Point { x: 134.0, y: 60.0 }, Point { x: 134.0, y: 200.0 }], widths: vec![6.0; 2], rank: 1, role: "quay".into() }];
        assert!(own_front(&quay, surface, &cfg, &site(120.0), "hanseatic"));
        assert!(!own_front(&quay, surface, &cfg, &site(40.0), "hanseatic"));
        assert!(!own_front(&[], surface, &cfg, &site(120.0), "hanseatic"));
    }

    /// An islet in the bay is no land of the town: its shore takes no quay, unless a bridge joins it.
    #[test]
    fn a_harbour_stands_on_the_land_of_its_town() {
        let (n, width) = (128, 512.0);
        let cell = width / n as f64;
        let height = vec![1.0; n * n];
        let water: Vec<u8> = (0..n * n)
            .map(|i| {
                let (x, y) = (((i % n) as f64 + 0.5) * cell, ((i / n) as f64 + 0.5) * cell);
                u8::from(x < 256.0 && !((40.0..160.0).contains(&x) && (180.0..340.0).contains(&y)))
            })
            .collect();
        let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
        let (town, islet) = (Point { x: 330.0, y: 256.0 }, Point { x: 100.0, y: 256.0 });
        let reach = Reach::new(surface, town, &[]);
        assert!(reach.holds(town) && !reach.holds(islet));
        let bridge = Street { path: vec![Point { x: 150.0, y: 256.0 }, Point { x: 270.0, y: 256.0 }], widths: vec![5.0; 2], rank: 1, role: "bridge".into() };
        assert!(Reach::new(surface, town, std::slice::from_ref(&bridge)).holds(islet));
        let cfg = LayoutConfig { site_archetype: "harbor".into(), ..Default::default() };
        let site = Site { key: "bay".into(), name: String::new(), population: 10_000, culture: "hanseatic".into(), center: town, radius: 200.0, neighbours: Vec::new() };
        let street = |x: f64, a: f64, b: f64| Street { path: vec![Point { x, y: a }, Point { x, y: b }], widths: vec![5.0; 2], rank: 1, role: "street".into() };
        let mut streets = vec![street(300.0, 40.0, 470.0), street(100.0, 200.0, 320.0)];
        let regions = [g::rectangle(256.0, 8.0, 500.0, 504.0), g::rectangle(40.0, 180.0, 160.0, 340.0)];
        quays(&regions, &mut streets, surface, &cfg, &site, "hanseatic", true);
        let laid: Vec<_> = streets.iter().filter(|s| s.role == "quay").collect();
        assert!(!laid.is_empty() && laid.iter().all(|s| s.path.iter().all(|p| p.x > 250.0)), "quay on the islet");
    }

    /// Two stretches of quay far apart on one bay are not one harbour: the port keeps one front.
    #[test]
    fn a_sea_harbour_is_one_front_not_patches_along_the_bay() {
        let (height, water) = coast(256);
        let mut height = height;
        // A bluff between y = 70 and y = 215: no quay stands at its foot.
        for j in 70..215 {
            for i in 0..256 {
                height[j * 256 + i] = 1.0 + (i as f32 - 127.0).max(0.0) * 0.8;
            }
        }
        let surface = Surface { geometry: None, width: 256.0, n: 256, height: &height, water: &water, interpolation: Default::default() };
        let cfg = LayoutConfig { site_archetype: "harbor".into(), ..Default::default() };
        let site = Site { key: "bay".into(), name: String::new(), population: 20_000, culture: "hanseatic".into(), center: Point { x: 160.0, y: 40.0 }, radius: 120.0, neighbours: Vec::new() };
        let mut streets = vec![Street { path: vec![Point { x: 160.0, y: 4.0 }, Point { x: 160.0, y: 252.0 }], widths: vec![5.0; 2], rank: 1, role: "street".into() }];
        quays(&[g::rectangle(128.0, 4.0, 254.0, 252.0)], &mut streets, surface, &cfg, &site, "hanseatic", true);
        let laid: Vec<_> = streets.iter().filter(|s| s.role == "quay").collect();
        assert!(!laid.is_empty());
        assert!(laid.iter().all(|s| s.path.iter().all(|p| p.y < 75.0)), "a second patch across the bluff");
}

/// One shore, one simple quay line on the water: a folded run goes
/// straight across its loop, a run along a laid quay keeps only its free
/// stretches, and a line standing back from the drawn water does not
/// front it.
#[test]
fn a_quay_line_is_simple_single_and_on_the_water() {
    let p = |x: f64, y: f64| Point { x, y };
    let flat = untangled(vec![p(0.0, 0.0), p(40.0, 0.0), p(40.0, 10.0), p(20.0, -10.0), p(60.0, -10.0)]);
    assert!(flat.len() < 5);
    for i in 0..flat.len() - 1 {
        for j in i + 2..flat.len() - 1 {
            assert!(g::segment_hit(flat[i], flat[i + 1], flat[j], flat[j + 1]).is_none(), "the line still crosses itself: {flat:?}");
        }
    }
    let laid = vec![vec![p(0.0, 0.0), p(100.0, 0.0)]];
    let line = vec![p(-50.0, 3.0), p(150.0, 3.0)];
    assert_eq!(unlaid(&line, &[], 7.0, 20.0), vec![line.clone()]);
    let parts = unlaid(&line, &laid, 7.0, 20.0);
    assert_eq!(parts.len(), 2, "{parts:?}");
    for part in &parts {
        assert!(length(part) >= 20.0);
        assert!(part.iter().all(|&q| g::distance(q, laid[0][0], laid[0][1]).0 >= 7.0 - 1e-9));
    }
    let (height, water) = coast(64);
    let surface = Surface { geometry: None, width: 256.0, n: 64, height: &height, water: &water, interpolation: Default::default() };
    assert!(touching(surface, &[p(134.0, 40.0), p(134.0, 200.0)], 3.0) > 0.9, "a quay on the waterline");
    assert!(touching(surface, &[p(200.0, 40.0), p(200.0, 200.0)], 3.0) < 0.1, "a street 70 m from the water");
}

/// A port's waterfront is one continuous quay (its budget of the shore,
/// nearest the centre), joined to the streets, with piers into open water
/// at intervals, wholly over water; an inland quarter gets none.
#[test]
fn a_port_waterfront_is_a_continuous_quay_with_piers() {
    let n = 64;
    let (height, water) = coast(n);
    let surface = Surface {
        geometry: None,
        width: 256.0,
        n,
        height: &height,
        water: &water,
        interpolation: Default::default(),
    };
    // A stair-stepped raster shore (4 m cells, 12 m steps) at x ≈ 128.
    let mut outer = vec![
        Point { x: 128.0, y: 8.0 },
        Point { x: 250.0, y: 8.0 },
        Point { x: 250.0, y: 248.0 },
    ];
    let mut y = 248.0;
    while y > 8.0 {
        let x = if ((y / 12.0) as i64) % 2 == 0 {
            128.0
        } else {
            132.0
        };
        outer.push(Point { x, y });
        y -= 12.0;
        outer.push(Point { x, y });
    }
    let region = g::normalized(Shape {
        outer,
        holes: vec![],
    });
    let road = Street {
        path: vec![Point { x: 175.0, y: 10.0 }, Point { x: 175.0, y: 246.0 }],
        widths: vec![5.0; 2],
        rank: 1,
        role: "street".into(),
    };
    let mut cfg = LayoutConfig::default();
    cfg.programme.functions = Some(crate::urban::programme::ProgrammeFunctions { port: 1.0, ..Default::default() });
    let site = Site {
        key: "port".into(),
        name: String::new(),
        population: 2000,
        culture: "european-organic".into(),
        center: Point { x: 180.0, y: 128.0 },
        radius: 200.0,
        neighbours: Vec::new(),
    };
    let mut streets = vec![road.clone()];
    quays(
        &[region.clone()],
        &mut streets,
        surface,
        &cfg,
        &site,
        "european-organic",
        true,
    );
    let quay: Vec<_> = streets.iter().filter(|s| s.role == "quay").collect();
    assert_eq!(quay.len(), 1, "one continuous quay");
    let l = length(&quay[0].path);
    let budget = quay_budget(&site, &cfg, params("european-organic"));
    assert!(
        l > 0.9 * budget.min(200.0) && l <= budget + 1.0,
        "quay {l} m"
    );
    assert!(routing::path_clear(surface, &quay[0].path, 0.05));
    for ribbon in g::ribbon(&quay[0].path, &quay[0].widths) {
        let dry: f64 = g::dry_clip(&surface, &ribbon).iter().map(g::area).sum();
        assert!(g::area(&ribbon) - dry <= 1e-3, "quay platform on dry land");
    }
    // Within 12 m of the water along its whole length.
    assert!(quay[0].path.iter().all(|p| p.x < 128.0 + 14.0));
    let joined = streets
        .iter()
        .filter(|s| s.role == "street" && s.path.len() == 2)
        .filter(|s| quay[0].path.contains(&s.path[0]))
        .count();
    assert!(joined >= 1, "landing streets reach the quay");
    let piers = works(&streets, surface, &site, "european-organic");
    assert!(!piers.is_empty());
    for p in &piers {
        let root = p.path[0];
        assert!(
            quay[0]
                .path
                .windows(2)
                .any(|w| g::distance(root, w[0], w[1]).0 < 1e-6)
        );
        let end = *p.path.last().unwrap();
        assert!(surface.wet(end) && surface.wet(point_on(p, 0.7)));
    }
    // Inland quarter, 20 m from the water: no quay.
    let inland = g::normalized(Shape {
        outer: vec![
            Point { x: 152.0, y: 8.0 },
            Point { x: 250.0, y: 8.0 },
            Point { x: 250.0, y: 248.0 },
            Point { x: 152.0, y: 248.0 },
        ],
        holes: vec![],
    });
    let mut streets = vec![road];
    quays(
        &[inland],
        &mut streets,
        surface,
        &cfg,
        &site,
        "european-organic",
        true,
    );
    assert!(!streets.iter().any(|s| s.role == "quay"));
}
/// Invariant: a port's quays front navigable water. Beside a 4 m brook
/// (one raster cell) the bank stays a bank; beside a 24 m river the same
/// port lines it with a quay.
#[test]
fn a_brook_is_banked_not_quayed() {
    let n = 64;
    let height = vec![1.0; n * n];
    let site = Site {
        key: "port".into(),
        name: String::new(),
        population: 2000,
        culture: "european-organic".into(),
        center: Point { x: 170.0, y: 128.0 },
        radius: 200.0,
        neighbours: Vec::new(),
    };
    let mut cfg = LayoutConfig::default();
    cfg.programme.functions = Some(crate::urban::programme::ProgrammeFunctions { port: 1.0, ..Default::default() });
    let road = Street {
        path: vec![Point { x: 175.0, y: 42.0 }, Point { x: 175.0, y: 214.0 }],
        widths: vec![5.0; 2],
        rank: 1,
        role: "street".into(),
    };
    let quayed = |x0: f64| {
        // River water (code 3) over x in [x0, 140).
        let water: Vec<u8> = (0..n * n)
            .map(|i| {
                let x = ((i % n) as f64 + 0.5) * 4.0;
                if x >= x0 && x < 140.0 { 3 } else { 0 }
            })
            .collect();
        let surface = Surface {
            geometry: None,
            width: 256.0,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let mut streets = vec![road.clone()];
        // The land east of the water, 30 m clear of the map edge.
        let region = g::rectangle(140.0, 40.0, 210.0, 216.0);
        quays(
            &[region],
            &mut streets,
            surface,
            &cfg,
            &site,
            "european-organic",
            true,
        );
        streets.iter().any(|s| s.role == "quay")
    };
    assert!(!quayed(136.0), "a quay along a 4 m brook");
    assert!(quayed(116.0), "no quay along a 24 m river");
    // A road already on the bank, between the quarter and the river: no
    // quay set back behind it, its paving spread across the road.
    let water: Vec<u8> = (0..n * n).map(|i| if ((i % n) as f64 + 0.5) * 4.0 >= 116.0 && ((i % n) as f64 + 0.5) * 4.0 < 140.0 { 3 } else { 0 }).collect();
    let surface = Surface { geometry: None, width: 256.0, n, height: &height, water: &water, interpolation: Default::default() };
    let bank = Street { path: vec![Point { x: 143.0, y: 30.0 }, Point { x: 143.0, y: 226.0 }], widths: vec![5.0; 2], rank: 2, role: "approach".into() };
    let mut streets = vec![road.clone(), bank];
    quays(&[g::rectangle(140.0, 40.0, 210.0, 216.0)], &mut streets, surface, &cfg, &site, "european-organic", true);
    assert!(!streets.iter().any(|s| s.role == "quay"), "a quay behind the bank road");
}

/// A domain stopping short of its water joins the waterline across a
/// gentle gap, not down a cliff.
#[test]
fn the_harbour_apron_reaches_the_waterline_but_not_down_a_cliff() {
    let n = 64;
    let (height, water) = coast(n);
    let surface = Surface {
        geometry: None,
        width: 256.0,
        n,
        height: &height,
        water: &water,
        interpolation: Default::default(),
    };
    let domain = g::rectangle(150.0, 40.0, 240.0, 200.0);
    let cfg = LayoutConfig::default();
    let wide = apron(&domain, surface, &cfg, 50.0);
    let (x0, _, _, _) = g::bbox(&wide);
    assert!(x0 < 131.0 && x0 >= 127.9, "apron edge at {x0}");
    assert!(g::area(&wide) > g::area(&domain) + 0.9 * 22.0 * 150.0);
    let dry: f64 = g::dry_clip(&surface, &wide).iter().map(g::area).sum();
    assert!((dry - g::area(&wide)).abs() < 1.0, "apron on dry land");
    // The gap is a 20 m cliff: nothing is added.
    let cliff: Vec<f32> = (0..n * n)
        .map(|i| if (i % n) * 4 < 140 { 1.0 } else { 21.0 })
        .collect();
    let steep = Surface {
        height: &cliff,
        ..surface
    };
    assert!((g::area(&apron(&domain, steep, &cfg, 50.0)) - g::area(&domain)).abs() < 1.0);
}
/// The quads of a stair-stepped shore merged by short runs cover what one overlay of them all covers.
#[test]
fn a_stepped_shore_merges_by_runs_into_the_same_land() {
    let mut quads = vec![];
    for step in 0..24 {
        let (x, y) = (step as f64 * 32.0, step as f64 * 32.0);
        for k in 0..8 {
            let t = k as f64 * 4.0;
            quads.push(g::rectangle(x + t, y - 40.0, x + t + 4.0, y));
            quads.push(g::rectangle(x + 32.0, y + t, x + 72.0, y + t + 4.0));
        }
    }
    let area = |shapes: &[Shape]| shapes.iter().map(g::area).sum::<f64>();
    let merged = g::union(&siting::strip_union(quads.clone()));
    assert_eq!(merged.len(), 1);
    assert!((area(&merged) - area(&g::union(&quads))).abs() < 0.1);
}

fn point_on(s: &Street, t: f64) -> Point {
    super::super::point(s.path[0], *s.path.last().unwrap(), t)
}

/// An inland port moves to its gentle shore; a cliff shore is refused
/// and a town already on its water stays.
#[test]
fn an_inland_port_stands_on_its_shore_never_at_a_cliff() {
    let n = 256;
    let width = 2048.0;
    let cell = width / n as f64;
    let water: Vec<u8> = (0..n * n)
        .map(|i| u8::from(((i % n) as f64 + 0.5) * cell < 400.0))
        .collect();
    let gentle = vec![2.0f32; n * n];
    let surface = Surface {
        geometry: None,
        width,
        n,
        height: &gentle,
        water: &water,
        interpolation: Default::default(),
    };
    let mut cfg = LayoutConfig::default();
    cfg.programme.functions = Some(crate::urban::programme::ProgrammeFunctions { port: 1.0, ..Default::default() });
    let site = Site {
        key: "p".into(),
        name: String::new(),
        population: 8000,
        culture: "european-organic".into(),
        center: Point {
            x: 1200.0,
            y: 1000.0,
        },
        radius: 600.0,
        neighbours: Vec::new(),
    };
    let moved = sited(&site, &cfg, surface).expect("moves to its shore");
    let d = moved.center.x - 400.0;
    assert!((d - front_distance(600.0)).abs() < 12.0, "front at {d} m");
    assert!((moved.center.y - 1000.0).abs() < 10.0);
    // Not a port: stays.
    assert!(sited(&site, &LayoutConfig::default(), surface).is_none());
    // Already on the water: stays.
    let near = Site {
        center: Point {
            x: 470.0,
            y: 1000.0,
        },
        ..site.clone()
    };
    assert!(sited(&near, &cfg, surface).is_none());
    // A cliff: the land rises 40 m within 20 m of the bank.
    let cliff: Vec<f32> = (0..n * n)
        .map(|i| {
            if ((i % n) as f64 + 0.5) * cell < 416.0 {
                2.0
            } else {
                42.0
            }
        })
        .collect();
    let steep = Surface {
        height: &cliff,
        ..surface
    };
    assert!(sited(&site, &cfg, steep).is_none());
}

#[test]
fn a_cliff_coast_never_sends_its_town_to_an_offshore_island() {
    let (n, width) = (256, 2048.0);
    let cell = width / n as f64;
    let island = |x: f64, y: f64| (x - 200.0).hypot(y - 1000.0) < 120.0;
    let water: Vec<u8> = (0..n * n).map(|i| {
        let (x, y) = (((i % n) as f64 + 0.5) * cell, ((i / n) as f64 + 0.5) * cell);
        u8::from(x < 400.0 && !island(x, y))
    }).collect();
    let height: Vec<f32> = (0..n * n).map(|i|
        if ((i % n) as f64 + 0.5) * cell < 416.0 { 2.0 } else { 42.0 }).collect();
    let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
    let site = Site { key: "mainland".into(), name: String::new(), population: 500,
        culture: "european-organic".into(), center: Point { x: 1200.0, y: 1000.0 }, radius: 180.0, neighbours: vec![] };
    let cfg = LayoutConfig { site_archetype: "harbor".into(), ..Default::default() };
    assert!(sited(&site, &cfg, surface).is_none(), "an unreachable island cannot rescue a cliff harbour");
    let resident = Site { center: Point { x: 200.0, y: 1000.0 }, ..site.clone() };
    assert!(!surface.wet(resident.center), "the island stays available to an independently placed settlement");
}

#[test]
fn a_crossing_is_not_a_harbour_order_and_a_manual_foundation_never_moves() {
    let (n, width) = (128, 2048.0);
    let height = vec![2.0; n * n];
    let water: Vec<u8> = (0..n * n).map(|i| u8::from(i % n < 25)).collect();
    let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
    let site = Site { key: "manual".into(), name: String::new(), population: 500,
        culture: "european-organic".into(), center: Point { x: 900.0, y: 1000.0 }, radius: 180.0, neighbours: vec![] };
    let mut cfg = LayoutConfig { site_archetype: "bridge".into(), ..Default::default() };
    assert!(sited(&site, &cfg, surface).is_none());
    cfg.site_archetype = "harbor".into();
    assert!(sited(&site, &cfg, surface).is_some(), "a reachable harbour still has a shore");
    cfg.fixed_sites.insert(site.key.clone());
    assert!(sited(&site, &cfg, surface).is_none());
}

    /// A town 240 m from its bay grows its lower port there, whatever the room by a lake a kilometre away.
    #[test]
    fn a_town_port_stays_on_its_own_water() {
        let (n, width) = (256, 2048.0);
        let height = vec![2.0; n * n];
        // A narrow bay to the west, a lake to the far east.
        let water: Vec<u8> = (0..n * n).map(|i| { let x = (i % n) as f64 * 8.0; if x < 200.0 { 1 } else if x >= 1640.0 { 2 } else { 0 } }).collect();
        let surface = Surface { geometry: None, width, n, height: &height, water: &water, interpolation: Default::default() };
        let site = Site { key: "bay".into(), name: String::new(), population: 8000, culture: "european-organic".into(),
            center: Point { x: 440.0, y: 1000.0 }, radius: 600.0, neighbours: Vec::new() };
        let cfg = LayoutConfig { site_archetype: "harbor".into(), ..Default::default() };
        let port = sited(&site, &cfg, surface).expect("a lower port on the bay");
        assert!(port.center.x < 440.0, "port at {:?}", port.center);
    }

/// A quay never stands where the land behind it climbs faster than a
    /// lane over its 60 m: a ramp-then-cliff shore gets none, a gentle one does.
#[test]
fn a_quay_needs_gentle_land_behind_it() {
    let n = 64;
    let (_, water) = coast(n);
    let cfg = LayoutConfig::default();
    let shelf = |rise: f32| -> Vec<f32> {
        (0..n * n).map(|i| {
            let x = ((i % n) as f64 + 0.5) * 4.0 - 128.0;
            if x < 24.0 { 1.0 } else { 1.0 + rise * ((x - 24.0) / 12.0) as f32 }
        }).collect()
    };
    let at = |height: &[f32]| {
        let surface = Surface { geometry: None, width: 256.0, n, height, water: &water, interpolation: Default::default(),};
            gentle_behind(surface, Point { x: 130.0, y: 128.0 }, Point { x: 1.0, y: 0.0 }, 1.0, cfg.max_lane_grade)
    };
    assert!(at(&shelf(0.5)));
    assert!(!at(&shelf(3.0)));
}

/// Invariant: no port on a river that does not carry boats all year (`river_navigable`). The same 24 m bed
/// keeps its quay on a humid map and on a Mediterranean one, and gets none in a desert (a wadi); a 12 m bed
/// keeps its quay on a humid map but carries too little water in a Mediterranean summer.
#[test]
fn dry_or_small_rivers_get_no_port() {
    let n = 64;
    let height = vec![1.0; n * n];
    let site = Site { key: "port".into(), name: String::new(), population: 2000, culture: "european-organic".into(),
        center: Point { x: 170.0, y: 128.0 }, radius: 200.0, neighbours: Vec::new() };
    let mut cfg = LayoutConfig::default();
    cfg.programme.functions = Some(crate::urban::programme::ProgrammeFunctions { port: 1.0, ..Default::default() });
    let road = Street { path: vec![Point { x: 175.0, y: 42.0 }, Point { x: 175.0, y: 214.0 }], widths: vec![5.0; 2], rank: 1, role: "street".into() };
    // A river bed over x in [x0, 140), as the raster and the vector ribbons draw it, under the map's climate zone.
    let quayed = |x0: f64, zone: &str| {
        let water: Vec<u8> = (0..n * n).map(|i| if (((i % n) as f64 + 0.5) * 4.0 >= x0) && ((i % n) as f64 + 0.5) * 4.0 < 140.0 { 3 } else { 0 }).collect();
        let mut geography = crate::urban::Geography::new(crate::urban::VectorGeography {
            land: vec![g::rectangle(0.0, 0.0, 256.0, 256.0).outer],
            water: vec![vec![g::rectangle(x0, -10.0, 140.0, 266.0).outer]],
            ..Default::default()
        }, 256.0).unwrap();
        geography.set_climate_zone(zone);
        let surface = Surface { geometry: Some(&geography), width: 256.0, n, height: &height, water: &water, interpolation: Default::default() };
        let mut streets = vec![road.clone()];
        quays(&[g::rectangle(140.0, 40.0, 210.0, 216.0)], &mut streets, surface, &cfg, &site, "european-organic", true);
        streets.iter().any(|s| s.role == "quay")
    };
    assert!(quayed(116.0, ""), "no quay along a 24 m river on a humid map");
    assert!(quayed(116.0, "mediterranean"), "no quay along a 24 m Mediterranean river");
    assert!(!quayed(116.0, "desert"), "a quay along a desert wadi");
    assert!(quayed(128.0, ""), "no quay along a 12 m river on a humid map");
    assert!(!quayed(128.0, "mediterranean"), "a quay along a 12 m Mediterranean river");
}

/// A declared port (`programme.navigable_access`: the "Site as a port" option, a Fantasy Map Generator port burg)
/// lifts the climate rule of `river_navigable`: the desert 24 m bed gets its quay once the town is declared a port.
#[test]
fn a_declared_port_keeps_its_quay_on_a_desert_river() {
    let n = 64;
    let height = vec![1.0; n * n];
    let site = Site { key: "port".into(), name: String::new(), population: 2000, culture: "european-organic".into(),
        center: Point { x: 170.0, y: 128.0 }, radius: 200.0, neighbours: Vec::new() };
    let water: Vec<u8> = (0..n * n).map(|i| { let x = ((i % n) as f64 + 0.5) * 4.0; if (116.0..140.0).contains(&x) { 3 } else { 0 } }).collect();
    let mut geography = crate::urban::Geography::new(crate::urban::VectorGeography {
        land: vec![g::rectangle(0.0, 0.0, 256.0, 256.0).outer],
        water: vec![vec![g::rectangle(116.0, -10.0, 140.0, 266.0).outer]],
        ..Default::default()
    }, 256.0).unwrap();
    geography.set_climate_zone("desert");
    let surface = Surface { geometry: Some(&geography), width: 256.0, n, height: &height, water: &water, interpolation: Default::default() };
    let road = Street { path: vec![Point { x: 175.0, y: 42.0 }, Point { x: 175.0, y: 214.0 }], widths: vec![5.0; 2], rank: 1, role: "street".into() };
    let quayed = |declared: bool| {
        let mut cfg = LayoutConfig::default();
        cfg.programme.functions = Some(crate::urban::programme::ProgrammeFunctions { port: 1.0, ..Default::default() });
        cfg.programme.navigable_access = declared;
        let mut streets = vec![road.clone()];
        quays(&[g::rectangle(140.0, 40.0, 210.0, 216.0)], &mut streets, surface, &cfg, &site, "european-organic", true);
        streets.iter().any(|s| s.role == "quay")
    };
    assert!(!quayed(false), "a quay along a desert wadi of an undeclared town");
    assert!(quayed(true), "no quay along the desert river of a declared port");
}

/// Invariant: a harbour is as large as its water carries, whatever its town (`port_tier`). A 50 000-inhabitant
/// harbour town on a small lake keeps its bank street (the quay line) but gets landing stages only, no pier or mole,
/// and the furniture lays it out as a plain landing (no quay street left for a port district, its warehouses or its
/// walls); the same town on the sea keeps its quay with piers or moles.
#[test]
fn a_large_town_on_a_small_lake_gets_a_landing_and_on_the_sea_a_harbour() {
    let (height, sea) = coast(256);
    let lake: Vec<u8> = sea.iter().map(|&c| c * 2).collect();
    let cfg = LayoutConfig { site_archetype: "harbor".into(), ..Default::default() };
    let site = Site { key: "big".into(), name: String::new(), population: 50_000, culture: "hanseatic".into(), center: Point { x: 180.0, y: 128.0 }, radius: 120.0, neighbours: Vec::new() };
    let harbour = |water: &[u8]| {
        let surface = Surface { geometry: None, width: 256.0, n: 256, height: &height, water, interpolation: Default::default() };
        let mut streets = vec![Street { path: vec![Point { x: 180.0, y: 4.0 }, Point { x: 180.0, y: 252.0 }], widths: vec![5.0; 2], rank: 1, role: "street".into() }];
        quays(&[g::rectangle(128.0, 4.0, 254.0, 252.0)], &mut streets, surface, &cfg, &site, "hanseatic", true);
        let metres: f64 = streets.iter().filter(|s| s.role == "quay").map(|s| length(&s.path)).sum();
        let works = configured_works(&streets, surface, &site, "hanseatic", &cfg);
        (quay_tier(surface, &streets), metres, works, streets)
    };
    let (tier, metres, works, streets) = harbour(&lake);
    assert_eq!(tier, PortTier::Small);
    assert!(metres > 15.0, "{metres} m of bank street on a small lake");
    assert!(works.iter().all(|s| s.role == "landing"), "{:?} on a small lake", works.iter().map(|s| s.role.as_str()).collect::<Vec<_>>());
    let surface = Surface { geometry: None, width: 256.0, n: 256, height: &height, water: &lake, interpolation: Default::default() };
    let mut layout: super::super::super::Layout = serde_json::from_value(serde_json::json!({
        "key": "big", "culture": "hanseatic", "center": site.center, "quarters": [], "blocks": [], "warnings": [], "structure": {}, "streets": streets
    })).unwrap();
    platforms(&mut layout, surface);
    super::super::super::harbour_furniture::furnish("big", &mut layout, site.population, &cfg, surface, &[]);
    assert!(!layout.streets.iter().any(|s| matches!(s.role.as_str(), "quay" | "mole" | "pier")), "a port district's quay on a small lake");
    let kinds: Vec<&str> = layout.structure.as_ref().unwrap().quays.iter().map(|q| q.kind.as_str()).collect();
    assert!(kinds.contains(&"landing") && !kinds.iter().any(|k| matches!(*k, "quay" | "jetty" | "crane" | "basin" | "breakwater" | "shiphouse")), "{kinds:?}");
    let (tier, _, works, _) = harbour(&sea);
    assert_eq!(tier, PortTier::Full);
    assert!(works.iter().any(|s| s.role == "pier" || s.role == "mole"), "a sea harbour without piers");
}

/// A lake meeting the sea on the town's map carries a medium port, a closed one a small one.
#[test]
fn a_lake_linked_to_the_sea_carries_a_medium_port() {
    let n = 64;
    let water = |linked: bool| -> Vec<u8> {
        (0..n * n).map(|i| match ((i % n) as f64 * 4.0, (i / n) as f64 * 4.0) {
            (x, _) if x < 64.0 => 2,
            (x, y) if linked && x < 100.0 && (120.0..136.0).contains(&y) => 2,
            (x, _) if linked && x >= 100.0 && x < 128.0 => 1,
            _ => 0,
        }).collect()
    };
    let height = vec![1.0; n * n];
    let front = [Street { path: vec![Point { x: 66.0, y: 40.0 }, Point { x: 66.0, y: 200.0 }], widths: vec![6.0; 2], rank: 1, role: "quay".into() }];
    for (linked, tier) in [(false, PortTier::Small), (true, PortTier::Medium)] {
        let water = water(linked);
        let surface = Surface { geometry: None, width: 256.0, n, height: &height, water: &water, interpolation: Default::default() };
        assert_eq!(quay_tier(surface, &front), tier);
    }
}
