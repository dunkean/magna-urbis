//! The occupation raster of the ground and of the trees: what each texel of the land carries (class), how far it is
//! from open ground and from woods, and how far a crown must stay from the ways and clearings. Then the same raster with
//! the footprints of a town. `web/src/ui/forestOccupation.ts` prepares the shapes and keeps the results.
//!
//! Texel: R and G = signed distances (texels, positive inside, 128 + 16 d) to the open and forest regions, B = class,
//! A = 128 - 16 x (signed distance into the ground no crown is rooted on). They saturate at `RANGE` texels.

use super::{Ring, Shape, read_shapes};

/// Classes shared with `forestOccupation.ts`.
const BUILT: u8 = 7;
const OCCUPIED: u8 = 8;
const CLEARANCE: u8 = 9;
const CLEARING: u8 = 11;
const COVERED_WAY: u8 = 12;
/// Reach of the stored distances (texels).
const RANGE: usize = 8;
const FAR: f32 = -(RANGE as f32);
/// Reach of the transform of the regions: past it the stored value is saturated anyway.
const REACH: usize = 12;
/// Least half width of a corridor (texels). Narrower, the field would dip below zero between two texel centres and the
/// lane break into beads; at 0.6 its centre line stays inside the interpolated contour.
const MIN_HALF: f64 = 0.6;

/// A square of `n` texels of `cell` metres whose corner is at (`x`, `y`).
#[derive(Clone, Copy)]
pub struct Grid {
    pub x: f64,
    pub y: f64,
    pub cell: f64,
    pub n: usize,
}

/// A way with its half width at each point: `[x, y, half]`.
type Corridor = Vec<[f64; 3]>;

/// Reads `[corridors, (points, x, y, half, ...)*]`.
fn read_corridors(data: &[f64], at: &mut usize) -> Vec<Corridor> {
    let mut take = || {
        let v = data.get(*at).copied().unwrap_or(0.0);
        *at += 1;
        v
    };
    let count = take() as usize;
    (0..count)
        .map(|_| {
            let points = take() as usize;
            (0..points).map(|_| [take(), take(), take()]).collect()
        })
        .collect()
}

fn byte(v: f64) -> u8 {
    (v + 0.5) as u8
}

/// Even-odd scanline fill of the texel centres inside the rings, as `from..to` index spans.
fn fill_rings(rings: &[Ring], g: Grid, height: usize, mut span: impl FnMut(usize, usize)) {
    let mut crossings: Vec<(u32, f64)> = Vec::new();
    for ring in rings {
        for (k, a) in ring.iter().enumerate() {
            let b = &ring[(k + 1) % ring.len()];
            if a[1] == b[1] {
                continue;
            }
            let lo = ((a[1].min(b[1]) - g.y) / g.cell - 0.5).ceil().max(0.0) as i64;
            let hi = (((a[1].max(b[1]) - g.y) / g.cell - 0.5).ceil() as i64 - 1).min(height as i64 - 1);
            for j in lo..=hi {
                let t = (g.y + (j as f64 + 0.5) * g.cell - a[1]) / (b[1] - a[1]);
                crossings.push((j as u32, a[0] + t * (b[0] - a[0])));
            }
        }
    }
    crossings.sort_unstable_by(|a, b| a.0.cmp(&b.0).then(a.1.total_cmp(&b.1)));
    let mut at = 0;
    while at + 1 < crossings.len() {
        let (j, from) = crossings[at];
        let (row, to) = crossings[at + 1];
        if row != j {
            at += 1;
            continue;
        }
        let from = ((from - g.x) / g.cell - 0.5).ceil().max(0.0) as usize;
        let to = ((to - g.x) / g.cell - 0.5).ceil().clamp(0.0, g.n as f64) as usize;
        if from < to {
            span(j as usize * g.n + from, j as usize * g.n + to);
        }
        at += 2;
    }
}

/// Exact squared distance to the sites of a grid, in place: 0 at the sites and `reach²` elsewhere to begin with, capped
/// at `reach²` (at most 255). Vertical sweeps, then along each row the lower envelope of parabolas (Felzenszwalb and
/// Huttenlocher), by groups of columns: further apart than twice the reach they never meet.
fn squared_distance(grid: &mut [u8], width: usize, height: usize, reach: usize) {
    let far = (reach * reach) as u8;
    let squares: Vec<u8> = (0..=reach).map(|d| (d * d) as u8).collect();
    // Rows since the last site of each column. The sweep down leaves squares of 1 and more: the sites alone are 0 still
    // for the sweep up.
    let sweep = |rows: &mut dyn Iterator<Item = &mut [u8]>| {
        let mut steps = vec![reach as u8; width];
        for row in rows {
            for (value, step) in row.iter_mut().zip(&mut steps) {
                *step = if *value == 0 { 0 } else { (*step + 1).min(reach as u8) };
                *value = (*value).min(squares[*step as usize]);
            }
        }
    };
    sweep(&mut grid.chunks_exact_mut(width));
    sweep(&mut grid.chunks_exact_mut(width).rev());
    let mut column = vec![0u8; width];
    let mut envelope: Vec<(usize, f64)> = Vec::new();
    for row in 0..height {
        let line = &mut grid[row * width..(row + 1) * width];
        if line.iter().all(|&v| v == far) {
            continue;
        }
        column.copy_from_slice(line);
        let mut q = 0;
        while q < width {
            let Some(skip) = column[q..].iter().position(|&v| v != far) else { break };
            let first = q + skip;
            let mut last = first;
            envelope.clear();
            envelope.push((first, f64::NEG_INFINITY));
            q = first + 1;
            while q < width && q - last < 2 * reach {
                if column[q] != far {
                    let height = |p: usize| f64::from(column[p]) + (p * p) as f64;
                    let start = loop {
                        let &(p, from) = envelope.last().unwrap();
                        let s = (height(q) - height(p)) / (2 * (q - p)) as f64;
                        if s > from {
                            break s;
                        }
                        envelope.pop();
                    };
                    envelope.push((q, start));
                    last = q;
                }
                q += 1;
            }
            let mut k = 0;
            for x in (first + 1).saturating_sub(reach)..width.min(last + reach) {
                while k + 1 < envelope.len() && envelope[k + 1].1 < x as f64 {
                    k += 1;
                }
                let p = envelope[k].0;
                let d = x.abs_diff(p);
                line[x] = (d * d + column[p] as usize).min(far as usize) as u8;
            }
        }
    }
}

/// Marks as sites the texel centres near an edge, and keeps the exact squared distance to it within one cell. No point
/// of an edge is further than sqrt(1/2) from a centre: an edge that crosses no filled texel is caught too.
fn raster_edge(a: [f64; 2], b: [f64; 2], width: usize, height: usize, sites: &mut [u8], near: &mut [f32]) {
    const RADIUS: f64 = 1.0 + 1e-8;
    let [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    let length2 = dx * dx + dy * dy;
    let lo = (a[1].min(b[1]) - RADIUS).ceil().max(0.0) as i64;
    let hi = ((a[1].max(b[1]) + RADIUS).floor() as i64).min(height as i64 - 1);
    for j in lo..=hi {
        let y = j as f64 - a[1];
        // The part of the edge in this row's band only, not the whole box of a diagonal one.
        let (t0, t1) = if dy != 0.0 { (((y - RADIUS) / dy).clamp(0.0, 1.0), ((y + RADIUS) / dy).clamp(0.0, 1.0)) } else { (0.0, 1.0) };
        let (x0, x1) = (a[0] + dx * t0, a[0] + dx * t1);
        let left = (x0.min(x1) - RADIUS).ceil().max(0.0) as i64;
        let right = ((x0.max(x1) + RADIUS).floor() as i64).min(width as i64 - 1);
        for i in left..=right {
            let x = i as f64 - a[0];
            let t = if length2 > 0.0 { ((x * dx + y * dy) / length2).clamp(0.0, 1.0) } else { 0.0 };
            let (ex, ey) = (x - t * dx, y - t * dy);
            let d2 = ex * ex + ey * ey;
            let at = j as usize * width + i as usize;
            if d2 <= 0.5 + 1e-8 {
                sites[at] = 0;
            }
            if d2 <= 1.0 && (d2 as f32) < near[at] {
                near[at] = d2 as f32;
            }
        }
    }
}

/// Accumulates in `out` the greatest signed distance to the shapes (texels, positive inside).
fn shape_distances(shapes: &[Shape], g: Grid, out: &mut [f32]) {
    const PAD: i64 = RANGE as i64 + 1;
    let (n, roots) = (g.n as i64, (0..=RANGE * RANGE).map(|d| (d as f32).sqrt()).collect::<Vec<_>>());
    let (mut inside, mut squared, mut near) = (Vec::new(), Vec::new(), Vec::new());
    for shape in shapes {
        let Some(outer) = shape.first() else { continue };
        let (mut lo, mut hi) = ([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]);
        for p in outer {
            lo = [lo[0].min(p[0]), lo[1].min(p[1])];
            hi = [hi[0].max(p[0]), hi[1].max(p[1])];
        }
        // The padding takes the sites off the window that reach into it: a local pass gives the texels of a whole one.
        let first = |v: f64, o: f64| (((v - o) / g.cell).floor() as i64 - PAD).max(-PAD);
        let last = |v: f64, o: f64| (((v - o) / g.cell).ceil() as i64 + PAD).min(n + PAD);
        let (i0, i1, j0, j1) = (first(lo[0], g.x), last(hi[0], g.x), first(lo[1], g.y), last(hi[1], g.y));
        let (left, right, top, bottom) = (i0.max(0), i1.min(n), j0.max(0), j1.min(n));
        if left >= right || top >= bottom {
            continue;
        }
        let (width, height) = ((i1 - i0) as usize, (j1 - j0) as usize);
        let own = Grid { x: g.x + i0 as f64 * g.cell, y: g.y + j0 as f64 * g.cell, cell: g.cell, n: width };
        inside.clear();
        inside.resize(width * height, false);
        squared.clear();
        squared.resize(width * height, (RANGE * RANGE) as u8);
        near.clear();
        near.resize(width * height, f32::INFINITY);
        fill_rings(shape, own, height, |from, to| inside[from..to].fill(true));
        let local = |p: &[f64; 2]| [(p[0] - own.x) / g.cell - 0.5, (p[1] - own.y) / g.cell - 0.5];
        for ring in shape {
            for (k, b) in ring.iter().enumerate() {
                raster_edge(local(&ring[(k + ring.len() - 1) % ring.len()]), local(b), width, height, &mut squared, &mut near);
            }
        }
        squared_distance(&mut squared, width, height, RANGE);
        for j in top..bottom {
            let from = ((j - j0) as usize) * width + (left - i0) as usize;
            let to = (j * n + left) as usize;
            for k in 0..(right - left) as usize {
                let at = from + k;
                let d = if near[at] <= 1.0 { near[at].sqrt() } else { roots[squared[at] as usize] };
                let d = if inside[at] { d } else { -d };
                if d > out[to + k] {
                    out[to + k] = d;
                }
            }
        }
    }
}

/// Signed distance (texels, positive inside) of each texel centre to the nearest corridor, its half width running from
/// point to point. A distance field and not a filled ribbon: a road a few texels wide would have a staircase edge.
fn corridor_distances<'a>(corridors: impl Iterator<Item = &'a Corridor>, g: Grid) -> Option<Vec<f32>> {
    let mut out: Option<Vec<f32>> = None;
    let reach = RANGE as f64;
    for corridor in corridors {
        let out = out.get_or_insert_with(|| vec![FAR; g.n * g.n]);
        for pair in corridor.windows(2) {
            // In texels, the centre of the first one at the origin.
            let local = |p: &[f64; 3]| [(p[0] - g.x) / g.cell - 0.5, (p[1] - g.y) / g.cell - 0.5, (p[2] / g.cell).max(MIN_HALF)];
            let (a, b) = (local(&pair[0]), local(&pair[1]));
            let [dx, dy, dh] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
            let l2 = dx * dx + dy * dy;
            let r = a[2].max(b[2]) + reach;
            let lo = |k: usize| (a[k].min(b[k]) - r).floor().max(0.0) as i64;
            let hi = |k: usize| ((a[k].max(b[k]) + r).ceil() as i64).min(g.n as i64 - 1);
            for j in lo(1)..=hi(1) {
                let py = j as f64 - a[1];
                // The texels of this row within reach of the segment.
                let (t0, t1) = if dy != 0.0 { (((py - r) / dy).clamp(0.0, 1.0), ((py + r) / dy).clamp(0.0, 1.0)) } else { (0.0, 1.0) };
                let (x0, x1) = (a[0] + dx * t0.min(t1), a[0] + dx * t0.max(t1));
                let left = lo(0).max((x0.min(x1) - r).floor() as i64);
                let right = hi(0).min((x0.max(x1) + r).ceil() as i64);
                if left > right {
                    continue;
                }
                let row = &mut out[j as usize * g.n + left as usize..=j as usize * g.n + right as usize];
                for (k, value) in row.iter_mut().enumerate() {
                    let px = (left + k as i64) as f64 - a[0];
                    let t = if l2 > 0.0 { ((px * dx + py * dy) / l2).clamp(0.0, 1.0) } else { 0.0 };
                    let (ex, ey) = (px - t * dx, py - t * dy);
                    let half = a[2] + dh * t;
                    // Most texels hold a nearer corridor already: the root is taken only where this one wins.
                    let (d2, room) = (ex * ex + ey * ey, half - f64::from(*value));
                    if room > 0.0 && d2 < room * room {
                        *value = (half - d2.sqrt()) as f32;
                    }
                }
            }
        }
    }
    out
}

/// Signed distance (texels, positive inside, zero midway between two centres) to the region of a mask.
fn signed_distance(mask: &[bool], n: usize) -> Vec<f32> {
    let far = (REACH * REACH) as u8;
    let mut squared = vec![far; n * n];
    for (row, line) in mask.chunks_exact(n).enumerate() {
        for i in 1..n {
            if line[i] != line[i - 1] {
                squared[row * n + i - 1] = 0;
                squared[row * n + i] = 0;
            }
        }
    }
    for i in n..n * n {
        if mask[i] != mask[i - n] {
            squared[i - n] = 0;
            squared[i] = 0;
        }
    }
    squared_distance(&mut squared, n, n, REACH);
    let roots: Vec<f32> = (0..=REACH * REACH).map(|d| (d as f32).sqrt() + 0.5).collect();
    let signed = |(&d, &inside): (&u8, &bool)| if inside { roots[d as usize] } else { -roots[d as usize] };
    squared.iter().zip(mask).map(signed).collect()
}

/// Every texel a segment crosses, corners included; the parts outside the grid are left out.
fn crossed_cells(a: [f64; 2], b: [f64; 2], g: Grid, mut visit: impl FnMut(usize)) {
    let local = |p: [f64; 2]| [(p[0] - g.x) / g.cell, (p[1] - g.y) / g.cell];
    let (a, b) = (local(a), local(b));
    let d = [b[0] - a[0], b[1] - a[1]];
    let size = g.n as f64;
    // Liang-Barsky.
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for (p, q) in [(-d[0], a[0]), (d[0], size - a[0]), (-d[1], a[1]), (d[1], size - a[1])] {
        if p == 0.0 {
            if q < 0.0 {
                return;
            }
        } else if p < 0.0 {
            t0 = t0.max(q / p);
        } else {
            t1 = t1.min(q / p);
        }
    }
    if t0 > t1 {
        return;
    }
    let inside = |t: f64, k: usize| (a[k] + t * d[k]).clamp(0.0, size - 1e-9);
    let (from, to) = ([inside(t0, 0), inside(t0, 1)], [inside(t1, 0), inside(t1, 1)]);
    let mut cell = [from[0].floor() as i64, from[1].floor() as i64];
    let end = [to[0].floor() as i64, to[1].floor() as i64];
    let d = [to[0] - from[0], to[1] - from[1]];
    let step = d.map(|v| if v > 0.0 { 1i64 } else { -1 });
    let pace = d.map(|v| if v != 0.0 { (1.0 / v).abs() } else { f64::INFINITY });
    let next = |k: usize| {
        let edge = if d[k] > 0.0 { cell[k] as f64 + 1.0 } else { cell[k] as f64 };
        if d[k] != 0.0 { (edge - from[k]) / d[k] } else { f64::INFINITY }
    };
    let mut t = [next(0), next(1)];
    visit(cell[1] as usize * g.n + cell[0] as usize);
    for _ in 0..2 * g.n {
        if cell == end {
            break;
        }
        let both = (t[0] - t[1]).abs() < 1e-12;
        for k in 0..2 {
            if both || (t[k] < t[1 - k]) || (k == 1 && t[0] >= t[1]) {
                cell[k] += step[k];
                t[k] += pace[k];
                if !both {
                    break;
                }
            }
        }
        if cell.iter().any(|&v| v < 0 || v >= g.n as i64) {
            break;
        }
        visit(cell[1] as usize * g.n + cell[0] as usize);
    }
}

fn keep_greater(out: &mut [f32], other: &[f32]) {
    for (a, b) in out.iter_mut().zip(other) {
        *a = a.max(*b);
    }
}

/// The occupation texels of a land use on `g`. `data`, one after the other:
/// - its areas: `[count, (class, forest 0/1)*]`, then as many shapes;
/// - the grounds of the farms (shapes), opened in wild or wooded ground only;
/// - the defensive clearings (shapes) and the reserves of the towns (shapes);
/// - three lists of corridors: the open ways, the covered ways (the stands close over them) and the farm lanes.
pub fn occupation_texels(g: Grid, data: &[f64]) -> Vec<u8> {
    let n2 = g.n * g.n;
    let count = data.first().map_or(0, |v| *v as usize);
    let kinds: Vec<(u8, bool)> = data[1..1 + 2 * count].chunks_exact(2).map(|k| (k[0] as u8, k[1] != 0.0)).collect();
    let at = &mut (1 + 2 * count);
    let areas = read_shapes(data, at);
    let farms = read_shapes(data, at);
    let clearings = read_shapes(data, at);
    let reserves = read_shapes(data, at);
    let ways = read_corridors(data, at);
    let covered = read_corridors(data, at);
    let lanes = read_corridors(data, at);
    let (mut class, mut open, mut forest) = (vec![0u8; n2], vec![false; n2], vec![false; n2]);
    for (rings, &(kind, wooded)) in areas.iter().zip(&kinds) {
        fill_rings(rings, g, g.n, |from, to| {
            class[from..to].fill(kind);
            // Towns and defensive clearings give the distance to their edge below.
            if kind != BUILT && kind != CLEARING {
                open[from..to].fill(!wooded);
                forest[from..to].fill(wooded);
            }
        });
    }
    // Fields and plots keep their class.
    let wild = |class: u8, forest: bool| class != BUILT && (class == 0 || forest);
    for farm in &farms {
        fill_rings(farm, g, g.n, |from, to| {
            for i in from..to {
                if wild(class[i], forest[i]) {
                    (class[i], open[i], forest[i]) = (CLEARING, true, false);
                }
            }
        });
    }
    let corridor = corridor_distances(ways.iter(), g);
    let covered = corridor_distances(covered.iter(), g);
    let mark = |field: &Option<Vec<f32>>, class: &mut [u8], kind: u8| {
        for (i, _) in field.iter().flatten().enumerate().filter(|(_, d)| **d > 0.0) {
            if wild(class[i], forest[i]) && class[i] != CLEARING {
                class[i] = kind;
            }
        }
    };
    mark(&corridor, &mut class, CLEARING);
    // A covered way marks its own strip alone: the stands stay whole on both sides.
    mark(&covered, &mut class, COVERED_WAY);
    // A lane can be thinner than a texel: every cell it crosses is open.
    for lane in &lanes {
        for pair in lane.windows(2) {
            crossed_cells([pair[0][0], pair[0][1]], [pair[1][0], pair[1][1]], g, |i| {
                (class[i], open[i], forest[i]) = (CLEARANCE, true, false);
            });
        }
    }
    // Defensive clearings override reserves, fields and ways alike.
    for clearing in &clearings {
        fill_rings(clearing, g, g.n, |from, to| class[from..to].fill(CLEARING));
    }
    let (mut to_open, mut to_forest) = (signed_distance(&open, g.n), signed_distance(&forest, g.n));
    let mut cleared = vec![FAR; n2];
    shape_distances(&clearings, g, &mut cleared);
    let mut ground = cleared.clone();
    shape_distances(&reserves, g, &mut ground);
    if let Some(corridor) = &corridor {
        keep_greater(&mut ground, corridor);
    }
    // Open ground grows, woods shrink.
    for ((open, forest), d) in to_open.iter_mut().zip(&mut to_forest).zip(&ground) {
        *open = open.max(*d);
        *forest = forest.min(-d);
    }
    // Where no crown is rooted.
    shape_distances(&farms, g, &mut cleared);
    for field in [corridor, covered, corridor_distances(lanes.iter(), g)].iter().flatten() {
        keep_greater(&mut cleared, field);
    }
    let mut rgba = vec![0u8; 4 * n2];
    for (i, texel) in rgba.chunks_exact_mut(4).enumerate() {
        let near = |d: f32| byte(128.0 + 16.0 * f64::from(d));
        texel.copy_from_slice(&[near(to_open[i]), near(to_forest[i]), class[i], near(-cleared[i])]);
    }
    rgba
}

/// Marks the cells the shapes cover or touch: walls and supports thinner than a texel are kept, courtyards stay free.
fn mark_shapes(shapes: &[Shape], g: Grid, class: &mut [u8]) {
    for shape in shapes {
        fill_rings(shape, g, g.n, |from, to| class[from..to].fill(OCCUPIED));
        for ring in shape {
            for (k, a) in ring.iter().enumerate() {
                crossed_cells(*a, ring[(k + 1) % ring.len()], g, |i| class[i] = OCCUPIED);
            }
        }
    }
}

/// The texels of `source` on `g`, when they are cells of its own grid.
fn source_texels(source: &[u8], from: Grid, g: Grid) -> Option<Vec<u8>> {
    let (i, j) = (((g.x - from.x) / from.cell).round(), ((g.y - from.y) / from.cell).round());
    let off = (from.x + i * from.cell - g.x).abs().max((from.y + j * from.cell - g.y).abs());
    if (g.cell - from.cell).abs() > from.cell * 1e-9 || off > g.cell * 1e-6 {
        return None;
    }
    if i < 0.0 || j < 0.0 || i as usize + g.n > from.n || j as usize + g.n > from.n {
        return None;
    }
    let (i, j) = (i as usize, j as usize);
    let row = |k: usize| &source[((j + k) * from.n + i) * 4..((j + k) * from.n + i + g.n) * 4];
    Some((0..g.n).flat_map(row).copied().collect())
}

/// The occupation `source` (on `from`, empty without one) on the grid `g`, with the footprints of a town over it.
/// `data`: the footprints (shapes), then for a source on another grid its clearings (shapes) and all its ways
/// (corridors), drawn again on the new texels: resampled alone, a narrow road would be lost between them.
pub fn merged_texels(g: Grid, source: &[u8], from: Grid, data: &[f64]) -> Vec<u8> {
    let at = &mut 0;
    let shapes = read_shapes(data, at);
    let mut built = vec![FAR; g.n * g.n];
    shape_distances(&shapes, g, &mut built);
    let mut class = vec![0u8; g.n * g.n];
    let kept = if source.is_empty() { None } else { source_texels(source, from, g) };
    let mut rgba = kept.unwrap_or_else(|| {
        let mut rgba = [0, 0, 0, 255].repeat(g.n * g.n);
        if !source.is_empty() {
            resample(source, from, g, &mut rgba);
        }
        let mut cleared = vec![FAR; g.n * g.n];
        shape_distances(&read_shapes(data, at), g, &mut cleared);
        if let Some(ways) = corridor_distances(read_corridors(data, at).iter(), g) {
            keep_greater(&mut cleared, &ways);
        }
        for (texel, d) in rgba.chunks_exact_mut(4).zip(&cleared) {
            texel[3] = texel[3].min(byte(128.0 - 16.0 * f64::from(*d)));
        }
        rgba
    });
    mark_shapes(&shapes, g, &mut class);
    for ((texel, class), d) in rgba.chunks_exact_mut(4).zip(class).zip(built) {
        if class != 0 {
            texel[2] = class;
        }
        if d > FAR {
            let d = 16.0 * f64::from(d);
            texel[0] = texel[0].max(byte(128.0 + d));
            texel[1] = texel[1].min(byte(128.0 - d));
        }
    }
    rgba
}

/// The distances of `source` read between its texels and in the texels of `g`, its classes at the nearest one.
/// Measuring them again from the resampled classes would lose the edges of the polygons.
fn resample(source: &[u8], from: Grid, g: Grid, rgba: &mut [u8]) {
    let (sn, scale) = (from.n as i64, from.cell / g.cell);
    let taps = |origin: f64, own: f64, k: usize| {
        let v = (origin + (k as f64 + 0.5) * g.cell - own) / from.cell;
        let base = (v - 0.5).floor();
        let index = |b: f64| (b as i64).clamp(0, sn - 1) as usize;
        (0.0..sn as f64).contains(&v).then(|| (v.floor() as usize, index(base), index(base + 1.0), v - 0.5 - base))
    };
    let columns: Vec<_> = (0..g.n).map(|i| taps(g.x, from.x, i)).collect();
    let texel = |x: usize, y: usize| -> [u8; 4] {
        let at = (y * from.n + x) * 4;
        source[at..at + 4].try_into().unwrap()
    };
    for (j, line) in rgba.chunks_exact_mut(4 * g.n).enumerate() {
        let Some((sy, y0, y1, fy)) = taps(g.y, from.y, j) else { continue };
        for (out, column) in line.chunks_exact_mut(4).zip(&columns) {
            let &Some((sx, x0, x1, fx)) = column else { continue };
            let corners = [texel(x0, y0), texel(x1, y0), texel(x0, y1), texel(x1, y1)];
            let shares = [(1.0 - fx) * (1.0 - fy), fx * (1.0 - fy), (1.0 - fx) * fy, fx * fy];
            for k in [0, 1, 3] {
                let d: f64 = corners.iter().zip(shares).map(|(c, share)| (f64::from(c[k]) - 128.0) * share).sum();
                out[k] = byte(128.0 + d * scale);
            }
            out[2] = texel(sx, sy)[2];
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rect(x: f64, y: f64, w: f64, h: f64) -> Ring {
        vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
    }

    /// Signed distance to a shape, positive inside (m).
    fn exact(shape: &Shape, p: [f64; 2]) -> f64 {
        let (mut inside, mut best) = (false, f64::INFINITY);
        for ring in shape {
            for (k, b) in ring.iter().enumerate() {
                let a = ring[(k + ring.len() - 1) % ring.len()];
                let (dx, dy) = (b[0] - a[0], b[1] - a[1]);
                let t = (((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy)).clamp(0.0, 1.0);
                best = best.min((p[0] - a[0] - t * dx).hypot(p[1] - a[1] - t * dy));
                if (a[1] > p[1]) != (b[1] > p[1]) && p[0] < dx * (p[1] - a[1]) / dy + a[0] {
                    inside = !inside;
                }
            }
        }
        if inside { best } else { -best }
    }

    #[test]
    fn shape_distances_are_exact_near_the_edges_and_the_same_in_a_window() {
        let moat = vec![vec![[5.0, 24.0], [30.0, 21.0], [44.0, 40.0], [20.0, 60.0]]];
        let shapes = vec![vec![rect(-9.0, 6.0, 48.0, 37.0), rect(10.3, 14.8, 21.0, 20.0)], moat, vec![rect(72.2, 1.0, 0.3, 40.0)]];
        let g = Grid { x: 0.0, y: 0.0, cell: 3.0, n: 24 };
        let mut whole = vec![FAR; 24 * 24];
        shape_distances(&shapes, g, &mut whole);
        let mut window = vec![FAR; 100];
        shape_distances(&shapes, Grid { x: 27.0, y: 27.0, cell: 3.0, n: 10 }, &mut window);
        for j in 0..10 {
            assert_eq!(window[j * 10..j * 10 + 10], whole[(j + 9) * 24 + 9..(j + 9) * 24 + 19]);
        }
        for (i, &d) in whole.iter().enumerate() {
            let p = [((i % 24) as f64 + 0.5) * 3.0, ((i / 24) as f64 + 0.5) * 3.0];
            let real = shapes.iter().map(|s| exact(s, p)).fold(f64::NEG_INFINITY, f64::max) / 3.0;
            let allowed = if real.abs() <= 1.0 { 1e-5 } else { 0.7072 };
            assert!((f64::from(d) - real.clamp(-8.0, 8.0)).abs() <= allowed, "{p:?}: {d} for {real}");
        }
    }

    #[test]
    fn squared_distances_match_every_site() {
        let (width, height, reach) = (70, 40, 12);
        let sites = [(3usize, 4usize), (9, 30), (11, 31), (50, 2), (69, 39), (52, 20), (60, 21)];
        let mut grid = vec![144u8; width * height];
        sites.iter().for_each(|&(x, y)| grid[y * width + x] = 0);
        squared_distance(&mut grid, width, height, reach);
        for (i, &d) in grid.iter().enumerate() {
            let near = sites.iter().map(|&(x, y)| x.abs_diff(i % width).pow(2) + y.abs_diff(i / width).pow(2)).min().unwrap();
            assert_eq!(d as usize, near.min(144), "{} {}", i % width, i / width);
        }
    }
}
