//! Retained vector land and physical water, shared by both urban benches.
use crate::urban::warnings;
use super::{Point, Shape, geometry as g};
use geo::{BooleanOps, Intersects};
use magna_urbis_geom::PreparedClip;
use serde::Deserialize;
use std::collections::{BTreeMap, BTreeSet};
use std::hash::{DefaultHasher, Hash, Hasher};
use std::sync::{Arc, Mutex};

#[derive(Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct VectorGeography {
    /// Genuine upstream ends classified against the complete river network,
    /// before any town crop (edge inflows and lake outlets are not springs).
    pub springs: Vec<Point>,
    pub land: Vec<Vec<Point>>,
    /// Each path is an even/odd group; overlapping channels are then united.
    pub water: Vec<Vec<Vec<Point>>>,
}
pub struct Geography {
    pub(super) springs: Vec<Point>,
    land: Vec<PreparedClip>,
    water: Vec<PreparedClip>,
    land_index: Vec<g::ContainmentIndex>,
    water_index: Vec<g::ContainmentIndex>,
    /// Solid ground (Underdark cave rock): part of `water` for building, told apart by `solid`.
    solid_index: Vec<g::ContainmentIndex>,
    edges: Vec<(Point, Point)>,
    /// Land edges precede water edges in the shared edge bins.
    land_edge_count: usize,
    edge_bins: Bins,
    /// A single land outline can be tested directly.
    land_bins: Option<Bins>,
    water_bins: Bins,
    /// Side of the map (m), of the bins of whole shapes and of the edge bins.
    width: f64,
    cell: f64,
    edge_cell: f64,
    /// Fine cells: 3 = crossed by a land/water edge (exact test), 0 = not yet
    /// known, 1 = dry, 2 = wet. A cell no edge crosses lies wholly on one side,
    /// so its first exact answer holds for every point inside it.
    states: Vec<std::sync::atomic::AtomicU8>,
    fine: f64,
    side: usize,
    /// Water levels of the terrain raster (side, map width, level per cell, NaN on dry cells), when the
    /// caller has them (`set_water_levels`).
    levels: Option<(usize, f64, Vec<f32>)>,
    /// Climate zone of the map (`resources::RegionInput::biome`), when the caller has it (`set_climate_zone`): it
    /// decides which rivers run all year and carry boats (`macroplan::harbour::river_navigable`).
    climate_zone: Option<String>,
    clip_memo: ClipMemo,
}

// The shoreline is immutable for the lifetime of a Geography. Keep an
// exact, small working set of the outlines repeatedly clipped against it.
// A slot collision replaces the slot and never validates a hit.
const CLIP_SLOTS: usize = 256;
const CLIP_ENTRY_BYTES: usize = 32 * 1024;
#[derive(Default)]
struct ClipMemo(Mutex<Option<ClipSlots>>);

struct CachedClip {
    key: Vec<u64>,
    result: Arc<[Shape]>,
}

struct ClipSlots {
    slots: Box<[Option<CachedClip>]>,
    hits: usize,
    misses: usize,
}

impl ClipMemo {
    fn key(shape: &Shape) -> Option<Vec<u64>> {
        let count = 2 + shape.holes.len() + 2 * (shape.outer.len() + shape.holes.iter().map(Vec::len).sum::<usize>());
        if count > CLIP_ENTRY_BYTES / std::mem::size_of::<u64>() {
            return None;
        }
        let mut key = Vec::with_capacity(count);
        key.push(shape.holes.len() as u64);
        for ring in std::iter::once(&shape.outer).chain(&shape.holes) {
            key.push(ring.len() as u64);
            for p in ring {
                key.extend([p.x.to_bits(), p.y.to_bits()]);
            }
        }
        Some(key)
    }

    fn clip(&self, shape: &Shape, compute: impl FnOnce() -> Vec<Shape>) -> Vec<Shape> {
        let Some(key) = Self::key(shape) else { return compute() };
        let mut hasher = DefaultHasher::new();
        key.hash(&mut hasher);
        let slot = hasher.finish() as usize % CLIP_SLOTS;
        let (hit, profile) = {
            let mut cache = self.0.lock().unwrap_or_else(|e| e.into_inner());
            let cache = cache.get_or_insert_with(|| ClipSlots {
                slots: std::iter::repeat_with(|| None).take(CLIP_SLOTS).collect(), hits: 0, misses: 0,
            });
            let hit = cache.slots[slot].as_ref().filter(|entry| entry.key == key).map(|entry| Arc::clone(&entry.result));
            let changed = if hit.is_some() {
                cache.hits += 1;
                cache.hits
            } else {
                cache.misses += 1;
                cache.misses
            };
            (hit, changed.is_power_of_two().then_some((cache.hits, cache.misses)))
        };
        if let Some((hits, misses)) = profile && std::env::var_os("URBAN_PROFILE").is_some() {
            eprintln!("  geography.clip.memo: hits={hits} misses={misses}");
        }
        if let Some(result) = hit {
            if super::probe_cache::verify() {
                let expected = compute();
                assert!(result.len() == expected.len() && result.iter().zip(&expected)
                    .all(|(a, b)| Self::key(a) == Self::key(b)), "MEMO MISMATCH geography clip");
            }
            return result.to_vec();
        }
        let result = compute();
        let bytes = key.len() * std::mem::size_of::<u64>() + result.iter().map(|p| {
            std::mem::size_of::<Shape>() + p.holes.len() * std::mem::size_of::<Vec<Point>>()
                + (p.outer.len() + p.holes.iter().map(Vec::len).sum::<usize>()) * std::mem::size_of::<Point>()
        }).sum::<usize>();
        if bytes <= CLIP_ENTRY_BYTES {
            let entry = CachedClip { key, result: Arc::from(result.as_slice()) };
            let evicted = self.0.lock().unwrap_or_else(|e| e.into_inner()).as_mut().unwrap().slots[slot].replace(entry);
            drop(evicted);
        }
        result
    }
}


/// Largest sides (m) of an edge bin and of a fine cell.
const EDGE_CELL: f64 = 160.0;
const FINE_CELL: f64 = 16.0;

type Bounds = (f64, f64, f64, f64);

fn bin_at(x: f64, y: f64, cell: f64) -> (i64, i64) {
    ((x / cell).floor() as i64, (y / cell).floor() as i64)
}

fn box_bins(bb: Bounds, cell: f64) -> impl Iterator<Item = (i64, i64)> {
    let (x0, y0) = bin_at(bb.0, bb.1, cell);
    let (x1, y1) = bin_at(bb.2, bb.3, cell);
    (y0..=y1).flat_map(move |y| (x0..=x1).map(move |x| (x, y)))
}

enum Bins {
    Sparse(BTreeMap<(i64, i64), Vec<usize>>),
    Dense {
        origin: (i64, i64),
        columns: usize,
        rows: usize,
        ids: Vec<Vec<usize>>,
    },
}

impl Bins {
    fn for_shapes(shapes: &[Shape], cell: f64) -> Self {
        let mut bins = BTreeMap::<_, Vec<_>>::new();
        for (i, shape) in shapes.iter().enumerate() {
            for bin in box_bins(g::bbox(shape), cell) {
                bins.entry(bin).or_default().push(i);
            }
        }
        Self::new(bins)
    }

    fn new(sparse: BTreeMap<(i64, i64), Vec<usize>>) -> Self {
        if sparse.len() < 64 {
            return Self::Sparse(sparse);
        }
        let (x0, y0, x1, y1) = sparse.keys().fold(
            (i64::MAX, i64::MAX, i64::MIN, i64::MIN),
            |(x0, y0, x1, y1), &(x, y)| (x0.min(x), y0.min(y), x1.max(x), y1.max(y)),
        );
        let columns = x1.abs_diff(x0).saturating_add(1);
        let rows = y1.abs_diff(y0).saturating_add(1);
        let cells = columns.saturating_mul(rows);
        // Bound the flat table and keep the tree when most cells are empty.
        if cells > 262_144 || cells > (sparse.len() as u64).saturating_mul(16).max(16_384) {
            return Self::Sparse(sparse);
        }
        // Move each list intact to keep the candidate order within its bin.
        let columns = columns as usize;
        let mut ids = vec![Vec::new(); cells as usize];
        for ((x, y), bin) in sparse {
            ids[(y - y0) as usize * columns + (x - x0) as usize] = bin;
        }
        Self::Dense { origin: (x0, y0), columns, rows: rows as usize, ids }
    }

    fn get(&self, (x, y): (i64, i64)) -> Option<&[usize]> {
        match self {
            Self::Sparse(bins) => bins.get(&(x, y)).map(Vec::as_slice),
            Self::Dense { origin: (x0, y0), columns, rows, ids } => {
                let x = x.checked_sub(*x0)? as u64;
                let y = y.checked_sub(*y0)? as u64;
                if x >= *columns as u64 || y >= *rows as u64 {
                    return None;
                }
                let bin = &ids[y as usize * *columns + x as usize];
                (!bin.is_empty()).then_some(bin.as_slice())
            }
        }
    }

    fn in_box(&self, bb: Bounds, cell: f64) -> impl Iterator<Item = usize> + '_ {
        box_bins(bb, cell).flat_map(move |bin| self.get(bin).into_iter().flatten().copied())
    }
}

/// Clearance (m) of a cell `wet_reading` tells free of a shore or of the outline it reads: more
/// than an overlay moves a vertex (its integer grid, or the 1 cm grid of its last retry).
const READ_MARGIN: f64 = 0.05;
/// Flags of those cells: a land or water edge passes within the margin, the outline does.
const SHORE: u8 = 1;
const OUTLINE: u8 = 2;
/// Side (m) of those cells: 1 m, 2 m from a box of 512 m, then a 512th of the box.
fn read_cell(side: f64) -> f64 {
    (side / 256.0).clamp(1.0, 2.0).max(side / 512.0)
}
fn ring_sides(ring: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    ring.iter().copied().zip(ring.iter().copied().cycle().skip(1))
}
/// The cells (side `r`, from cell (`i0`, `j0`)) over the box of the shape `wet_reading` reads.
struct ReadCells {
    r: f64,
    i0: i64,
    j0: i64,
    nx: usize,
    ny: usize,
    flags: Vec<u8>,
}
impl ReadCells {
    /// Flag every cell the segment passes within `READ_MARGIN` of: row by row, the cells over the
    /// part of the segment in the row widened by the margin. Whether a cell of the box was flagged.
    fn mark(&mut self, a: Point, b: Point, flag: u8) -> bool {
        let (r, m) = (self.r, READ_MARGIN);
        let low = (((a.y.min(b.y) - m) / r).floor() as i64 - self.j0).max(0);
        let high = (((a.y.max(b.y) + m) / r).floor() as i64 - self.j0).min(self.ny as i64 - 1);
        let mut any = false;
        for j in low..=high {
            let (y0, y1) = ((self.j0 + j) as f64 * r - m, (self.j0 + j + 1) as f64 * r + m);
            let (xa, xb) = if a.y == b.y {
                (a.x, b.x)
            } else {
                let at = |y: f64| a.x + (b.x - a.x) * ((y - a.y) / (b.y - a.y)).clamp(0.0, 1.0);
                (at(y0), at(y1))
            };
            let first = (((xa.min(xb) - m) / r).floor() as i64 - self.i0).max(0);
            let last = (((xa.max(xb) + m) / r).floor() as i64 - self.i0).min(self.nx as i64 - 1);
            for i in first..=last {
                self.flags[j as usize * self.nx + i as usize] |= flag;
                any = true;
            }
        }
        any
    }
}
fn even_odd(rings: Vec<Vec<Point>>) -> Vec<Shape> {
    let mut land = geo::MultiPolygon(vec![]);
    for outer in rings.into_iter().filter(|r| r.len() >= 3) {
        land = land.xor(&g::polygon(&g::normalized(Shape {
            outer,
            holes: vec![],
        })));
    }
    g::shapes(land)
}
impl Geography {
    /// Every spring and every land, water and rock edge, word by word, for a digest of the ground (the
    /// plan memo of `pipeline`).
    pub(super) fn digest(&self, mix: &mut dyn FnMut(u64)) {
        mix(self.land_edge_count as u64);
        mix(self.solid_index.len() as u64);
        for (a, b) in self.springs.iter().map(|p| (p, p)).chain(self.edges.iter().map(|(a, b)| (a, b))) {
            for v in [a.x, a.y, b.x, b.y] {
                mix(v.to_bits());
            }
        }
    }
    pub fn new(input: VectorGeography, width: f64) -> Result<Self, String> {
        Self::with_solid(input, vec![], width)
    }
    /// `new` with solid ground no town builds on and no boat reaches (Underdark cave rock, one
    /// even/odd ring group). It joins the water that `wet` and the clips exclude, and `solid`
    /// tells it apart: harbours and bridges never take it for a shore or a channel.
    pub fn with_solid(input: VectorGeography, solid: Vec<Vec<Point>>, width: f64) -> Result<Self, String> {
        let rings = input.land.iter().chain(input.water.iter().flatten()).chain(solid.iter());
        let mut count = 0;
        for ring in rings {
            count += ring.len();
            if count > 1_000_000
                || ring.iter().any(|p| {
                    !p.x.is_finite()
                        || !p.y.is_finite()
                        || p.x.abs() > width * 4.0
                        || p.y.abs() > width * 4.0
                })
            {
                return Err("Géographie vectorielle invalide".into());
            }
        }
        let land = even_odd(input.land);
        let solid = even_odd(solid);
        let water = g::union(
            &input
                .water
                .into_iter()
                .flat_map(even_odd)
                .chain(solid.iter().cloned())
                .collect::<Vec<_>>(),
        );
        if input.springs.len() > 100_000 || input.springs.iter().any(|p|
            !p.x.is_finite() || !p.y.is_finite() || p.x < 0.0 || p.y < 0.0
                || p.x > width || p.y > width) {
            return Err("Invalid spring coordinates".into());
        }
        let mut result = Self::build(land, water, width);
        result.springs = input.springs;
        result.solid_index = solid.iter().map(g::ContainmentIndex::for_repeated_queries).collect();
        Ok(result)
    }
    /// Whether any solid rock is set (an Underdark map).
    pub(super) fn has_solid(&self) -> bool {
        !self.solid_index.is_empty()
    }
    /// Solid rock (Underdark): an obstacle (`wet`), never water for a harbour or a bridge.
    pub(super) fn solid(&self, p: Point) -> bool {
        self.solid_index.iter().any(|s| s.contains(p))
    }
    /// Gives the geography the water levels of the terrain raster (side `n` over `width` m): `level` on the
    /// cells `water` marks wet. `Surface` carries heights only.
    pub fn set_water_levels(&mut self, n: usize, width: f64, water: &[u8], level: &[f32]) {
        if n > 0 && water.len() == n * n && level.len() == n * n {
            self.levels = Some((n, width, water.iter().zip(level).map(|(&w, &l)| if w != 0 { l } else { f32::NAN }).collect()));
        }
    }
    /// Gives the geography the climate zone of the map (empty: none known, a humid map).
    pub fn set_climate_zone(&mut self, zone: &str) {
        self.climate_zone = (!zone.is_empty()).then(|| zone.to_string());
    }
    pub(super) fn climate_zone(&self) -> Option<&str> {
        self.climate_zone.as_deref()
    }
    /// Level of the water at or beside `p`: the lowest of the wet raster cells within one cell of it.
    pub fn water_level(&self, p: Point) -> Option<f64> {
        let (n, width, levels) = self.levels.as_ref()?;
        let cell = |v: f64| ((v / width * *n as f64).floor().max(0.0) as usize).min(n - 1);
        let (cx, cy) = (cell(p.x), cell(p.y));
        (cy.saturating_sub(1)..=(cy + 1).min(n - 1))
            .flat_map(|y| (cx.saturating_sub(1)..=(cx + 1).min(n - 1)).map(move |x| y * n + x))
            .map(|i| levels[i])
            .filter(|l| l.is_finite())
            .map(f64::from)
            .reduce(f64::min)
    }
    /// Index already resolved land and water shapes. Water shapes may share
    /// edges (tiles of one body); containment and clipping treat them as a union.
    fn build(land: Vec<Shape>, water: Vec<Shape>, width: f64) -> Self {
        use std::sync::atomic::{AtomicU8, Ordering::Relaxed};

        let cell = width / 64.0;
        // Bounded in metres: on a wide map a shore probe near a town reads the edges of its own stretch of bank.
        let edge_cell = cell.min(EDGE_CELL);
        let fine = (width / 1024.0).clamp(2.0, FINE_CELL);
        let side = (width / fine).ceil() as usize;
        let states: Vec<_> = (0..side * side).map(|_| AtomicU8::new(0)).collect();
        let land_edge_count = land
            .iter()
            .flat_map(|s| std::iter::once(&s.outer).chain(&s.holes))
            .map(Vec::len)
            .sum();
        let mut edges = Vec::new();
        let mut edge_bins = BTreeMap::<_, Vec<_>>::new();
        for s in land.iter().chain(&water) {
            for ring in std::iter::once(&s.outer).chain(&s.holes) {
                for (a, b) in ring_sides(ring) {
                    let id = edges.len();
                    edges.push((a, b));
                    // Conservative: the sampled cells and their neighbours.
                    let steps = (((a.x - b.x).hypot(a.y - b.y) / (fine * 0.5)).ceil() as usize).max(1);
                    for k in 0..=steps {
                        let t = k as f64 / steps as f64;
                        let (cx, cy) = bin_at(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, fine);
                        for y in cy - 1..=cy + 1 {
                            for x in cx - 1..=cx + 1 {
                                if (0..side as i64).contains(&x) && (0..side as i64).contains(&y) {
                                    states[y as usize * side + x as usize].store(3, Relaxed);
                                }
                            }
                        }
                    }
                    let bb = (a.x.min(b.x), a.y.min(b.y), a.x.max(b.x), a.y.max(b.y));
                    for bin in box_bins(bb, edge_cell) {
                        edge_bins.entry(bin).or_default().push(id);
                    }
                }
            }
        }
        Self {
            springs: vec![],
            land_index: land.iter().map(g::ContainmentIndex::for_repeated_queries).collect(),
            water_index: water.iter().map(g::ContainmentIndex::for_repeated_queries).collect(),
            land_bins: (land.len() > 1).then(|| Bins::for_shapes(&land, cell)),
            water_bins: Bins::for_shapes(&water, cell),
            solid_index: vec![],
            land: land.into_iter().map(PreparedClip::new).collect(),
            water: water.into_iter().map(PreparedClip::new).collect(),
            edges,
            land_edge_count,
            edge_bins: Bins::new(edge_bins),
            width,
            cell,
            edge_cell,
            states,
            fine,
            side,
            levels: None,
            climate_zone: None,
            clip_memo: ClipMemo::default(),
        }
    }
    /// This geography as the surface's water; height and raster stay.
    pub(super) fn surface<'a>(&'a self, s: super::Surface<'a>) -> super::Surface<'a> {
        super::Surface {
            geometry: Some(self),
            ..s
        }
    }
    fn on_land(&self, p: Point, bin: (i64, i64)) -> bool {
        match &self.land_bins {
            Some(bins) => bins
                .get(bin)
                .is_some_and(|ids| ids.iter().any(|&i| self.land_index[i].contains(p))),
            None => self.land_index.first().is_some_and(|land| land.contains(p)),
        }
    }
    fn in_water(&self, p: Point, bin: (i64, i64)) -> bool {
        self.water_bins
            .get(bin)
            .is_some_and(|ids| ids.iter().any(|&i| self.water_index[i].contains(p)))
    }
    fn exact_wet(&self, p: Point) -> bool {
        let bin = bin_at(p.x, p.y, self.cell);
        !self.on_land(p, bin) || self.in_water(p, bin)
    }
    /// The land envelope excludes the sea. The other water polygons include
    /// rivers and lakes, which must not give a sea jetty a false frontage.
    pub(super) fn at_sea(&self, p: Point) -> bool {
        p.x > 0.0 && p.y > 0.0 && p.x < self.width && p.y < self.width
            && !self.on_land(p, bin_at(p.x, p.y, self.cell))
    }

    /// Only the outer land and island shores in the settlement's search box.
    pub(super) fn coast_edges(&self, bb: Bounds) -> Vec<(Point, Point)> {
        let mut ids: Vec<_> = self.edge_bins.in_box(bb, self.edge_cell).filter(|&i| i < self.land_edge_count).collect();
        ids.sort_unstable();
        ids.dedup();
        ids.into_iter().map(|i| self.edges[i]).filter(|&(a, b)| {
            g::boxes_meet(bb, (a.x.min(b.x), a.y.min(b.y), a.x.max(b.x), a.y.max(b.y)))
        }).collect()
    }
    /// Water shapes whose box meets this box, in index order.
    fn water_near(&self, bb: Bounds) -> BTreeSet<usize> {
        let mut ids: BTreeSet<_> = self.water_bins.in_box(bb, self.cell).collect();
        ids.retain(|&i| g::boxes_meet(bb, self.water_index[i].bounds()));
        ids
    }
    pub(super) fn wet(&self, p: Point) -> bool {
        use std::sync::atomic::Ordering::Relaxed;
        let (x, y) = ((p.x / self.fine).floor(), (p.y / self.fine).floor());
        if x < 0.0 || y < 0.0 || x >= self.side as f64 || y >= self.side as f64 {
            return self.exact_wet(p);
        }
        let state = &self.states[y as usize * self.side + x as usize];
        match state.load(Relaxed) {
            1 => false,
            2 => true,
            3 => self.exact_wet(p),
            _ => {
                let wet = self.exact_wet(p);
                state.store(if wet { 2 } else { 1 }, Relaxed);
                wet
            }
        }
    }
    /// The existence test is independent of repeated edge ids across bins.
    fn has_edge_in(&self, bb: Bounds) -> bool {
        self.edge_bins.in_box(bb, self.edge_cell).any(|i| {
            let (a, b) = self.edges[i];
            g::boxes_meet(bb, (a.x.min(b.x), a.y.min(b.y), a.x.max(b.x), a.y.max(b.y)))
        })
    }
    /// Certify a closed, on-map rectangle as wet. A box without a nearby
    /// outline lies wholly on one side of every land or water ring.
    pub(super) fn wet_box(&self, min: Point, max: Point) -> bool {
        self.uniform_box(min, max, true)
    }
    /// Certify a closed, on-map rectangle as dry (see `wet_box`).
    pub(super) fn dry_box(&self, min: Point, max: Point) -> bool {
        self.uniform_box(min, max, false)
    }
    fn uniform_box(&self, min: Point, max: Point, wet: bool) -> bool {
        let width = self.width;
        if !(0.0 <= min.x && min.x <= max.x && max.x <= width
            && 0.0 <= min.y && min.y <= max.y && max.y <= width
            && width < 1e150)
        {
            return false;
        }
        // Allow for rounding of the ray crossing in the containment test.
        // The fixed margin also covers subnormal products on very shallow
        // edges. Boxes close to any outline are left to point/segment tests.
        let pad = 1.0 + width * (64.0 * f64::EPSILON);
        wet == self.wet(Point {
            x: min.x + (max.x - min.x) * 0.5,
            y: min.y + (max.y - min.y) * 0.5,
        }) && !self.has_edge_in((min.x - pad, min.y - pad, max.x + pad, max.y + pad))
    }
    /// Whether no land/water edge can cross the segment: every half-cell sample
    /// lies in a cell no edge comes within about one cell of.
    fn uniform_segment(&self, a: Point, dx: f64, dy: f64, length: f64) -> bool {
        let steps = ((length / (self.fine * 0.5)).ceil() as usize).max(1);
        (0..=steps).all(|k| {
            let t = k as f64 / steps as f64;
            let (x, y) = (
                ((a.x + dx * t) / self.fine).floor(),
                ((a.y + dy * t) / self.fine).floor(),
            );
            x >= 0.0
                && y >= 0.0
                && x < self.side as f64
                && y < self.side as f64
                && self.states[y as usize * self.side + x as usize]
                    .load(std::sync::atomic::Ordering::Relaxed)
                    != 3
        })
    }
    pub(super) fn segment_dry(&self, a: Point, b: Point) -> bool {
        let (dx, dy) = (b.x - a.x, b.y - a.y);
        let length = (a.x - b.x).hypot(a.y - b.y);
        if self.uniform_segment(a, dx, dy, length) {
            return !self.wet(a);
        }
        // Edges are binned by their boxes, so an edge crossing the segment is
        // in a bin the segment itself passes through: the bins of the boxes of
        // cell-long pieces of the segment, not of its whole box (a long
        // diagonal sightline otherwise reads every edge of a square of bins).
        let pieces = (length / self.edge_cell).ceil().max(1.0) as usize;
        // A route step usually reads one occupied bin. Its edge ids are
        // already sorted and unique, so use the slice directly in that case.
        let mut first_bin = &[][..];
        let mut ids = vec![];
        for k in 0..pieces {
            let (t0, t1) = (k as f64 / pieces as f64, (k + 1) as f64 / pieces as f64);
            let p = Point { x: a.x + dx * t0, y: a.y + dy * t0 };
            let q = if k + 1 == pieces { b } else { Point { x: a.x + dx * t1, y: a.y + dy * t1 } };
            let bb = (p.x.min(q.x), p.y.min(q.y), p.x.max(q.x), p.y.max(q.y));
            for key in box_bins(bb, self.edge_cell) {
                if let Some(bin) = self.edge_bins.get(key) {
                    if first_bin.is_empty() {
                        first_bin = bin;
                    } else if !std::ptr::eq(first_bin, bin) {
                        if ids.is_empty() {
                            ids.extend_from_slice(first_bin);
                        }
                        ids.extend_from_slice(bin);
                    }
                }
            }
        }
        let ids = if ids.is_empty() {
            first_bin
        } else {
            ids.sort_unstable();
            ids.dedup();
            &ids
        };
        let mut short = [0.0; 8];
        short[1] = 1.0;
        let mut len = 2;
        let mut long = vec![];
        for &i in ids {
            let (c, d) = self.edges[i];
            if let Some((t, _)) = g::segment_hit(a, b, c, d) {
                if let Some(slot) = short.get_mut(len) {
                    *slot = t;
                    len += 1;
                } else {
                    if long.is_empty() {
                        long.extend_from_slice(&short);
                    }
                    long.push(t);
                }
            }
        }
        let cuts = if long.is_empty() { &mut short[..len] } else { &mut long };
        cuts.sort_by(f64::total_cmp);
        cuts.windows(2).filter(|p| p[1] - p[0] > 1e-9).all(|t| {
            let t = (t[0] + t[1]) * 0.5;
            !self.wet(Point {
                x: a.x + dx * t,
                y: a.y + dy * t,
            })
        })
    }
    pub(super) fn clip(&self, shape: &Shape) -> Vec<Shape> {
        let Some(&p) = shape.outer.first() else {
            return vec![];
        };
        let bb = g::bbox(shape);
        if !self.has_edge_in(bb) {
            // With no boundary in the box, any point in it gives the same answer.
            return if self.wet(p) {
                vec![]
            } else {
                vec![shape.clone()]
            };
        }
        if super::probe_cache::enabled() {
            return self.clip_memo.clip(shape, || self.clip_with_edges(shape, bb));
        }
        self.clip_with_edges(shape, bb)
    }

    fn clip_with_edges(&self, shape: &Shape, bb: Bounds) -> Vec<Shape> {
        // An edge box can cover a dry corner of a river bend or a bay. Check the
        // actual segments, leaving clearance for the overlay grid and retries.
        let pad = READ_MARGIN + self.width / (1u64 << 26) as f64;
        let search = (bb.0 - pad, bb.1 - pad, bb.2 + pad, bb.3 + pad);
        let rect = geo::Rect::new((search.0, search.1), (search.2, search.3));
        let touches = |&i: &usize| {
            let (a, b) = self.edges[i];
            rect.intersects(&geo::Line::new((a.x, a.y), (b.x, b.y)))
        };
        let mut land_edge = false;
        let mut water_edge = false;
        for bin in box_bins(search, self.edge_cell) {
            let Some(ids) = self.edge_bins.get(bin) else {
                continue;
            };
            let land = ids.partition_point(|&i| i < self.land_edge_count);
            land_edge = land_edge || ids[..land].iter().any(touches);
            water_edge = water_edge || ids[land..].iter().any(touches);
            if land_edge && water_edge {
                break;
            }
        }
        let p = shape.outer[0];
        let bin = bin_at(p.x, p.y, self.cell);
        // A missing land or water boundary certifies that layer throughout the box.
        // The entire box is wet if either layer excludes building there.
        if (!land_edge && !self.on_land(p, bin)) || (!water_edge && self.in_water(p, bin)) {
            return vec![];
        }
        if !land_edge && !water_edge {
            return vec![shape.clone()];
        }

        // Land pieces whose boxes miss the shape intersect it in nothing.
        let mut land: Vec<_> = self
            .land
            .iter()
            .zip(&self.land_index)
            .filter(|(_, index)| g::boxes_meet(bb, index.bounds()))
            .flat_map(|(clip, _)| clip.intersection(shape))
            .collect();
        if water_edge && !land.is_empty() {
            for i in self.water_near(bb) {
                land = land
                    .into_iter()
                    .flat_map(|s| self.water[i].difference(&s))
                    .collect();
            }
        }
        land
    }
    /// The water in the simple `shape` (m²), as `area(shape)` less the areas of its `dry_clip`
    /// reads it against `limit`, where no overlay is needed to tell: a value on the same side of
    /// `limit` as that difference. It is that very value where the whole shape is water, 0 where
    /// all of it is dry land and the grid of the overlays cannot make up `limit`, and otherwise
    /// the whole cells of open water inside the shape once they exceed `limit` by more than any
    /// overlay tolerance. `None` when only the overlay can tell (a shore runs through the shape
    /// with too little open water inside it) or the shape leaves the map (`width`).
    ///
    /// A cell no land or water edge comes within `READ_MARGIN` of lies wholly on one side, so its
    /// centre tells for all of it; a cell the outline does not come within the margin of, with
    /// its centre inside, lies wholly inside the shape. The overlays keep every vertex within a
    /// grid unit of its place (1 cm on their last retry): they give no dry land in such a cell of
    /// water, and they return a shape no shore touches as it is, less what their grid takes.
    pub(super) fn wet_reading(&self, shape: &Shape, width: f64, limit: f64) -> Option<f64> {
        let bb = g::bbox(shape);
        if shape.outer.len() < 3 || !(bb.0 >= 0.0 && bb.1 >= 0.0 && bb.2 <= width && bb.3 <= width) {
            return None;
        }
        let r = read_cell((bb.2 - bb.0).max(bb.3 - bb.1));
        let m = READ_MARGIN;
        let (i0, j0) = (((bb.0 - m) / r).floor() as i64, ((bb.1 - m) / r).floor() as i64);
        let nx = (((bb.2 + m) / r).floor() as i64 - i0 + 1) as usize;
        let ny = (((bb.3 + m) / r).floor() as i64 - j0 + 1) as usize;
        let mut cells = ReadCells { r, i0, j0, nx, ny, flags: vec![0; nx * ny] };
        // An edge within the margin of the box is in a bin the widened box meets.
        let mut shore = false;
        for i in self.edge_bins.in_box((bb.0 - m, bb.1 - m, bb.2 + m, bb.3 + m), self.edge_cell) {
            shore |= cells.mark(self.edges[i].0, self.edges[i].1, SHORE);
        }
        let rings = || std::iter::once(&shape.outer).chain(&shape.holes);
        let mut perimeter = 0.0;
        for (a, b) in rings().flat_map(|ring| ring_sides(ring)) {
            perimeter += (a.x - b.x).hypot(a.y - b.y);
            if shore {
                cells.mark(a, b, OUTLINE);
            }
        }
        // No shore in a cell the shape touches: its outline cells, then those inside it.
        let mut clear = !cells.flags.iter().any(|&f| f == SHORE | OUTLINE);
        if shore {
            // Open water that the last retry of an overlay (1 cm grid) could not bring under `limit`.
            let enough = limit + 0.02 * perimeter + 0.5;
            let (mut open, mut crossings) = (0.0, Vec::new());
            for j in 0..ny {
                let y = ((j0 + j as i64) as f64 + 0.5) * r;
                crossings.clear();
                for (a, b) in rings().flat_map(|ring| ring_sides(ring)) {
                    if (a.y > y) != (b.y > y) {
                        crossings.push((b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x);
                    }
                }
                crossings.sort_by(f64::total_cmp);
                for span in crossings.chunks_exact(2) {
                    let first = ((span[0] / r - 0.5).ceil() as i64 - i0).max(0);
                    let last = ((span[1] / r - 0.5).floor() as i64 - i0).min(nx as i64 - 1);
                    // No shore parts a run of free cells: one answer for all of them.
                    let mut run = None;
                    for i in first..=last {
                        let flag = cells.flags[j * nx + i as usize];
                        if flag & SHORE != 0 {
                            clear = false;
                            run = None;
                        } else if flag & OUTLINE == 0
                            && *run.get_or_insert_with(|| self.wet(Point { x: ((i0 + i) as f64 + 0.5) * r, y }))
                        {
                            open += r * r;
                            if open > enough {
                                return Some(open);
                            }
                        }
                    }
                }
            }
        }
        if !clear {
            return None;
        }
        // No shore in the shape or within the margin of it: all of it lies on one side. In water
        // its clip is empty; on land it comes back through one overlay with the map, one with the
        // land and one per water shape near, each within a grid unit (under 2^-26 of the extent).
        if self.wet(shape.outer[0]) {
            return Some(g::area(shape));
        }
        let trips = (2 + self.water_near(bb).len()) as f64;
        let unit = width.max(self.width) / (1u64 << 26) as f64;
        (perimeter * unit * trips + 0.02 < limit).then_some(0.0)
    }
}

/// Contour level of the raster water: the share of the four cells around a
/// cell corner that are wet. Below a quarter every wet cell lies wholly inside
/// the contour, so the smoothed shore never puts raster water on land; it
/// gives up at most 0.6 of a cell of bank.
const SHORE_LEVEL: f64 = 0.2;
/// Cells per side of a shoreline tile: bounded overlay work per union.
const SHORE_TILE: usize = 32;

/// The water of a raster-only surface as its contour at the cell scale
/// (marching squares on the cell corners). Shores, and the blocks and lots
/// clipped against them, then follow the bank instead of the raster's
/// right-angle staircase. None when vector geography exists or nothing is wet.
pub(super) fn raster_shoreline(surface: &super::Surface<'_>) -> Option<Geography> {
    let n = surface.n;
    if surface.geometry.is_some() || n == 0 || !surface.water.iter().any(|&w| w != 0) {
        return None;
    }
    let cell = surface.width / n as f64;
    let wet = |x: usize, y: usize| surface.water[y * n + x] != 0;
    // Corner (a, b) touches cells a-1..=a by b-1..=b (those inside the raster).
    let level: Vec<f64> = (0..(n + 1) * (n + 1))
        .map(|i| {
            let (a, b) = (i % (n + 1), i / (n + 1));
            let (mut count, mut total) = (0usize, 0usize);
            for y in b.saturating_sub(1)..(b + 1).min(n) {
                for x in a.saturating_sub(1)..(a + 1).min(n) {
                    total += 1;
                    count += wet(x, y) as usize;
                }
            }
            count as f64 / total as f64
        })
        .collect();
    let corner = |a: usize, b: usize| Point {
        x: a as f64 * cell,
        y: b as f64 * cell,
    };
    let mut water = vec![];
    for ty in (0..n).step_by(SHORE_TILE) {
        for tx in (0..n).step_by(SHORE_TILE) {
            let mut pieces = vec![];
            for y in ty..(ty + SHORE_TILE).min(n) {
                let mut run: Option<usize> = None;
                for x in tx..=(tx + SHORE_TILE).min(n) {
                    let corners = [(x, y), (x + 1, y), (x + 1, y + 1), (x, y + 1)];
                    let full = x < (tx + SHORE_TILE).min(n)
                        && corners
                            .iter()
                            .all(|&(a, b)| level[b * (n + 1) + a] > SHORE_LEVEL);
                    if full {
                        run.get_or_insert(x);
                        continue;
                    }
                    if let Some(start) = run.take() {
                        pieces.push(g::rectangle(
                            start as f64 * cell,
                            y as f64 * cell,
                            x as f64 * cell,
                            (y + 1) as f64 * cell,
                        ));
                    }
                    if x == (tx + SHORE_TILE).min(n) {
                        break;
                    }
                    let v = corners.map(|(a, b)| level[b * (n + 1) + a]);
                    let inside = v.map(|v| v > SHORE_LEVEL);
                    if !inside.iter().any(|&i| i) {
                        continue;
                    }
                    let p = corners.map(|(a, b)| corner(a, b));
                    let cross = |k: usize| {
                        let j = (k + 1) % 4;
                        let t = (SHORE_LEVEL - v[k]) / (v[j] - v[k]);
                        Point {
                            x: p[k].x + (p[j].x - p[k].x) * t,
                            y: p[k].y + (p[j].y - p[k].y) * t,
                        }
                    };
                    // A dry cell between two diagonal wet corners keeps them
                    // apart (a wet cell is always whole).
                    if inside[0] == inside[2] && inside[1] == inside[3] && inside[0] != inside[1] {
                        for k in (0..4).filter(|&k| inside[k]) {
                            pieces.push(Shape {
                                outer: vec![cross((k + 3) % 4), p[k], cross(k)],
                                holes: vec![],
                            });
                        }
                        continue;
                    }
                    let mut outer = vec![];
                    for k in 0..4 {
                        if inside[k] {
                            outer.push(p[k]);
                        }
                        if inside[k] != inside[(k + 1) % 4] {
                            outer.push(cross(k));
                        }
                    }
                    pieces.push(g::normalized(Shape {
                        outer,
                        holes: vec![],
                    }));
                }
            }
            if !pieces.is_empty() {
                water.extend(g::union(&pieces));
            }
        }
    }
    Some(Geography::build(
        vec![g::rectangle(0.0, 0.0, surface.width, surface.width)],
        water,
        surface.width,
    ))
}

/// Ground of a stilt settlement (catalogue `render.stilts`: lagoon and marsh
/// folk): the town stands on its shore, its centre moved to the nearest bank
/// within reach, and the shallow water within `reach` of dry land counts as
/// ground, so its walkways and houses on piles extend over the water, always
/// joined to the land. Other cultures, and a site with no shore within
/// reach, keep the ordinary ground (None).
pub(super) struct StiltGround {
    pub site: super::Site,
    water: Vec<u8>,
    height: Vec<f32>,
    inland: Point,
    reach: f64,
    water_share: f64,
    max_plans: usize,
    shore: BTreeMap<usize, Point>,
}
impl StiltGround {
    /// A dry planning mask is permission to build, not proof of water occupation.
    /// Measure the allocated homes and shift the neighbourhood about its shore
    /// anchor; retain the best feasible drawing when the shore is too narrow.
    pub fn balance(
        &self, seed: &str, first: super::Layout, physical: super::Surface<'_>,
        mut plan: impl FnMut(&super::Site) -> Result<super::Layout,String>,
        mut finish: impl FnMut(&mut super::Layout) -> Result<(),String>,
    ) -> Result<super::Layout,String> {
        let radius = (first.blocks.iter().filter(|b|b.kind == "block").map(|b|g::area(&b.shape)).sum::<f64>() / std::f64::consts::PI).sqrt().max(40.);
        let (mut lo,mut hi,mut offset) = (-self.reach.min(radius)*0.85, radius*1.5, 0.);
        let mut current = first;
        if self.max_plans == 1 {
            // One drawing: no probe (a full finish and parcel cut), only the
            // block-area share on the physical water for the shortfall note.
            current.center = self.site.center;
            let (mut area, mut wet) = (0., 0.);
            for b in current.blocks.iter().filter(|b|b.kind == "block") {
                let a = g::area(&b.shape);
                area += a;
                if physical.wet(g::interior_point(&b.shape)) { wet += a; }
            }
            let share = wet / area.max(1.);
            if (share-self.water_share).abs() > 0.1 {
                current.warnings.push(warnings::stilt_water_share(share * 100.0, self.water_share * 100.0));
            }
            return Ok(current);
        }
        let mut best: Option<(super::Layout,f64,f64)> = None;
        for attempt in 0..self.max_plans {
            // The public centre stays at the bank, shared with the programme.
            current.center = self.site.center;
            let mut probe = current.clone();
            finish(&mut probe)?;
            let parts = super::generate_parcels(seed, &[probe], &super::ParcelConfig::default())?;
            let p = &parts[0];
            let pr = p.programme.as_ref().ok_or("Stilt occupation needs a programme")?;
            let used: std::collections::HashSet<_> = pr.allocations.iter().filter(|a|
                !a.role.starts_with("open.") && !matches!(a.function.as_str(),"market"|"common"))
                .map(|a|a.parcel_id.as_str()).collect();
            let (mut lots,mut wet) = (0,0);
            for p in p.parcels.iter().filter(|p|used.contains(p.id.as_str())) {
                lots += 1;
                wet += usize::from(physical.wet(g::interior_point(p.envelope.as_ref().unwrap_or(&p.shape))));
            }
            let share = wet as f64 / lots.max(1) as f64;
            let wanted: f64 = pr.demands.iter().filter(|d|d.unit == "domesticUnits").map(|d|d.requested).sum();
            let held: f64 = pr.allocations.iter().map(|a|a.households).sum();
            let score = (share-self.water_share).abs() + 2.*(0.9-held/wanted.max(1.)).max(0.);
            if best.as_ref().is_none_or(|b|score < b.1) { best = Some((current.clone(),score,share)); }
            if (share-self.water_share).abs() <= 0.1 && held >= wanted*0.9 { break; }
            if attempt+1 == self.max_plans { break; }
            if share < self.water_share-0.1 { hi = offset; } else { lo = offset; }
            offset = if share < self.water_share {lo} else {hi};
            let mut site = self.site.clone();
            site.center = Point { x:site.center.x+self.inland.x*offset, y:site.center.y+self.inland.y*offset };
            while self.surface(physical).wet(site.center) && offset.abs()>physical.width/physical.n as f64 {
                offset *= 0.8;
                site.center = Point{x:self.site.center.x+self.inland.x*offset,y:self.site.center.y+self.inland.y*offset};
            }
            if self.surface(physical).wet(site.center) {break;}
            current = plan(&site)?;
        }
        let (mut layout,_,share) = best.unwrap();
        if (share-self.water_share).abs() > 0.1 {
            layout.warnings.push(warnings::stilt_water_share(share * 100.0, self.water_share * 100.0));
        }
        Ok(layout)
    }
    /// The raster ground with the stilt water dry (the vector geography, if
    /// any, is replaced by this raster, which samples it). For
    /// `generate_quarters`, plan and programme alike (OPUS_CITY.md request).
    pub fn surface<'a>(&'a self, s: super::Surface<'a>) -> super::Surface<'a> {
        super::Surface {
            geometry: None,
            water: &self.water,
            height: &self.height,
            interpolation: super::HeightInterpolation::Bilinear,
            ..s
        }
    }
    /// Shallow-water streets stand on decks too; the planning mask alone
    /// must not export them as roads on dry ground. Existing crossings stay intact.
    pub fn walkways(&self, streets: &mut Vec<super::Street>, physical: super::Surface<'_>) {
        let planning = self.surface(physical);
        let mut out = vec![];
        for s in std::mem::take(streets) {
            if s.path.len() < 2 || matches!(s.role.as_str(), "bridge" | "ford" | "causeway" | "quay" | "pier" | "mole" | "landing") {
                out.push(s);
                continue;
            }
            let mut runs: Vec<super::Street> = vec![];
            let at = |a: Point, b: Point, t: f64| Point { x:a.x+(b.x-a.x)*t, y:a.y+(b.y-a.y)*t };
            for (i,w) in s.path.windows(2).enumerate() {
                let wet = super::routing::water_intervals(physical,w[0],w[1]);
                let mut cuts = vec![0.,1.];
                cuts.extend(wet.iter().flat_map(|&(a,b)| [a,b]));
                cuts.sort_by(f64::total_cmp);
                cuts.dedup_by(|a,b| (*a-*b).abs() < 1e-9);
                for t in cuts.windows(2) {
                    let mid = at(w[0],w[1],(t[0]+t[1])*0.5);
                    let deck = physical.wet(mid) && !planning.wet(mid);
                    // A boardwalk is a timber pier platform, often with only
                    // one dry end. Bridge recovery requires two opposite banks.
                    let regional = s.rank == 0 || matches!(s.role.as_str(), "regional" | "road" | "outbound");
                    let role = if deck && !regional { "boardwalk" } else if deck { "pier" } else { &s.role };
                    let width = s.widths.get(i).or(s.widths.first()).copied().unwrap_or(3.);
                    let width = if deck && !regional { width.min(3.) } else { width };
                    let (a,b) = (at(w[0],w[1],t[0]),at(w[0],w[1],t[1]));
                    if let Some(run) = runs.last_mut().filter(|r| r.role == role) {
                        run.path.push(b);
                        run.widths.push(width);
                    } else {
                        runs.push(super::Street { path:vec![a,b], widths:vec![width;2], rank:s.rank, role:role.into() });
                    }
                }
            }
            if runs.iter().all(|r| r.role == s.role) { out.push(s); }
            else { out.extend(runs); }
        }
        *streets = out;
        self.land_links(streets,physical);
    }
    pub fn land_links(&self, streets:&mut Vec<super::Street>, physical:super::Surface<'_>) {
        let cell = physical.width/physical.n as f64;
        let key = |p:Point| ((p.x*10.).round() as i64,(p.y*10.).round() as i64);
        let mut edges: BTreeMap<_,Vec<_>> = BTreeMap::new();
        let mut points = BTreeMap::new();
        for s in streets.iter() { for w in s.path.windows(2) {
            let (a,b) = (key(w[0]),key(w[1]));
            edges.entry(a).or_default().push(b); edges.entry(b).or_default().push(a);
            points.insert(a,w[0]); points.insert(b,w[1]);
        }}
        let mut seen = BTreeSet::new();
        for &root in edges.keys() {
            if !seen.insert(root) { continue; }
            let mut queue = vec![root]; let mut component = vec![]; let mut dry = false;
            while let Some(k) = queue.pop() {
                let p = points[&k]; dry |= !physical.wet(p); component.push(p);
                for &q in &edges[&k] { if seen.insert(q) { queue.push(q); } }
            }
            if dry { continue; }
            let planning = self.surface(physical);
            let mut best: Option<(f64,Vec<Point>)> = None;
            for p in component {
                let mut path=vec![p];let mut at=p;let mut length=0.;
                for _ in 0..=(self.reach/cell).ceil() as usize+2 {
                    let i=(at.x/cell).floor() as usize;let j=(at.y/cell).floor() as usize;
                    let Some(&next)=self.shore.get(&(j*physical.n+i)) else {break;};
                    length+=(at.x-next.x).hypot(at.y-next.y);path.push(next);at=next;
                    if !physical.wet(at) {break;}
                }
                if physical.wet(at) || planning.wet(p) || best.as_ref().is_some_and(|b|length>=b.0) {continue;}
                best=Some((length,path));
            }
            if let Some((_,path)) = best {
                let mut simple=vec![path[0]];
                for w in path.windows(3) {
                    let cross=(w[1].x-w[0].x)*(w[2].y-w[1].y)-(w[1].y-w[0].y)*(w[2].x-w[1].x);
                    if cross.abs()>1e-6 {simple.push(w[1]);}
                }
                simple.push(*path.last().unwrap());
                streets.push(super::Street{widths:vec![2.4;simple.len()],path:simple,rank:3,role:"pier".into()});
            }
        }
    }
}
/// Default retained by the synthetic shoreline contract.
#[cfg(test)]
fn stilt_reach(radius: f64) -> f64 {
    (0.5 * radius).clamp(40.0, 100.0)
}
pub(super) fn stilt_ground(
    site: &super::Site,
    culture: &str,
    surface: super::Surface<'_>,
) -> Option<StiltGround> {
    if super::catalogue()["cultures"][culture]["render"]["stilts"].as_bool() != Some(true)
        || surface.n < 2
    {
        return None;
    }
    let n = surface.n as i64;
    let cell = surface.width / surface.n as f64;
    let centre = |i: i64, j: i64| Point {
        x: (i as f64 + 0.5) * cell,
        y: (j as f64 + 0.5) * cell,
    };
    let at = |p: Point| ((p.x / cell).floor() as i64, (p.y / cell).floor() as i64);
    let dist = |a: Point, b: Point| (a.x - b.x).hypot(a.y - b.y);
    // The nearest water within reach of the site (two radii, at least 400 m).
    let search = (2.0 * site.radius).max(400.0);
    let (ci, cj) = at(site.center);
    let r = (search / cell).ceil() as i64;
    let mut best: Option<(f64, Point)> = None;
    for j in (cj - r).max(0)..=(cj + r).min(n - 1) {
        for i in (ci - r).max(0)..=(ci + r).min(n - 1) {
            let q = centre(i, j);
            let d = dist(q, site.center);
            if d <= search && best.is_none_or(|b| d < b.0) && surface.wet(q) != surface.wet(site.center) {
                best = Some((d, q));
            }
        }
    }
    let (d, other) = best?;
    let (water, land) = if surface.wet(site.center) { (site.center,other) } else { (other,site.center) };
    let toward = Point {
        x: (land.x - water.x) / d.max(1e-9),
        y: (land.y - water.y) / d.max(1e-9),
    };
    let bank = (0..=(d / 0.5) as usize)
        .map(|k| Point {
            x: water.x + toward.x * 0.5 * k as f64,
            y: water.y + toward.y * 0.5 * k as f64,
        })
        .find(|&q| !surface.wet(q))?;
    // Wet cells within reach of a dry cell (8-neighbour rings, a window of
    // the town around the bank) become ground; the rest keeps its water.
    let model = &super::catalogue()["cultures"][culture]["render"]["stiltShore"];
    let reach = (0.5*site.radius).clamp(40.,model["reachM"].as_f64().unwrap_or(100.));
    let max_depth = model["maxDepthM"].as_f64().unwrap_or(4.);
    let water_share = model["waterShare"].as_f64().unwrap_or(0.4).clamp(0.1,0.8);
    let max_plans = model["plans"].as_u64().unwrap_or(1).clamp(1,2) as usize;
    // Culture data `seaward` (0..0.9 of the band): the town is drawn around a
    // centre this far out on the piles, so more of it stands over the water.
    let seaward = model["seaward"].as_f64().unwrap_or(0.).clamp(0.,0.9);
    let (bi, bj) = at(bank);
    // Growth can follow imported roads beyond the nearest tributary. The same
    // shore rule must cover the complete settlement catchment, not one bank.
    let wr = ((3.0 * site.radius + reach) / cell).ceil() as i64;
    let (i0, j0) = ((bi - wr).max(0), (bj - wr).max(0));
    let (i1, j1) = ((bi + wr).min(n - 1), (bj + wr).min(n - 1));
    let side = (i1 - i0 + 1) as usize;
    let rows = (j1 - j0 + 1) as usize;
    let mut wet = vec![false; side * rows];
    let mut frontier = std::collections::BinaryHeap::new();
    let mut distance = vec![f64::INFINITY; side*rows];
    let mut bank_z = vec![0.; side*rows];
    let mut roots = vec![0;side*rows];
    for j in 0..rows {
        for i in 0..side {
            let k = j*side+i;
            let p = centre(i0+i as i64,j0+j as i64);
            wet[k] = surface.wet(p);
        }
    }
    for j in 0..rows { for i in 0..side {
        let k=j*side+i;
        if wet[k] {continue;}
        let boundary=(j.saturating_sub(1)..=(j+1).min(rows-1)).any(|y|
            (i.saturating_sub(1)..=(i+1).min(side-1)).any(|x|wet[y*side+x]));
        if boundary {
            distance[k]=0.;bank_z[k]=surface.height_at(centre(i0+i as i64,j0+j as i64));roots[k]=k;
            frontier.push(std::cmp::Reverse((0_u64,k)));
        }
    }}
    // Metric distance, not square dilation; deep water stops propagation.
    while let Some(std::cmp::Reverse((bits,k))) = frontier.pop() {
        let d = f64::from_bits(bits);
        if d > distance[k] { continue; }
        let (i,j) = (k%side,k/side);
        for (di,dj) in [(-1_i64,-1_i64),(0,-1),(1,-1),(-1,0),(1,0),(-1,1),(0,1),(1,1)] {
            let (x,y) = (i as i64+di,j as i64+dj);
            if x<0 || y<0 || x>=side as i64 || y>=rows as i64 { continue; }
            let q = y as usize*side+x as usize;
            let next = d+cell*if di!=0 && dj!=0 { std::f64::consts::SQRT_2 } else { 1. };
            if !wet[q] || next>reach || next>=distance[q] { continue; }
            let p = centre(i0+x,j0+y);
            // A stilt neighbourhood may occupy shallow shore water, but a flowing channel
            // remains an obstacle. Without this, an unincised imported river looks like
            // shallow ground and the shore dilation can make its entire width buildable.
            if surface.classify_water(p) == 3 { continue; }
            if bank_z[k]-surface.height_at(p)>max_depth { continue; }
            distance[q] = next; bank_z[q] = bank_z[k];
            roots[q] = k;
            frontier.push(std::cmp::Reverse((next.to_bits(),q)));
        }
    }
    let mut water_mask = surface.water.to_vec();
    // The stilt override shares the planning water grid. Preserve that shape while
    // sampling its elevations from the finer physical surface at cell centres.
    let mut height = if surface.height_resolution() == surface.n
        && matches!(surface.interpolation, super::HeightInterpolation::Bilinear) {
        surface.height.to_vec()
    } else {
        (0..surface.n * surface.n).map(|g| {
            surface.height_at(centre((g % surface.n) as i64, (g / surface.n) as i64)) as f32
        }).collect()
    };
    let mut shore = BTreeMap::new();
    let mut bands=[(0_usize,0_usize);4];
    for j in 0..rows {
        for i in 0..side {
            let g = (j0 as usize + j) * surface.n + i0 as usize + i;
            let k = j*side+i;
            let band=((j0 as usize+j)*4/surface.n).min(3);
            bands[band].0+=usize::from(wet[k]);
            if wet[k] && distance[k].is_finite() {
                bands[band].1+=1;
                shore.insert(g,centre(i0+(roots[k]%side) as i64,j0+(roots[k]/side) as i64));
                // Walkways use the bank/deck grade, never the submerged bed.
                // Exported building requests still receive the physical surface.
                height[g]=bank_z[k] as f32;
            }
            water_mask[g] = if wet[j * side + i] && !distance[j * side + i].is_finite() {
                water_mask[g].max(1)
            } else {
                0
            };
        }
    }
    if std::env::var_os("URBAN_PROFILE").is_some() {eprintln!("stilt.shore wet/admitted by latitude: {bands:?}");}
    // The seaward centre must stay on admitted ground (dry in the planning mask).
    let mut anchor = bank;
    let mut out = seaward * reach;
    while out > cell {
        let q = Point { x: bank.x - toward.x * out, y: bank.y - toward.y * out };
        let (qi, qj) = at(q);
        if qi >= 0 && qj >= 0 && qi < n && qj < n && water_mask[(qj * n + qi) as usize] == 0 { anchor = q; break; }
        out *= 0.8;
    }
    Some(StiltGround {
        site: super::Site {
            center: anchor,
            ..site.clone()
        },
        water: water_mask,
        height,
        inland: toward,
        reach, water_share, max_plans, shore,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prepared_geography_clip_preserves_piece_and_ring_order() {
        let mut west = g::rectangle(-20.0, -0.0, 70.0, 120.0);
        west.outer.insert(1, Point { x: 22.0, y: -0.0 });
        west.holes.push(g::rectangle(4.0, 28.0, 12.0, 41.0).outer);
        let land = vec![west, g::rectangle(82.0, 0.0, 170.0, 100.0)];
        let mut lake = g::rectangle(92.0, 30.0, 132.0, 150.0);
        lake.holes.push(g::rectangle(101.0, 39.0, 108.0, 52.0).outer);
        let water = vec![g::rectangle(46.0, -10.0, 54.0, 140.0), lake];
        let geography = Geography::build(land.clone(), water.clone(), 180.0);
        let mut outline = g::rectangle(-0.0, 0.0, 155.0, 85.0);
        outline.holes.push(g::rectangle(17.0, 35.0, 28.0, 46.0).outer);
        let mut rotated = outline.clone();
        rotated.outer.rotate_left(1);
        rotated.holes[0].reverse();
        let bits = |shapes: &[Shape]| {
            shapes
                .iter()
                .map(|shape| ClipMemo::key(shape).unwrap())
                .collect::<Vec<_>>()
        };

        let eastern_outline = g::rectangle(60.0, 15.0, 180.0, 110.0);
        for shape in [&outline, &rotated, &eastern_outline] {
            let bounds = g::bbox(shape);
            assert!(geography.has_edge_in(bounds));
            let mut expected: Vec<_> = land
                .iter()
                .filter(|land| g::boxes_meet(g::bbox(land), bounds))
                .flat_map(|land| g::intersection(shape, land))
                .collect();
            for i in geography.water_near(bounds) {
                expected = expected
                    .iter()
                    .flat_map(|part| g::difference(part, &water[i]))
                    .collect();
            }
            assert!(expected.len() > 1);
            assert_eq!(
                bits(&geography.clip_with_edges(shape, bounds)),
                bits(&expected)
            );
        }
    }

    #[test]
    fn clipped_shape_memo_keeps_exact_rings_and_geography() {
        let land = g::rectangle(0.0, 0.0, 128.0, 128.0);
        let east = Geography::build(vec![land.clone()], vec![g::rectangle(60.0, 0.0, 79.0, 128.0)], 128.0);
        let west = Geography::build(vec![land], vec![g::rectangle(25.0, 0.0, 37.0, 128.0)], 128.0);
        let mut outline = g::rectangle(1.0, -0.0, 100.0, 100.0);
        outline.outer[0].y = -0.0;
        outline.holes.push(g::rectangle(12.0, 17.0, 19.0, 22.0).outer);
        let mut flipped = outline.clone();
        flipped.outer.rotate_left(1);
        flipped.holes[0].reverse();
        let mut other_sign = outline.clone();
        other_sign.outer[0].y = 0.0;
        assert_ne!(ClipMemo::key(&outline), ClipMemo::key(&flipped));
        assert_ne!(ClipMemo::key(&outline), ClipMemo::key(&other_sign));

        let request = |geography: &Geography, shape: &Shape| {
            let bounds = g::bbox(shape);
            assert!(geography.has_edge_in(bounds));
            let exact = || geography.clip_with_edges(shape, bounds);
            let bits = |shapes: &[Shape]| shapes.iter().map(ClipMemo::key).collect::<Vec<_>>();
            let expected = bits(&exact());
            let miss = geography.clip_memo.clip(shape, exact);
            let hit = geography.clip_memo.clip(shape, exact);
            assert_eq!(bits(&miss), expected);
            assert_eq!(bits(&hit), expected);
            expected
        };
        let a = request(&east, &outline);
        let b = request(&west, &outline);
        assert_ne!(a, b);
        request(&east, &flipped);
        request(&east, &other_sign);
        let cache = east.clip_memo.0.lock().unwrap();
        assert_eq!(cache.as_ref().unwrap().hits, 3);
        assert_eq!(cache.as_ref().unwrap().misses, 3);
    }
    use crate::urban::{Surface, routing};

    #[test]
    fn dense_bins_match_tree_keys_and_candidate_order() {
        let original: BTreeMap<_, _> = (-4..5)
            .flat_map(|x| (5..13).map(move |y| ((x, y), vec![1, 4, 19])))
            .filter(|&(key, _)| key != (0, 7))
            .collect();
        let dense = Bins::new(original.clone());
        assert!(matches!(dense, Bins::Dense { .. }));
        for x in [i64::MIN, -5, -4, 0, 4, 5, i64::MAX] {
            for y in [i64::MIN, 4, 5, 7, 12, 13, i64::MAX] {
                assert_eq!(dense.get((x, y)), original.get(&(x, y)).map(Vec::as_slice));
            }
        }
        let small = BTreeMap::from([((0, 0), vec![0])]);
        assert!(matches!(Bins::new(small), Bins::Sparse(_)));
        let spread = (0..64).map(|x| ((x * 10, x * 10), vec![0])).collect();
        assert!(matches!(Bins::new(spread), Bins::Sparse(_)));
    }

    #[test]
    fn binned_exact_wet_matches_full_scan_at_polygon_boundaries() {
        let mut west = g::rectangle(-2.0, 0.0, 45.0, 64.0);
        west.holes.push(g::rectangle(32.0, 34.0, 41.0, 48.0).outer);
        let mut basin = g::rectangle(-3.0, 1.0, 58.0, 58.0);
        basin.holes.push(g::rectangle(8.0, 10.0, 24.0, 28.0).outer);
        let geography = Geography::build(
            vec![west, g::rectangle(52.0, -1.0, 64.0, 64.0)],
            vec![basin, g::rectangle(20.0, 12.0, 35.0, 33.0)],
            64.0,
        );
        assert!(matches!(geography.land_bins, Some(Bins::Dense { .. })));
        assert!(matches!(geography.water_bins, Bins::Dense { .. }));
        for ix in -4..=65 {
            for iy in -1..=65 {
                let (x, y) = (ix as f64, iy as f64);
                for p in [
                    Point { x: x.next_down(), y: y.next_up() },
                    Point { x, y },
                    Point { x: x.next_up(), y: y.next_down() },
                ] {
                    let wet = !geography.land_index.iter().any(|s| s.contains(p))
                        || geography.water_index.iter().any(|s| s.contains(p));
                    assert_eq!(geography.exact_wet(p), wet, "{p:?}");
                }
            }
        }
        assert_eq!(geography.water_near((20.0, 12.0, 20.0, 12.0)), BTreeSet::from([0, 1]));
    }

    #[test]
    fn clip_checks_a_diagonal_shore_before_overlay() {
        let mut lake = g::rectangle(8.0, 8.0, 120.0, 120.0);
        let p = |x, y| Point { x, y };
        lake.holes.push(vec![p(20.0, 100.0), p(100.0, 20.0), p(20.0, 20.0)]);
        let geography = Geography::build(
            vec![g::rectangle(0.0, 0.0, 75.0, 128.0)],
            vec![lake],
            128.0,
        );
        let mut dry = g::rectangle(32.0, 34.0, 40.0, 42.0);
        dry.outer.rotate_left(1);
        dry.holes.push(g::rectangle(34.0, 36.0, 36.0, 38.0).outer);
        assert!(geography.has_edge_in(g::bbox(&dry)));
        let pieces = geography.clip(&dry);
        assert_eq!(pieces.len(), 1);
        assert_eq!(ClipMemo::key(&pieces[0]), ClipMemo::key(&dry));

        // The land boundary crosses the box, but the lake covers both sides.
        let wet = g::rectangle(70.0, 70.0, 80.0, 80.0);
        assert!(geography.has_edge_in(g::bbox(&wet)));
        assert!(geography.clip(&wet).is_empty());

        let crossing = g::rectangle(50.0, 60.0, 65.0, 68.0);
        let clipped_area = geography.clip(&crossing).iter().map(g::area).sum::<f64>();
        assert!((clipped_area - 48.0).abs() < 1e-4);
    }

    #[test]
    fn wet_box_certificate_excludes_islands_and_shores() {
        let mut basin = g::rectangle(40.0, 20.0, 100.0, 110.0);
        basin.holes.push(g::rectangle(65.0, 45.0, 80.0, 60.0).outer);
        let geography = Geography::build(vec![g::rectangle(0.0, 0.0, 128.0, 128.0)], vec![basin], 128.0);
        let p = |x, y| Point { x, y };
        assert!(geography.wet_box(p(45.0, 25.0), p(60.0, 65.0)));
        assert!(!geography.wet_box(p(60.0, 40.0), p(90.0, 65.0)));
        assert!(!geography.wet_box(p(67.0, 47.0), p(78.0, 58.0)));
        assert!(!geography.wet_box(p(40.0, 25.0), p(60.0, 45.0)));
        assert!(!geography.wet_box(p(20.0, 25.0), p(30.0, 45.0)));
        assert!(geography.dry_box(p(20.0, 25.0), p(30.0, 45.0)));
        assert!(geography.dry_box(p(67.0, 47.0), p(78.0, 58.0)));
        assert!(!geography.dry_box(p(30.0, 25.0), p(60.0, 45.0)));
        assert!(!geography.dry_box(p(45.0, 25.0), p(60.0, 65.0)));
        assert!(!geography.dry_box(p(-1.0, 25.0), p(30.0, 45.0)));
    }

    #[test]
    fn segment_dry_handles_single_and_multiple_bins_and_many_cuts() {
        let water = (0..8).map(|i| {
            let x = 30.125 + i as f64 * 0.125;
            g::rectangle(x, 16.0, x + 0.03125, 64.0)
        }).collect();
        let geography = Geography::build(
            vec![g::rectangle(0.0, 0.0, 128.0, 128.0)],
            water,
            128.0,
        );
        let p = |x, y| Point { x, y };
        for (a, b, dry) in [
            (p(27.0, 14.0), p(34.0, 14.0), true),
            (p(30.0, 41.0), p(30.0625, 41.0625), true),
            (p(30.0, 41.0), p(30.1875, 41.0), false),
            (p(30.0, 41.0), p(31.25, 41.0), false),
            (p(20.0, 41.0), p(80.0, 41.0), false),
            (p(27.0, 64.0), p(34.0, 64.0), true),
        ] {
            assert_eq!(geography.segment_dry(a, b), dry, "{a:?} to {b:?}");
            assert_eq!(geography.segment_dry(b, a), dry, "{b:?} to {a:?}");
        }
    }

    #[test]
    fn coast_review_shore_band_limits_distance_depth_and_reconnects_offshore_decks() {
        let n=200;let width=1000.;let cell=width/n as f64;
        let water=(0..n*n).map(|k|u8::from(k%n>=100)).collect::<Vec<_>>();
        let height=(0..n*n).map(|k|if k%n>=112 {-20.} else {0.}).collect::<Vec<_>>();
        let surface=Surface{geometry:None,width,n,height:&height,water:&water, interpolation: Default::default(),};
        for culture in ["stilt-town","lizardfolk-swamp","merfolk-tidal"] {
            let site=super::super::Site{key:"shore".into(),name:String::new(),population:10000,culture:culture.into(),center:Point{x:520.,y:500.},radius:700., neighbours: Vec::new()};
            let ground=stilt_ground(&site,culture,surface).unwrap();
            let planning=ground.surface(surface);
            assert!(!planning.wet(Point{x:530.,y:500.}));
            assert!(planning.wet(Point{x:570.,y:500.}),"deep water stays unavailable");
            for k in 0..n*n {if water[k]!=0 && ground.water[k]==0 {assert!((k%n) as f64*cell-500.<ground.reach+cell);}}
            let mut streets=vec![super::super::Street{path:vec![Point{x:530.,y:490.},Point{x:530.,y:510.}],widths:vec![3.;2],rank:3,role:"street".into()}];
            ground.walkways(&mut streets,surface);
            assert!(streets.iter().any(|s|s.role=="pier" && s.path.iter().any(|&p|!surface.wet(p))),"offshore component needs a land landing");
        }
        let river=(0..n*n).map(|k|u8::from((100..112).contains(&(k%n)))).collect::<Vec<_>>();
        let bed=river.iter().map(|&w|if w!=0 {-8.} else {0.}).collect::<Vec<_>>();
        let surface=Surface{height:&bed,water:&river,..surface};
        let site=super::super::Site{key:"river".into(),name:String::new(),population:10000,culture:"lizardfolk-swamp".into(),center:Point{x:490.,y:500.},radius:700., neighbours: Vec::new()};
        let swamp=stilt_ground(&site,&site.culture,surface).unwrap();
        assert!(!swamp.surface(surface).wet(Point{x:530.,y:500.}),"a river inside the cultural distance/depth limits remains buildable across its channel");
        assert_eq!(swamp.surface(surface).height_at(Point{x:530.,y:500.}),0.,"planning follows the deck, not the river bed");
        assert_eq!(surface.height_at(Point{x:530.,y:500.}),-8.,"physical foundation evidence stays intact");
        let mut streets=vec![super::super::Street{path:vec![Point{x:480.,y:500.},Point{x:580.,y:500.}],widths:vec![3.;2],rank:3,role:"street".into()}];
        swamp.walkways(&mut streets,surface);
        super::super::network::bridge_water_on_ground(&mut streets,swamp.surface(surface),surface,0.12);
        assert!(streets.iter().any(|s|s.role=="boardwalk"),"an inhabited water neighbourhood is not a redundant bank-to-bank bridge");
    }
    #[test]
    fn vector_coast_and_thin_river_override_coarse_cells_without_stair_steps() {
        let land = vec![
            Point { x: 0.0, y: 400.0 },
            Point { x: 800.0, y: 200.0 },
            Point { x: 800.0, y: 800.0 },
            Point { x: 0.0, y: 800.0 },
        ];
        let river = g::rectangle(313.0, 450.0, 315.0, 780.0).outer;
        let geometry = Geography::new(
            VectorGeography {
                springs: vec![],
                land: vec![land],
                water: vec![vec![river]],
            },
            800.0,
        )
        .unwrap();
        let h = vec![20.0; 16 * 16];
        let water = vec![0; h.len()];
        let surface = Surface {
            geometry: Some(&geometry),
            width: 800.0,
            n: 16,
            height: &h,
            water: &water,
            interpolation: Default::default(),
        };
        let clipped = g::dry_clip(&surface, &g::rectangle(100.0, 100.0, 700.0, 420.0));
        assert_eq!(clipped.len(), 1);
        assert!(clipped[0].outer.len() <= 5);
        assert!(
            clipped[0]
                .outer
                .iter()
                .any(|p| (p.x - 100.0).abs() < 1e-6 && (p.y - 375.0).abs() < 1e-6)
        );
        assert!(!routing::segment_clear(
            surface,
            Point { x: 100.0, y: 600.0 },
            Point { x: 700.0, y: 600.0 },
            0.12
        ));
        assert!(routing::segment_clear(
            surface,
            Point { x: 400.0, y: 600.0 },
            Point { x: 700.0, y: 600.0 },
            0.12
        ));
    }
    /// Right-angle vertices whose neighbour along a short edge is one too:
    /// the raster staircase, not the isolated corners of a clipping box.
    fn staircase(ring: &[Point], short: f64) -> usize {
        let n = ring.len();
        let right = |i: usize| {
            let (a, b, c) = (ring[(i + n - 1) % n], ring[i], ring[(i + 1) % n]);
            let axial = |p: Point, q: Point| (p.x - q.x).abs() < 1e-6 || (p.y - q.y).abs() < 1e-6;
            axial(a, b)
                && axial(b, c)
                && ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)).abs() < 1e-6
        };
        (0..n)
            .filter(|&i| {
                right(i)
                    && right((i + 1) % n)
                    && (ring[i].x - ring[(i + 1) % n].x).hypot(ring[i].y - ring[(i + 1) % n].y)
                        < short
            })
            .count()
    }
    /// A raster-only river crossing a block diagonally: the block is clipped
    /// along the contour of the water mask, not its cell staircase, and the
    /// contour holds every wet cell while giving up less than a cell of bank.
    #[test]
    fn raster_water_clips_along_its_contour_not_its_cell_staircase() {
        let (n, width) = (64, 640.0);
        let cell = width / n as f64;
        let water: Vec<u8> = (0..n * n)
            .map(|i| u8::from(((i % n) as i64 - (i / n) as i64 / 2 - 16).abs() <= 1))
            .collect();
        let h = vec![10.0; n * n];
        let raster = Surface {
            geometry: None,
            width,
            n,
            height: &h,
            water: &water,
            interpolation: Default::default(),
        };
        let block = g::rectangle(100.0, 100.0, 540.0, 540.0);
        let stairs = |shapes: &[Shape]| {
            shapes
                .iter()
                .flat_map(|s| std::iter::once(&s.outer).chain(&s.holes))
                .map(|r| staircase(r, cell * 2.5))
                .sum::<usize>()
        };
        assert!(stairs(&g::dry_clip(&raster, &block)) > 20);
        let shoreline = raster_shoreline(&raster).unwrap();
        let surface = shoreline.surface(raster);
        let clipped = g::dry_clip(&surface, &block);
        assert_eq!(stairs(&clipped), 0);
        for i in 0..n * n {
            let (x, y) = ((i % n) as f64 * cell, (i / n) as f64 * cell);
            let wet = water[i] != 0;
            for (dx, dy) in [
                (0.01, 0.01),
                (0.99, 0.01),
                (0.5, 0.5),
                (0.01, 0.99),
                (0.99, 0.99),
            ] {
                let p = Point {
                    x: x + dx * cell,
                    y: y + dy * cell,
                };
                if wet {
                    assert!(surface.wet(p), "raster water on land at {p:?}");
                    assert!(!clipped.iter().any(|s| g::contains(s, p)));
                }
            }
            // A dry cell with no wet neighbour keeps all of its ground.
            let (cx, cy) = (i % n, i / n);
            let near = (cx.saturating_sub(1)..(cx + 2).min(n))
                .any(|x| (cy.saturating_sub(1)..(cy + 2).min(n)).any(|y| water[y * n + x] != 0));
            if !wet && !near {
                assert!(!surface.wet(Point {
                    x: x + cell * 0.5,
                    y: y + cell * 0.5
                }));
            }
        }
        // Both banks of a 490 m reach give up less than a cell each.
        let area = |shapes: &[Shape]| shapes.iter().map(g::area).sum::<f64>();
        let lost = area(&g::dry_clip(&raster, &block)) - area(&clipped);
        assert!(lost > 0.0 && lost < 2.0 * 490.0 * cell, "bank lost {lost}");
    }
    /// A stilt town moves to its shore and builds over the water within
    /// reach of the land; deeper water and other cultures keep their ground.
    #[test]
    fn a_stilt_town_stands_on_its_shore_over_shallow_water() {
        let n = 200;
        let cell = 1000.0 / n as f64;
        let height = vec![0.0; n * n];
        let water: Vec<u8> = (0..n * n)
            .map(|k| u8::from(((k % n) as f64 + 0.5) * cell > 600.0))
            .collect();
        let surface = Surface {
            geometry: None,
            width: 1000.0,
            n,
            height: &height,
            water: &water,
            interpolation: Default::default(),
        };
        let site = crate::urban::Site {
            key: "stilts".into(),
            name: String::new(),
            population: 2000,
            culture: "stilt-town".into(),
            center: Point { x: 400.0, y: 500.0 },
            radius: 120.0,
            neighbours: Vec::new(),
        };
        let ground = stilt_ground(&site, "stilt-town", surface).unwrap();
        assert!(
            (ground.site.center.x - 600.0).abs() <= cell
                && (ground.site.center.y - 500.0).abs() <= cell
        );
        let s = ground.surface(surface);
        let reach = stilt_reach(site.radius);
        assert!(!s.wet(Point {
            x: 600.0 + reach - 2.0 * cell,
            y: 500.0
        }));
        assert!(s.wet(Point {
            x: 600.0 + reach + 2.0 * cell,
            y: 500.0
        }));
        assert!(stilt_ground(&site, "european-organic", surface).is_none());
    }
    /// A U-shaped channel with an island. Where `wet_reading` answers, it answers what the clip
    /// tells against the limit (in open water, on plain land, across a shore with open water
    /// inside); a shape along a shore, or within the margin of one, is left to the clip.
    #[test]
    fn wet_reading_agrees_with_the_clip_on_a_channel_with_an_island() {
        let p = |x: f64, y: f64| Point { x, y };
        let channel = vec![
            p(100.0, 100.0), p(700.0, 100.0), p(700.0, 600.0), p(600.0, 600.0),
            p(600.0, 200.0), p(200.0, 200.0), p(200.0, 600.0), p(100.0, 600.0),
        ];
        let island = g::rectangle(380.0, 130.0, 420.0, 170.0).outer;
        let geometry = Geography::new(
            VectorGeography {
                springs: vec![],
                land: vec![g::rectangle(0.0, 0.0, 800.0, 800.0).outer],
                water: vec![vec![channel, island]],
            },
            800.0,
        )
        .unwrap();
        let h = vec![20.0; 16 * 16];
        let water = vec![0; h.len()];
        let surface = Surface {
            geometry: Some(&geometry),
            width: 800.0,
            n: 16,
            height: &h,
            water: &water,
            interpolation: Default::default(),
        };
        let clipped = |s: &Shape| g::area(s) - g::dry_clip(&surface, s).iter().map(g::area).sum::<f64>();
        let read = |s: &Shape| g::wet_reading(&surface, s, 1.0);
        // The reading expected: above the limit, under it, or none (left to the clip).
        let pocket = Shape { outer: vec![p(60.0, 400.0), p(240.0, 370.0), p(240.0, 430.0)], holes: vec![] };
        let cases = [
            ("open water", g::rectangle(300.0, 120.0, 340.0, 160.0), Some(true)),
            ("plain land", g::rectangle(350.0, 300.0, 450.0, 400.0), Some(false)),
            ("the island", g::rectangle(390.0, 140.0, 410.0, 160.0), Some(false)),
            ("across a shore", g::rectangle(150.0, 300.0, 250.0, 340.0), Some(true)),
            ("round the island", g::rectangle(360.0, 110.0, 440.0, 190.0), Some(true)),
            ("a pocket across the channel", pocket, Some(true)),
            ("land within the margin of a shore", g::rectangle(200.02, 300.0, 260.0, 340.0), None),
            ("a sliver of water along a shore", g::rectangle(199.5, 300.0, 260.0, 340.0), None),
        ];
        for (name, shape, expected) in &cases {
            let (fast, slow) = (read(shape), clipped(shape));
            assert_eq!(fast.map(|v| v >= 1.0), *expected, "{name}: {fast:?} against {slow}");
            if let Some(v) = fast {
                assert_eq!(v < 1.0, slow < 1.0, "{name}: {v} against {slow}");
            }
        }
        // All water: the very value of the clip. The two shapes left to it differ by their sliver.
        assert_eq!(read(&cases[0].1), Some(clipped(&cases[0].1)));
        assert!(clipped(&cases[6].1) < 1.0 && clipped(&cases[7].1) > 1.0);
    }
}
