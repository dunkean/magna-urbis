//! Grow the connected street network from the last built frontage.
//! Only the new runs have a land budget. The coarse count stops the
//! search, then exact polygons and the cadastral frontage test decide
//! what is actually admitted.
mod bends;
pub(super) use bends::adjust;

use super::{Layout, LayoutConfig, Point, Rng, Shape, Street, Surface, distance, g, neighbours, parcels, programme};
use crate::urban::street_graph::growth::Travel;
use crate::urban::{Block, Morph, Quarter, routing};
use std::cmp::Reverse;
use std::collections::{BTreeMap, BinaryHeap, HashSet};
use std::f64::consts::FRAC_PI_2;

fn along(p: Point, angle: f64, distance: f64) -> Point {
    Point {
        x: p.x + distance * angle.cos(),
        y: p.y + distance * angle.sin(),
    }
}
fn heading(p: Point, q: Point) -> f64 {
    (q.y - p.y).atan2(q.x - p.x)
}
pub(super) fn junction(street: &mut Street, p: Point) {
    if street.path.iter().any(|&a| distance(p, a) < 1e-6) {
        return;
    }
    if let Some((i, t)) = street.path.windows(2).enumerate().find_map(|(i, w)| {
        let (d, t, _) = g::distance(p, w[0], w[1]);
        (d < 1e-6).then_some((i, t))
    }) {
        if street.widths.len() == street.path.len() {
            street
                .widths
                .insert(i + 1, street.widths[i] * (1.0 - t) + street.widths[i + 1] * t);
        }
        street.path.insert(i + 1, p);
    }
}

#[derive(Clone, Copy)]
struct Segment {
    a: Point,
    b: Point,
    street: usize,
}

/// Segment ids do not change when a collinear junction is inserted.
#[derive(Default)]
struct Network {
    segments: Vec<Segment>,
    bins: BTreeMap<(i32, i32), Vec<usize>>,
}
fn cells(a: Point, b: Point, pad: f64) -> impl Iterator<Item = (i32, i32)> {
    let at = |v: f64| (v / 96.0).floor() as i32;
    (at(a.x.min(b.x) - pad)..=at(a.x.max(b.x) + pad))
        .flat_map(move |x| (at(a.y.min(b.y) - pad)..=at(a.y.max(b.y) + pad)).map(move |y| (x, y)))
}
impl Network {
    fn insert(&mut self, street: usize, s: &Street) {
        for w in s.path.windows(2) {
            for cell in cells(w[0], w[1], 0.0) {
                self.bins.entry(cell).or_default().push(self.segments.len());
            }
            self.segments.push(Segment {
                a: w[0],
                b: w[1],
                street,
            });
        }
    }

    fn near(&self, a: Point, b: Point, reach: f64) -> Vec<usize> {
        let mut ids: Vec<_> = cells(a, b, reach)
            .filter_map(|c| self.bins.get(&c))
            .flatten()
            .copied()
            .collect();
        ids.sort_unstable();
        ids.dedup();
        ids
    }

    /// End on the first crossing or close a short gap to a neighbour.
    /// Reject parallel doubles and runs that only graze a junction.
    fn end(&self, a: Point, mut b: Point, step: f64) -> Option<(Point, Option<usize>)> {
        let reach = step * 0.33;
        let ids = self.near(a, b, reach);
        let segments = || ids.iter().map(|&i| self.segments[i]);
        if let Some((d, q)) = segments()
            .flat_map(|s| [s.a, s.b].map(|p| (distance(p, b), p)))
            .min_by(|x, y| x.0.total_cmp(&y.0))
            && d < reach
        {
            b = q;
        }
        let mut host = None;
        if let Some((_, q, j)) = segments()
            .filter_map(|s| g::segment_hit(a, b, s.a, s.b).map(|(t, p)| (t, p, s.street)))
            .min_by(|x, y| x.0.total_cmp(&y.0))
        {
            b = q;
            host = Some(j);
        } else if let Some((d, q, j)) = segments()
            .map(|s| {
                let (d, _, p) = g::distance(b, s.a, s.b);
                (d, p, s.street)
            })
            .min_by(|x, y| x.0.total_cmp(&y.0))
            && d < reach
        {
            if segments().any(|s| g::segment_hit(a, q, s.a, s.b).is_some_and(|(t, _)| t < 0.99999)) {
                return None;
            }
            b = q;
            host = Some(j);
        }
        let run = distance(a, b);
        if run < step * 0.36 {
            return None;
        }
        for f in [0.25, 0.5, 0.75] {
            let p = along(a, heading(a, b), run * f);
            let min = run.min(step) * if f == 0.5 { 0.25 } else { 0.12 };
            if segments().any(|s| g::distance(p, s.a, s.b).0 < min) {
                return None;
            }
        }
        Some((b, host))
    }
}

/// Open a few public dead ends onto nearby old streets during infill.
/// A link bends from the existing tangent and adds no displacement to
/// either frontage. A blocked candidate leaves both old ways untouched.
pub(super) fn open_lanes(
    l: &mut Layout,
    travel: &Travel,
    prefix: usize,
    cfg: &LayoutConfig,
    surface: Surface<'_>,
    mask: Option<&neighbours::Mask>,
    roads: &[Street],
) {
    let mut network = Network::default();
    for (i, s) in l.streets.iter().enumerate() {
        network.insert(i, s);
    }
    let mut held: Vec<_> = l.blocks.iter().map(|b| b.shape.clone()).collect();
    for e in &l.enclosures {
        held.extend(e.reserve.iter().cloned());
        held.extend(g::ribbon(&e.path, &vec![2.; e.path.len()]));
    }
    for id in cfg.overrides.quarters.keys().filter_map(|s| s.parse::<usize>().ok()) {
        if let Some(q) = l.quarters.get(id) {
            held.push(q.shape.clone());
        }
    }
    held.extend(roads.iter().flat_map(|s| g::ribbon(&s.path, &s.widths)));
    let held = Obstacles::new(held);
    let mut budget = (1 + prefix / 100).min(6);
    for i in 0..prefix {
        if !matches!(l.streets[i].role.as_str(), "lane" | "faubourg-lane") || l.streets[i].rank < 3 {
            continue;
        }
        let n = l.streets[i].path.len();
        for (u, v) in [(0, 1), (n - 1, n - 2)] {
            let a = l.streets[i].path[u];
            let prev = l.streets[i].path[v];
            if distance(a, prev) < 1. || travel.at(i, a).is_none() {
                continue;
            }
            let ids = network.near(a, a, 34.);
            let segments = || ids.iter().map(|&id| network.segments[id]);
            if segments().any(|s| s.street != i && g::distance(a, s.a, s.b).0 < 2.) {
                continue;
            }
            let Some((gap, j, b)) = segments()
                .filter_map(|s| {
                    if s.street == i
                        || s.street >= prefix
                        || !matches!(
                            l.streets[s.street].role.as_str(),
                            "street" | "lane" | "faubourg-lane" | "market"
                        )
                    {
                        return None;
                    }
                    let (d, _, b) = g::distance(a, s.a, s.b);
                    ((6.0..32.0).contains(&d)
                        && (heading(a, b) - heading(prev, a)).cos() > 0.65
                        && travel.at(s.street, b).is_some())
                    .then_some((d, s.street, b))
                })
                .min_by(|a, b| a.0.total_cmp(&b.0))
            else {
                continue;
            };
            let bend = along(along(a, heading(a, b), gap * 0.40), heading(prev, a), gap * 0.10);
            let path = vec![a, bend, b];
            let widths = vec![crate::urban::network::width(&l.streets[i], u).clamp(2., 3.5); 3];
            if !routing::path_clear(surface, &path, cfg.max_lane_grade)
                || segments().any(|s| {
                    g::distance(bend, s.a, s.b).0 < 2.
                        || path.windows(2).any(|w| {
                            g::segment_hit(w[0], w[1], s.a, s.b)
                                .is_some_and(|(_, p)| distance(p, a) > 0.01 && distance(p, b) > 0.01)
                        })
                })
                || g::ribbon(&path, &widths)
                    .iter()
                    .any(|s| held.overlaps(s) || mask.is_some_and(|m| m.refuses(&s.outer)))
            {
                continue;
            }
            junction(&mut l.streets[j], b);
            let link = Street {
                path,
                widths,
                rank: 3,
                role: "lane".into(),
            };
            network.insert(l.streets.len(), &link);
            l.streets.push(link);
            budget -= 1;
            if budget == 0 {
                return;
            }
            break;
        }
    }
}

pub(super) struct Obstacles {
    shapes: Vec<Shape>,
    grid: g::BoxGrid,
}
impl Obstacles {
    pub(super) fn new(shapes: Vec<Shape>) -> Self {
        let grid = g::BoxGrid::new(shapes.iter().map(g::bbox).collect());
        Self { shapes, grid }
    }
    pub(super) fn overlaps(&self, shape: &Shape) -> bool {
        self.grid.query(g::bbox(shape), 0.0).into_iter().any(|i| {
            g::intersection(shape, &self.shapes[i])
                .iter()
                .any(|s| g::area(s) > 0.01)
        })
    }
    pub(super) fn contains(&self, p: Point) -> bool {
        self.grid
            .query((p.x, p.y, p.x, p.y), 0.0)
            .into_iter()
            .any(|i| g::contains(&self.shapes[i], p))
    }
    pub(super) fn subtract(&self, s: &Shape) -> Vec<Shape> {
        let nearby: Vec<_> = self
            .grid
            .query(g::bbox(s), 0.0)
            .into_iter()
            .map(|i| self.shapes[i].clone())
            .collect();
        if nearby.is_empty() {
            return vec![s.clone()];
        }
        magna_urbis_geom::difference_many(s, &g::union(&nearby))
    }
}

struct Start {
    point: Point,
    angle: f64,
    host: usize,
    rank: usize,
}
#[derive(Default)]
struct Frontier {
    queue: BinaryHeap<Reverse<(i64, usize)>>,
    starts: Vec<Start>,
}
impl Frontier {
    fn push(&mut self, s: Start, cost: f64) {
        self.queue
            .push(Reverse(((cost * 1000.0).round() as i64, self.starts.len())));
        self.starts.push(s);
    }
}

/// On a long through road offer side branches too. A walled core only
/// starts from the approaches to its open gates. Later suburbs can grow
/// again from their own streets.
fn openings(layout: &Layout, step: f64, travel: &Travel, out: &mut Frontier) {
    let gates: Vec<_> = layout
        .enclosures
        .iter()
        .filter(|e| e.purpose.is_empty())
        .flat_map(|e| e.gates.iter().copied())
        .collect();
    let walled = layout.enclosures.iter().any(|e| e.purpose.is_empty());
    let suburbs = layout.quarters.iter().any(|q| q.zone == "faubourg");
    let reach = layout
        .blocks
        .iter()
        .flat_map(|b| &b.shape.outer)
        .map(|&p| distance(p, layout.center))
        .fold(0.0, f64::max)
        + step * 1.6;
    for (host, s) in layout.streets.iter().enumerate() {
        if !matches!(
            s.role.as_str(),
            "street"
                | "road"
                | "regional"
                | "approach"
                | "market"
                | "outbound"
                | "gate-street"
                | "radial"
                | "peripheral"
                | "ring"
                | "lane"
                | "faubourg-lane"
                | "track"
        ) {
            continue;
        }
        let mut offer = |point, angle, branch| {
            let Some(d) = travel.at(host, point) else { return };
            let gate = gates.iter().map(|&p| distance(p, point)).fold(f64::INFINITY, f64::min);
            if distance(point, layout.center) > reach || walled && !suburbs && gate > step * 1.8 {
                return;
            }
            let rank = if branch { 2 } else { s.rank.clamp(1, 3) };
            let penalty = if gate < step * 1.8 { -step } else { 0.0 };
            let cost = d + step * (0.2 * rank as f64 + if branch { 0.5 } else { 0.0 }) + penalty;
            out.push(
                Start {
                    point,
                    angle,
                    host,
                    rank,
                },
                cost,
            );
        };
        let n = s.path.len();
        for (i, j) in [(0, 1), (n - 1, n - 2)] {
            let p = s.path[i];
            let angle = heading(s.path[j], p);
            offer(p, angle, false);
            for sign in [-1.0, 1.0] {
                offer(p, angle + sign * FRAC_PI_2, true);
            }
        }
        let mut station = step * 0.6;
        for w in s.path.windows(2) {
            let d = distance(w[0], w[1]);
            let angle = heading(w[0], w[1]);
            while station < d {
                let p = along(w[0], angle, station);
                for sign in [-1.0, 1.0] {
                    offer(p, angle + sign * FRAC_PI_2, true);
                }
                station += step;
            }
            station -= d;
        }
    }
}

/// The coarse count never charges for the held quarters, water or other
/// towns. Exact operations below are performed once on the selected land.
fn account(
    cells: &mut HashSet<(i32, i32)>,
    band: &Shape,
    held: &Obstacles,
    surface: Surface<'_>,
    mask: Option<&neighbours::Mask>,
) -> f64 {
    const CELL: f64 = 8.0;
    let (a, b, c, d) = g::bbox(band);
    let at = |v: f64| (v / CELL).floor() as i32;
    let mut area = 0.0;
    for x in at(a)..=at(c) {
        for y in at(b)..=at(d) {
            let p = Point {
                x: (x as f64 + 0.5) * CELL,
                y: (y as f64 + 0.5) * CELL,
            };
            if !cells.contains(&(x, y))
                && g::contains(band, p)
                && !held.contains(p)
                && !surface.wet(p)
                && mask.is_none_or(|m| !m.blocked(p))
            {
                cells.insert((x, y));
                area += CELL * CELL;
            }
        }
    }
    area
}

pub(super) fn extend(
    layout: &mut Layout,
    travel: &Travel,
    cfg: &LayoutConfig,
    m: &Morph,
    zone: &str,
    area: f64,
    surface: Surface<'_>,
    mask: Option<&neighbours::Mask>,
    roads: &[Street],
    rng: &mut Rng,
) -> Result<Vec<Shape>, String> {
    let [lo, hi] = m.block_size(zone);
    let step = ((lo.max(0.0) + hi.max(0.0)) * 0.5).sqrt().clamp(48.0, 86.0);
    let organic = m.text("streetOp") != "grid";
    let mut network = Network::default();
    for (i, s) in layout.streets.iter().enumerate() {
        network.insert(i, s);
    }
    let mut frontier = Frontier::default();
    openings(layout, step, travel, &mut frontier);
    let mut protected: Vec<_> = layout.blocks.iter().map(|b| b.shape.clone()).collect();
    for e in &layout.enclosures {
        protected.extend(e.reserve.iter().cloned());
        let mut ring = e.path.clone();
        if ring.first() == ring.last() {
            ring.pop();
        }
        protected.push(g::normalized(Shape {
            outer: ring,
            holes: vec![],
        }));
    }
    let built = Obstacles::new(protected);
    let held = Obstacles::new(
        built
            .shapes
            .iter()
            .cloned()
            .chain(layout.quarters.iter().map(|q| q.shape.clone()))
            .collect(),
    );
    let mut cells = HashSet::new();
    let mut bands = vec![];
    let mut found = 0.0;
    let max_runs = ((area / (step * step) * 6.0).ceil() as usize).saturating_add(16);
    while let Some(Reverse((arrival, id))) = frontier.queue.pop() {
        if found >= area || bands.len() >= max_runs {
            break;
        }
        let start = &frontier.starts[id];
        let (a, base, rank, host) = (start.point, start.angle, start.rank, start.host);
        if built.contains(a) {
            continue;
        }
        let turn = if organic { rng.range(-0.34, 0.34) } else { 0.0 };
        let run = if organic { step * rng.range(0.80, 1.23) } else { step };
        let width = m.width(rank, rng).clamp(3.0, 9.0);
        let grade = if rank >= 3 {
            cfg.max_lane_grade
        } else {
            cfg.max_street_grade
        };
        let candidate = |angle| {
            let (b, other) = network.end(a, along(a, angle, run), step)?;
            if !(0.0..=surface.width).contains(&b.x)
                || !(0.0..=surface.width).contains(&b.y)
                || !routing::path_clear(surface, &[a, b], grade)
                || held.contains(b) && other.is_none()
                || g::ribbon(&[a, b], &[width, width])
                    .iter()
                    .any(|s| built.overlaps(s) || mask.is_some_and(|m| m.refuses(&s.outer)))
            {
                return None;
            }
            Some((b, other))
        };
        let Some((b, other)) = candidate(base + turn).or_else(|| candidate(base)) else {
            continue;
        };
        let mut extent = g::ribbon(&[a, b], &[step * 1.16, step * 1.16]);
        let Some(band) = extent.pop() else { continue };
        let added = account(&mut cells, &band, &held, surface, mask);
        if added == 0.0 {
            continue;
        }
        found += added;
        bands.push(band);
        junction(&mut layout.streets[host], a);
        if let Some(j) = other {
            junction(&mut layout.streets[j], b);
        }
        let street = Street {
            path: vec![a, b],
            widths: vec![width, width],
            rank,
            role: if rank >= 3 { "lane" } else { "street" }.into(),
        };
        let host = layout.streets.len();
        network.insert(host, &street);
        layout.streets.push(street);
        if other.is_some() {
            continue;
        }
        // Continue the journey from the host, never restart it at a
        // straight-line radius. Side lanes pay more than through roads.
        let rate = match rank {
            1 => 0.58,
            2 => 0.88,
            _ => 1.16,
        };
        let travelled =
            arrival as f64 / 1000. + distance(a, b) * rate + 2. * (surface.height_at(a) - surface.height_at(b)).abs();
        for side in [0.0, -FRAC_PI_2, FRAC_PI_2] {
            let rank = if side == 0.0 { rank } else { (rank + 1).min(3) };
            let branch = if organic && side != 0.0 {
                side * rng.range(0.58, 1.12)
            } else {
                side
            };
            let angle = heading(a, b) + branch;
            let cost = travelled + step * (0.06 * rank as f64 + rng.range(0.0, 0.22));
            frontier.push(
                Start {
                    point: b,
                    angle,
                    host,
                    rank,
                },
                cost,
            );
        }
    }
    let phase = layout.phases.len();
    let areas = carve(layout, &bands, &held, zone, phase, surface, mask, roads, step);
    if areas.is_empty() {
        return Err("No accessible dry extension from the existing streets or gates.".into());
    }
    Ok(areas)
}

/// A band around several dead ends can wrap around a whole neighbourhood.
/// Divide such a piece into local frontage blocks before cutting lots. The
/// split itself grants no access: each half still needs a street below.
fn blocks(s: Shape, limit: f64, pieces: &mut Vec<Shape>) {
    let (a, b, c, d) = g::bbox(&s);
    if g::area(&s) <= limit && (c - a).max(d - b) < limit.sqrt() * 1.8 {
        pieces.push(s);
        return;
    }
    let (x, y) = if c - a > d - b {
        ((a + c) * 0.5, d)
    } else {
        (c, (b + d) * 0.5)
    };
    for r in [
        g::rectangle(a, b, x, y),
        g::rectangle(if x < c { x } else { a }, if y < d { y } else { b }, c, d),
    ] {
        for half in g::intersection(&s, &r) {
            if g::area(&half) > 180.0 {
                blocks(half, limit, pieces);
            }
        }
    }
}

/// Through streets delimit quarters. Minor streets subdivide their
/// interiors. Also reserve regional roads beyond the old clipped network,
/// without copying their full paths into the town.
pub(super) fn carve(
    layout: &mut Layout,
    bands: &[Shape],
    held: &Obstacles,
    zone: &str,
    phase: usize,
    surface: Surface<'_>,
    mask: Option<&neighbours::Mask>,
    roads: &[Street],
    step: f64,
) -> Vec<Shape> {
    let mut major = vec![];
    let mut minor = vec![];
    for s in &layout.streets {
        let ribbons = g::ribbon(&s.path, &s.widths);
        if s.rank <= 1 {
            major.extend(ribbons);
        } else {
            minor.extend(ribbons);
        }
    }
    major.extend(roads.iter().flat_map(|s| g::ribbon(&s.path, &s.widths)));
    let major = Obstacles::new(major);
    let minor = Obstacles::new(minor);
    let index = parcels::FrontageIndex::new(layout);
    let mut shapes = vec![];
    let dry = g::union(bands)
        .into_iter()
        .flat_map(|s| held.subtract(&s))
        .flat_map(|s| g::dry_clip(&surface, &s))
        .flat_map(|s| {
            if let Some(mask) = mask {
                mask.cut_free(&s)
            } else {
                vec![s]
            }
        });
    for q in dry.flat_map(|s| major.subtract(&s)) {
        if g::area(&q) < 180.0 {
            continue;
        }
        let quarter = layout.quarters.len();
        let before = layout.blocks.len();
        let mut pieces = vec![];
        for s in minor.subtract(&q) {
            blocks(s, step * step * 1.65, &mut pieces);
        }
        for shape in pieces {
            if g::area(&shape) < 180.0 || !g::simple(&shape) {
                continue;
            }
            let point = g::interior_point(&shape);
            if programme::block_slope(surface, &shape, point, surface.height_at(point)) > 0.35 {
                continue;
            }
            let contacts = parcels::block_contacts_indexed(&shape, layout, &index);
            if parcels::continuous_frontage(&contacts) < 9.0 {
                continue;
            }
            let Some(front) = contacts.iter().max_by(|a, b| a.length.total_cmp(&b.length)) else {
                continue;
            };
            let axis = along(Point { x: 0., y: 0. }, heading(front.a, front.b), 1.0);
            layout.blocks.push(Block {
                shape,
                quarter,
                axis,
                zone: zone.into(),
                kind: "block".into(),
                phase: Some(phase),
            });
        }
        if before < layout.blocks.len() {
            shapes.push(q.clone());
            layout.quarters.push(Quarter {
                shape: q,
                phase,
                zone: zone.into(),
            });
        }
    }
    shapes
}
