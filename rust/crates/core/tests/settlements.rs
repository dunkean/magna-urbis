use magna_urbis_core::settlements::roads::{ExitCounts, RoadConfig, RoadOutput, RoadSite};
use magna_urbis_core::settlements::{
    Config, Output, Point, Raster, SettlementSpec, Terrain, extent_gap, generate, pair_spacing,
};

const WIDTH: f64 = 16000.0;

struct Map {
    height: Vec<f32>,
    water: Vec<u8>,
    level: Vec<f32>,
    widths: Vec<f32>,
    ids: Vec<i32>,
    n: usize,
}
impl Map {
    fn new() -> Self {
        Self::sized(128)
    }
    fn sized(n: usize) -> Self {
        Self {
            height: vec![30.0; n * n],
            water: vec![0; n * n],
            level: vec![30.0; n * n],
            widths: vec![0.0; n * n],
            ids: vec![-1; n * n],
            n,
        }
    }
    fn raster(&self) -> Raster<'_> {
        Raster {
            width: WIDTH,
            n: self.n,
            height: &self.height,
            water: &self.water,
            water_level: &self.level,
            river_width: &self.widths,
            river_ids: &self.ids,
        }
    }
    fn terrain(&self) -> Terrain {
        Terrain::new(self.raster()).unwrap()
    }
    fn strip(&mut self, kind: u8) {
        for y in 0..self.n {
            for x in 61..67 {
                let i = y * self.n + x;
                self.water[i] = kind;
                self.level[i] = 20.0;
                self.widths[i] = 30.0;
                self.ids[i] = if kind == 3 { 0 } else { -1 };
            }
        }
    }
    fn index(&self, p: Point) -> usize {
        let c = |v: f64| ((v / WIDTH * self.n as f64) as usize).min(self.n - 1);
        c(p.y) * self.n + c(p.x)
    }
}
fn fixed(key: &str, pop: u32, x: f64, y: f64) -> SettlementSpec {
    SettlementSpec {
        key: key.into(),
        population: pop,
        position: Some(Point { x, y }),
        ..Default::default()
    }
}
fn list(places: Vec<SettlementSpec>) -> Config {
    Config {
        mode: "list".into(),
        list: places,
        ..Default::default()
    }
}
fn sites(out: &Output) -> Vec<RoadSite> {
    // The bench sends placed settlements as JSON; extra fields must be ignored.
    serde_json::from_str(&serde_json::to_string(&out.settlements).unwrap()).unwrap()
}
fn no_exits() -> RoadConfig {
    RoadConfig {
        exits: ExitCounts::default(),
        ..Default::default()
    }
}
fn place_and_route(
    map: &Map,
    seed: &str,
    cfg: &Config,
    roads: &RoadConfig,
) -> (Output, RoadOutput) {
    let t = map.terrain();
    let placed = t.place(seed, cfg).unwrap();
    let routed = t.roads(seed, &sites(&placed), roads).unwrap();
    (placed, routed)
}
fn sinuosity(r: &RoadOutput) -> f64 {
    let s = r
        .segments
        .iter()
        .max_by(|a, b| a.length.total_cmp(&b.length))
        .unwrap();
    s.length / s.path[0].distance_to(*s.path.last().unwrap())
}
trait Distance {
    fn distance_to(self, b: Point) -> f64;
}
impl Distance for Point {
    fn distance_to(self, b: Point) -> f64 {
        (self.x - b.x).hypot(self.y - b.y)
    }
}
fn segment_distance(p: Point, a: Point, b: Point) -> f64 {
    let (dx, dy) = (b.x - a.x, b.y - a.y);
    let den = dx * dx + dy * dy;
    let t = if den > 0.0 {
        (((p.x - a.x) * dx + (p.y - a.y) * dy) / den).clamp(0.0, 1.0)
    } else {
        0.0
    };
    p.distance_to(Point {
        x: a.x + t * dx,
        y: a.y + t * dy,
    })
}
fn polyline_distance(p: Point, path: &[Point]) -> f64 {
    path.windows(2)
        .map(|w| segment_distance(p, w[0], w[1]))
        .fold(f64::INFINITY, f64::min)
}
fn crosses(a: Point, b: Point, c: Point, d: Point) -> Option<Point> {
    let r = (b.x - a.x, b.y - a.y);
    let s = (d.x - c.x, d.y - c.y);
    let den = r.0 * s.1 - r.1 * s.0;
    if den.abs() < 1e-12 {
        return None;
    }
    let t = ((c.x - a.x) * s.1 - (c.y - a.y) * s.0) / den;
    let u = ((c.x - a.x) * r.1 - (c.y - a.y) * r.0) / den;
    ((0.0..=1.0).contains(&t) && (0.0..=1.0).contains(&u)).then_some(Point {
        x: a.x + t * r.0,
        y: a.y + t * r.1,
    })
}

/// The network invariants: one geometry per stretch of road, and roads only meet at junctions.
fn assert_clean_network(roads: &RoadOutput, cell: f64) {
    let near_junction = |p: Point, tolerance: f64| {
        roads
            .junctions
            .iter()
            .any(|j| j.point.distance_to(p) < tolerance)
    };
    for (i, s) in roads.segments.iter().enumerate() {
        assert_eq!(
            s.path[0], roads.junctions[s.a].point,
            "segment start is a junction"
        );
        assert_eq!(
            *s.path.last().unwrap(),
            roads.junctions[s.b].point,
            "segment end is a junction"
        );
        // Doubled roads: the length of a segment running alongside another one.
        let mut alongside = 0.0;
        let total: f64 = s.length;
        for w in s.path.windows(2) {
            let mid = Point {
                x: 0.5 * (w[0].x + w[1].x),
                y: 0.5 * (w[0].y + w[1].y),
            };
            if near_junction(mid, 3.0 * cell) {
                continue;
            }
            if roads
                .segments
                .iter()
                .enumerate()
                .any(|(j, o)| j != i && polyline_distance(mid, &o.path) < 0.9 * cell)
            {
                alongside += w[0].distance_to(w[1]);
            }
        }
        assert!(
            alongside <= 0.1 * total + 2.0 * cell,
            "segment {i} ({} m) runs {alongside:.0} m alongside another road",
            total.round()
        );
        // Crossings away from any junction.
        for o in &roads.segments[i + 1..] {
            for w in s.path.windows(2) {
                for v in o.path.windows(2) {
                    if let Some(x) = crosses(w[0], w[1], v[0], v[1]) {
                        assert!(
                            near_junction(x, 2.5 * cell),
                            "roads cross without a junction at {x:?}"
                        );
                    }
                }
            }
        }
    }
}

#[test]
fn legacy_spacing_and_population_streams_are_preserved() {
    assert!((pair_spacing(300, 3000) - 2895.5284471265845).abs() < 1e-9);
    let map = Map::new();
    let mut cfg = Config {
        mode: "counts".into(),
        ..Default::default()
    };
    cfg.main.population = 3000;
    cfg.counts.insert("village".into(), 2);
    cfg.counts.insert("hamlet".into(), 2);
    cfg.counts.insert("farmstead".into(), 2);
    let a = generate("42", map.raster(), &cfg).unwrap();
    let b = generate("42", map.raster(), &cfg).unwrap();
    assert_eq!(a.settlements.len(), 7);
    // Keep each key's legacy CLASS_POP draw while larger secondary places are placed first.
    assert_eq!(
        a.settlements
            .iter()
            .skip(1)
            .map(|s| (s.spec.key.as_str(), s.spec.population))
            .collect::<Vec<_>>(),
        vec![
            ("village:0", 563),
            ("village:1", 248),
            ("hamlet:0", 65),
            ("hamlet:1", 24),
            ("farmstead:1", 9),
            ("farmstead:0", 8),
        ]
    );
    assert_eq!(
        a.settlements.iter().map(|s| s.center).collect::<Vec<_>>(),
        b.settlements.iter().map(|s| s.center).collect::<Vec<_>>()
    );
    for (i, s) in a.settlements.iter().enumerate() {
        let c = &s.scores;
        // On this flat, dry grid the walk from an entry is straight from the nearest edge cell.
        let index = map.index(s.center);
        let (x, y) = (index % map.n, index / map.n);
        let edge_cells = x.min(y).min(map.n - 1 - x).min(map.n - 1 - y);
        let access_distance = edge_cells as f64 * WIDTH / map.n as f64;
        let t = ((access_distance - 2000.0) / 18000.0).clamp(0.0, 1.0);
        let max_access_penalty = match s.spec.population {
            0..=149 => 0.0,
            150..=999 => 0.5,
            _ => 1.2,
        };
        let access = -max_access_penalty * (t * t * (3.0 - 2.0 * t));
        let sum = c.flatness
            + c.buildable
            + c.fresh_water
            + c.river
            + c.harbor
            + c.flood
            + c.culture
            + c.site
            + c.defense
            + c.elevation
            + c.cluster
            + c.variation
            + access;
        assert!(c.total.is_finite());
        assert!((sum - c.total).abs() < 1e-9);
        for o in &a.settlements[..i] {
            let d = s.center.distance_to(o.center);
            assert!(d >= extent_gap(s.spec.population, o.spec.population));
        }
    }
    let roads = map.terrain().roads("42", &sites(&a), &no_exits()).unwrap();
    assert!(roads.unreachable.is_empty());
}

#[test]
fn valleys_keep_towns_but_scatter_small_holdings_on_unoccupied_hillsides() {
    let mut map = Map::new();
    for y in 0..map.n {
        for x in 0..map.n {
            let distance = (((x as f64 + 0.5) * WIDTH / map.n as f64) - WIDTH / 2.0).abs();
            map.height[y * map.n + x] = (30.0 + 0.24 * (distance - 2200.0).max(0.0)) as f32;
        }
    }
    let terrain = map.terrain();
    let mut cfg = Config {
        mode: "counts".into(),
        relief: "valley".into(),
        variation_weight: 0.0,
        ..Default::default()
    };
    cfg.main.population = 3000;
    cfg.counts.insert("village".into(), 4);
    cfg.counts.insert("hamlet".into(), 8);
    cfg.counts.insert("farmstead".into(), 12);
    let (mut small, mut hillside, mut isolated, mut terraced_villages) = (0, 0, 0, 0);
    for seed in 0..8 {
        let output = terrain
            .place(&format!("valley-colonisation:{seed}"), &cfg)
            .unwrap();
        assert_eq!(output.settlements.len(), output.requested);
        assert_eq!(output.settlements[0].spec.population, cfg.main.population);
        for s in &output.settlements {
            assert_eq!(map.water[map.index(s.center)], 0);
            let from_valley = (s.center.x - WIDTH / 2.0).abs();
            if s.spec.population >= 1000 {
                assert!(from_valley < 2700.0, "towns need valley land: {s:?}");
            } else if s.spec.population >= 150 {
                terraced_villages += usize::from(from_valley > 3000.0 && s.scores.slope > 0.2);
            } else {
                small += 1;
                hillside += usize::from(from_valley > 3000.0);
                isolated += usize::from(
                    output
                        .settlements
                        .iter()
                        .filter(|other| other.spec.population >= 150)
                        .all(|other| s.center.distance_to(other.center) > 4000.0),
                );
            }
            for other in output
                .settlements
                .iter()
                .filter(|other| other.spec.key != s.spec.key)
            {
                assert!(
                    s.center.distance_to(other.center)
                        >= extent_gap(s.spec.population, other.spec.population)
                );
            }
        }
        if seed == 0 {
            let roads = terrain
                .roads("valley-colonisation:0", &sites(&output), &no_exits())
                .unwrap();
            assert!(
                roads.unreachable.is_empty(),
                "hillside holdings need paths: {:?}",
                roads.unreachable
            );
            assert!(
                roads
                    .segments
                    .iter()
                    .any(|road| road.class == "trail" || road.class == "track")
            );
            for s in &output.settlements {
                assert!(
                    roads
                        .junctions
                        .iter()
                        .any(|j| j.site.as_deref() == Some(&s.spec.key))
                );
            }
        }
    }
    assert!(terraced_villages > 0, "villages can use terraced hillsides");
    assert!(
        hillside > small / 5,
        "hillsides should be colonised: {hillside}/{small}"
    );
    assert!(
        hillside < small * 4 / 5,
        "some small places should stay in the valley: {hillside}/{small}"
    );
    assert!(
        isolated > small / 10,
        "remote territory should attract small holdings: {isolated}/{small}"
    );
}

#[test]
fn statistical_placement_varies_even_without_the_geographic_noise_term() {
    let map = Map::new();
    let terrain = map.terrain();
    let cfg = Config {
        mode: "list".into(),
        variation_weight: 0.0,
        small_top: 0.0,
        list: vec![SettlementSpec {
            key: "farm".into(),
            population: 8,
            ..Default::default()
        }],
        ..Default::default()
    };
    let positions: Vec<_> = (0..12)
        .map(|seed| terrain.place(&seed.to_string(), &cfg).unwrap().settlements[0].center)
        .collect();
    assert!(
        positions
            .iter()
            .skip(1)
            .any(|p| p.distance_to(positions[0]) > WIDTH / 4.0),
        "the seed must change the selected site, not just its sub-cell jitter"
    );
    assert_eq!(
        positions[0],
        terrain.place("0", &cfg).unwrap().settlements[0].center
    );
}

#[test]
fn automatic_small_places_are_not_cut_off_by_the_legacy_top_land_share() {
    let map = Map::new();
    let output = map
        .terrain()
        .place(
            "whole-available-land",
            &Config {
                small_top: 0.0,
                ..Default::default()
            },
        )
        .unwrap();
    assert!(output.settlements.iter().any(|s| s.spec.population < 15));
    assert!(
        output
            .settlements
            .iter()
            .any(|s| (20..100).contains(&s.spec.population))
    );
}

#[test]
fn manual_positions_route_every_class_and_a_move_only_reroutes() {
    let map = Map::new();
    let mut specs = vec![
        fixed("main", 8000, 3000.0, 8000.0),
        fixed("town", 6000, 6000.0, 8000.0),
        fixed("village", 300, 9000.0, 8000.0),
        fixed("hamlet", 40, 12000.0, 8000.0),
        fixed("farm", 8, 14000.0, 8000.0),
    ];
    specs[2].name = "Market village".into();
    specs[2].culture = "roman-core".into();
    let developed = RoadConfig {
        level: "developed".into(),
        ..no_exits()
    };
    let (out, roads) = place_and_route(&map, "manual", &list(specs.clone()), &developed);
    assert_eq!(out.settlements.len(), specs.len());
    for (s, request) in out.settlements.iter().zip(&specs) {
        assert_eq!(Some(s.center), request.position);
        assert_eq!(s.spec.population, request.population);
        assert!(s.scores.manual);
    }
    assert_eq!(out.settlements[2].spec.name, "Market village");
    assert_eq!(out.settlements[2].spec.culture, "roman-core");
    assert!(roads.unreachable.is_empty());
    for class in ["highway", "local", "track", "trail"] {
        assert!(
            roads.segments.iter().any(|r| r.class == class),
            "missing {class}"
        );
    }
    for s in &out.settlements {
        let j = roads
            .junctions
            .iter()
            .find(|j| j.site.as_deref() == Some(s.spec.key.as_str()))
            .expect("every settlement is a network node");
        assert_eq!(j.point, s.center);
    }
    // Moving one place: same settlements elsewhere, rerouted network ends at the new point.
    let t = map.terrain();
    let mut moved_sites = sites(&out);
    moved_sites[3].center = Point {
        x: 12000.0,
        y: 11000.0,
    };
    let moved = t.roads("manual", &moved_sites, &developed).unwrap();
    assert!(
        moved
            .junctions
            .iter()
            .any(|j| j.point == moved_sites[3].center && j.site.as_deref() == Some("hamlet"))
    );
    assert!(moved.unreachable.is_empty());
    let total = |r: &RoadOutput| r.segments.iter().map(|s| s.length).sum::<f64>();
    assert!((total(&roads) - total(&moved)).abs() > 1.0);
}

#[test]
fn fine_rasters_route_on_the_pooled_grid_and_keep_narrow_rivers() {
    // 640² with a one-cell river: the default grid pools it 2 × 2 (320²), the river stays a
    // barrier bridged once; grid 0 routes on the raster itself.
    let mut map = Map::sized(640);
    for y in 0..map.n {
        let i = y * map.n + 333;
        map.water[i] = 3;
        map.level[i] = 20.0;
        map.widths[i] = 10.0;
        map.ids[i] = 0;
    }
    let cfg = list(vec![
        fixed("a", 300, 4000.0, 8000.0),
        fixed("b", 300, 12000.0, 8000.0),
    ]);
    let t = map.terrain();
    let placed = t.place("pooled", &cfg).unwrap();
    for grid in [512, 0] {
        let roads = t
            .roads(
                "pooled",
                &sites(&placed),
                &RoadConfig { grid, ..no_exits() },
            )
            .unwrap();
        assert!(roads.unreachable.is_empty(), "grid {grid}");
        let bridges: Vec<_> = roads.segments.iter().flat_map(|s| &s.crossings).collect();
        assert_eq!(bridges.len(), 1, "grid {grid}");
    }
}

#[test]
fn rivers_are_bridged_once_and_a_lake_barrier_is_reported_unreachable() {
    let mut map = Map::new();
    let cfg = list(vec![
        fixed("a", 300, 4000.0, 8000.0),
        fixed("b", 300, 12000.0, 8000.0),
    ]);
    map.strip(3);
    let (_, river) = place_and_route(&map, "crossing", &cfg, &no_exits());
    assert!(river.unreachable.is_empty());
    let bridges: Vec<_> = river.segments.iter().flat_map(|s| &s.crossings).collect();
    assert_eq!(bridges.len(), 1);
    assert_eq!(bridges[0].kind, "bridge");
    map.strip(2);
    let (_, lake) = place_and_route(&map, "crossing", &cfg, &no_exits());
    assert_eq!(lake.unreachable, vec!["b"]);
    // Local paths can exist on either shore, but no road crosses the lake barrier.
    assert!(
        lake.segments
            .iter()
            .all(|road| road.path.iter().all(|p| map.water[map.index(*p)] == 0))
    );
}

#[test]
fn shallow_lakes_are_crossed_on_causeways_only_by_causeway_cultures() {
    let mut map = Map::new();
    map.strip(2);
    for i in 0..map.n * map.n {
        if map.water[i] == 2 {
            map.level[i] = 33.0; // 3 m deep
        }
    }
    let cfg = list(vec![
        fixed("a", 300, 4000.0, 8000.0),
        fixed("b", 300, 12000.0, 8000.0),
    ]);
    let (_, medieval) = place_and_route(&map, "lake", &cfg, &no_exits());
    assert_eq!(medieval.unreachable, vec!["b"]);
    let aztec = RoadConfig {
        culture: "mesoamerican".into(),
        ..no_exits()
    };
    let (_, causeway) = place_and_route(&map, "lake", &cfg, &aztec);
    assert!(causeway.unreachable.is_empty());
    assert!(
        causeway
            .segments
            .iter()
            .flat_map(|s| &s.crossings)
            .any(|c| c.kind == "causeway")
    );
}

#[test]
fn paths_go_around_lakes_without_cutting_through_them() {
    let mut map = Map::new();
    for y in 45..83 {
        for x in 53..75 {
            map.water[y * map.n + x] = 2;
        }
    }
    let cfg = list(vec![
        fixed("a", 300, 4000.0, 8000.0),
        fixed("b", 300, 12000.0, 8000.0),
    ]);
    let (_, roads) = place_and_route(&map, "detour", &cfg, &no_exits());
    assert!(roads.unreachable.is_empty());
    assert!(!roads.segments.is_empty());
    for road in &roads.segments {
        for segment in road.path.windows(2) {
            for k in 0..=20 {
                let t = k as f64 / 20.0;
                let p = Point {
                    x: segment[0].x + (segment[1].x - segment[0].x) * t,
                    y: segment[0].y + (segment[1].y - segment[0].y) * t,
                };
                assert_eq!(map.water[map.index(p)], 0);
            }
        }
    }
}

/// A 30 % escarpment between a low and a high plateau.
fn escarpment() -> Map {
    let mut map = Map::sized(160);
    let cell = WIDTH / map.n as f64;
    for y in 0..map.n {
        for x in 0..map.n {
            let px = (x as f64 + 0.5) * cell;
            let h = 30.0 + 0.30 * (px - 6000.0).clamp(0.0, 3000.0);
            map.height[y * map.n + x] = h as f32;
            map.level[y * map.n + x] = h as f32;
        }
    }
    map
}

#[test]
fn roads_hold_their_grade_with_switchbacks_on_an_escarpment() {
    let map = escarpment();
    let cfg = list(vec![
        fixed("low", 3000, 3000.0, 8000.0),
        fixed("high", 3000, 12500.0, 8000.0),
    ]);
    let (_, graded) = place_and_route(&map, "slope", &cfg, &no_exits());
    assert!(graded.unreachable.is_empty());
    let steepest = graded.segments.iter().map(|s| s.grade).fold(0.0, f64::max);
    // Main road at 10 % (rural level demotes highways to main roads); smoothing may steepen a bend.
    assert!(steepest < 0.16, "graded road reaches {steepest:.3}");
    let flat = RoadConfig {
        grade_weight: 0.0,
        ..no_exits()
    };
    let (_, straight) = place_and_route(&map, "slope", &cfg, &flat);
    let direct = straight
        .segments
        .iter()
        .map(|s| s.grade)
        .fold(0.0, f64::max);
    assert!(
        direct > 0.25,
        "slope-blind road should climb straight, got {direct:.3}"
    );
    let length = |r: &RoadOutput| r.segments.iter().map(|s| s.length).sum::<f64>();
    assert!(
        length(&graded) > length(&straight) + 500.0,
        "no switchbacks"
    );
    assert_clean_network(&graded, WIDTH / map.n as f64);
}

/// Resampled every half cell along a path.
fn resample(path: &[Point], step: f64) -> Vec<Point> {
    let mut out = vec![path[0]];
    let mut carry = 0.0;
    for w in path.windows(2) {
        let l = w[0].distance_to(w[1]);
        let mut d = step - carry;
        while d <= l {
            let t = d / l;
            out.push(Point {
                x: w[0].x + (w[1].x - w[0].x) * t,
                y: w[0].y + (w[1].y - w[0].y) * t,
            });
            d += step;
        }
        carry = l - (d - step);
    }
    out
}

/// A face of `slope` rising `rise` metres, reachable only through a 2 km wide corridor between
/// seas, routed between a town below and one above.
fn corridor_face(slope: f64, rise: f64) -> (RoadOutput, f64) {
    let mut map = Map::sized(320);
    let cell = WIDTH / map.n as f64;
    for y in 0..map.n {
        for x in 0..map.n {
            let (px, py) = ((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell);
            let i = y * map.n + x;
            let h = (30.0 + slope * (px - 6000.0).clamp(0.0, rise / slope)) as f32;
            map.height[i] = h;
            map.level[i] = h;
            if !(7000.0..=9000.0).contains(&py) {
                map.water[i] = 1;
                map.level[i] = 0.0;
                map.height[i] = -5.0;
            }
        }
    }
    let cfg = list(vec![
        fixed("low", 3000, 3000.0, 8000.0),
        fixed("high", 3000, 12500.0, 8000.0),
    ]);
    let (_, roads) = place_and_route(&map, "face", &cfg, &no_exits());
    assert!(roads.unreachable.is_empty());
    assert_clean_network(&roads, cell);
    // Hatching: another part of the same road, eight cells or more further along, within a cell
    // and a half (the legs of a switchback stacked one cell apart).
    for s in &roads.segments {
        let points = resample(&s.path, 0.5 * cell);
        for (a, p) in points.iter().enumerate() {
            if roads
                .junctions
                .iter()
                .any(|j| j.point.distance_to(*p) < 3.0 * cell)
            {
                continue;
            }
            if let Some(q) = points[(a + 16).min(points.len())..]
                .iter()
                .find(|q| q.distance_to(*p) < 1.5 * cell)
            {
                panic!("switchback legs touch at {p:?} / {q:?} on a {slope} face");
            }
        }
    }
    (roads, cell)
}

#[test]
fn switchbacks_keep_their_legs_apart_even_on_a_very_steep_face() {
    // 30 %: a ramp of (1, 3) moves holds 10 %, so the road zigzags at a cart's grade, far longer
    // than the 2.5 km fall line.
    let (roads, _) = corridor_face(0.3, 750.0);
    let length: f64 = roads.segments.iter().map(|s| s.length).sum();
    assert!(length > 9500.0 + 2500.0, "no switchbacks ({length:.0} m)");
    let steepest = roads.segments.iter().map(|s| s.grade).fold(0.0, f64::max);
    assert!(steepest < 0.3, "road reaches {steepest:.3}");
    // 60 %: no move holds the grade off the contour. The road used to climb in a dense ladder of
    // legs one cell apart; it now takes the slope on a few legs instead.
    corridor_face(0.6, 750.0);
}

fn hilly(n: usize) -> Map {
    let mut map = Map::sized(n);
    let cell = WIDTH / n as f64;
    for y in 0..n {
        for x in 0..n {
            let (px, py) = ((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell);
            let h = 60.0
                + 25.0 * (px / 1700.0).sin() * (py / 2300.0).cos()
                + 12.0 * (px / 610.0 + py / 830.0).sin();
            map.height[y * n + x] = h as f32;
            map.level[y * n + x] = h as f32;
        }
    }
    // A meandering river across the map.
    for y in 0..n {
        let py = (y as f64 + 0.5) * cell;
        let cx = 0.55 * WIDTH + 900.0 * (py / 2100.0).sin();
        for x in 0..n {
            let px = (x as f64 + 0.5) * cell;
            if (px - cx).abs() < 22.0 {
                let i = y * n + x;
                map.water[i] = 3;
                map.widths[i] = 12.0;
                map.ids[i] = 0;
                map.level[i] = map.height[i] - 1.0;
            }
        }
    }
    map
}

#[test]
fn a_dense_network_has_one_geometry_per_road_and_junctions_at_every_meeting() {
    let map = hilly(256);
    let mut cfg = Config {
        distribution: "zipf".into(),
        density: 2.0,
        relief: "hills".into(),
        ..Default::default()
    };
    cfg.main.population = 12000;
    for (level, density) in [("rural", 0.5), ("imperial", 1.0)] {
        let roads_cfg = RoadConfig {
            level: level.into(),
            density,
            ..Default::default()
        };
        let start = std::time::Instant::now();
        let (placed, roads) = place_and_route(&map, "dense", &cfg, &roads_cfg);
        eprintln!(
            "{level}: {} places, {} routes → {} segments, {} junctions in {:?}",
            placed.settlements.len(),
            roads.routes,
            roads.segments.len(),
            roads.junctions.len(),
            start.elapsed()
        );
        assert!(placed.settlements.len() >= 12);
        assert!(roads.unreachable.is_empty(), "{:?}", roads.unreachable);
        assert_clean_network(&roads, WIDTH / map.n as f64);
        // Exactly one bridge per crossing place: the river is never crossed twice in a row.
        for s in &roads.segments {
            assert!(s.crossings.len() <= 1);
        }
        let again = map
            .terrain()
            .roads("dense", &sites(&placed), &roads_cfg)
            .unwrap();
        assert_eq!(
            serde_json::to_string(&roads.segments).unwrap(),
            serde_json::to_string(&again.segments).unwrap()
        );
    }
}

#[test]
fn levels_cultures_and_surface_overrides_type_the_network() {
    let map = hilly(160);
    let mut cfg = Config {
        distribution: "zipf".into(),
        ..Default::default()
    };
    cfg.main.population = 9000;
    let t = map.terrain();
    let placed = t.place("typed", &cfg).unwrap();
    let s = sites(&placed);
    let route = |c: RoadConfig| t.roads("typed", &s, &c).unwrap();
    let primitive = route(RoadConfig {
        level: "primitive".into(),
        ..Default::default()
    });
    assert!(primitive.segments.iter().all(|r| r.surface == "dirt"));
    assert!(
        primitive
            .segments
            .iter()
            .all(|r| !["highway", "main"].contains(&r.class.as_str()))
    );
    let paved = route(RoadConfig {
        surface: "paved".into(),
        ..Default::default()
    });
    assert!(paved.segments.iter().all(|r| r.surface == "paved"));
    let tribal = route(RoadConfig {
        level: "imperial".into(),
        culture: "tribal".into(),
        ..Default::default()
    });
    assert!(
        tribal
            .segments
            .iter()
            .filter(|r| ["highway", "main", "local"].contains(&r.class.as_str()))
            .all(|r| r.surface == "dirt")
    );
    let roman = route(RoadConfig {
        level: "imperial".into(),
        culture: "roman".into(),
        ..Default::default()
    });
    assert!(roman.segments.iter().all(|r| r.profile == "roman"));
    assert!(
        roman
            .segments
            .iter()
            .any(|r| r.surface == "flagstone" || r.surface == "paved")
    );
    let medieval = route(RoadConfig {
        culture: "medieval".into(),
        ..Default::default()
    });
    assert!(
        sinuosity(&roman) < sinuosity(&medieval),
        "roman {:.3} vs medieval {:.3}",
        sinuosity(&roman),
        sinuosity(&medieval)
    );
    // Auto culture follows the settlements.
    let mut aztec_cfg = cfg.clone();
    aztec_cfg.main.culture = "aztec".into();
    let aztec = t.place("typed", &aztec_cfg).unwrap();
    let auto = t
        .roads("typed", &sites(&aztec), &RoadConfig::default())
        .unwrap();
    assert!(auto.segments.iter().all(|r| r.profile == "mesoamerican"));
    // A tree-only network has no more links than places (plus exits).
    let tree = route(RoadConfig {
        density: 0.0,
        exits: ExitCounts::default(),
        ..Default::default()
    });
    let loops = route(RoadConfig {
        density: 1.0,
        exits: ExitCounts::default(),
        ..Default::default()
    });
    let km = |r: &RoadOutput| r.segments.iter().map(|s| s.length).sum::<f64>();
    assert!(km(&loops) > km(&tree));
}

#[test]
fn rank_size_distribution_follows_the_law_down_to_the_minimum() {
    let map = Map::sized(160);
    let mut cfg = Config {
        distribution: "zipf".into(),
        zipf_exponent: 1.0,
        population_jitter: 0.0,
        density: 0.5,
        min_population: 200,
        ..Default::default()
    };
    cfg.main.population = 4000;
    let out = map.terrain().place("zipf", &cfg).unwrap();
    // 0.5 × 10 places per 100 km² on 256 km² ≈ 13, cut at 4000 / r ≥ 200 → ranks 2..=13.
    assert_eq!(out.requested, 13);
    let mut pops: Vec<_> = out
        .settlements
        .iter()
        .skip(1)
        .map(|s| s.spec.population)
        .collect();
    pops.sort_unstable_by(|a, b| b.cmp(a));
    assert_eq!(pops.first(), Some(&2000));
    assert!(pops.iter().all(|p| (200..4000).contains(p)));
    assert_eq!(out.settlements[0].spec.population, 4000);
    let steep = Config {
        zipf_exponent: 2.0,
        ..cfg.clone()
    };
    let few = map.terrain().place("zipf", &steep).unwrap();
    assert!(few.requested < out.requested);
}

#[test]
fn geographic_preferences_move_the_choice_of_sites() {
    let mut map = Map::sized(160);
    let cell = WIDTH / map.n as f64;
    for y in 0..map.n {
        for x in 0..map.n {
            let h = 20.0 + 0.004 * (x as f64 + 0.5) * cell;
            map.height[y * map.n + x] = h as f32;
            map.level[y * map.n + x] = h as f32;
        }
    }
    let mut cfg = Config {
        mode: "counts".into(),
        ..Default::default()
    };
    cfg.main.population = 2000;
    cfg.counts.insert("village".into(), 5);
    let mean_x = |out: &Output| {
        out.settlements.iter().map(|s| s.center.x).sum::<f64>() / out.settlements.len() as f64
    };
    let t = map.terrain();
    let low = t
        .place(
            "geo",
            &Config {
                elevation: -1.0,
                ..cfg.clone()
            },
        )
        .unwrap();
    let high = t
        .place(
            "geo",
            &Config {
                elevation: 1.0,
                ..cfg.clone()
            },
        )
        .unwrap();
    assert!(mean_x(&high) > mean_x(&low) + 2000.0);
    // A preference biases the distribution; it no longer forbids every lower site.
    assert!(
        high.settlements
            .iter()
            .map(|s| s.scores.elevation)
            .sum::<f64>()
            > 0.0
    );
}

#[test]
fn a_lone_town_routes_tracks_and_trails_only_to_its_countryside_destinations() {
    let map = Map::new();
    let terrain = map.terrain();
    let placed = terrain
        .place("access", &list(vec![fixed("town", 3000, 8000.0, 8000.0)]))
        .unwrap();
    let dense = RoadConfig {
        density: 1.0,
        ..no_exits()
    };
    // Since 06e8a8d8c countryside tracks lead only to placed destinations: no speculative field tracks.
    let bare = terrain.roads("access", &sites(&placed), &dense).unwrap();
    assert!(bare.segments.is_empty());
    // Activity sites around the town get their own track or trail out of it.
    let mut with_activities = sites(&placed);
    for (key, access, angle) in [
        ("mill", "track", 0.0f64),
        ("quarry", "track", 120.0),
        ("pasture", "trail", 240.0),
    ] {
        let a = angle.to_radians();
        with_activities.push(RoadSite {
            key: key.into(),
            center: Point {
                x: 8000.0 + 2500.0 * a.cos(),
                y: 8000.0 + 2500.0 * a.sin(),
            },
            access: Some(access.into()),
            parent: Some("town".into()),
            ..Default::default()
        });
    }
    let paths = terrain.roads("access", &with_activities, &dense).unwrap();
    assert!(paths.routes >= 3);
    assert!(paths.segments.iter().any(|s| s.class == "track"));
    assert!(paths.segments.iter().any(|s| s.class == "trail"));
    let town = paths
        .junctions
        .iter()
        .find(|j| j.site.as_deref() == Some("town"))
        .unwrap();
    assert!(
        town.degree >= 3,
        "several paths should leave the town: {}",
        town.degree
    );
    for j in paths.junctions.iter().filter(|j| j.degree == 1) {
        assert!(j.site.is_some(), "a road end without a destination at {:?}", j.point);
    }
    assert_clean_network(&paths, WIDTH / map.n as f64);
}

#[test]
fn fixed_wet_points_are_not_silently_relocated_and_invalid_configs_fail() {
    let mut map = Map::new();
    map.strip(2);
    let cfg = list(vec![fixed("wet", 300, 8000.0, 8000.0)]);
    let out = generate("wet", map.raster(), &cfg).unwrap();
    // A rejected manual position is left unplaced even when dry land is available.
    assert_eq!(out.requested, 1);
    assert!(out.settlements.is_empty());
    assert!(
        out.warnings
            .iter()
            .any(|w| w == "wet skipped — water or rock")
    );
    assert!(
        out.warnings
            .iter()
            .any(|w| w == "wet unplaced (300 people) — no suitable site")
    );
    let cfg = list(vec![
        fixed("dup", 300, 3000.0, 8000.0),
        fixed("dup", 300, 13000.0, 8000.0),
    ]);
    assert!(generate("bad", map.raster(), &cfg).is_err());
    let cfg = Config {
        flatness_weight: f64::NAN,
        ..Default::default()
    };
    assert!(generate("bad", map.raster(), &cfg).is_err());
    let t = map.terrain();
    for bad in [
        RoadConfig {
            sharing: f64::NAN,
            ..Default::default()
        },
        RoadConfig {
            level: "space-age".into(),
            ..Default::default()
        },
        RoadConfig {
            culture: "klingon".into(),
            ..Default::default()
        },
    ] {
        assert!(t.roads("bad", &[], &bad).is_err());
    }
}

#[test]
fn many_exits_spread_around_the_main_place_with_different_sizes() {
    let map = Map::sized(192);
    let mut cfg = Config {
        distribution: "zipf".into(),
        density: 1.0,
        ..Default::default()
    };
    cfg.main.population = 12000;
    let roads_cfg = RoadConfig {
        exits: ExitCounts { main: 4, local: 4, ..Default::default() },
        ..Default::default()
    };
    let start = std::time::Instant::now();
    let (_, roads) = place_and_route(&map, "exits", &cfg, &roads_cfg);
    assert!(start.elapsed().as_secs() < 20, "routing took {:?}", start.elapsed());
    assert_clean_network(&roads, WIDTH / map.n as f64);
    let exits: Vec<usize> = roads
        .junctions
        .iter()
        .enumerate()
        .filter(|(_, j)| j.site.as_deref() == Some("exit"))
        .map(|(i, _)| i)
        .collect();
    let mut ends: Vec<Point> = vec![];
    for &e in &exits {
        let p = roads.junctions[e].point;
        if !ends.iter().any(|q| q.distance_to(p) < 1000.0) {
            ends.push(p);
        }
    }
    assert!(ends.len() >= 6, "{} distinct border endpoints", ends.len());
    let mut classes: Vec<&str> = roads
        .segments
        .iter()
        .filter(|s| exits.contains(&s.a) || exits.contains(&s.b))
        .map(|s| s.class.as_str())
        .collect();
    classes.sort();
    classes.dedup();
    assert!(classes.len() > 1, "exit classes: {classes:?}");
    assert!(
        map.terrain()
            .roads("exits", &[], &RoadConfig { exits: ExitCounts { main: 16, local: 1, ..Default::default() }, ..Default::default() })
            .is_err()
    );
}


#[test]
fn a_harbor_town_fronts_its_sea_instead_of_standing_inland() {
    let mut map = Map::sized(256);
    let cell = WIDTH / map.n as f64;
    for y in 0..map.n {
        for x in 0..map.n {
            let i = y * map.n + x;
            if (x as f64 + 0.5) * cell < 5000.0 {
                map.water[i] = 1;
                map.height[i] = -5.0;
                map.level[i] = 0.0;
            } else {
                map.height[i] = 3.0 + 0.002 * ((x as f64 + 0.5) * cell - 5000.0) as f32;
                map.level[i] = 0.0;
            }
        }
    }
    let cfg = list(vec![SettlementSpec {
        key: "port".into(),
        population: 10000,
        site_type: "harbor".into(),
        ..Default::default()
    }]);
    let out = map.terrain().place("harbor-front", &cfg).unwrap();
    assert_eq!(out.settlements.len(), 1);
    let s = &out.settlements[0];
    assert_eq!(s.spec.population, 10000);
    assert_eq!(s.archetype, "harbor");
    assert_eq!(map.water[map.index(s.center)], 0);
    assert!(out.warnings.is_empty(), "{:?}", out.warnings);
    // The seeded draw may use any admissible shore cell within the radius-dependent frontage band.
    let frontage_reach = 90.0 + 0.2 * s.radius;
    assert!(
        s.scores.water_distance < frontage_reach,
        "core {} m from the sea, beyond its {frontage_reach:.1} m frontage band",
        s.scores.water_distance,
    );
}
