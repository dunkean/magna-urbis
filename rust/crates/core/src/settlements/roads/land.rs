//! Roads made before the places: the requested exits joined across the land, edge to edge.
//!
//! The strongest exits go first, two by two: each pair is one road from one side of the map to
//! another, found by the ordinary search, so a later pair shares the roads already there or
//! crosses them at a junction. An odd exit ends on the nearest road, and networks that never meet
//! on one land are tied by a short lane. All of it comes from the terrain, the seed and the road
//! settings alone: the places routed afterwards find the same roads and join them.
use super::exits::{Border, ExitReport, Obtained, borders, traffic_weight, warn};
use super::*;
use std::collections::HashMap;

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct LandRoads {
    /// Culture of the land when the roads were made: their road profile.
    pub culture: String,
    /// Size of a rectangular map in the middle of the square raster.
    pub frame: Option<[f64; 2]>,
}

/// Searches tried for one pair of exits, and for one exit joining the roads already there.
const ATTEMPTS: usize = 4;
const EXIT: &str = "exit";

/// The ground a road can reach from a cell without a ferry: a cave system or a land mass.
fn part(f: &Fields, cell: usize) -> u32 {
    f.cave.as_ref().map_or(f.land_part[cell], |cave| cave.component[cell])
}

/// Cells of the network the first road belongs to, and those of the other networks on the same land.
struct Pieces {
    first: Vec<usize>,
    others: Vec<usize>,
}

impl Router<'_> {
    /// Searches a road of this land and lays it; `to` is a map edge, or else the road goes to the first of `goals`.
    fn lay_road(&mut self, land: &LandRoads, from: (usize, Point, &str), goals: &[usize], to: Option<Point>, class: usize, floor: usize) -> bool {
        let f = self.f;
        let (start, origin, label) = from;
        let near = |&a: &usize, &b: &usize| f.pos(a).distance(origin).total_cmp(&f.pos(b).distance(origin)).then(a.cmp(&b));
        let Some(nearest) = goals.iter().copied().min_by(near) else { return false };
        let profile = if self.cfg.culture == "auto" { profile_for(&land.culture) } else { profile_by_id(&self.cfg.culture).unwrap_or(0) };
        let mut query = Query {
            start,
            goals,
            origin,
            target: to.unwrap_or_else(|| f.pos(nearest)),
            profile: &PROFILES[profile],
            class,
            tight: to.is_some(),
            dig: if self.tunnel_budget == 0 { 0.0 } else { tunnelling::cost(&land.culture) },
        };
        let mut found = self.search_route(&query);
        if found.is_none() && query.tight {
            query.tight = false;
            found = self.search_route(&query);
        }
        let Some(cells) = found.filter(|cells| cells.len() > 1) else { return false };
        self.net.add_path(f.r.n, &cells);
        for &cell in &cells {
            self.marked[cell] = true;
        }
        self.routed.push(Routed {
            cells,
            importance: 1,
            profile,
            class_floor: Some(floor),
            start: (origin, label.into()),
            end: to.map(|point| (point, EXIT.into())),
        });
        true
    }

    fn laid(&self) -> Graph {
        let mut graph = Graph::new();
        for r in &self.routed {
            graph.add(self.f, r);
        }
        graph.planarize(self.f);
        graph
    }

    fn pieces(&self) -> Pieces {
        let f = self.f;
        let graph = self.laid();
        let mut joined = Union::new(graph.pos.len());
        for link in graph.links() {
            for &v in &link.vertices[1..] {
                joined.join(link.vertices[0], v);
            }
        }
        let (mut first, mut others) = (vec![], vec![]);
        let Some(start) = self.routed.first().and_then(|r| graph.vertex_of(r.cells[0])) else { return Pieces { first, others } };
        let (root, land) = (joined.find(start), part(f, self.routed[0].cells[0]));
        for (v, cell) in graph.cell.iter().enumerate() {
            let Some(cell) = *cell else { continue };
            if joined.find(v) == root {
                first.push(cell);
            } else if part(f, cell) == land {
                others.push(cell);
            }
        }
        Pieces { first, others }
    }

    /// Roads that never meet on one land are tied where they come nearest.
    fn tie(&mut self, land: &LandRoads, class: usize) {
        for _ in 0..ATTEMPTS {
            let Pieces { first, others } = self.pieces();
            let f = self.f;
            let gap = |a: usize, b: usize| f.pos(a).distance(f.pos(b));
            let nearest = others.iter().step_by(3).filter_map(|&a| first.iter().step_by(3).map(|&b| gap(a, b)).min_by(f64::total_cmp).map(|d| (d, a))).min_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            let Some((_, from)) = nearest else { return };
            if !self.lay_road(land, (from, f.pos(from), ""), &first, None, class, class) {
                return;
            }
        }
    }

    /// Classes of the laid roads: every way between two exits is worth the weaker of the two, and the
    /// stretch from an exit to its first junction is worth that exit. Each road is cut where its
    /// class changes, so a place that joins it later does not move that change.
    fn grade(&mut self, exits: &[Obtained]) {
        let weakest = CLASSES.len() - 1;
        let graph = self.laid();
        let mut links = graph.links();
        let ends: Vec<(usize, usize)> = exits.iter().filter_map(|e| graph.vertex_of(e.border.cell).map(|v| (v, e.class))).collect();
        let mut trips = vec![];
        for (i, &(a, ca)) in ends.iter().enumerate() {
            for &(b, cb) in &ends[i + 1..] {
                trips.push((a, b, (weakest - ca.max(cb)) as u32));
            }
        }
        for link in &mut links {
            link.importance = 0;
        }
        network::assign_traffic(&mut links, graph.pos.len(), &graph.pos, &trips, 3.0);
        let mut worth: HashMap<(usize, usize), usize> = HashMap::new();
        for link in &links {
            let through = (link.importance > 0).then(|| weakest - link.importance as usize);
            let (first, last) = (link.vertices[0], *link.vertices.last().unwrap());
            let own = ends.iter().filter(|(v, _)| *v == first || *v == last).map(|(_, class)| *class).min();
            let Some(floor) = [link.class_floor, through, own].into_iter().flatten().min() else { continue };
            for w in link.vertices.windows(2) {
                if let (Some(a), Some(b)) = (graph.cell[w[0]], graph.cell[w[1]]) {
                    worth.insert((a.min(b), a.max(b)), floor);
                }
            }
        }
        for road in std::mem::take(&mut self.routed) {
            // A move cut by a crossing keeps the class of the one before it.
            let mut floor = road.class_floor.unwrap_or(weakest);
            let mut floors: Vec<usize> = vec![];
            for w in road.cells.windows(2) {
                floor = worth.get(&(w[0].min(w[1]), w[0].max(w[1]))).copied().unwrap_or(floor);
                floors.push(floor);
            }
            let mut from = 0;
            for run in floors.chunk_by(|a, b| a == b) {
                let to = from + run.len();
                let label = if from == 0 { road.start.1.clone() } else { String::new() };
                self.routed.push(Routed {
                    cells: road.cells[from..=to].to_vec(),
                    // Drawing order: the strongest traffic that does not promote the road.
                    importance: [5000, 1000, 150, 15].into_iter().find(|&p| class_index(p, self.level) >= run[0]).unwrap_or(1),
                    profile: road.profile,
                    class_floor: Some(run[0]),
                    start: (road.start.0, label),
                    end: road.end.clone().filter(|_| to == floors.len()),
                });
                from = to;
            }
        }
    }

    /// The largest place of each land joins its roads: the other places then reach them as any road of that place.
    pub(super) fn join_land(&mut self) {
        let f = self.f;
        let sites = self.sites;
        let mut lands: BTreeMap<u32, BTreeSet<usize>> = BTreeMap::new();
        for &cell in self.routed.iter().flat_map(|r| &r.cells) {
            lands.entry(part(f, cell)).or_default().insert(cell);
        }
        let mut order: Vec<usize> = (0..sites.len()).collect();
        order.sort_by(|&a, &b| sites[b].population.cmp(&sites[a].population).then(a.cmp(&b)));
        for (land, cells) in lands {
            let goals: Vec<usize> = cells.into_iter().collect();
            let mut living = order.iter().copied().filter(|&i| part(f, f.index(sites[i].center)) == land).take(ATTEMPTS);
            let joined = living.find(|&site| {
                let center = sites[site].center;
                let start = f.index(center);
                if goals.binary_search(&start).is_ok() {
                    return true;
                }
                let nearest = goals.iter().map(|&c| f.pos(c)).min_by(|a, b| a.distance(center).total_cmp(&b.distance(center)));
                let Some(target) = nearest else { return false };
                let population = sites[site].population;
                let profile = self.profile_of(site);
                let query = Query {
                    start,
                    goals: &goals,
                    origin: center,
                    target,
                    profile: &PROFILES[profile],
                    class: class_index(population, self.level),
                    tight: false,
                    dig: self.dig_of(site),
                };
                let Some(cells) = self.search_route(&query).filter(|cells| cells.len() > 1) else { return false };
                self.net.add_path(f.r.n, &cells);
                for &cell in &cells {
                    if !self.marked[cell] {
                        self.marked[cell] = true;
                        self.add_road_cell(cell, site);
                    }
                }
                self.routed.push(Routed { cells, importance: population, profile, class_floor: None, start: (center, sites[site].key.clone()), end: None });
                true
            });
            if let Some(site) = joined {
                for cell in goals {
                    self.add_road_cell(cell, site);
                }
            }
        }
    }
}

/// Lays the requested exits, strongest first, and reports each of them.
pub(super) fn lay(seed: &str, router: &mut Router<'_>, land: &LandRoads, out: &mut RoadOutput) -> Vec<Obtained> {
    let f = router.f;
    let mut requests = router.cfg.exits.requests();
    // A single exit would lead nowhere: its road runs on to another edge.
    if let [only] = requests[..] {
        requests.push(only);
    }
    let frame = land.frame.filter(|size| size.iter().all(|s| s.is_finite() && *s > 0.0 && *s <= f.r.width));
    let spacing = 1500.0_f64.max(0.12 * f.r.width);
    let border = borders(f, spacing, frame);
    let rng = Rng::new(&format!("magna-urbis:{seed}")).fork("land-roads");
    let heights = border.iter().map(|b| f64::from(f.r.height[b.cell]));
    let (low, high) = heights.fold((f64::INFINITY, f64::NEG_INFINITY), |(a, b), h| (a.min(h), b.max(h)));
    // Roads come in by the low and gentle ground of the edge: valleys and passes rather than ridges.
    let ground: Vec<f64> = border
        .iter()
        .map(|b| {
            let rise = (f64::from(f.r.height[b.cell]) - low) / (high - low).max(40.0);
            let steep = (f64::from(f.slope_s[b.cell]) / 0.3).min(1.0);
            spacing * (rng.fork(&format!("border:{}", b.cell)).range(0.0, 0.4) + 0.6 * rise + 0.5 * steep)
        })
        .collect();
    let angle = |p: Point| (p.y - 0.5 * f.r.width).atan2(p.x - 0.5 * f.r.width);
    let mut obtained: Vec<Obtained> = vec![];
    let failure = if border.is_empty() { "no dry border" } else { "no route" };
    for pair in requests.chunks(2) {
        let mut open: Vec<(f64, Border)> = border
            .iter()
            .zip(&ground)
            .filter(|(b, _)| obtained.iter().all(|e| e.border.point.distance(b.point) >= spacing))
            .map(|(&b, &ground)| {
                let spread = obtained.iter().map(|e| (0.5 + 0.5 * (angle(b.point) - angle(e.border.point)).cos()).powi(4)).fold(0.0, f64::max);
                (ground + 1.6 * spacing * spread, b)
            })
            .collect();
        let rank = |a: &(f64, Border), b: &(f64, Border)| a.0.total_cmp(&b.0).then(a.1.cell.cmp(&b.1.cell));
        open.sort_by(rank);
        let mut ends: Vec<(usize, Border)> = vec![];
        if let &[class, other] = pair {
            let mut attempts = 0;
            'search: for &(_, a) in &open {
                let mut across: Vec<(f64, Border)> = open
                    .iter()
                    .filter(|(_, b)| part(f, b.cell) == part(f, a.cell) && b.point.distance(a.point) >= spacing)
                    // A road across the region, not round a corner of it.
                    .map(|&(score, b)| (score + 4.0 * spacing * (1.0 - (b.point.distance(a.point) / f.r.width).min(1.0)), b))
                    .collect();
                across.sort_by(rank);
                for (_, b) in across.into_iter().take(2) {
                    if attempts == ATTEMPTS {
                        break 'search;
                    }
                    attempts += 1;
                    if router.lay_road(land, (a.cell, a.point, EXIT), &[b.cell], Some(b.point), class, other) {
                        ends = vec![(class, a), (other, b)];
                        break 'search;
                    }
                }
            }
        }
        // The odd exit, and those of a land with a single way out: down to the roads already there.
        for &class in &pair[ends.len()..] {
            let mut tried = 0;
            for &(_, a) in &open {
                if tried == ATTEMPTS || ends.iter().any(|(_, b)| b.point.distance(a.point) < spacing) {
                    continue;
                }
                let goals: BTreeSet<usize> = router.routed.iter().flat_map(|r| &r.cells).copied().filter(|&c| part(f, c) == part(f, a.cell)).collect();
                let goals: Vec<usize> = goals.into_iter().collect();
                if goals.is_empty() {
                    continue;
                }
                tried += 1;
                if router.lay_road(land, (a.cell, a.point, EXIT), &goals, None, class, class) {
                    ends.push((class, a));
                    break;
                }
            }
        }
        for (i, &requested) in pair.iter().enumerate() {
            let end = ends.get(i);
            out.exits.push(ExitReport {
                requested: CLASSES[requested].into(),
                class: end.map(|_| CLASSES[requested].into()),
                gateway: end.map(|_| EXIT.into()),
                point: end.map(|(_, b)| b.point),
                reason: end.is_none().then(|| if open.is_empty() && !border.is_empty() { "border spacing" } else { failure }.into()),
            });
        }
        obtained.extend(ends.into_iter().map(|(class, border)| Obtained { border, gateway: usize::MAX, weight: traffic_weight(class, router.level), class }));
    }
    if let Some(&weakest) = requests.last() {
        router.tie(land, weakest);
        router.grade(&obtained);
    }
    warn(out);
    obtained
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::settlements::{Raster, Terrain};

    const N: usize = 128;
    const WIDTH: f64 = 12_800.0;

    /// Rolling ground with a river running down the middle of the map.
    fn terrain(river: f32) -> Terrain {
        let height: Vec<f32> = (0..N * N).map(|i| 60.0 + 25.0 * ((i % N) as f32 / 17.0).sin() * ((i / N) as f32 / 23.0).cos()).collect();
        let wet = |i: usize| river > 0.0 && (62..64).contains(&(i % N));
        let water: Vec<u8> = (0..N * N).map(|i| if wet(i) { 3 } else { 0 }).collect();
        let rivers: Vec<f32> = (0..N * N).map(|i| if wet(i) { river } else { 0.0 }).collect();
        let ids: Vec<i32> = (0..N * N).map(|i| if wet(i) { 1 } else { -1 }).collect();
        Terrain::new(Raster { width: WIDTH, n: N, height: &height, water: &water, water_level: &height, river_width: &rivers, river_ids: &ids }).unwrap()
    }

    fn config(exits: ExitCounts) -> RoadConfig {
        RoadConfig { exits, land: Some(LandRoads { culture: "european-organic".into(), frame: None }), ..Default::default() }
    }

    fn place(key: &str, population: u32, x: f64, y: f64) -> RoadSite {
        RoadSite { key: key.into(), population, culture: "european-organic".into(), center: Point { x, y }, ..Default::default() }
    }

    fn networks(out: &RoadOutput) -> usize {
        let mut joined = Union::new(out.junctions.len());
        for s in &out.segments {
            joined.join(s.a, s.b);
        }
        (0..out.junctions.len()).map(|j| joined.find(j)).collect::<BTreeSet<_>>().len()
    }

    fn to_roads(p: Point, out: &RoadOutput) -> f64 {
        out.segments
            .iter()
            .flat_map(|s| s.path.windows(2))
            .map(|w| {
                let (dx, dy) = (w[1].x - w[0].x, w[1].y - w[0].y);
                let t = (((p.x - w[0].x) * dx + (p.y - w[0].y) * dy) / (dx * dx + dy * dy).max(1e-9)).clamp(0.0, 1.0);
                p.distance(Point { x: w[0].x + dx * t, y: w[0].y + dy * t })
            })
            .fold(f64::INFINITY, f64::min)
    }

    const ASKED: ExitCounts = ExitCounts { highway: 0, main: 2, local: 2, track: 1 };

    #[test]
    fn exits_are_joined_across_a_land_without_places() {
        let terrain = terrain(30.0);
        for seed in ["a", "b", "c", "d"] {
            let out = terrain.roads(seed, &[], &config(ASKED)).unwrap();
            assert_eq!(out.exits.len(), 5);
            assert!(out.exits.iter().all(|e| e.class.as_ref() == Some(&e.requested) && e.gateway.is_some()), "{seed}: {:?}", out.exits);
            assert_eq!(networks(&out), 1, "{seed}: the roads meet");
            for exit in &out.exits {
                let p = exit.point.unwrap();
                assert!(p.x == 0.0 || p.y == 0.0 || p.x == WIDTH || p.y == WIDTH);
                let j = out.junctions.iter().position(|j| j.point == p && j.site.as_deref() == Some("exit")).expect("the road reaches the edge");
                let road = out.segments.iter().find(|s| s.a == j || s.b == j).unwrap();
                assert_eq!(road.class, exit.requested, "{seed}: an exit has its own class");
            }
            assert!(out.junctions.iter().all(|j| j.degree <= 4), "{seed}: no star");
            // The strongest pair crosses the region.
            assert!(out.exits[0].point.unwrap().distance(out.exits[1].point.unwrap()) > 0.6 * WIDTH, "{seed}");
            assert!(out.segments.iter().any(|s| s.crossings.iter().any(|c| c.kind != "causeway")), "{seed}: the river is crossed");
            let again = terrain.roads(seed, &[], &config(ASKED)).unwrap();
            assert_eq!(serde_json::to_value(&out.segments).unwrap(), serde_json::to_value(&again.segments).unwrap());
        }
    }

    #[test]
    fn places_join_the_roads_that_were_there() {
        let terrain = terrain(0.0);
        let before = terrain.roads("later", &[], &config(ASKED)).unwrap();
        let sites = [place("hub", 6000, 4000.0, 5200.0), place("east", 900, 9800.0, 8300.0), place("north", 120, 7600.0, 2100.0)];
        let after = terrain.roads("later", &sites, &config(ASKED)).unwrap();
        assert!(after.unreachable.is_empty(), "{:?}", after.unreachable);
        assert_eq!(networks(&after), 1);
        let points = |out: &RoadOutput| out.exits.iter().map(|e| e.point.unwrap()).collect::<Vec<_>>();
        assert_eq!(points(&before), points(&after), "the exits stay");
        for p in before.segments.iter().flat_map(|s| &s.path) {
            assert!(to_roads(*p, &after) < 1.5 * WIDTH / N as f64, "the road at {p:?} keeps its course");
        }
    }

    #[test]
    fn one_exit_crosses_the_map_and_none_gives_no_road() {
        let terrain = terrain(0.0);
        let one = terrain.roads("one", &[], &config(ExitCounts { highway: 1, ..Default::default() })).unwrap();
        assert_eq!((one.exits.len(), one.segments.len()), (2, 1));
        assert_eq!(one.segments[0].class, "highway");
        assert!(terrain.roads("none", &[], &config(ExitCounts::default())).unwrap().segments.is_empty());
    }

    #[test]
    fn a_rectangular_map_has_its_exits_on_its_own_edges() {
        let mut cfg = config(ASKED);
        cfg.land.as_mut().unwrap().frame = Some([WIDTH, WIDTH / 2.0]);
        let out = terrain(0.0).roads("frame", &[], &cfg).unwrap();
        for p in out.exits.iter().filter_map(|e| e.point) {
            assert!(p.x == 0.0 || p.x == WIDTH || p.y == 0.25 * WIDTH || p.y == 0.75 * WIDTH, "{p:?}");
        }
        assert!(out.exits.iter().filter(|e| e.class.is_some()).count() >= 2);
    }
}
