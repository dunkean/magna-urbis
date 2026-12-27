//! One index of the walls of a layout, shared by the wall passes (`close_at_works`, `stop_at_curtains`,
//! `resolve_decks`, `resolve_ends`, `close_dead_gates`, `reconcile_gates`): per walled circuit its
//! ring, its curtain segment grids, its moat bands; one grid of street segments; and the tolerances the
//! passes use. Built once per pass group on the circuits as they stand (a pass group does not move a
//! curtain); the street grid is rebuilt when the streets are renumbered.

use super::geometry::{Box2, V, add, dir, dist, dot, normals, pt, ribbon_half};
use super::moat_line;
use crate::urban::{Enclosure, Point, Shape, Street, composition, geometry as g, types::MoatRun};
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hasher};
use std::sync::{Arc, Mutex, OnceLock};

/// Tolerances (m) of the wall passes, by notion. Where two passes use a different value for the same
/// notion each keeps its own for now: unifying them changes decisions (lots 2 and 3).
pub(super) mod tol {
    /// A street end this close to another street's segment meets it (a T junction).
    pub(in super::super) const T_JOIN: f64 = 0.5;
    /// Two street vertices this close make a junction on a curtain (`close_crossings_at`).
    pub(in super::super) const VERTEX_JOIN: f64 = 0.6;
    /// Search radius for a gate's street and for the provisional crossings in the gate budget.
    pub(in super::super) const GATE_REACH: f64 = 8.0;
    /// Gate reach of `seat_gate_streets`: a crossing this close to a land gate is moved onto its passage.
    pub(in super::super) const SEAT_REACH: f64 = 10.0;
    /// Gate reach of `cut_ends::resolve_ends`: a street end this close to a gate belongs to the gate's street.
    pub(in super::super) const GATE_CLEAR: f64 = 12.0;
    /// Gate line: a gate point with a crossing this close still has its street (`reconcile_gates`).
    pub(in super::super) const GATE_LINE: f64 = 2.0;
    /// Gate line of `obey_moats`: a stretch of street in the moat envelope is a gate's when it passes
    /// this close to the gate point or its passage.
    pub(in super::super) const GATE_PASS: f64 = 6.0;
    /// A dead end or a deck end this close to a curtain was left there by the wall cuts.
    pub(in super::super) const FLOAT_REACH: f64 = 40.0;
    /// Curtain grid reaches: crossing tests (`close_crossings_at`, `seat_gate_streets`), the curtain
    /// body (`stop_at_curtains`), the gate crossings (`composition::gates`).
    pub(in super::super) const CROSSING_CELL: f64 = 16.0;
    pub(in super::super) const BODY_CELL: f64 = 8.0;
    pub(in super::super) const GATES_CELL: f64 = 40.0;
    /// Street segment grid cell.
    pub(in super::super) const STREET_CELL: f64 = 16.0;
}

/// Multiplicative hasher for integer cell keys (the default SipHash dominated the grid lookups).
#[derive(Default)]
pub(in crate::urban) struct CellHasher(u64);
impl CellHasher {
    fn add(&mut self, v: u64) {
        self.0 = (self.0.rotate_left(5) ^ v).wrapping_mul(0x517c_c1b7_2722_0a95);
    }
}
impl Hasher for CellHasher {
    fn finish(&self) -> u64 {
        self.0
    }
    fn write(&mut self, bytes: &[u8]) {
        for &b in bytes {
            self.add(u64::from(b));
        }
    }
    fn write_i64(&mut self, v: i64) {
        self.add(v as u64);
    }
    fn write_u64(&mut self, v: u64) {
        self.add(v);
    }
    fn write_usize(&mut self, v: usize) {
        self.add(v as u64);
    }
}
type Cell = (i64, i64);
/// A map keyed by grid cell.
pub(in crate::urban) type CellMap<V> = HashMap<(i64, i64), V, BuildHasherDefault<CellHasher>>;

fn sampled_cells(a: Point, b: Point, cell: f64) -> impl Iterator<Item = Cell> {
    let k = (dist(a, b) / cell).ceil().max(1.0) as usize;
    (0..=k).map(move |j| {
        let t = j as f64 / k as f64;
        (((a.x + (b.x - a.x) * t) / cell).floor() as i64, ((a.y + (b.y - a.y) * t) / cell).floor() as i64)
    })
}

fn neighbours((cx, cy): Cell) -> impl Iterator<Item = Cell> {
    (-1..=1).flat_map(move |dx| (-1..=1).map(move |dy| (cx.wrapping_add(dx), cy.wrapping_add(dy))))
}

/// Uniform grid of polyline segments (a curtain, a moat lip, a lane line), for "is this street
/// segment near the line"; the cell is also the reach of `distance`.
pub(in super::super) struct Near {
    cell: f64,
    cells: CellMap<Vec<usize>>,
    expanded: bool,
    segs: Vec<(Point, Point)>,
}
impl Near {
    pub(in super::super) fn new(path: &[Point], cell: f64) -> Self {
        Self::with_queries(path, cell, 0)
    }

    /// Street sweeps can amortise merging each sample cell's 3 × 3 neighbourhood at construction.
    /// Small and exceptionally large sweeps keep the sparse bins. Either way the candidates are the same.
    pub(super) fn with_queries(path: &[Point], cell: f64, queries: usize) -> Self {
        let mut cells: CellMap<Vec<usize>> = CellMap::default();
        let segs: Vec<(Point, Point)> = path.windows(2).map(|w| (w[0], w[1])).collect();
        for (i, &(a, b)) in segs.iter().enumerate() {
            for key in sampled_cells(a, b, cell) {
                let v = cells.entry(key).or_default();
                if v.last() != Some(&i) {
                    v.push(i);
                }
            }
        }
        let expanded = queries / 8 >= cells.len().max(16) && cells.len() <= 16_384 && cells.values().map(Vec::len).sum::<usize>() <= 65_536;
        if expanded {
            let mut merged: CellMap<Vec<usize>> = CellMap::with_capacity_and_hasher(cells.len() * 3, Default::default());
            for (key, segments) in cells {
                for neighbour in neighbours(key) {
                    merged.entry(neighbour).or_default().extend_from_slice(&segments);
                }
            }
            for segments in merged.values_mut() {
                segments.sort_unstable();
                segments.dedup();
            }
            cells = merged;
        }
        Near { cell, cells, expanded, segs }
    }

    fn visit(&self, a: Point, b: Point, mut visit: impl FnMut(&[usize])) {
        if self.cells.is_empty() {
            return;
        }
        let mut previous = None;
        for key in sampled_cells(a, b, self.cell) {
            if previous == Some(key) {
                continue;
            }
            previous = Some(key);
            if self.expanded {
                if let Some(segments) = self.cells.get(&key) {
                    visit(segments);
                }
            } else {
                for neighbour in neighbours(key) {
                    if let Some(segments) = self.cells.get(&neighbour) {
                        visit(segments);
                    }
                }
            }
        }
    }
    /// Line segments in the cells segment ab passes (candidates for a crossing), in index order.
    pub(in super::super) fn crossed(&self, a: Point, b: Point) -> Vec<usize> {
        let mut seen = Vec::new();
        self.visit(a, b, |segments| seen.extend_from_slice(segments));
        if !seen.is_sorted() {
            seen.sort_unstable();
        }
        seen.dedup();
        seen
    }
    /// Distance from segment ab to the line (0 when it crosses it), or infinity beyond `cell`. The
    /// minimum over the candidates, so it needs no sorted candidate list.
    pub(in super::super) fn distance(&self, a: Point, b: Point) -> f64 {
        let mut best = f64::INFINITY;
        self.visit(a, b, |segments| {
            if best == 0.0 {
                return;
            }
            for &s in segments {
                let (c, d) = self.segs[s];
                let d = if g::segment_hit(a, b, c, d).is_some() {
                    0.0
                } else {
                    g::distance(a, c, d).0.min(g::distance(b, c, d).0).min(g::distance(c, a, b).0).min(g::distance(d, a, b).0)
                };
                if d < self.cell {
                    best = best.min(d);
                    if d == 0.0 {
                        return;
                    }
                }
            }
        });
        best
    }
}

/// A moat run as the streets meet it: the land inside its outer lip (an open run with its berm, from
/// the curtain) and that lip.
pub(super) struct Band {
    fill: g::ContainmentIndex,
    bbox: Box2,
    lip: Near,
}

/// A walled circuit as the wall passes read it.
pub(super) struct Curtain {
    /// Index of the circuit in `layout.enclosures`.
    pub enclosure: usize,
    /// The closed curtain path and its ring (first vertex not repeated).
    pub path: Vec<Point>,
    pub ring: Shape,
    inside: g::ContainmentIndex,
    /// Half the curtain ribbon of its kind, and that or half the built curtain, the wider.
    pub half: f64,
    pub body_half: f64,
    runs: Vec<MoatRun>,
    queries: usize,
    grids: Mutex<Vec<(u64, Arc<Near>)>>,
    bands: OnceLock<Vec<Band>>,
}

impl Curtain {
    pub(super) fn new(enclosure: usize, e: &Enclosure, queries: usize) -> Self {
        let half = ribbon_half(&e.kind);
        let ring = g::normalized(Shape { outer: e.path[..e.path.len() - 1].to_vec(), holes: vec![] });
        Curtain {
            enclosure,
            path: e.path.clone(),
            inside: g::ContainmentIndex::new(&ring),
            ring,
            half,
            body_half: half.max(e.curtain_width_m * 0.5),
            runs: e.moat.iter().flat_map(|m| m.runs.iter()).filter(|r| r.inner.len() >= 3).cloned().collect(),
            queries,
            grids: Mutex::new(vec![]),
            bands: OnceLock::new(),
        }
    }
    /// The curtain segment grid whose cell (and `distance` reach) is `reach`, built on first use.
    pub(super) fn near(&self, reach: f64) -> Arc<Near> {
        let mut grids = self.grids.lock().unwrap();
        if let Some((_, near)) = grids.iter().find(|(r, _)| *r == reach.to_bits()) {
            return near.clone();
        }
        let near = Arc::new(Near::with_queries(&self.path, reach, self.queries));
        grids.push((reach.to_bits(), near.clone()));
        near
    }
    /// Inside the ring.
    pub(super) fn contains(&self, p: Point) -> bool {
        self.inside.contains(p)
    }
    /// The moat runs (with at least three inner points) as the streets meet them.
    pub(super) fn bands(&self) -> &[Band] {
        self.bands.get_or_init(|| {
            let foot = |p: Point| self.path.windows(2).map(|w| g::distance(p, w[0], w[1])).min_by(|a, b| a.0.total_cmp(&b.0)).map_or(p, |d| d.2);
            self.runs
                .iter()
                .map(|r| {
                    let fill = if r.closed { moat_line::outer_fill(r) } else { g::normalized(Shape { outer: r.outer.iter().copied().chain(r.inner.iter().rev().map(|&p| foot(p))).collect(), holes: vec![] }) };
                    let bbox = g::bbox(&fill);
                    let mut lip = r.outer.clone();
                    if r.closed {
                        lip.push(r.outer[0]);
                    }
                    Band { fill: g::ContainmentIndex::new(&fill), bbox, lip: Near::new(&lip, 8.0) }
                })
                .collect()
        })
    }
    /// In the berm or the ditch of a run (or inside the circuit a closed run surrounds).
    pub(super) fn in_fill(&self, p: Point) -> bool {
        self.bands().iter().any(|b| p.x >= b.bbox.0 && p.x <= b.bbox.2 && p.y >= b.bbox.1 && p.y <= b.bbox.3 && b.fill.contains(p))
    }
    /// Distance (m) to the nearest outer lip, infinite beyond 8 m.
    pub(super) fn lip_gap(&self, p: Point) -> f64 {
        self.bands().iter().map(|b| b.lip.distance(p, p)).fold(f64::INFINITY, f64::min)
    }
    /// Outside the circuit, in a band or within `margin` m of an outer lip.
    pub(super) fn envelope(&self, p: Point, margin: f64) -> bool {
        !self.contains(p) && (self.in_fill(p) || self.lip_gap(p) < margin)
    }
}

/// A circuit the wall passes hold the streets to: a styled curtain with a closed path.
pub(super) fn walled(e: &Enclosure) -> bool {
    !e.style.is_empty() && e.path.len() >= 4
}

// Keep the plain opening and masonry margin in sync with web/src/render/curtainPlan.ts.
const PLAIN_HALF: f64 = 3.0;
const OPENING_MARGIN: f64 = 0.25;
const FACE_EPS: f64 = 0.002; // The renderer rounds curtain stations to the millimetre.

#[derive(Clone, Copy)]
struct Frame {
    origin: Point,
    tangent: V,
    outward: V,
}

impl Frame {
    fn coordinates(self, p: Point) -> Point {
        let delta = (p.x - self.origin.x, p.y - self.origin.y);
        pt(dot(delta, self.tangent), dot(delta, self.outward))
    }
}

/// Vertices of a quadrilateral clipped between the inner and outer faces in curtain coordinates.
fn slab_vertices<const N: usize>(corners: [Point; N], faces: [f64; 2], mut visit: impl FnMut(Point)) {
    for (i, &p) in corners.iter().enumerate() {
        if (faces[0]..=faces[1]).contains(&p.y) {
            visit(p);
        }
        let q = corners[(i + 1) % corners.len()];
        for y in faces {
            if (p.y < y) != (q.y < y) {
                visit(pt(p.x + (q.x - p.x) * (y - p.y) / (q.y - p.y), y));
            }
        }
    }
}

fn ribbon_corners(a: Point, b: Point, widths: [f64; 2]) -> [Point; 4] {
    let (x, y) = dir(a, b);
    let across = (-y, x);
    [
        add(a, across, -widths[0] * 0.5),
        add(b, across, -widths[1] * 0.5),
        add(b, across, widths[1] * 0.5),
        add(a, across, widths[0] * 0.5),
    ]
}

pub(super) struct LandOpening {
    pub gate: usize,
    pub width: f64,
    frame: Frame,
    station: f64,
    cut: [f64; 2],
    passage: Option<([Point; 2], V)>,
}

/// Physical curtain openings, computed from the current gates each time the streets are held.
/// The plan trace is stationary, with the full curtain thickness extending outward from its inner face.
pub(super) struct CurtainOpenings {
    stations: Vec<f64>,
    faces: [f64; 2],
    land: Vec<LandOpening>,
    water: Vec<(f64, f64)>,
}

impl CurtainOpenings {
    pub(super) fn new(e: &Enclosure) -> Self {
        let stations = super::obey::cumulated(&e.path);
        let length = *stations.last().unwrap();
        let ns = normals(&e.path);
        let project = |p: Point| {
            let mut best = (f64::INFINITY, 0, e.path[0], 0.0);
            for (k, w) in e.path.windows(2).enumerate() {
                let (d, t, foot) = g::distance(p, w[0], w[1]);
                let l = stations[k + 1] - stations[k];
                if l > 1e-6 && d < best.0 {
                    best = (d, k, foot, stations[k] + t * l);
                }
            }
            (best.1, best.2, best.3)
        };
        let half = ribbon_half(&e.kind);
        let width = if e.curtain_width_m > 0.0 { e.curtain_width_m } else { half * 2.0 };
        let faces = [-half, width - half];
        let mut water = Vec::new();
        let mut water_ends = Vec::new();
        for gh in e.gatehouses.iter().filter(|gh| matches!(gh.kind.as_str(), "water" | "shore")) {
            let (_, _, a) = project(gh.passage[0]);
            let (_, _, b) = project(gh.passage[1]);
            let span = (b - a).rem_euclid(length);
            if span >= 1e-3 && length - span >= 1e-3 {
                water.push(if gh.kind == "shore" || span <= length * 0.5 { (a, span) } else { (b, length - span) });
                water_ends.extend([a, b]);
            }
        }
        let mut land = Vec::new();
        for (gate, &q) in e.gates.iter().enumerate() {
            let (k, foot, station) = project(q);
            if water_ends.iter().any(|&s| (s - station).rem_euclid(length).min((station - s).rem_euclid(length)) < 2.0) {
                continue;
            }
            let frame = Frame { origin: foot, tangent: dir(e.path[k], e.path[k + 1]), outward: ns[k] };
            let house = e.gatehouses.iter()
                .filter(|gh| gh.gate == gate && !matches!(gh.kind.as_str(), "water" | "shore"))
                .min_by(|a, b| dist(a.passage[0], q).total_cmp(&dist(b.passage[0], q)));
            let width = house.map_or(2.0 * PLAIN_HALF, |gh| if gh.passage_width_m > 0.0 { gh.passage_width_m } else { 6.0 });
            let mut cut = [-width * 0.5, width * 0.5];
            let passage = house.filter(|gh| dist(gh.passage[0], gh.passage[1]) > 1e-6).map(|gh| {
                let [a, b] = gh.passage;
                let (ux, uy) = dir(a, b);
                let house_frame = Frame {
                    origin: q,
                    outward: if dot((ux, uy), frame.outward) >= 0.0 { frame.outward } else { (-frame.outward.0, -frame.outward.1) },
                    ..frame
                };
                let mut span = [f64::INFINITY, f64::NEG_INFINITY];
                slab_vertices(ribbon_corners(a, b, [width; 2]).map(|p| house_frame.coordinates(p)), faces, |p| {
                    span = [span[0].min(p.x), span[1].max(p.x)];
                });
                if span[0].is_finite() {
                    cut = span;
                }
                (gh.passage, (-uy, ux))
            });
            cut = [cut[0] - OPENING_MARGIN, cut[1] + OPENING_MARGIN];
            land.push(LandOpening { gate, width, frame, station, cut, passage });
        }
        Self { stations, faces, land, water }
    }

    fn station(&self, k: usize, curtain_start: Point, point: Point) -> f64 {
        self.stations[k] + dist(curtain_start, point)
    }

    pub(super) fn water_at(&self, k: usize, curtain_start: Point, point: Point) -> bool {
        let at = self.station(k, curtain_start, point);
        let length = *self.stations.last().unwrap();
        self.water.iter().any(|&(start, span)| (at - start + FACE_EPS).rem_euclid(length) <= span + 2.0 * FACE_EPS)
    }

    pub(super) fn land(&self, gate: usize) -> Option<&LandOpening> {
        self.land.iter().find(|o| o.gate == gate)
    }

    /// The street ribbon through both faces must fit within one opening. Walk the adjoining street
    /// segments while they are in the slab, so a vertex between the faces cannot hide a bend.
    pub(super) fn fitting_gate(&self, k: usize, curtain_start: Point, point: Point, path: &[Point], widths: &[f64], segment: usize) -> Option<usize> {
        let at = self.station(k, curtain_start, point);
        let length = *self.stations.last().unwrap();
        self.land.iter().find_map(|o| {
            let from = o.station + o.cut[0];
            ((at - from + FACE_EPS).rem_euclid(length) <= o.cut[1] - o.cut[0] + 2.0 * FACE_EPS
                && self.fits(o, path, widths, segment)).then_some(o.gate)
        })
    }

    fn fits(&self, o: &LandOpening, path: &[Point], widths: &[f64], segment: usize) -> bool {
        let width_at = |i| widths.get(i).or_else(|| widths.last()).copied().unwrap_or(4.0);
        let check = |i: usize, end: usize| {
            let corners = ribbon_corners(path[i], path[i + 1], [width_at(i), width_at(i + 1)]).map(|p| o.frame.coordinates(p));
            let mut fits = true;
            let mut verify = |p: Point| {
                fits &= o.cut[0] - FACE_EPS <= p.x && p.x <= o.cut[1] + FACE_EPS;
                if let Some(([a, _], axis)) = o.passage {
                    let a = o.frame.coordinates(a);
                    let lateral = dot((p.x - a.x, p.y - a.y), (dot(axis, o.frame.tangent), dot(axis, o.frame.outward)));
                    fits &= lateral.abs() <= o.width * 0.5 + OPENING_MARGIN + FACE_EPS;
                }
            };
            slab_vertices(corners, self.faces, &mut verify);
            let center = o.frame.coordinates(path[end]);
            let radius = width_at(end) * 0.5;
            let interior = end > 0 && end + 1 < path.len();
            if interior && center.y + radius >= self.faces[0] && center.y - radius <= self.faces[1] {
                // The street ribbon joins neighboring segment trapezoids with a 12-sided disc.
                let join: [Point; 12] = std::array::from_fn(|j| {
                    let angle = j as f64 * std::f64::consts::TAU / 12.0;
                    o.frame.coordinates(add(path[end], (angle.cos(), angle.sin()), radius))
                });
                slab_vertices(join, self.faces, verify);
                return (fits, true);
            }
            let (a, b) = if end == i { (corners[0].y, corners[3].y) } else { (corners[1].y, corners[2].y) };
            (fits, a.max(b) >= self.faces[0] && a.min(b) <= self.faces[1])
        };
        for forward in [false, true] {
            let mut i = segment;
            loop {
                let (fits, go_on) = check(i, if forward { i + 1 } else { i });
                if !fits {
                    return false;
                }
                if !go_on || (!forward && i == 0) || (forward && i + 2 == path.len()) {
                    break;
                }
                i = if forward { i + 1 } else { i - 1 };
            }
        }
        true
    }
}

/// The walled circuits of a layout.
pub(super) struct WallIndex {
    pub curtains: Vec<Curtain>,
}

impl WallIndex {
    pub(super) fn new(enclosures: &[Enclosure], streets: &[Street]) -> Self {
        let queries = streets.iter().map(|s| s.path.len().saturating_sub(1)).sum();
        WallIndex { curtains: enclosures.iter().enumerate().filter(|(_, e)| walled(e)).map(|(i, e)| Curtain::new(i, e, queries)).collect() }
    }
    /// The curtain of `layout.enclosures[enclosure]`, if it is walled.
    pub(super) fn of(&self, enclosure: usize) -> Option<&Curtain> {
        self.curtains.binary_search_by_key(&enclosure, |c| c.enclosure).ok().map(|i| &self.curtains[i])
    }
    /// The real crossings of `streets` with a curtain (`composition::gates`).
    pub(super) fn crossings(&self, c: &Curtain, streets: &[Street]) -> Vec<Point> {
        composition::gates_on(&c.path, &c.near(tol::GATES_CELL), streets)
    }
}

/// A street segment as the street grid holds it (a snapshot: the passes cut streets while they read it).
#[derive(Clone, Copy)]
pub(super) struct Seg {
    pub street: usize,
    pub k: usize,
    pub a: Point,
    pub b: Point,
}

/// The street segments on a `tol::STREET_CELL` grid, each in the cells of its box grown by 1 m.
pub(super) struct StreetGrid {
    cells: CellMap<Vec<Seg>>,
}

impl StreetGrid {
    pub(super) fn new(streets: &[Street]) -> Self {
        let mut cells: CellMap<Vec<Seg>> = CellMap::default();
        for (street, s) in streets.iter().enumerate() {
            for (k, w) in s.path.windows(2).enumerate() {
                let (lo, hi) = (Self::cell(pt(w[0].x.min(w[1].x) - 1.0, w[0].y.min(w[1].y) - 1.0)), Self::cell(pt(w[0].x.max(w[1].x) + 1.0, w[0].y.max(w[1].y) + 1.0)));
                for x in lo.0..=hi.0 {
                    for y in lo.1..=hi.1 {
                        cells.entry((x, y)).or_default().push(Seg { street, k, a: w[0], b: w[1] });
                    }
                }
            }
        }
        StreetGrid { cells }
    }
    fn cell(p: Point) -> Cell {
        ((p.x / tol::STREET_CELL).floor() as i64, (p.y / tol::STREET_CELL).floor() as i64)
    }
    /// The segments of the cell of `p`.
    pub(super) fn at(&self, p: Point) -> &[Seg] {
        self.cells.get(&Self::cell(p)).map_or(&[], Vec::as_slice)
    }
    /// The segments of the cells within `reach` (and one cell more) of the cell of `p`, cell by cell.
    pub(super) fn around(&self, p: Point, reach: f64) -> impl Iterator<Item = &Seg> {
        let r = (reach / tol::STREET_CELL).ceil() as i64 + 1;
        let (cx, cy) = Self::cell(p);
        (cx - r..=cx + r).flat_map(move |x| (cy - r..=cy + r).filter_map(move |y| self.cells.get(&(x, y)))).flatten()
    }
    /// Streets other than `i` with a segment within `tol::T_JOIN` of `p` (sorted, once each).
    pub(super) fn meeting(&self, i: usize, p: Point) -> Vec<usize> {
        let mut out: Vec<usize> = self.at(p).iter().filter(|s| s.street != i && g::distance(p, s.a, s.b).0 < tol::T_JOIN).map(|s| s.street).collect();
        out.sort_unstable();
        out.dedup();
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expanded_neighbourhoods_preserve_crossing_ids_and_distances() {
        let point = |x, y| Point { x, y };
        let wall = [point(-44.0, -24.0), point(-3.0, -24.0), point(9.0, 12.0), point(16.0, 16.0), point(45.0, 44.0), point(80.0, 80.0), point(15.0, 36.0), point(-44.0, -24.0)];
        for cell in [8.0, 16.0, 40.0] {
            let sparse = Near::new(&wall, cell);
            let expanded = Near::with_queries(&wall, cell, 10_000);
            assert!(expanded.expanded);
            for x in -8..=12 {
                for y in -8..=12 {
                    let a = point(f64::from(x) * cell, f64::from(y) * cell);
                    for b in [a, point(2.5, 1.5), point(a.x + 100.7, a.y - 50.0)] {
                        assert_eq!(expanded.crossed(a, b), sparse.crossed(a, b));
                        assert_eq!(expanded.distance(a, b).to_bits(), sparse.distance(a, b).to_bits());
                    }
                }
            }
        }
    }

    #[test]
    fn index_keeps_walled_circuits_and_shares_grids() {
        let p = |x, y| Point { x, y };
        let path = vec![p(0.0, 0.0), p(100.0, 0.0), p(100.0, 100.0), p(0.0, 100.0), p(0.0, 0.0)];
        let walled = Enclosure { path: path.clone(), kind: "wall".into(), style: "curtain".into(), ..Default::default() };
        let plain = Enclosure { path, ..Default::default() };
        let through = Street { path: vec![p(50.0, -20.0), p(50.0, 50.0)], widths: vec![6.0; 2], rank: 1, role: "street".into() };
        let index = WallIndex::new(&[plain, walled], std::slice::from_ref(&through));
        assert_eq!(index.curtains.len(), 1);
        let c = index.of(1).unwrap();
        assert!(index.of(0).is_none());
        assert!(Arc::ptr_eq(&c.near(16.0), &c.near(16.0)));
        assert_eq!(index.crossings(c, std::slice::from_ref(&through)), composition::gates(&c.path, std::slice::from_ref(&through)));
        let grid = StreetGrid::new(std::slice::from_ref(&through));
        assert_eq!(grid.meeting(1, p(50.0, 10.0)), vec![0]);
        assert!(grid.meeting(0, p(50.0, 10.0)).is_empty());
    }
}
