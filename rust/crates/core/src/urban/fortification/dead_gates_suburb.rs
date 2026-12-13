//! A small pocket uses the exterior road network after its gate is retired.

use super::*;
use super::super::{connect, crossings, gates};
use crate::urban::{GateKind, network};

#[path = "fringe.rs"]
mod fringe;
pub(in crate::urban) use fringe::include_frontages;

const REACH: f64 = 430.0;
const POCKET: f64 = 500.0;
const JOIN: f64 = 0.01;
const LAST_JUNCTION: f64 = 28.0;
const TAIL: f64 = 4.0;

fn samples(a: Point, b: Point, step: f64) -> impl Iterator<Item = Point> {
    let s = Seg { street: 0, k: 0, a, b };
    let n = (dist(a, b) / step).ceil().max(1.0) as usize;
    (0..=n).map(move |i| point_on(s, i as f64 / n as f64))
}

fn dry(surface: Surface<'_>, a: Point, b: Point) -> bool {
    surface.geometry.map_or_else(|| samples(a, b, 2.0).all(|p| !surface.wet(p)), |g| g.segment_dry(a, b))
}

fn lane(path: Vec<Point>) -> Street {
    Street { widths: vec![connect::SUBURB_LANE; path.len()], path, rank: 3, role: "lane".into() }
}

/// A point on each segment at their closest approach, including a real X or T junction.
fn junction(a: Point, b: Point, p: Point, q: Point) -> (Point, Point, f64) {
    if let Some((_, x)) = g::segment_hit(a, b, p, q) {
        return (x, x, 0.0);
    }
    let a_p = g::distance(a, p, q);
    let b_p = g::distance(b, p, q);
    let p_a = g::distance(p, a, b);
    let q_a = g::distance(q, a, b);
    [(a, a_p.2, a_p.0), (b, b_p.2, b_p.0), (p_a.2, p, p_a.0), (q_a.2, q, q_a.0)]
        .into_iter().min_by(|a, b| a.2.total_cmp(&b.2)).unwrap()
}

fn root(labels: &mut [usize], mut i: usize) -> usize {
    while labels[i] != i {
        labels[i] = labels[labels[i]];
        i = labels[i];
    }
    i
}

struct Exterior {
    parts: Vec<Street>,
    sources: Vec<usize>,
    grid: StreetGrid,
    labels: Vec<usize>,
    lengths: Vec<f64>,
    seams: Vec<(usize, usize, Point, Point, f64)>,
}

impl Exterior {
    fn new(layout: &Layout, curtain: &Curtain, surface: Surface<'_>) -> Self {
        let mut parts = Vec::new();
        let mut sources = Vec::new();
        for (i, s) in layout.streets.iter().enumerate() {
            if deck(s) || s.role == "wall-lane" { continue; }
            for (k, w) in s.path.windows(2).enumerate() {
                let seg = Seg { street: i, k, a: w[0], b: w[1] };
                for (lo, hi) in spans(curtain, seg, false) {
                    let (p, q) = (point_on(seg, lo), point_on(seg, hi));
                    if dist(p, q) > 1e-6 && dry(surface, p, q) {
                        parts.push(lane(vec![p, q]));
                        sources.push(i);
                    }
                }
            }
        }
        let grid = StreetGrid::new(&parts);
        let mut labels: Vec<_> = (0..parts.len()).collect();
        let mut seams = Vec::new();
        let body = curtain.near(tol::BODY_CELL);
        for (i, s) in parts.iter().enumerate() {
            let (a, b) = (s.path[0], s.path[1]);
            let mut seen = HashSet::new();
            for p in samples(a, b, 8.0) {
                for t in grid.at(p).iter().filter(|t| t.street > i) {
                    if !seen.insert(t.street) { continue; }
                    let (p, q, gap) = junction(a, b, t.a, t.b);
                    if gap <= JOIN {
                        let label = root(&mut labels, i);
                        let other = root(&mut labels, t.street);
                        labels[label] = other;
                    } else if gap <= tol::VERTEX_JOIN && body.distance(p, q) > curtain.body_half + 2.0 && dry(surface, p, q) {
                        seams.push((i, t.street, p, q, gap));
                    }
                }
            }
        }
        let mut lengths = vec![0.0; parts.len()];
        for (i, s) in parts.iter().enumerate() {
            labels[i] = root(&mut labels, i);
            lengths[labels[i]] += dist(s.path[0], s.path[1]);
        }
        Self { parts, sources, grid, labels, lengths, seams }
    }

    fn leg(&self, p: Point) -> Option<usize> {
        self.grid.at(p).iter().map(|s| (s.street, g::distance(p, s.a, s.b).0))
            .filter(|&(_, d)| d < tol::GATE_LINE)
            .min_by(|a, b| a.1.total_cmp(&b.1)).map(|(i, _)| i)
    }

    fn suburb(&self, layout: &Layout, c: &Curtain, group: usize) -> bool {
        self.lengths[group] >= POCKET && layout.blocks.iter().filter(|b| {
            matches!(b.kind.as_str(), "block" | "place" | "compound")
                && !c.contains(g::interior_point(&b.shape))
                && b.shape.outer.iter().any(|&p| self.grid.around(p, FRONTAGE).any(|s| {
                    self.labels[s.street] == group && g::distance(p, s.a, s.b).0 < FRONTAGE
                }))
        }).take(6).count() == 6
    }
}

#[derive(Clone, Copy)]
struct Gate {
    i: usize,
    at: Point,
    road: usize,
    group: usize,
    held: bool,
}

fn openings(layout: &Layout, requested: &StreetGrid, c: &Curtain, outside: &Exterior) -> Vec<Gate> {
    let e = &layout.enclosures[c.enclosure];
    let landings: Vec<_> = layout.streets.iter().filter(|s| deck(s))
        .flat_map(|s| s.path.first().into_iter().chain(s.path.last())).copied().collect();
    e.gates.iter().enumerate().filter_map(|(i, &at)| {
        let leg = outside.leg(at)?;
        let si = outside.sources[leg];
        let s = &layout.streets[si];
        let record = gates::record_at(e, at);
        let held = record.is_none_or(|r| r.origin == GateOrigin::User
            || matches!(r.kind, GateKind::Water | GateKind::PassageEnd)
            || matches!(r.purpose, Some(GatePurpose::Bridge { .. })))
            || e.inner_gates.contains(&i) || gates::placed(e, at)
            || road(s) || waterfront(s) || s.role == "approach"
            || layout.programme.iter().flat_map(|p| &p.reservations).any(|r| r.street == si)
            || requested.around(at, tol::GATE_REACH).any(|r| g::distance(at, r.a, r.b).0 < tol::GATE_REACH)
            || landings.iter().any(|&p| dist(p, at) < crossings::BRIDGE_GATE + tol::GATE_REACH)
            || layout.structure.iter().flat_map(|s| &s.gate_village_centers).any(|&p| dist(p, at) < SUBURB)
            || e.gatehouses.iter().any(|h| h.gate == i && matches!(h.kind.as_str(), "water" | "shore"));
        Some(Gate { i, at, road: si, group: outside.labels[leg], held })
    }).collect()
}

/// Find the first real junction on each side so the cut removes the access to this gate, leaving
/// the connected streets and their frontages at that junction.
fn cut(layout: &Layout, grid: &StreetGrid, c: &Curtain, gate: Gate) -> Option<(CutSpans, Point)> {
    let s = &layout.streets[gate.road];
    let e = &layout.enclosures[c.enclosure];
    let near = c.near(tol::CROSSING_CELL);
    if grid.around(gate.at, tol::GATE_REACH).any(|t| t.street != gate.road
        && near.crossed(t.a, t.b).into_iter().any(|k| g::segment_hit(t.a, t.b, c.path[k], c.path[k + 1])
            .is_some_and(|(_, p)| dist(p, gate.at) < tol::GATE_REACH)))
    { return None; }
    let mut along = vec![0.0];
    for w in s.path.windows(2) { along.push(along.last()? + dist(w[0], w[1])); }
    let total = *along.last()?;
    let (_, at) = s.path.windows(2).enumerate().filter_map(|(k, w)| {
        let (d, t, _) = g::distance(gate.at, w[0], w[1]);
        (d < tol::GATE_LINE).then_some((d, along[k] + t * (along[k + 1] - along[k])))
    }).min_by(|a, b| a.0.total_cmp(&b.0))?;
    let limits = ((at - LAST_JUNCTION).max(0.0), (at + LAST_JUNCTION).min(total));
    let (mut lo, mut hi) = limits;
    if s.role == "gate-street" {
        if at <= LAST_JUNCTION * 1.5 { lo = 0.0; }
        if total - at <= LAST_JUNCTION * 1.5 { hi = total; }
    }
    let limits = (lo, hi);
    for (k, w) in s.path.windows(2).enumerate().filter(|(k, _)| along[*k] <= limits.1 && along[*k + 1] >= limits.0) {
        for p in samples(w[0], w[1], 6.0) {
            for t in grid.at(p).iter().filter(|t| t.street != gate.road && layout.streets[t.street].role != "wall-lane") {
                let (p, _, d) = junction(w[0], w[1], t.a, t.b);
                if d > JOIN { continue; }
                let d = along[k] + dist(w[0], p);
                if (d - at).abs() <= c.body_half + 2.0 { return None; }
                if d < at { lo = lo.max(d); } else { hi = hi.min(d); }
            }
        }
    }
    let mut cuts = CutSpans::new();
    let read = |d: f64| {
        let k = along.partition_point(|&v| v < d).saturating_sub(1).min(s.path.len() - 2);
        let seg = Seg { street: gate.road, k, a: s.path[k], b: s.path[k + 1] };
        point_on(seg, (d - along[k]) / (along[k + 1] - along[k]).max(1e-9))
    };
    let ends = [read(lo), read(hi)];
    let [a, b] = ends;
    let face = (e.curtain_width_m - c.half).max(c.half);
    if c.contains(a) == c.contains(b)
        || ends.into_iter().any(|p| c.near(face + 3.0).distance(p, p) < face + 1.8)
        || e.gates.iter().enumerate().any(|(i, &p)| i != gate.i && s.path.windows(2).enumerate().any(|(k, w)| {
            let (d, t, _) = g::distance(p, w[0], w[1]);
            d < tol::GATE_LINE && (lo..=hi).contains(&(along[k] + t * (along[k + 1] - along[k])))
        }))
    {
        return None;
    }
    if lo < TAIL { lo = 0.0; }
    if total - hi < TAIL { hi = total; }
    for (k, t) in along.windows(2).enumerate() {
        let l = t[1] - t[0];
        if t[0] < hi && t[1] > lo && l > 1e-9 {
            cuts.insert((gate.road, k), vec![(((lo - t[0]) / l).max(0.0), ((hi - t[0]) / l).min(1.0))]);
        }
    }
    Some((cuts, if c.contains(a) { b } else { a }))
}

fn node(streets: &mut [Street], p: Point) {
    for street in streets {
        if street.widths.len() != street.path.len() { continue; }
        if let Some((i, t)) = street.path.windows(2).enumerate().find_map(|(i, w)| {
            let (d, t, _) = g::distance(p, w[0], w[1]);
            (d < 1e-6 && (1e-6..1.0 - 1e-6).contains(&t)).then_some((i, t))
        }) {
            let width = street.widths[i] + t * (street.widths[i + 1] - street.widths[i]);
            street.path.insert(i + 1, p);
            street.widths.insert(i + 1, width);
        }
    }
}

/// Consolidate only on a town's outer circuit. A closure commits with the tested exterior route.
pub(super) fn share(layout: &mut Layout, roads: &[Street], surface: Surface<'_>) {
    if !matches!(layout.archetype.as_str(), "" | "market-town" | "walled-town" | "city" | "metropolis") { return; }
    let request: Vec<_> = roads.iter().filter(|s| road(s)).cloned().collect();
    let requested = StreetGrid::new(&request);
    let walls = WallIndex::new(&layout.enclosures, &layout.streets);
    let Some(c) = walls.curtains.first() else { return };
    let e = &layout.enclosures[c.enclosure];
    if !e.purpose.is_empty() || e.gates.len() < 2 || crossings::fixed_gates(e, layout.config.as_ref()) { return; }
    let masses = gate_masses(layout);
    let mut changed = false;
    loop {
        let outside = Exterior::new(layout, c, surface);
        let mut gates = openings(layout, &requested, c, &outside);
        let mut anchored: HashSet<_> = gates.iter().filter(|g| g.held).map(|g| g.group).collect();
        // A substantial local street network can keep one gate of its own.
        for g in &mut gates {
            if !anchored.contains(&g.group) && outside.suburb(layout, c, g.group) {
                anchored.insert(g.group);
                g.held = true;
            }
        }
        if anchored.is_empty() { break; }
        // Preserve the actual junction when two existing roads finish a fraction of a metre apart.
        let mut seams = BTreeMap::new();
        for &(i, j, p, q, d) in &outside.seams {
            let (i, j) = (outside.labels[i], outside.labels[j]);
            let group = match (anchored.contains(&i), anchored.contains(&j)) {
                (true, false) => j,
                (false, true) => i,
                _ => continue,
            };
            if outside.lengths[group] >= SUBURB && seams.get(&group).is_none_or(|&(_, _, best)| d < best) {
                seams.insert(group, (p, q, d));
            }
        }
        let street_grid = StreetGrid::new(&layout.streets);
        gates.sort_by(|a, b| outside.lengths[b.group].total_cmp(&outside.lengths[a.group]));
        let plan = gates.into_iter().filter(|g| !g.held).find_map(|gate| {
            let (cuts, end) = cut(layout, &street_grid, c, gate)?;
            let mut starts = vec![end];
            let mut targets = Vec::new();
            let mut labels = Vec::new();
            for (i, part) in outside.parts.iter().enumerate() {
                if outside.sources[i] == gate.road { continue; }
                let label = outside.labels[i];
                if label == gate.group {
                    starts.extend(samples(part.path[0], part.path[1], 6.0));
                } else if (anchored.contains(&label) || seams.contains_key(&label))
                    && g::distance(end, part.path[0], part.path[1]).0 < REACH
                {
                    targets.push(part.clone());
                    labels.push(label);
                }
            }
            if anchored.contains(&gate.group) && starts.len() > 1 {
                return Some((gate, cuts, Vec::new()));
            }
            if targets.is_empty() { return None; }
            if starts.len() > 1 {
                starts.swap_remove(0);
                starts.sort_by(|&a, &b| dist(end, a).total_cmp(&dist(end, b)));
            }
            let ground = connect::SuburbGround::new(layout, &walls, surface, starts[0], REACH + 20.0);
            let path = connect::suburb_link(&ground, &starts, &targets, REACH)?;
            let p = *path.last()?;
            let mut links = vec![lane(path)];
            if let Some(label) = targets.iter().zip(labels).find_map(|(s, label)| (g::distance(p, s.path[0], s.path[1]).0 < JOIN).then_some(label))
                && let Some(&(a, b, _)) = seams.get(&label)
            {
                let join_ground = connect::SuburbGround::new(layout, &walls, surface, a, 8.0);
                if !join_ground.valid(&[a, b]) { return None; }
                links.push(lane(vec![a, b]));
            }
            Some((gate, cuts, links))
        });
        let Some((gate, cuts, links)) = plan else { break };
        let reservations = network::reserved_streets(layout);
        gates::remove(&mut layout.enclosures[c.enclosure], gate.i, "share_suburb_access", "the suburb reaches another gate on the exterior network");
        cut_connection_stubs(&mut layout.streets, cuts);
        for s in links {
            if s.path.len() < 2 { continue; }
            node(&mut layout.streets, s.path[0]);
            node(&mut layout.streets, s.path[s.path.len() - 1]);
            connect::carve(layout, &s.path, connect::SUBURB_LANE);
            layout.streets.push(s);
        }
        network::remap_reservations(layout, &reservations);
        changed = true;
    }
    if changed { release_gate_reserve(layout, masses); }
}

#[cfg(test)]
mod tests {
    use super::*;
    use super::super::super::{geometry::closed, test_fixtures::{N, river, street, surface}};
    use crate::urban::{Block, Enclosure};

    fn town() -> Layout {
        let small = pt(1000.0, 600.0);
        let main = pt(1160.0, 600.0);
        let mut e = Enclosure {
            path: closed(&g::rectangle(600.0, 600.0, 1400.0, 1400.0).outer),
            style: "curtain".into(), kind: "wall".into(), curtain_width_m: 5.0,
            gates: vec![small, main], ..Default::default()
        };
        gates::opened(&mut e, small, GateOrigin::Budget, "test", "small pocket");
        gates::opened(&mut e, main, GateOrigin::User, "test", "placed exit");
        let access = Street { role: "gate-street".into(), ..street(&[(1000.0, 620.0), (1000.0, 580.0)], 2, 4.) };
        let pocket = street(&[(1000.0, 580.0), (1005.0, 557.0), (1010.0, 530.0)], 2, 4.);
        let exit = Street { role: "regional".into(), ..street(&[(1160.0, 700.0), (1160.0, 485.0)], 1, 7.) };
        let block = Block {
            shape: g::rectangle(1040.0, 510.0, 1100.0, 565.0), kind: "reserve:programme".into(),
            quarter: 0, axis: pt(1.0, 0.0), zone: "edge".into(), phase: None,
        };
        let mut layout: Layout = serde_json::from_value(serde_json::json!({
            "key": "shared", "culture": "european-organic", "center": {"x": 1000.0, "y": 1000.0},
            "archetype": "walled-town", "streets": [], "quarters": [], "blocks": [], "warnings": []
        })).unwrap();
        layout.streets = vec![access, pocket, exit];
        layout.blocks = vec![block];
        layout.enclosures = vec![e];
        layout.structure = Some(crate::urban::UrbanStructure {
            reserve: vec![g::rectangle(100.0, 100.0, 1900.0, 1900.0)],
            ..Default::default()
        });
        layout
    }

    #[test]
    fn a_compact_fringe_is_drawn_inside_before_works_unless_wet_or_refused() {
        let height = vec![10.0; N * N];
        let dry = vec![0; N * N];
        let mut layout = town();
        layout.enclosures[0].path = closed(&[pt(600.,600.),pt(900.,600.),pt(1000.,600.),pt(1100.,600.),pt(1400.,600.),pt(1400.,1400.),pt(600.,1400.)]);
        layout.enclosures[0].gates.clear();
        layout.enclosures[0].gate_records.clear();
        layout.streets = vec![street(&[(955.,580.),(1045.,580.)],2,4.)];
        let lots=[g::rectangle(960.,583.,1040.,595.)];
        let before=layout.enclosures[0].path.clone();
        include_frontages(&mut layout,surface(&height,&dry),&lots,Some(&|_|true));
        assert_eq!(layout.enclosures[0].path,before);
        let wet=river(980.,1020.);
        include_frontages(&mut layout,surface(&height,&wet),&lots,None);
        assert_eq!(layout.enclosures[0].path,before);
        include_frontages(&mut layout,surface(&height,&dry),&lots,None);
        let ring=Shape {outer:layout.enclosures[0].path.clone(),holes:vec![]};
        assert!(layout.streets[0].path.iter().all(|&p|g::contains(&ring,p)));
        assert!(layout.enclosures[0].gates.is_empty());
    }

    #[test]
    fn a_small_budget_gate_shares_an_exterior_exit_around_the_reserved_lot() {
        let height = vec![10.0; N * N];
        let water = vec![0; N * N];
        let mut layout = town();
        let reserved = layout.blocks[0].shape.clone();
        share_suburb_access(&mut layout, &[], surface(&height, &water));
        assert_eq!(layout.enclosures[0].gates, [pt(1160.0, 600.0)]);
        assert_eq!(layout.enclosures[0].gate_records[0].state, GateState::Closed);
        assert!(gates::retired_connection(&layout.enclosures[0], pt(1000.0, 600.0)));
        assert!(layout.streets.iter().all(|s| s.role != "gate-street"));
        let link = layout.streets.iter().find(|s| s.role == "lane").unwrap();
        assert!(link.path.iter().all(|p| p.y < 595.0));
        assert!(link.path[0].x <= 1010.0 && (link.path.last().unwrap().x - 1160.0).abs() < JOIN);
        assert!(g::ribbon(&link.path, &link.widths).iter().all(|r| g::intersection(r, &reserved).is_empty()));
        assert_eq!(layout.blocks[0].shape.outer, reserved.outer);
    }

    #[test]
    fn a_short_road_to_two_outside_lots_keeps_their_endpoint_without_a_private_gate() {
        let height = vec![10.0; N * N];
        let water = vec![0; N * N];
        let mut layout = town();
        layout.streets.remove(1);
        let tip = pt(1000.0, 590.0);
        layout.streets[0].path[1] = tip;
        share_suburb_access(&mut layout, &[], surface(&height, &water));
        assert_eq!(layout.enclosures[0].gates, [pt(1160.0, 600.0)]);
        let link = layout.streets.iter().find(|s| s.role == "lane").unwrap();
        assert_eq!(link.path[0], tip);
        assert!(layout.streets[0].path.contains(link.path.last().unwrap()));
        assert!(link.path.iter().all(|p| p.y < 595.0));
    }

    #[test]
    fn an_unreachable_pocket_keeps_its_gate_and_streets() {
        let height = vec![10.0; N * N];
        let water = river(1040.0, 1100.0);
        let mut layout = town();
        let before = serde_json::to_value(&layout).unwrap();
        share_suburb_access(&mut layout, &[], surface(&height, &water));
        assert_eq!(serde_json::to_value(&layout).unwrap(), before);
    }

    #[test]
    fn a_second_street_through_the_passage_prevents_retirement() {
        let height = vec![10.0; N * N];
        let water = vec![0; N * N];
        let mut layout = town();
        layout.streets.push(street(&[(998.0, 615.0), (999.0, 580.0)], 3, 3.));
        share_suburb_access(&mut layout, &[], surface(&height, &water));
        assert_eq!(layout.enclosures[0].gates.len(), 2);
    }
}
