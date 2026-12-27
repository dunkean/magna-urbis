//! Street furniture: the small public objects that make a town read as lived in.
//!
//! This stage runs last on a finished layout and only adds: it never moves a
//! street, a block or a wall. On the open public blocks of the plan (places and
//! commons, never blocks that may still be built) it sets a well or a fountain
//! with its trough, on the market place a monument (market cross, column,
//! stele…) and rows of stalls with stacked goods; at a town entry (an exit of
//! the town's land that a regional road continues) a wayside cross or shrine
//! on the verge. On the main streets of a market town, lamps where the culture
//! lights its streets and here and there a bench, a trough or stacked goods; on
//! squares and greens benches, a cart on the market place and lamps.
//!
//! What a culture sets up is data (`street_furniture.json`, by the culture
//! families of `activities.json`). Every item is one `Quay` polygon (`kind`,
//! `material`, `deck_z_m`: its ground height) in `structure.furniture`, read by
//! the 2D plan and the 3D city with the harbour furniture
//! (`web/src/render/streetFurnitureStyle.ts`).
//!
//! Invariants, checked for every item: it stands wholly inside its open block,
//! `edgeClear` from its edge; beyond `streetClear` of every carriageway;
//! `wallClear` from a curtain and outside every wall work, ditch, quay, spring
//! site and built block; on dry ground; clear of the other items. An abandoned
//! or ruined town keeps its stone (wells, monuments) and loses its market.
//! A street-side item stands on the margin of its own street, never deeper than
//! `streetMargin` in any carriageway (so never at a junction), in front of a
//! built block, `wallClear` from a curtain, outside every solid, on dry ground
//! and apart from the other street items.
//! The draw of a square depends on the town seed and the square's own place,
//! so an edit elsewhere leaves it as it was.
use super::macroplan::harbour::Quay;
use super::{Layout, ParcelConfig, Point, Shape, Site, Street, Surface, activities as act, geometry as g, roles};
use crate::rng::Rng;
use serde::Deserialize;
use serde_json::{Map, Value};
use std::collections::BTreeMap;
use std::sync::OnceLock;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Limits {
    min_square: f64,
    edge_clear: f64,
    street_clear: f64,
    wall_clear: f64,
    stall_area: f64,
    max_stalls: usize,
    max_items: usize,
    water_chance: f64,
    wayside_chance: f64,
    max_wayside: usize,
    wayside_wall_clear: f64,
    market_from: u32,
    lamp_spacing: f64,
    max_lamps: usize,
    street_spacing: f64,
    street_chance: f64,
    max_street_items: usize,
    street_margin: f64,
    street_width: f64,
    max_seats: usize,
}
#[derive(Deserialize)]
struct Monument {
    plinth: f64,
    shaft: f64,
}
#[derive(Deserialize)]
struct Stall {
    length: f64,
    depth: f64,
}
#[derive(Deserialize)]
struct Lamp {
    post: f64,
    head: f64,
    /// Inhabitants from which the town lights its streets.
    from: u32,
}
#[derive(Deserialize)]
struct Catalogue {
    limits: Limits,
    monuments: BTreeMap<String, Monument>,
    stalls: BTreeMap<String, Stall>,
    lamps: BTreeMap<String, Lamp>,
    default: Map<String, Value>,
    families: BTreeMap<String, Map<String, Value>>,
}
/// What one culture family sets up: `default` with the family's own fields over it.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Traits {
    water: BTreeMap<String, f64>,
    fountain_from: u32,
    well_material: String,
    monument: Option<String>,
    stall: Option<String>,
    goods: Vec<String>,
    trough: f64,
    wayside: Option<String>,
    /// The street lamp (a `lamps` id), or none: the culture lights no street.
    lamp: Option<String>,
    /// The bench material, or none: no bench.
    bench: Option<String>,
    /// Chance of a cart on a market place.
    carts: f64,
    /// What stands here and there along a main street: `bench`, `trough`, `goods`.
    street: Vec<String>,
}
fn data() -> &'static Catalogue {
    static DATA: OnceLock<Catalogue> = OnceLock::new();
    DATA.get_or_init(|| crate::data::typed("street_furniture").expect("street_furniture.json"))
}
fn family_traits(family: Option<&str>) -> Traits {
    let mut merged = data().default.clone();
    if let Some(own) = family.and_then(|id| data().families.get(id)) {
        merged.extend(own.iter().map(|(k, v)| (k.clone(), v.clone())));
    }
    serde_json::from_value(Value::Object(merged)).expect("street_furniture.json family")
}

const WELL_RADIUS: f64 = 1.1;
const FOUNTAIN_RADIUS: f64 = 2.3;
/// Smallest square that takes a fountain basin (m²).
const FOUNTAIN_SQUARE: f64 = 220.0;
/// Free width between two rows of stalls (m).
const AISLE: f64 = 3.2;
/// Least distance between two wayside monuments (m).
const WAYSIDE_APART: f64 = 60.0;
/// A regional road within this distance of an exit continues it (m).
const ROAD_REACH: f64 = 25.0;
/// Least distance between two street-side items (m).
const STREET_APART: f64 = 6.0;

fn add(p: Point, d: Point, s: f64) -> Point {
    Point { x: p.x + d.x * s, y: p.y + d.y * s }
}
fn left(t: Point) -> Point {
    Point { x: -t.y, y: t.x }
}
fn dist(a: Point, b: Point) -> f64 {
    (a.x - b.x).hypot(a.y - b.y)
}
fn unit(v: Point) -> Option<Point> {
    let len = v.x.hypot(v.y);
    (len > 1e-9 && len.is_finite()).then(|| Point { x: v.x / len, y: v.y / len })
}
fn turn(t: Point, angle: f64) -> Point {
    let (s, c) = angle.sin_cos();
    Point { x: t.x * c - t.y * s, y: t.x * s + t.y * c }
}
fn rect(c: Point, u: Point, half_length: f64, half_width: f64) -> Shape {
    let n = left(u);
    let outer = [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)].map(|(a, b)| add(add(c, u, a * half_length), n, b * half_width)).to_vec();
    Shape { outer, holes: vec![] }
}
fn octagon(c: Point, radius: f64) -> Shape {
    let outer = (0..8).map(|k| add(c, turn(Point { x: 1.0, y: 0.0 }, (k as f64 + 0.5) * std::f64::consts::FRAC_PI_4), radius)).collect();
    Shape { outer, holes: vec![] }
}
/// Half the carriageway of segment `i` of a street.
fn half_width(s: &Street, i: usize) -> f64 {
    s.widths.get(i).copied().unwrap_or(4.0).max(s.widths.get(i + 1).copied().unwrap_or(0.0)) * 0.5
}
/// Points every `step` m along `path` from `first`, with their unit tangent and the index of their segment.
fn stations(path: &[Point], first: f64, step: f64) -> Vec<(Point, Point, usize)> {
    let (mut out, mut at, mut walked) = (vec![], first, 0.0);
    for (i, w) in path.windows(2).enumerate() {
        let len = dist(w[0], w[1]);
        let Some(t) = unit(Point { x: w[1].x - w[0].x, y: w[1].y - w[0].y }) else { continue };
        while at <= walked + len {
            out.push((add(w[0], t, at - walked), t, i));
            at += step;
        }
        walked += len;
    }
    out
}
/// The point halfway along `path`.
fn middle(path: &[Point]) -> Point {
    let total: f64 = path.windows(2).map(|w| dist(w[0], w[1])).sum();
    stations(path, total * 0.5, f64::INFINITY).first().map_or(path[0], |s| s.0)
}
type Box4 = (f64, f64, f64, f64);
fn near_box(b: Box4, p: Point, reach: f64) -> bool {
    p.x >= b.0 - reach && p.y >= b.1 - reach && p.x <= b.2 + reach && p.y <= b.3 + reach
}
fn boxes_near(a: Box4, b: Box4, reach: f64) -> bool {
    a.0 <= b.2 + reach && b.0 <= a.2 + reach && a.1 <= b.3 + reach && b.1 <= a.3 + reach
}
/// Distance from `p` to the boundary of `shape` (outer ring and holes).
fn edge_distance(shape: &Shape, p: Point) -> f64 {
    std::iter::once(&shape.outer)
        .chain(&shape.holes)
        .flat_map(|ring| ring.iter().zip(ring.iter().cycle().skip(1)).take(ring.len()))
        .map(|(&a, &b)| g::distance(p, a, b).0)
        .fold(f64::INFINITY, f64::min)
}
/// A disc of radius `r` at `p` lies wholly outside `shape`.
fn outside(shape: &Shape, p: Point, r: f64) -> bool {
    !g::contains(shape, p) && edge_distance(shape, p) >= r
}

/// What furniture keeps off, for the whole town.
struct Town<'a> {
    surface: Surface<'a>,
    limits: &'static Limits,
    /// Carriageway segments with their half width: the town's streets and the regional roads.
    ways: Vec<(Point, Point, f64)>,
    /// Curtain segments.
    walls: Vec<(Point, Point)>,
    /// Wall works and ditches, quays, spring sites, and every block that is not open public ground.
    solids: Vec<(Box4, &'a Shape)>,
    /// The blocks that are not open public ground: a street-side item stands in front of one.
    built: Vec<(Box4, &'a Shape)>,
}
/// Only ground that stays open: market and reserve blocks may still be built by the parcels.
fn open(kind: &str) -> bool {
    kind == "place"
}
fn green(kind: &str) -> bool {
    kind == "common"
}
fn segments(streets: &[Street]) -> Vec<(Point, Point, f64)> {
    streets.iter().flat_map(|s| s.path.windows(2).enumerate().map(move |(i, w)| (w[0], w[1], half_width(s, i)))).collect()
}
impl<'a> Town<'a> {
    fn new(layout: &'a Layout, surface: Surface<'a>, roads: &[Street]) -> Self {
        let mut ways = segments(&layout.streets);
        ways.extend(segments(roads));
        let standing = || layout.blocks.iter().filter(|b| !open(&b.kind) && !green(&b.kind) && b.kind != "deleted").map(|b| &b.shape);
        let boxed = |s: &'a Shape| (g::bbox(s), s);
        let structure = layout.structure.as_ref();
        Town {
            surface,
            limits: &data().limits,
            ways,
            walls: layout.enclosures.iter().flat_map(|e| e.path.windows(2).map(|w| (w[0], w[1]))).collect(),
            solids: layout
                .enclosures
                .iter()
                .flat_map(|e| {
                    e.reserve.iter().chain(e.ditch.iter().map(|w| &w.shape)).chain(e.gatehouses.iter().map(|w| &w.shape)).chain(e.towers_detail.iter().map(|t| &t.footprint))
                })
                .chain(structure.into_iter().flat_map(|s| s.quays.iter().map(|q| &q.shape)))
                .chain(structure.into_iter().flat_map(|s| s.spring_sites.iter().map(|s| &s.shape)))
                .chain(standing())
                .filter(|s| s.outer.len() >= 3)
                .map(boxed)
                .collect(),
            built: standing().filter(|s| s.outer.len() >= 3).map(boxed).collect(),
        }
    }
}
impl Town<'_> {
    fn clear_of_ways(&self, ways: &[(Point, Point, f64)], p: Point, r: f64) -> bool {
        ways.iter().all(|&(a, b, half)| g::distance(p, a, b).0 >= half + r + self.limits.street_clear)
    }
    fn clear_of_walls(&self, walls: &[(Point, Point)], p: Point, clear: f64) -> bool {
        walls.iter().all(|&(a, b)| g::distance(p, a, b).0 >= clear)
    }
}

/// One open block being furnished: its own outline, what lies near it, and the discs already taken.
struct Square<'a> {
    town: &'a Town<'a>,
    shape: &'a Shape,
    ways: Vec<(Point, Point, f64)>,
    walls: Vec<(Point, Point)>,
    solids: Vec<&'a Shape>,
    taken: Vec<(Point, f64)>,
}
impl<'a> Square<'a> {
    fn new(town: &'a Town<'a>, shape: &'a Shape) -> Self {
        let b = g::bbox(shape);
        let reach = 12.0;
        let near = |a: Point, c: Point, pad: f64| boxes_near(b, (a.x.min(c.x), a.y.min(c.y), a.x.max(c.x), a.y.max(c.y)), pad);
        Square {
            town,
            shape,
            ways: town.ways.iter().copied().filter(|&(a, c, half)| near(a, c, reach + half)).collect(),
            walls: town.walls.iter().copied().filter(|&(a, c)| near(a, c, reach)).collect(),
            solids: town.solids.iter().filter(|(sb, s)| !std::ptr::eq(*s, shape) && boxes_near(b, *sb, 4.0)).map(|(_, s)| *s).collect(),
            taken: vec![],
        }
    }
    /// A disc of radius `r` at `p` meets every invariant of the module.
    fn free(&self, p: Point, r: f64) -> bool {
        let limits = self.town.limits;
        g::contains(self.shape, p)
            && edge_distance(self.shape, p) >= r + limits.edge_clear
            && self.taken.iter().all(|&(q, s)| dist(p, q) >= r + s + 0.6)
            && self.town.clear_of_ways(&self.ways, p, r)
            && self.town.clear_of_walls(&self.walls, p, r + limits.wall_clear)
            && self.solids.iter().all(|s| outside(s, p, r))
            && !self.town.surface.wet(p)
    }
    /// The free position nearest the outline from `c` along `d`: `edgeClear + 0.6` inside it beyond a disc of
    /// radius `r`, else up to three metres further in.
    fn rim(&self, c: Point, d: Point, r: f64) -> Option<Point> {
        let b = g::bbox(self.shape);
        let far = add(c, d, (b.2 - b.0).hypot(b.3 - b.1) + 1.0);
        let reach = std::iter::once(&self.shape.outer)
            .chain(&self.shape.holes)
            .flat_map(|ring| ring.iter().zip(ring.iter().cycle().skip(1)).take(ring.len()))
            .filter_map(|(&a, &b)| g::segment_hit(c, far, a, b).map(|(_, p)| dist(c, p)))
            .min_by(f64::total_cmp)?;
        (0..4).map(|k| reach - self.town.limits.edge_clear - 0.6 - r - f64::from(k)).filter(|&s| s > 0.0).map(|s| add(c, d, s)).find(|&p| self.free(p, r))
    }
    /// The free position nearest `at` among `at` itself and two rings of eight around it.
    fn near(&self, at: Point, r: f64) -> Option<Point> {
        std::iter::once(at)
            .chain([2.5, 5.0, 8.0].into_iter().flat_map(|d| (0..8).map(move |k| add(at, turn(Point { x: 1.0, y: 0.0 }, k as f64 * std::f64::consts::FRAC_PI_4), d))))
            .find(|&p| self.free(p, r))
    }
}

/// What lies near one main street: the ways, curtains, solids and built blocks within reach of its box.
struct Kerb<'a> {
    town: &'a Town<'a>,
    ways: Vec<(Point, Point, f64)>,
    walls: Vec<(Point, Point)>,
    solids: Vec<(Box4, &'a Shape)>,
    built: Vec<&'a Shape>,
}
impl<'a> Kerb<'a> {
    fn new(town: &'a Town<'a>, path: &[Point]) -> Self {
        let b = path.iter().fold((f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY), |b, p| (b.0.min(p.x), b.1.min(p.y), b.2.max(p.x), b.3.max(p.y)));
        let reach = 12.0;
        let near = |a: Point, c: Point, pad: f64| boxes_near(b, (a.x.min(c.x), a.y.min(c.y), a.x.max(c.x), a.y.max(c.y)), pad);
        Kerb {
            town,
            ways: town.ways.iter().copied().filter(|&(a, c, half)| near(a, c, reach + half)).collect(),
            walls: town.walls.iter().copied().filter(|&(a, c)| near(a, c, reach + town.limits.wall_clear)).collect(),
            solids: town.solids.iter().copied().filter(|(sb, _)| boxes_near(b, *sb, reach)).collect(),
            built: town.built.iter().filter(|(sb, _)| boxes_near(b, *sb, reach)).map(|(_, s)| *s).collect(),
        }
    }
    /// The street rule of the module header for the item `shape` at `p` (wholly within `reach` of it), whose
    /// frontage is at `front`.
    fn fits(&self, shape: &Shape, p: Point, reach: f64, front: Point, set: &[Point]) -> bool {
        let limits = self.town.limits;
        let meets = |s: &Shape| shape.outer.iter().chain([&p]).any(|&v| g::contains(s, v)) || s.outer.iter().any(|&v| g::contains(shape, v));
        !self.town.surface.wet(p)
            && set.iter().all(|&q| dist(p, q) >= STREET_APART)
            && shape.outer.iter().all(|&v| self.ways.iter().all(|&(a, b, half)| g::distance(v, a, b).0 >= half - limits.street_margin))
            && self.town.clear_of_walls(&self.walls, p, reach + limits.wall_clear)
            && self.solids.iter().all(|(b, s)| !near_box(*b, p, reach) || !meets(s))
            && self.built.iter().any(|s| g::contains(s, front))
    }
}

struct Furnisher<'a> {
    town: &'a Town<'a>,
    traits: Traits,
    population: u32,
    /// An abandoned or ruined town: stone stays, the market is gone.
    dead: bool,
    items: Vec<Quay>,
    /// Benches, carts and square lamps among `items`: their own `maxItems`, so they never crowd out the wells,
    /// stalls and monuments.
    extras: usize,
}
impl Furnisher<'_> {
    fn full(&self) -> bool {
        self.items.len() - self.extras >= self.town.limits.max_items
    }
    fn extras_full(&self) -> bool {
        self.extras >= self.town.limits.max_items
    }
    fn emit(&mut self, kind: &str, material: &str, shape: Shape, at: Point) {
        self.items.push(Quay { kind: kind.into(), shape, deck_z_m: self.town.surface.height_at(at), material: material.into() });
    }
    /// The town's street lamp, when its culture lights its streets and the town is large enough.
    fn lamp(&self) -> Option<(String, &'static Lamp)> {
        let id = self.traits.lamp.clone()?;
        let lamp = data().lamps.get(&id).filter(|l| self.population >= l.from)?;
        Some((id, lamp))
    }
    /// A lamp on its post, both carrying the lamp id.
    fn lamp_at(&mut self, id: &str, lamp: &Lamp, p: Point) {
        self.emit("lamp-post", id, octagon(p, lamp.post), p);
        self.emit("lamp", id, octagon(p, lamp.head * 0.5), p);
    }
    /// A plinth and its shaft (`monuments` of the catalogue), both carrying the monument id.
    fn monument(&mut self, id: &str, at: Point, u: Point) {
        let Some(m) = data().monuments.get(id) else { return };
        self.emit("plinth", id, rect(at, u, m.plinth * 0.5, m.plinth * 0.5), at);
        self.emit("monument", id, rect(at, u, m.shaft * 0.5, m.shaft * 0.5), at);
    }
    /// A well or a fountain near `at`, a trough beside a well.
    fn water(&mut self, sq: &mut Square<'_>, rng: &mut Rng, at: Point, area: f64, basin: bool) {
        let weight = |kind: &str| self.traits.water.get(kind).copied().unwrap_or(0.0).max(0.0);
        let (well, fountain) = (weight("well"), if basin && self.population >= self.traits.fountain_from && area >= FOUNTAIN_SQUARE { weight("fountain") } else { 0.0 });
        if well + fountain <= 0.0 {
            return;
        }
        if rng.float() * (well + fountain) < fountain {
            if let Some(p) = sq.near(at, FOUNTAIN_RADIUS) {
                self.emit("fountain", "stone", octagon(p, FOUNTAIN_RADIUS), p);
                self.emit("fountain-water", "stone", octagon(p, FOUNTAIN_RADIUS - 0.4), p);
                self.emit("fountain-core", "stone", octagon(p, 0.5), p);
                sq.taken.push((p, FOUNTAIN_RADIUS));
                return;
            }
        }
        let Some(p) = sq.near(at, WELL_RADIUS) else { return };
        let material = self.traits.well_material.clone();
        self.emit("well", &material, octagon(p, WELL_RADIUS), p);
        self.emit("well-shaft", &material, octagon(p, WELL_RADIUS - 0.45), p);
        sq.taken.push((p, WELL_RADIUS));
        if rng.chance(self.traits.trough) {
            let start = rng.int(0, 7);
            for k in 0..8 {
                let d = turn(Point { x: 1.0, y: 0.0 }, f64::from((start + k) % 8) * std::f64::consts::FRAC_PI_4);
                let q = add(p, d, WELL_RADIUS + 2.0);
                if sq.free(q, 1.3) {
                    self.emit("trough", if material == "timber" { "timber" } else { "stone" }, rect(q, left(d), 1.2, 0.4), q);
                    sq.taken.push((q, 1.3));
                    break;
                }
            }
        }
    }
    /// Rows of stalls along the square's axis, nearest the centre first, with goods beside some: the stalls set.
    fn market(&mut self, sq: &mut Square<'_>, rng: &mut Rng, c: Point, u: Point, area: f64) -> usize {
        let limits = self.town.limits;
        let Some(id) = self.traits.stall.clone() else { return 0 };
        let Some(stall) = data().stalls.get(&id) else { return 0 };
        let target = limits.max_stalls.min((area / limits.stall_area) as usize).min(2 + (self.population / 120) as usize);
        let n = left(u);
        let (pitch, row) = (stall.length + 0.8, stall.depth + AISLE);
        let b = g::bbox(sq.shape);
        let span = ((b.2 - b.0).hypot(b.3 - b.1) * 0.5).min(90.0);
        let (cols, rows) = ((span / pitch) as i32, (span / row) as i32);
        let mut slots: Vec<(f64, i32, i32)> = (-rows..=rows).flat_map(|j| (-cols..=cols).map(move |i| (i, j))).map(|(i, j)| ((f64::from(i) * pitch).hypot(f64::from(j) * row), j, i)).collect();
        slots.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)).then(a.2.cmp(&b.2)));
        let r = stall.length.hypot(stall.depth) * 0.5;
        let mut stalls = 0;
        for (_, j, i) in slots {
            if self.full() || stalls >= target {
                break;
            }
            // A market is never a full grid: some pitches stay empty, none stands quite square.
            let (skip, dx, dy, skew, goods) = (rng.chance(0.22), rng.range(-0.3, 0.3), rng.range(-0.3, 0.3), rng.range(-0.07, 0.07), rng.chance(0.35));
            let p = add(add(c, u, f64::from(i) * pitch + dx), n, f64::from(j) * row + dy);
            if skip || !sq.free(p, r) {
                continue;
            }
            let along = turn(u, skew);
            self.emit("stall", &id, rect(p, along, stall.length * 0.5, stall.depth * 0.5), p);
            sq.taken.push((p, r));
            stalls += 1;
            let q = add(p, along, stall.length * 0.5 + 1.3);
            if goods && !self.traits.goods.is_empty() && sq.free(q, 0.8) {
                let kind = self.traits.goods[rng.int(0, self.traits.goods.len() as u32 - 1) as usize].clone();
                self.emit("cargo", &kind, rect(q, along, 0.6, 0.6), q);
                sq.taken.push((q, 0.8));
            }
        }
        stalls
    }
    /// Benches round a square, facing its centre: up to `maxSeats` on a place, one more on a green.
    fn benches(&mut self, sq: &mut Square<'_>, rng: &mut Rng, c: Point, u: Point, green: bool) {
        let most = self.town.limits.max_seats + usize::from(green);
        let Some(material) = self.traits.bench.clone().filter(|_| most > 0) else { return };
        let (wanted, start) = (rng.int(1, most as u32) as usize, rng.int(0, 7));
        let mut set = 0;
        // Opposite sides first, then the quarters between them.
        for k in [0, 4, 2, 6, 1, 5, 3, 7] {
            if set >= wanted || self.extras_full() {
                break;
            }
            let d = turn(u, f64::from((start + k) % 8) * std::f64::consts::FRAC_PI_4);
            if let Some(p) = sq.rim(c, d, 1.0) {
                self.emit("bench", &material, rect(p, left(d), 0.9, 0.25), p);
                sq.taken.push((p, 1.0));
                self.extras += 1;
                set += 1;
            }
        }
    }
    /// A cart on a market place (`carts` chance; a second one from eight stalls): its body and two shafts ahead.
    fn carts(&mut self, sq: &mut Square<'_>, rng: &mut Rng, c: Point, u: Point, area: f64, stalls: usize) {
        if !rng.chance(self.traits.carts) {
            return;
        }
        let (wanted, start) = (if stalls >= 8 { 2 } else { 1 }, rng.int(0, 7));
        let mut set = 0;
        for k in 0..8 {
            if set >= wanted || self.extras_full() {
                break;
            }
            let d = turn(u, f64::from((start + k) % 8) * std::f64::consts::FRAC_PI_4);
            let (p, axis) = (add(c, d, 0.3 * area.sqrt()), left(d));
            let q = add(p, axis, 1.2 + 0.75);
            if !sq.free(p, 1.6) || !sq.free(q, 1.0) {
                continue;
            }
            self.emit("cart", "timber", rect(p, axis, 1.2, 0.6), p);
            for side in [-0.45, 0.45] {
                let rail = add(q, left(axis), side);
                self.emit("cart-shaft", "timber", rect(rail, axis, 0.75, 0.06), rail);
            }
            sq.taken.extend([(p, 1.6), (q, 1.0)]);
            self.extras += 3;
            set += 1;
        }
    }
    /// Lamps on the diagonals of a large square, near its outline, where the culture lights its streets.
    fn square_lamps(&mut self, sq: &mut Square<'_>, c: Point, u: Point, area: f64) {
        let Some((id, lamp)) = self.lamp().filter(|_| area >= FOUNTAIN_SQUARE) else { return };
        let r = lamp.post.max(lamp.head * 0.5).max(0.4);
        for k in [1, 3, 5, 7] {
            if self.extras_full() {
                break;
            }
            if let Some(p) = sq.rim(c, turn(u, f64::from(k) * std::f64::consts::FRAC_PI_4), r) {
                self.lamp_at(&id, lamp, p);
                sq.taken.push((p, r));
                self.extras += 2;
            }
        }
    }
    /// One open block. `market`: the market place of the town or of a gate village. `green`: a common.
    fn square(&mut self, seed: &str, shape: &Shape, axis: Point, market: bool, green: bool) {
        let limits = self.town.limits;
        let area = g::area(shape);
        if area < limits.min_square || shape.outer.len() < 3 || self.full() {
            return;
        }
        let c = g::interior_point(shape);
        let mut rng = Rng::new(&format!("{seed}\u{1}square:{:.0}:{:.0}", c.x, c.y));
        let u = unit(axis).unwrap_or(Point { x: 1.0, y: 0.0 });
        let town = self.town;
        let mut sq = Square::new(town, shape);
        let keep_water = rng.chance(limits.water_chance);
        let side = if rng.chance(0.5) { 1.0 } else { -1.0 };
        let mut stalls = None;
        if market {
            let mut water_at = c;
            if let Some(id) = self.traits.monument.clone() {
                let r = data().monuments.get(&id).map_or(1.5, |m| m.plinth * 0.71);
                if let Some(p) = sq.near(c, r) {
                    self.monument(&id, p, u);
                    sq.taken.push((p, r));
                    water_at = add(c, u, side * (area.sqrt() * 0.28).clamp(5.0, 18.0));
                }
            }
            self.water(&mut sq, &mut rng, water_at, area, true);
            if !self.dead {
                stalls = Some(self.market(&mut sq, &mut rng, c, u, area));
            }
        } else if keep_water {
            self.water(&mut sq, &mut rng, c, area, !green);
        }
        // Benches, carts and lamps from a stream of their own: the draws above stay as they were.
        let mut seats = Rng::new(&format!("{seed}\u{1}seats:{:.0}:{:.0}", c.x, c.y));
        self.benches(&mut sq, &mut seats, c, u, green);
        if let Some(stalls) = stalls {
            self.carts(&mut sq, &mut seats, c, u, area, stalls);
        }
        self.square_lamps(&mut sq, c, u, area);
    }
    /// Along the main streets (rank 0 or 1, at least `streetWidth` wide, no bridge, quay or road): a lamp every
    /// `lampSpacing` on alternating sides where the culture lights its streets, and at every `streetSpacing`,
    /// shifted by half a step, now and then a bench, a trough or stacked goods. The streets nearest the centre
    /// come first, so the caps leave the outskirts bare.
    fn street_side(&mut self, seed: &str, streets: &[Street], center: Point) {
        let limits = self.town.limits;
        let lamp = self.lamp();
        let mut main: Vec<(f64, usize, &Street)> = streets
            .iter()
            .enumerate()
            .filter(|(_, s)| {
                s.rank <= 1
                    && s.path.len() >= 2
                    && s.widths.iter().copied().fold(0.0, f64::max) >= limits.street_width
                    && !matches!(s.role.as_str(), "bridge" | "causeway" | "quay" | "boardwalk" | "regional" | "approach")
            })
            .map(|(i, s)| (dist(middle(&s.path), center), i, s))
            .collect();
        main.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        let (mut lamps, mut items, mut set) = (0, 0, Vec::<Point>::new());
        for (_, _, s) in main {
            if (lamp.is_none() || lamps >= limits.max_lamps) && items >= limits.max_street_items {
                break;
            }
            let kerb = Kerb::new(self.town, &s.path);
            if let Some((id, l)) = &lamp {
                let r = l.post.max(l.head * 0.5);
                for (k, (c, t, i)) in stations(&s.path, limits.lamp_spacing, limits.lamp_spacing).into_iter().enumerate() {
                    if lamps >= limits.max_lamps {
                        break;
                    }
                    let (half, n) = (half_width(s, i), if k % 2 == 0 { left(t) } else { left(turn(t, std::f64::consts::PI)) });
                    let p = add(c, n, half - r - 0.15);
                    if kerb.fits(&octagon(p, r), p, r, add(c, n, half + 2.5), &set) {
                        self.lamp_at(id, l, p);
                        set.push(p);
                        lamps += 1;
                    }
                }
            }
            for (c, t, i) in stations(&s.path, limits.street_spacing * 0.5, limits.street_spacing) {
                if items >= limits.max_street_items || self.traits.street.is_empty() {
                    break;
                }
                let mut rng = Rng::new(&format!("{seed}\u{1}street:{:.0}:{:.0}", c.x, c.y));
                let (keep, side) = (rng.chance(limits.street_chance), if rng.chance(0.5) { 1.0 } else { -1.0 });
                if !keep {
                    continue;
                }
                let pick = |rng: &mut Rng, list: &[String]| list[rng.int(0, list.len() as u32 - 1) as usize].clone();
                let (kind, material, length, r) = match pick(&mut rng, &self.traits.street).as_str() {
                    "bench" => match self.traits.bench.clone() {
                        Some(material) => ("bench", material, 0.9, 0.25),
                        None => continue,
                    },
                    "trough" => ("trough", if self.traits.well_material == "timber" { "timber" } else { "stone" }.to_string(), 1.0, 0.3),
                    "goods" if !self.dead && !self.traits.goods.is_empty() => ("cargo", pick(&mut rng, &self.traits.goods), 0.6, 0.3),
                    _ => continue,
                };
                let (half, n) = (half_width(s, i), Point { x: -t.y * side, y: t.x * side });
                let p = add(c, n, half - r - 0.15);
                let shape = rect(p, t, length, r);
                if kerb.fits(&shape, p, length.hypot(r), add(c, n, half + 2.5), &set) {
                    self.emit(kind, &material, shape, p);
                    set.push(p);
                    items += 1;
                }
            }
        }
    }
}

/// Furnish the open public ground of a finished layout and its entries: `structure.furniture`, replaced whole
/// (idempotent). `site` gives the population and the neighbours' land; `roads` are the regional roads of the request.
pub(super) fn furnish(seed: &str, layout: &mut Layout, site: Option<&Site>, surface: Surface<'_>, roads: &[Street]) {
    let Some(structure) = layout.structure.as_ref() else { return };
    let config = layout.config.as_ref();
    let items = if config.is_some_and(|c| roles::is_isolated(&c.programme.intent)) {
        vec![]
    } else {
        let town = Town::new(layout, surface, roads);
        let limits = town.limits;
        let population = site.map_or(structure.metrics.planned_population.max(0.0) as u32, |s| s.population);
        let seed = format!("{seed}\u{1}settlement:{}\u{1}street-furniture-v1", layout.key);
        let mut f = Furnisher {
            town: &town,
            traits: family_traits(act::family_of(&layout.culture).map(|(id, _)| id)),
            population,
            dead: config.is_some_and(|c| matches!(c.programme.state.as_str(), "abandoned" | "ruined")),
            items: vec![],
            extras: 0,
        };
        // The market places: the open square nearest the centre of a place large enough to hold a market, the
        // squares of a market district, and the square of a gate village.
        let centres: Vec<(usize, Point)> = layout.blocks.iter().enumerate().filter(|(_, b)| open(&b.kind) || green(&b.kind)).map(|(i, b)| (i, g::interior_point(&b.shape))).collect();
        let main = (population >= limits.market_from)
            .then(|| centres.iter().filter(|(i, _)| open(&layout.blocks[*i].kind) && g::area(&layout.blocks[*i].shape) >= limits.min_square).min_by(|a, b| dist(a.1, layout.center).total_cmp(&dist(b.1, layout.center))))
            .flatten()
            .map(|c| c.0);
        let market_quarter = |q: usize| structure.districts.iter().any(|d| d.role == "market" && d.quarters.contains(&q));
        let mut order: Vec<&(usize, Point)> = centres.iter().collect();
        order.sort_by_key(|(i, _)| (Some(*i) != main, *i));
        for &(i, c) in order {
            let b = &layout.blocks[i];
            let market = open(&b.kind) && (Some(i) == main || market_quarter(b.quarter) || structure.gate_village_centers.iter().any(|&v| dist(v, c) < 45.0));
            f.square(&seed, &b.shape, b.axis, market, green(&b.kind));
        }
        // Town entries: an exit of the town's land that a regional road continues takes a wayside monument on its verge.
        if let Some(id) = f.traits.wayside.clone().filter(|id| data().monuments.contains_key(id)) {
            let road_segments = segments(roads);
            let r = data().monuments[&id].plinth * 0.71;
            let mut set: Vec<Point> = vec![];
            for exit in &layout.claim.streets {
                if set.len() >= limits.max_wayside || f.full() {
                    break;
                }
                let [.., prev, end] = exit.path.as_slice() else { continue };
                let (Some(t), half) = (unit(Point { x: end.x - prev.x, y: end.y - prev.y }), exit.widths.last().copied().unwrap_or(4.0) * 0.5) else { continue };
                let mut rng = Rng::new(&format!("{seed}\u{1}wayside:{:.0}:{:.0}", end.x, end.y));
                let (keep, side) = (rng.chance(limits.wayside_chance), if rng.chance(0.5) { 1.0 } else { -1.0 });
                if !keep || !road_segments.iter().any(|&(a, b, _)| g::distance(*end, a, b).0 <= ROAD_REACH) {
                    continue;
                }
                let fits = |p: Point| {
                    !town.surface.wet(p)
                        && set.iter().all(|&q| dist(p, q) >= WAYSIDE_APART)
                        && town.clear_of_ways(&town.ways, p, r)
                        && town.clear_of_walls(&town.walls, p, limits.wayside_wall_clear)
                        && layout.claim.land.iter().all(|s| outside(s, p, r))
                        && town.solids.iter().all(|(b, s)| !near_box(*b, p, r) || outside(s, p, r))
                        && layout.blocks.iter().all(|b| b.kind == "deleted" || outside(&b.shape, p, r))
                        && site.map_or(true, |s| s.neighbours.iter().flat_map(|c| &c.land).all(|s| outside(s, p, r + 4.0)))
                };
                let Some(p) = [side, -side].into_iter().map(|s| add(add(*end, t, 5.0), left(t), s * (half + r + limits.street_clear + 0.8))).find(|&p| fits(p)) else { continue };
                f.monument(&id, p, t);
                set.push(p);
            }
        }
        if population >= limits.market_from {
            f.street_side(&seed, &layout.streets, layout.center);
        }
        f.items
    };
    if let Some(structure) = layout.structure.as_mut() {
        structure.furniture = items;
    }
}

/// The furniture of a plan whose blocks were edited by hand: what stood on ground now built or taken off a square goes,
/// and a square or a market asked for takes its own. `config` is keyed by the blocks of `layout`. The ground is that of a
/// block of the plan, dry; the page sets each item on its own relief.
pub(super) fn with_edited_blocks(seed: &str, layout: &Layout, config: &ParcelConfig) -> Option<Vec<Quay>> {
    let structure = layout.structure.as_ref()?;
    let asked: Vec<(usize, bool)> = config
        .overrides
        .blocks
        .iter()
        .filter(|(_, o)| super::edits::blocks::public_place(o))
        .filter_map(|(id, o)| Some((id.parse::<usize>().ok()?, o.role.as_deref() == Some("commerce.market"))))
        .filter(|(i, _)| layout.blocks.get(*i).is_some_and(|b| open(&b.kind)))
        .collect();
    let edits = layout.config.as_ref().and_then(|c| c.block_edits.as_ref());
    let on = |shapes: &[(Box4, &Shape)], c: Point| shapes.iter().any(|(b, s)| near_box(*b, c, 0.0) && g::contains(s, c));
    let boxed = |b: &'_ super::Block| b.shape.outer.len() >= 3;
    // A square of the plan keeps its own, inside the outline it has now.
    let (mut kept, mut gone): (Vec<(Box4, &Shape)>, Vec<(Box4, &Shape)>) = (vec![], vec![]);
    for (i, b) in layout.blocks.iter().enumerate().filter(|(_, b)| boxed(b)) {
        let square = open(&b.kind) || green(&b.kind);
        if square && !asked.iter().any(|a| a.0 == i) {
            kept.push((g::bbox(&b.shape), &b.shape));
        } else if square || b.kind != "deleted" {
            gone.push((g::bbox(&b.shape), &b.shape));
        }
    }
    gone.extend(edits.into_iter().flat_map(|e| &e.originals).filter(|o| boxed(&o.block)).map(|o| (g::bbox(&o.block.shape), &o.block.shape)));
    let mut items: Vec<Quay> = structure
        .furniture
        .iter()
        .filter(|q| {
            let c = g::centroid(&q.shape);
            on(&kept, c) || !on(&gone, c)
        })
        .cloned()
        .collect();
    let town = Town::new(layout, Surface { geometry: None, width: 1e9, n: 1, height: &[0.0], water: &[0], interpolation: Default::default() }, &[]);
    let programme = layout.config.as_ref().map(|c| &c.programme);
    let mut f = Furnisher {
        town: &town,
        traits: family_traits(act::family_of(&layout.culture).map(|(id, _)| id)),
        population: structure.metrics.planned_population.max(0.0) as u32,
        dead: programme.is_some_and(|p| matches!(p.state.as_str(), "abandoned" | "ruined")),
        items: vec![],
        extras: 0,
    };
    for (i, market) in asked {
        let b = &layout.blocks[i];
        f.square(&format!("{seed}\u{1}asked"), &b.shape, b.axis, market, false);
    }
    items.append(&mut f.items);
    Some(items)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn a_market_square_is_furnished_clear_of_its_edge_and_of_the_carriageway() {
        // Every family of the catalogue resolves, with monuments and stalls that exist.
        for family in data().families.keys() {
            let traits = family_traits(Some(family));
            for id in traits.monument.iter().chain(&traits.wayside) {
                assert!(data().monuments.contains_key(id), "{family}: monument {id}");
            }
            assert!(traits.stall.iter().all(|id| data().stalls.contains_key(id)), "{family}: stall");
        }
        let ring = |x0: f64, y0: f64, x1: f64, y1: f64| json!({"outer": [{"x": x0, "y": y0}, {"x": x1, "y": y0}, {"x": x1, "y": y1}, {"x": x0, "y": y1}], "holes": []});
        let mut layout: Layout = serde_json::from_value(json!({
            "key": "furnished", "culture": "european-organic", "center": {"x": 100.0, "y": 100.0}, "quarters": [], "warnings": [],
            // The street runs one metre inside the south edge of the square.
            "streets": [{"path": [{"x": 0.0, "y": 78.0}, {"x": 200.0, "y": 78.0}], "widths": [6.0, 6.0], "rank": 1, "role": "street"}],
            "blocks": [
                {"shape": ring(80.0, 80.0, 125.0, 120.0), "quarter": 0, "kind": "place", "axis": {"x": 1.0, "y": 0.0}},
                {"shape": ring(128.0, 80.0, 160.0, 120.0), "quarter": 0, "kind": "block", "axis": {"x": 1.0, "y": 0.0}}
            ],
            "structure": {}
        }))
        .unwrap();
        let site = Site { key: "furnished".into(), name: String::new(), population: 3000, culture: "european-organic".into(), center: layout.center, radius: 120.0, neighbours: vec![] };
        let (height, water) = (vec![20.0f32; 16 * 16], vec![0u8; 16 * 16]);
        let surface = Surface { geometry: None, width: 400.0, n: 16, height: &height, water: &water, interpolation: Default::default() };
        furnish("seed", &mut layout, Some(&site), surface, &[]);
        let items = layout.structure.as_ref().unwrap().furniture.clone();
        let count = |kind: &str| items.iter().filter(|q| q.kind == kind).count();
        assert_eq!((count("plinth"), count("monument")), (1, 1), "one market cross");
        assert!(count("stall") >= 4, "stalls: {}", count("stall"));
        assert_eq!(count("well") + count("fountain"), 1, "one water point");
        let limits = &data().limits;
        for q in &items {
            assert!((q.deck_z_m - 20.0).abs() < 1e-6);
            for p in &q.shape.outer {
                assert!(p.x >= 80.0 + limits.edge_clear - 1e-6 && p.x <= 125.0 - limits.edge_clear + 1e-6 && p.y <= 120.0 - limits.edge_clear + 1e-6, "{} leaves the square at {p:?}", q.kind);
                assert!(p.y >= 78.0 + 3.0 + limits.street_clear - 1e-6, "{} on the carriageway at {p:?}", q.kind);
            }
        }
        // The same town furnished again is the same town.
        furnish("seed", &mut layout, Some(&site), surface, &[]);
        assert_eq!(serde_json::to_value(&layout.structure.as_ref().unwrap().furniture).unwrap(), serde_json::to_value(&items).unwrap());
    }

    #[test]
    fn main_streets_take_lamps_and_benches_only_where_the_culture_has_them() {
        for family in data().families.keys() {
            assert!(family_traits(Some(family)).lamp.iter().all(|id| data().lamps.contains_key(id)), "{family}: lamp");
        }
        let ring = |x0: f64, y0: f64, x1: f64, y1: f64| json!({"outer": [{"x": x0, "y": y0}, {"x": x1, "y": y0}, {"x": x1, "y": y1}, {"x": x0, "y": y1}], "holes": []});
        // A main street 300 m long and 8 m wide along y = 100, built blocks from its edges, a place behind.
        let furnished = |culture: &str| {
            let mut layout: Layout = serde_json::from_value(json!({
                "key": "main-street", "culture": culture, "center": {"x": 150.0, "y": 150.0}, "quarters": [], "warnings": [],
                "streets": [{"path": [{"x": 0.0, "y": 100.0}, {"x": 300.0, "y": 100.0}], "widths": [8.0, 8.0], "rank": 0, "role": "street"}],
                "blocks": [
                    {"shape": ring(0.0, 104.0, 300.0, 140.0), "quarter": 0, "kind": "block", "axis": {"x": 1.0, "y": 0.0}},
                    {"shape": ring(0.0, 60.0, 300.0, 96.0), "quarter": 0, "kind": "block", "axis": {"x": 1.0, "y": 0.0}},
                    {"shape": ring(130.0, 140.0, 170.0, 175.0), "quarter": 0, "kind": "place", "axis": {"x": 1.0, "y": 0.0}}
                ],
                "structure": {}
            }))
            .unwrap();
            let site = Site { key: "main-street".into(), name: String::new(), population: 5000, culture: culture.into(), center: layout.center, radius: 200.0, neighbours: vec![] };
            let (height, water) = (vec![20.0f32; 16 * 16], vec![0u8; 16 * 16]);
            let surface = Surface { geometry: None, width: 400.0, n: 16, height: &height, water: &water, interpolation: Default::default() };
            furnish("seed", &mut layout, Some(&site), surface, &[]);
            let items = layout.structure.as_ref().unwrap().furniture.clone();
            furnish("seed", &mut layout, Some(&site), surface, &[]);
            assert_eq!(serde_json::to_value(&layout.structure.as_ref().unwrap().furniture).unwrap(), serde_json::to_value(&items).unwrap());
            items
        };
        let items = furnished("industrial-victorian");
        let count = |items: &[Quay], kind: &str| items.iter().filter(|q| q.kind == kind).count();
        let limits = &data().limits;
        assert!((3..=limits.max_lamps).contains(&count(&items, "lamp")), "lamps: {}", count(&items, "lamp"));
        assert_eq!(count(&items, "lamp-post"), count(&items, "lamp"));
        // On the street's margin, never deeper than `streetMargin` in the carriageway.
        for q in items.iter().filter(|q| (g::centroid(&q.shape).y - 100.0).abs() < 4.0) {
            for p in &q.shape.outer {
                let off = (p.y - 100.0).abs();
                assert!(off >= 4.0 - limits.street_margin - 1e-6 && off <= 4.0 + 1e-6, "{} at {p:?}", q.kind);
            }
        }
        let items = furnished("aztec");
        assert_eq!((count(&items, "lamp"), count(&items, "cart")), (0, 0));
    }
}
