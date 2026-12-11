//! Geometry and placement of the special land classes (docs/LANDUSE_BY_BIOME_CULTURE_DESIGN.md, LU-3 and LU-4).
//!
//! - `place`: after the crop budget, raster cells of the base classes become the site-bound special classes by the
//!   culture of the place, what the climate zone allows and the site: hillside terraces, lowland paddies, oasis palm
//!   gardens, irrigated huertas, reed beds and the underground fungal groves, lichen grazing and cave fishponds.
//! - `contour_fields`: a terrace, paddy or fishpond parcel cut into contour bands (terraces) or level basins (paddies,
//!   ponds), with risers and bunds as lines. Sizes in metres, independent of the map cell.
//! - `swidden`: forest holes of 1–4 ha at varied stages, cut out of the forest areas.
//! - `drove_tracks`: transhumance and herding tracks from the summer pastures (lichen caverns underground) down the
//!   travel cost to the farmland or a road.
//! - `finish`: row direction and spacing of the orchard-like classes, stages of the fungal groves.
use super::{
    boolean::{self as bo, InsideTest, Op},
    diversity::{Site, share_noise},
    fields::clip_line,
    geom::*,
    raster::{self, D8, idx},
    *,
};
use std::{
    collections::BTreeMap,
    f64::consts::{FRAC_PI_2, PI},
};

pub(super) const TERRACE: u8 = 14;
pub(super) const PADDY: u8 = 15;
const PALM: u8 = 16;
const HUERTA: u8 = 17;
const REED: u8 = 18;
const FUNGAL: u8 = 19;
pub(super) const LICHEN: u8 = 20;
pub(super) const FISHPOND: u8 = 21;
/// Raster codes whose regions are partitioned into parcels and cut along the contours (`contour_fields`).
pub(super) fn contoured(k: u8) -> bool {
    [TERRACE, PADDY, FISHPOND].contains(&k)
}

/// Deterministic value in [0, 1) of a seed, two integer keys and a salt (splitmix64).
pub(super) fn unit(seed: u64, a: i64, b: i64, salt: u64) -> f64 {
    let mut z = seed ^ (a as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) ^ (b as u64).wrapping_mul(0xC2B2_AE3D_27D4_EB4F) ^ salt.wrapping_mul(0x1656_67B1_9E37_79F9);
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^= z >> 31;
    (z >> 11) as f64 / (1u64 << 53) as f64
}
/// Seed of a geometry: its first vertex at decimetre precision.
pub(super) fn seed_of(base: u64, q: Point) -> u64 {
    (unit(base, (q.x * 10.0).round() as i64, (q.y * 10.0).round() as i64, 7) * (1u64 << 53) as f64) as u64
}

/// Cells of the base classes that become a special class, by culture, zone and site. Runs after the crop budget and the
/// grazing pass: the budget counted these cells under their base class.
pub(super) fn place(site: &Site, cls: &mut [u8], rr: &Rng, stats: &mut BTreeMap<String, f64>) {
    let input = site.input;
    let (n, cell) = (input.w, input.cell);
    let stride = ((400.0 / cell).round() as usize).max(1);
    let (lattice, m) = site.cultures.lattice(n, cell, stride);
    let noise = Noise::new(rr.fork("special-classes"));
    let biome = site.biome;
    let under = biome.underground;
    // Terrace range: from just below the field limit to the steep ground terracing cultures still work.
    let terrace_max = (1.3 * site.pasture_max).max(0.3).min(0.6);
    // Mosaic of palms and gardens in an oasis: patches of a few cells at least.
    let mosaic = (3.0 * cell).max(110.0);
    par::for_each(cls, |i, k| {
        if *k == 0 {
            return;
        }
        let (x, y) = (i % n, i / n);
        let c = &site.cultures.cultures[lattice[(y / stride) * m + x / stride] as usize];
        let (wx, wy) = ((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell);
        let t = |scale: f64, offset: f64| share_noise(&noise, wx, wy, scale, offset);
        let (u, sl, dw) = (site.u_dist[i] as f64, site.slope[i] as f64, input.d_water[i] as f64);
        let w = |class: &str| c.special(biome, class);
        if under {
            *k = match *k {
                // Blind-fish ponds in the shallows of the underground lakes near the towns.
                7 if u < site.u3 && dw < 250.0 && t(400.0, 71.0) < 0.3 + 0.6 * w("cave-fishpond") && w("cave-fishpond") > 0.0 => FISHPOND,
                // Giant-fungus timber on damp floor beyond the fungal beds, away from the cave walls.
                8 if w("fungal-grove") > 0.0 && dw < 450.0 && sl < 0.8 * site.pasture_max && u < site.u4 && t(500.0, 57.0) < 0.2 + 0.45 * w("fungal-grove") => FUNGAL,
                // Lichen and moss grazed by the cave herds: round the cave farms (their pens), and on wide dry floor.
                8 if w("lichen-grazing") > 0.0
                    && sl < site.pasture_max
                    && ((site.d_farm[i] as f64) < 260.0 * (0.7 + 0.6 * t(150.0, 63.0)) || u < site.u3 && dw > 200.0 && t(700.0, 61.0) < 0.1 + 0.3 * w("lichen-grazing")) =>
                {
                    LICHEN
                }
                k => k,
            };
            return;
        }
        let irrigation = site.supply.get(i).copied().unwrap_or(0);
        *k = match *k {
            // Hillside terraces: grazed or steep ground in the terrace range, within the inner reach; terraced paddies
            // for the rice cultures near water.
            3 | 8 | 11 | 12 | 4
                if w("terrace").max(w("paddy")) > 0.0
                    && sl > 0.8 * site.field_max
                    && sl < terrace_max
                    && (*k != 4 || u < site.u2)
                    && u < site.u3 * (0.6 + 0.5 * t(1500.0, 89.0))
                    && t(900.0, 91.0) < 0.2 + 0.6 * w("terrace").max(w("paddy")) =>
            {
                if w("paddy") >= w("terrace") && dw < 800.0 { PADDY } else { TERRACE }
            }
            // Lowland paddies: wet meadow and grazing by the water, on low slopes.
            2 | 10 | 3 | 11 if w("paddy") > 0.0 && sl < 0.05 && dw < 500.0 && u < site.u3 && t(900.0, 97.0) < 0.1 + 0.4 * w("paddy") => PADDY,
            // Oasis: palms over a mosaic of gardens round the springs.
            5 | 6 if irrigation == 2 && biome.allows("palm-garden") > 0.0 && t(mosaic, 13.0) < 0.62 => PALM,
            // Date palms along the irrigated river banks.
            5 if irrigation == 1 && t(800.0, 31.0) < w("palm-garden") => PALM,
            // Huerta: small irrigated plots along the canals and rivers.
            1 | 6 | 9
                if w("huerta") > 0.0
                    && (irrigation == 1 || irrigation == 0 && dw < 220.0 && (input.hab[i] as f64) < 4.0 && u < site.u3)
                    && t(700.0, 29.0) < 0.3 + 0.7 * w("huerta") =>
            {
                HUERTA
            }
            // Reed beds on the marsh edge by open water, cut for thatch and mats.
            7 if biome.allows("reed") > 0.0 && dw < 180.0 && u < site.u3 && t(600.0, 43.0) < (0.3 + 0.6 * c.farming.special.get("reed").copied().unwrap_or(0.25)) * biome.allows("reed") => REED,
            k => k,
        };
    });
    let ha = cell * cell / 1e4;
    let mut counts = [0_usize; KINDS.len()];
    for &k in cls.iter() {
        counts[k as usize] += 1;
    }
    for k in TERRACE as usize..KINDS.len() {
        if counts[k] > 0 {
            stats.insert(format!("special.{}Ha", KINDS[k]), (counts[k] as f64 * ha).round());
        }
    }
}

/// Bilinear sampler of a height plane (cell centres at `(i + 0.5) * cell`).
pub(super) struct Heights<'a> {
    pub h: &'a [f32],
    pub n: usize,
    pub cell: f64,
}
impl Heights<'_> {
    pub fn at(&self, q: Point) -> f64 {
        let n = self.n;
        let fx = (q.x / self.cell - 0.5).clamp(0.0, (n - 1) as f64);
        let fy = (q.y / self.cell - 0.5).clamp(0.0, (n - 1) as f64);
        let (x0, y0) = (fx.floor() as usize, fy.floor() as usize);
        let (x1, y1) = ((x0 + 1).min(n - 1), (y0 + 1).min(n - 1));
        let (tx, ty) = (fx - x0 as f64, fy - y0 as f64);
        let g = |x: usize, y: usize| self.h[y * n + x] as f64;
        (g(x0, y0) * (1.0 - tx) + g(x1, y0) * tx) * (1.0 - ty) + (g(x0, y1) * (1.0 - tx) + g(x1, y1) * tx) * ty
    }
    /// Gradient (m/m) by central differences over a cell.
    pub fn gradient(&self, q: Point) -> (f64, f64) {
        let d = 0.5 * self.cell;
        ((self.at(p(q.x + d, q.y)) - self.at(p(q.x - d, q.y))) / (2.0 * d), (self.at(p(q.x, q.y + d)) - self.at(p(q.x, q.y - d))) / (2.0 * d))
    }
}

/// A parcel cut along the contours: bands (terraces) or level basins (paddies, ponds), and the lines between them
/// (risers, bunds).
pub(super) struct Contoured {
    /// Contour direction (rad, modulo π): the rows and the long side of the bands.
    pub angle: f64,
    pub cells: Vec<Polygon>,
    pub lines: Vec<Polygon>,
}
/// Dimensions in metres: riser height, band width range, spacing of the cross bunds (none: whole bands).
struct Spec {
    riser: (f64, f64),
    width: (f64, f64),
    cross: Option<(f64, f64)>,
}
/// Most bands and basins cut per map, nearest the focus first: the rest keep their class and row direction.
pub(super) const CONTOUR_BUDGET: usize = 100_000;
/// Below this slope a terrace is a plain field.
pub(super) const TERRACE_MIN_SLOPE: f64 = 0.03;
/// Below this slope the ground is level: paddies and ponds are laid out in a plain grid.
const LEVEL: f64 = 0.004;
/// Most sample nodes and cells per parcel.
const MAX_NODES: f64 = 9000.0;
const MAX_CELLS: usize = 500;
impl Spec {
    fn of(kind: &str, slope: f64) -> Option<Self> {
        match kind {
            // Dry-stone or earth risers of 1.2–2.4 m: bands of 5–28 m.
            "terrace" if slope >= TERRACE_MIN_SLOPE => Some(Self { riser: (1.2, 2.4), width: (5.0, 28.0), cross: None }),
            // Terraced paddies on slopes: risers of about a metre, narrow bands, cross bunds every 40–90 m.
            "paddy" if slope >= 0.06 => Some(Self { riser: (0.8, 1.5), width: (4.0, 18.0), cross: Some((40.0, 90.0)) }),
            // A cascade of level basins on low ground: bunds a few decimetres high, basins of 14–55 by 28–70 m.
            "paddy" => Some(Self { riser: (0.25, 0.6), width: (14.0, 55.0), cross: Some((28.0, 70.0)) }),
            "cave-fishpond" => Some(Self { riser: (0.3, 0.6), width: (14.0, 30.0), cross: Some((18.0, 40.0)) }),
            _ => None,
        }
    }
}

/// Cuts a terrace, paddy or pond parcel `r` along the contours of `heights`: bands of constant riser height (wider where
/// the ground is gentler), split into basins by staggered cross bunds for paddies and ponds. `fallback` is the row
/// direction on level ground. None when the kind needs no cut here (a terrace on gentle ground) or the parcel holds a
/// single band.
pub(super) fn contour_fields(r: &Region, kind: &str, heights: &Heights, fallback: f64, seed: u64) -> Option<Contoured> {
    let c = centroid(&r.outer);
    let (gx, gy) = heights.gradient(c);
    let slope = gx.hypot(gy);
    let spec = Spec::of(kind, slope)?;
    let rand = |salt: u64| unit(seed, 0, 0, salt);
    let level_ground = slope < LEVEL;
    let width = if level_ground {
        spec.width.0 + (spec.width.1 - spec.width.0) * (0.3 + 0.4 * rand(2))
    } else {
        ((spec.riser.0 + (spec.riser.1 - spec.riser.0) * rand(1)) / slope).clamp(spec.width.0, spec.width.1)
    };
    let angle = if level_ground { fallback.rem_euclid(PI) } else { (gy.atan2(gx) + FRAC_PI_2).rem_euclid(PI) };
    let (ca, sa) = (angle.cos(), angle.sin());
    let h0 = heights.at(c);
    // Distance (m) across the contours, uphill: the height over the parcel's slope; the plain offset on level ground.
    let level = |q: Point| if level_ground { -q.x * sa + q.y * ca } else { (heights.at(q) - h0) / slope };
    let along = |q: Point| q.x * ca + q.y * sa;
    let bb = bbox(&r.outer);
    let (bw, bh) = (bb.x1 - bb.x0, bb.y1 - bb.y0);
    let g = (width / 3.0).clamp(1.0, 6.0).max((bw * bh / MAX_NODES).sqrt());
    let (nx, ny) = ((bw / g).ceil() as usize + 3, (bh / g).ceil() as usize + 3);
    let (ox, oy) = (bb.x0 - g, bb.y0 - g);
    let test = InsideTest::new(r);
    let (mut lev, mut alo, mut inside) = (vec![0.0; nx * ny], vec![0.0; nx * ny], vec![false; nx * ny]);
    for j in 0..ny {
        for i in 0..nx {
            let q = p(ox + i as f64 * g, oy + j as f64 * g);
            lev[j * nx + i] = level(q);
            alo[j * nx + i] = along(q);
            inside[j * nx + i] = test.inside(q);
        }
    }
    let phase = width * rand(3);
    let cross = spec.cross.map(|(a, b)| a + (b - a) * rand(4));
    // The cross bunds of neighbouring bands are staggered: half a basin, and a little noise.
    let shift = |k: i64| cross.map_or(0.0, |s| s * (0.5 * k.rem_euclid(2) as f64 + 0.3 * unit(seed, k, 0, 5)));
    let label = |l: f64, a: f64| {
        let k = ((l - phase) / width).floor() as i64;
        (k, cross.map_or(0, |s| ((a - shift(k)) / s).floor() as i64))
    };
    let mut windows: BTreeMap<(i64, i64), [usize; 4]> = BTreeMap::new();
    for j in 0..ny {
        for i in 0..nx {
            if inside[j * nx + i] {
                let w = windows.entry(label(lev[j * nx + i], alo[j * nx + i])).or_insert([i, i, j, j]);
                *w = [w[0].min(i), w[1].max(i), w[2].min(j), w[3].max(j)];
            }
        }
    }
    if windows.len() < 2 || windows.len() > MAX_CELLS {
        return None;
    }
    let grow = |w: [usize; 4]| [w[0].saturating_sub(1), (w[1] + 1).min(nx - 1), w[2].saturating_sub(1), (w[3] + 1).min(ny - 1)];
    // Marching squares of `value` over a window of nodes, padded so every loop closes.
    let trace = |w: [usize; 4], pad: bool, value: &dyn Fn(usize) -> f64| {
        let e = usize::from(pad);
        let (ww, wh) = (w[1] - w[0] + 1 + 2 * e, w[3] - w[2] + 1 + 2 * e);
        let mut f = vec![0_f32; ww * wh];
        for j in w[2]..=w[3] {
            for i in w[0]..=w[1] {
                f[(j - w[2] + e) * ww + i - w[0] + e] = (0.5 + value(j * nx + i).clamp(-1e3, 1e3)) as f32;
            }
        }
        raster::contours(&f, ww, wh, g, ox + (w[0] as f64 - e as f64) * g, oy + (w[2] as f64 - e as f64) * g)
    };
    let min_area = (0.2 * width * cross.unwrap_or(width)).clamp(20.0, 150.0);
    let mut cells = vec![];
    for (&(k, s), &w) in &windows {
        let lo = phase + k as f64 * width;
        let (a0, a1) = cross.map_or((f64::NEG_INFINITY, f64::INFINITY), |c| (shift(k) + s as f64 * c, shift(k) + (s + 1) as f64 * c));
        let loops: Vec<Polygon> = trace(grow(w), true, &|id| (lev[id] - lo).min(lo + width - lev[id]).min(alo[id] - a0).min(a1 - alo[id]))
            .into_iter()
            .filter(|(a, closed)| *closed && a.len() >= 4)
            .map(|(a, _)| simplify(&a, 0.15))
            .filter(|a| a.len() >= 3)
            .collect();
        for band in ground::nest(loops) {
            if region_area(&band) < min_area {
                continue;
            }
            if r.holes.is_empty() && band.outer.iter().all(|&q| test.inside(q)) {
                cells.push(band.outer);
            } else {
                cells.extend(bo::safe(&[band], std::slice::from_ref(r), Op::Intersection).into_iter().filter(|x| region_area(x) >= min_area).map(|x| x.outer));
            }
        }
    }
    let mut lines = vec![];
    // Risers: the contour between two bands, over the nodes of both.
    let mut bands: BTreeMap<i64, [usize; 4]> = BTreeMap::new();
    for (&(k, _), &w) in &windows {
        let b = bands.entry(k).or_insert(w);
        *b = [b[0].min(w[0]), b[1].max(w[1]), b[2].min(w[2]), b[3].max(w[3])];
    }
    for (&k, &w) in &bands {
        let Some(&v) = bands.get(&(k - 1)) else { continue };
        let at = phase + k as f64 * width;
        let both = grow([w[0].min(v[0]), w[1].max(v[1]), w[2].min(v[2]), w[3].max(v[3])]);
        for (path, _) in trace(both, false, &|id| lev[id] - at) {
            lines.extend(clip_line(&simplify(&path, 0.15), r).into_iter().filter(|l| line_length(l) > 2.0));
        }
    }
    // Cross bunds: straight across the band, between two basins of it.
    if let Some(c) = cross {
        let corners = [p(bb.x0, bb.y0), p(bb.x1, bb.y0), p(bb.x0, bb.y1), p(bb.x1, bb.y1)];
        let across: Vec<f64> = corners.iter().map(|q| -q.x * sa + q.y * ca).collect();
        let (v0, v1) = (across.iter().copied().fold(f64::INFINITY, f64::min) - g, across.iter().copied().fold(f64::NEG_INFINITY, f64::max) + g);
        for &(k, s) in windows.keys() {
            if !windows.contains_key(&(k, s - 1)) {
                continue;
            }
            let u = shift(k) + s as f64 * c;
            let seg = [p(u * ca - v0 * sa, u * sa + v0 * ca), p(u * ca - v1 * sa, u * sa + v1 * ca)];
            let lo = phase + k as f64 * width;
            for piece in clip_line(&seg, r) {
                lines.extend(trim(&piece, &level, lo, lo + width, 0.5 * g).into_iter().filter(|l| line_length(l) > 2.0));
            }
        }
    }
    (cells.len() >= 2).then_some(Contoured { angle, cells, lines })
}
fn line_length(l: &[Point]) -> f64 {
    l.windows(2).map(|ab| dist(ab[0], ab[1])).sum()
}
/// The runs of a polyline where `level` lies in [lo, hi], sampled every `step` and refined by bisection at the ends.
fn trim(line: &[Point], level: &dyn Fn(Point) -> f64, lo: f64, hi: f64, step: f64) -> Vec<Polygon> {
    let within = |q: Point| (lo..=hi).contains(&level(q));
    let edge = |mut a: Point, mut b: Point| {
        // a and b on either side of the limit; a is within.
        for _ in 0..6 {
            let m = lerp(a, b, 0.5);
            if within(m) { a = m } else { b = m }
        }
        a
    };
    let (mut out, mut cur): (Vec<Polygon>, Polygon) = (vec![], vec![]);
    let mut prev: Option<(Point, bool)> = None;
    for ab in line.windows(2) {
        let m = (dist(ab[0], ab[1]) / step).ceil().max(1.0) as usize;
        for t in 0..=m {
            let q = lerp(ab[0], ab[1], t as f64 / m as f64);
            let ok = within(q);
            match prev {
                Some((a, was)) if was != ok => {
                    if ok {
                        cur.push(edge(q, a));
                        cur.push(q);
                    } else {
                        cur.push(edge(a, q));
                        if cur.len() >= 2 {
                            out.push(std::mem::take(&mut cur));
                        }
                        cur.clear();
                    }
                }
                _ if ok && t == m => cur.push(q),
                _ => {}
            }
            if prev.is_none() && ok {
                cur.push(q);
            }
            prev = Some((q, ok));
        }
    }
    if cur.len() >= 2 {
        out.push(cur);
    }
    out
}

/// Swidden sites: on a jittered lattice of `SPACING` m, each site accepted by `weight` (0: none) gets an irregular
/// clearing of 1–4 ha at a stage of the cycle. Spacing and radius keep the clearings apart.
const SPACING: f64 = 380.0;
pub(super) fn swidden_sites(extent: f64, seed: u64, weight: impl Fn(Point, &[Point]) -> f64) -> Vec<(Region, &'static str)> {
    let m = (extent / SPACING).ceil() as i64;
    let mut out = vec![];
    for gy in 0..m {
        for gx in 0..m {
            let u = |salt| unit(seed, gx, gy, salt);
            let c = p((gx as f64 + 0.3 + 0.4 * u(1)) * SPACING, (gy as f64 + 0.3 + 0.4 * u(2)) * SPACING);
            let ha = 1.0 + 3.0 * u(4).powf(1.4);
            let r = (ha * 1e4 / PI).sqrt();
            // Cut by hand along a few straight lines: 9–12 corners, radius ±20 %.
            let corners = 9 + (u(5) * 4.0) as usize;
            let turn = u(6) * 2.0 * PI;
            let mut ring: Polygon = (0..corners)
                .map(|k| {
                    let a = turn + 2.0 * PI * (k as f64 + 0.35 * (unit(seed, gx, gy, 20 + k as u64) - 0.5)) / corners as f64;
                    let rr = r * (0.8 + 0.4 * unit(seed, gx, gy, 40 + k as u64));
                    p(c.x + rr * a.cos(), c.y + rr * a.sin())
                })
                .collect();
            let w = weight(c, &ring);
            if w <= 0.0 || u(3) > w {
                continue;
            }
            // Same area as drawn: scale the ring to the drawn hectares.
            let k = (ha * 1e4 / area(&ring).abs()).sqrt();
            for q in &mut ring {
                *q = p(c.x + (q.x - c.x) * k, c.y + (q.y - c.y) * k);
            }
            let s = u(7);
            out.push((piece(orient(ring)), if s < 0.25 { "cleared" } else if s < 0.6 { "cropped" } else { "fallow" }));
        }
    }
    out
}
/// Swidden of the forest cultures: clearings within the working reach, cut out of the forest areas and drawn as
/// `swidden` areas with their stage.
pub(super) fn swidden(site: &Site, cls: &[u8], areas: &mut Vec<Area>, rr: &Rng, stats: &mut BTreeMap<String, f64>) {
    let input = site.input;
    let (n, cell) = (input.w, input.cell);
    let extent = n as f64 * cell;
    let noise = Noise::new(rr.fork("swidden-share"));
    let seed = rr.fork("swidden").next_u32() as u64;
    let forest = |q: Point| (0.0..extent).contains(&q.x) && (0.0..extent).contains(&q.y) && cls[idx(q, n, n, cell)] == 4;
    let sites = swidden_sites(extent, seed, |c, ring| {
        if !forest(c) {
            return 0.0;
        }
        let i = idx(c, n, n, cell);
        if site.u_dist[i] as f64 > site.u4 || site.slope[i] as f64 > site.pasture_max {
            return 0.0;
        }
        let w = site.cultures.at(c).special(site.biome, "swidden");
        if w <= 0.0 || !ring.iter().all(|&q| forest(q)) {
            return 0.0;
        }
        // Regional: the shifting cultivation of a district moves together.
        if share_noise(&noise, c.x, c.y, 1800.0, 3.0) > 0.3 + 0.6 * w {
            return 0.0;
        }
        0.45 + 0.5 * w
    });
    if sites.is_empty() {
        return;
    }
    let index = BoxIndex::new(sites.iter().map(|s| bbox(&s.0.outer)).collect());
    let woods: Vec<usize> = (0..areas.len()).filter(|&a| areas[a].kind == "forest").collect();
    let cut = par::map(&woods, |&a| {
        let r = areas[a].region();
        let near = index.query(bbox(&r.outer));
        if near.is_empty() {
            return None;
        }
        let holes: Vec<Region> = near.iter().map(|&k| sites[k].0.clone()).collect();
        let rest = bo::safe(std::slice::from_ref(&r), &holes, Op::Difference);
        let cleared = bo::safe(std::slice::from_ref(&r), &holes, Op::Intersection);
        Some((rest, cleared))
    });
    let mut kept = Vec::with_capacity(areas.len());
    let mut done = vec![None; areas.len()];
    for (&a, c) in woods.iter().zip(cut) {
        done[a] = c;
    }
    let (mut count, mut m2) = (0.0, 0.0);
    for (a, c) in std::mem::take(areas).into_iter().zip(done) {
        let Some((rest, cleared)) = c else {
            kept.push(a);
            continue;
        };
        for r in rest {
            kept.push(Area { poly: r.outer, holes: r.holes, ..a.clone() });
        }
        for r in cleared.into_iter().filter(|r| region_area(r) > 500.0) {
            let at = centroid(&r.outer);
            let stage = index.query(bbox(&r.outer)).into_iter().find(|&k| inside(&sites[k].0, at)).map_or("fallow", |k| sites[k].1);
            count += 1.0;
            m2 += region_area(&r);
            let mut s = Area::new("swidden", r);
            s.stage = Some(stage.into());
            kept.push(s);
        }
    }
    *areas = kept;
    stats.insert("special.swidden".into(), count);
    stats.insert("special.swiddenHa".into(), (m2 / 1e4).round());
}

/// Drove tracks: from each summer pasture of 8 ha or more (underground: lichen cavern) down the travel cost to the first
/// farmland, road or other track, as land-use ways. Steepest descent on the cell raster, smoothed.
pub(super) fn drove_tracks(site: &Site, cls: &[u8], d_road: &[f32], stats: &mut BTreeMap<String, f64>) -> Vec<Polygon> {
    let input = site.input;
    let (n, cell) = (input.w, input.cell);
    let target = if site.biome.underground { LICHEN } else { 13 };
    let min_cells = (8e4 / (cell * cell)).ceil() as usize;
    let mut seen = vec![false; cls.len()];
    let mut starts = vec![];
    for s in 0..cls.len() {
        if cls[s] != target || seen[s] {
            continue;
        }
        let (mut stack, mut size, mut best) = (vec![s], 0, s);
        seen[s] = true;
        while let Some(i) = stack.pop() {
            size += 1;
            if site.u_dist[i] < site.u_dist[best] {
                best = i;
            }
            for (dx, dy) in [(1, 0), (-1, 0), (0, 1), (0, -1)] {
                let (x, y) = ((i % n) as isize + dx, (i / n) as isize + dy);
                if x >= 0 && y >= 0 && (x as usize) < n && (y as usize) < n {
                    let j = y as usize * n + x as usize;
                    if !seen[j] && cls[j] == target {
                        seen[j] = true;
                        stack.push(j);
                    }
                }
            }
        }
        if size >= min_cells {
            starts.push((size, best));
        }
    }
    starts.sort_by(|a, b| b.0.cmp(&a.0).then(a.1.cmp(&b.1)));
    starts.truncate(80);
    let farmland = |k: u8| [1, 5, 6, 9, 14, 15, 16, 17].contains(&k);
    let mut track = vec![false; cls.len()];
    let mut out = vec![];
    for (_, start) in starts {
        let mut path = vec![start];
        let mut cur = start;
        let reached = loop {
            if path.len() > 1 && (farmland(cls[cur]) || track[cur] || (d_road[cur] as f64) < cell || (site.u_dist[cur] as f64) < 0.3 * site.u2) {
                break true;
            }
            if path.len() > 4 * n {
                break false;
            }
            let (x, y) = ((cur % n) as isize, (cur / n) as isize);
            let next = D8
                .iter()
                .filter_map(|&(dx, dy)| {
                    let (xx, yy) = (x + dx, y + dy);
                    (xx >= 0 && yy >= 0 && (xx as usize) < n && (yy as usize) < n).then(|| yy as usize * n + xx as usize)
                })
                .filter(|&j| input.water[j] == 0)
                .min_by(|&a, &b| site.u_dist[a].total_cmp(&site.u_dist[b]).then(a.cmp(&b)));
            match next {
                Some(j) if site.u_dist[j] < site.u_dist[cur] => {
                    cur = j;
                    path.push(j);
                }
                _ => break false,
            }
        };
        if !reached || (path.len() as f64) * cell < 300.0 {
            continue;
        }
        for &i in &path {
            track[i] = true;
        }
        let line: Polygon = path.iter().map(|&i| p(((i % n) as f64 + 0.5) * cell, ((i / n) as f64 + 0.5) * cell)).collect();
        out.push(simplify(&chaikin(&line, 3), 0.15 * cell));
    }
    stats.insert("special.droveTracks".into(), out.len() as f64);
    out
}

/// Rows of the orchard-like classes (direction along `dir`, spacing by class in metres) and the stages of the fungal
/// groves (regional: cut patches and regrowth among the mature stands).
pub(super) fn finish(areas: &mut [Area], dir: &(dyn Fn(f64, f64) -> f64 + Sync), seed: u64) {
    par::for_each(areas, |_, a| {
        let spacing = match a.kind.as_str() {
            "orchard" => Some((6.0, 9.0)),
            "vineyard" => Some((1.6, 2.6)),
            "olive" => Some((7.0, 12.0)),
            "palm-garden" => Some((7.0, 10.0)),
            "fungal-grove" => {
                let s = unit(seed_of(seed, a.poly[0]), 0, 0, 1);
                a.stage = Some(if s < 0.55 { "mature" } else if s < 0.8 { "regrowth" } else { "cut" }.into());
                None
            }
            _ => None,
        };
        if let Some((lo, hi)) = spacing {
            let c = centroid(&a.poly);
            if a.strip_angle.is_none() {
                a.strip_angle = Some(dir(c.x, c.y).rem_euclid(PI));
            }
            a.row_spacing = Some(((lo + (hi - lo) * unit(seed_of(seed, a.poly[0]), 0, 0, 2)) * 10.0).round() / 10.0);
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn square(x0: f64, y0: f64, s: f64) -> Region {
        piece(vec![p(x0, y0), p(x0 + s, y0), p(x0 + s, y0 + s), p(x0, y0 + s)])
    }
    /// A plane rising northwards at `slope`, 10 m cells.
    fn plane(slope: f64) -> Vec<f32> {
        (0..64 * 64).map(|i| ((i / 64) as f64 * 10.0 * slope) as f32).collect()
    }

    #[test]
    fn terraces_are_contour_bands_with_risers() {
        let h = plane(0.2);
        let heights = Heights { h: &h, n: 64, cell: 10.0 };
        let r = square(200.0, 200.0, 120.0);
        let t = contour_fields(&r, "terrace", &heights, 0.0, 11).expect("terraces on a 20 % slope");
        // Contours run east–west: the rows follow them.
        assert!(t.angle.sin().abs() < 1e-6, "angle {}", t.angle);
        // Risers of 1.2–2.4 m on a 20 % slope: bands of 6–12 m across a 120 m parcel.
        assert!((9..=22).contains(&t.cells.len()), "{} bands", t.cells.len());
        let total: f64 = t.cells.iter().map(|c| area(c).abs()).sum();
        assert!((total - 120.0 * 120.0).abs() < 0.02 * 120.0 * 120.0, "bands cover the parcel: {total}");
        for c in &t.cells {
            let b = bbox(c);
            assert!(b.y1 - b.y0 < 13.0 && b.x1 - b.x0 > 100.0, "band {b:?}");
        }
        // One riser between each pair of bands, level along the contour.
        assert_eq!(t.lines.len(), t.cells.len() - 1);
        for l in &t.lines {
            let b = bbox(l);
            assert!(b.y1 - b.y0 < 0.5 && b.x1 - b.x0 > 100.0);
        }
        // No terraces on gentle ground.
        assert!(contour_fields(&r, "terrace", &Heights { h: &plane(0.01), n: 64, cell: 10.0 }, 0.0, 11).is_none());
    }

    #[test]
    fn paddies_are_level_basins_with_staggered_bunds() {
        let r = square(150.0, 150.0, 200.0);
        // A cascade on a 1 % slope: basins between contour bunds and cross bunds.
        let low = plane(0.01);
        let c = contour_fields(&r, "paddy", &Heights { h: &low, n: 64, cell: 10.0 }, 0.3, 5).expect("paddy cascade");
        let total: f64 = c.cells.iter().map(|q| area(q).abs()).sum();
        // Edge slivers under the minimum basin are left to the parcel.
        assert!((total - 4e4).abs() < 0.04 * 4e4, "basins cover the parcel: {total}");
        let bands: std::collections::BTreeSet<i64> = c.cells.iter().map(|q| (centroid(q).y / 14.0) as i64).collect();
        assert!(c.cells.len() > bands.len().max(4), "basins are cut across the bands");
        for q in &c.cells {
            let b = bbox(q);
            assert!(b.y1 - b.y0 <= 56.0 && b.x1 - b.x0 <= 71.0, "basin {b:?}");
        }
        // Each basin is level: within one bund height.
        for q in &c.cells {
            let hs: Vec<f64> = q.iter().map(|v| Heights { h: &low, n: 64, cell: 10.0 }.at(*v)).collect();
            assert!(hs.iter().copied().fold(f64::MIN, f64::max) - hs.iter().copied().fold(f64::MAX, f64::min) < 0.62);
        }
        assert!(c.lines.len() > bands.len());
        // On level ground the basins still come out, along the fallback direction.
        let flat = vec![3.0_f32; 64 * 64];
        let f = contour_fields(&r, "paddy", &Heights { h: &flat, n: 64, cell: 10.0 }, 0.3, 5).expect("level paddies");
        assert!((f.angle - 0.3).abs() < 1e-9 && f.cells.len() >= 8);
        // Terraced paddies on a steep slope: narrow bands.
        let steep = plane(0.15);
        let s = contour_fields(&r, "paddy", &Heights { h: &steep, n: 64, cell: 10.0 }, 0.0, 5).expect("terraced paddies");
        assert!(s.cells.iter().all(|q| bbox(q).y1 - bbox(q).y0 < 11.0));
    }

    #[test]
    fn swidden_clearings_are_one_to_four_hectares_apart_and_staged() {
        let sites = swidden_sites(5000.0, 3, |_, _| 1.0);
        assert!(sites.len() > 100);
        for (r, _) in &sites {
            let ha = region_area(r) / 1e4;
            assert!((0.99..=4.01).contains(&ha), "{ha} ha");
        }
        for (k, (a, _)) in sites.iter().enumerate() {
            for (b, _) in &sites[k + 1..] {
                assert!(!bbox(&a.outer).meets(bbox(&b.outer)) || bo::safe(std::slice::from_ref(a), std::slice::from_ref(b), Op::Intersection).is_empty());
            }
        }
        let stages: std::collections::BTreeSet<_> = sites.iter().map(|s| s.1).collect();
        assert_eq!(stages.len(), 3);
        // The weight thins them; none where it is zero.
        assert!(swidden_sites(5000.0, 3, |_, _| 0.3).len() < sites.len() / 2);
        assert!(swidden_sites(5000.0, 3, |_, _| 0.0).is_empty());
    }
}
