//! Signed coastal distance fields (port of web/src/render/terrainSea.ts
//! `coastDistances`): the Euclidean distance from each texel centre to the
//! sub-cell zero contour of the field (marching squares, linear crossings),
//! capped at the band, negative where the field is positive (land for a
//! height, water for a negated lake field).
//!
//! The distance is to the interpolated contour segments, not to raster cells,
//! so a pixel EDT would change it. Narrow bands stamp each segment's
//! neighbourhood and are exact; wide bands hand the nearest segment from
//! texel to texel, within a tenth of a texel (0.065 at worst on seas,
//! archipelagos and ponds of 1024 texels).

use super::contours::cell_segments;

#[derive(Clone, Copy)]
struct Segment {
    ax: f64,
    ay: f64,
    bx: f64,
    by: f64,
}

impl Segment {
    #[inline]
    fn distance2(&self, x: f64, y: f64) -> f64 {
        let (dx, dy) = (self.bx - self.ax, self.by - self.ay);
        let t = (((x - self.ax) * dx + (y - self.ay) * dy) / (dx * dx + dy * dy).max(1e-20)).clamp(0.0, 1.0);
        let (ex, ey) = (x - self.ax - t * dx, y - self.ay - t * dy);
        ex * ex + ey * ey
    }
}

/// Zero-contour segments of the field, sample (x, y) at ((x + 0.5) cell, (y + 0.5) cell).
fn zero_segments(height: &[f32], n: usize, cell: f64) -> Vec<Segment> {
    let (ox, oy) = (cell / 2.0, cell / 2.0);
    let point = |x: usize, y: usize, side: u8| -> [f64; 2] {
        // (edge from corner (x, y) to its right neighbour, or down for a vertical edge)
        let (cx, cy, vertical) = match side {
            0 => (x, y, false),
            1 => (x + 1, y, true),
            2 => (x, y + 1, false),
            _ => (x, y, true),
        };
        let a = height[cy * n + cx] as f64;
        let (b, dx, dy) = if vertical { (height[(cy + 1) * n + cx] as f64, 0.0, 1.0) } else { (height[cy * n + cx + 1] as f64, 1.0, 0.0) };
        let t = if a == b { 0.5 } else { (0.0 - a) / (b - a) };
        let tt = t.clamp(0.0, 1.0);
        [ox + (cx as f64 + dx * tt) * cell, oy + (cy as f64 + dy * tt) * cell]
    };
    let mut segments = Vec::new();
    for y in 0..n.saturating_sub(1) {
        for x in 0..n - 1 {
            let base = y * n + x;
            let (v0, v1, v2, v3) = (height[base] as f64, height[base + 1] as f64, height[base + n + 1] as f64, height[base + n] as f64);
            let (pairs, count) = cell_segments(v0, v1, v2, v3, 0.0);
            for &(a, b) in &pairs[..count] {
                let (p, q) = (point(x, y, a), point(x, y, b));
                segments.push(Segment { ax: p[0], ay: p[1], bx: q[0], by: q[1] });
            }
        }
    }
    segments
}

/// Signed distance to the zero contour of `height` (n × n, texel spacing
/// `cell`), capped at `band`.
pub fn coast_distances(height: &[f32], n: usize, cell: f64, band: f64) -> Vec<f32> {
    if n == 0 || height.len() < n * n {
        return Vec::new();
    }
    let segments = zero_segments(height, n, cell);
    let unsigned = if band <= 24.0 * cell { narrow(&segments, n, cell, band) } else { wide(&segments, n, cell, band) };
    unsigned.iter().zip(height).map(|(&d, &h)| if h > 0.0 { -d as f32 } else { d as f32 }).collect()
}

/// Each segment updates only the texels within the band around it.
fn narrow(segments: &[Segment], n: usize, cell: f64, band: f64) -> Vec<f64> {
    if segments.is_empty() {
        return vec![band; n * n];
    }
    let mut best = vec![band * band; n * n];
    let last = (n - 1) as f64;
    for s in segments {
        let x0 = ((s.ax.min(s.bx) - band) / cell - 0.5).floor().max(0.0);
        let x1 = ((s.ax.max(s.bx) + band) / cell - 0.5).ceil().min(last);
        let y0 = ((s.ay.min(s.by) - band) / cell - 0.5).floor().max(0.0);
        let y1 = ((s.ay.max(s.by) + band) / cell - 0.5).ceil().min(last);
        if !(x0 <= x1 && y0 <= y1) {
            continue;
        }
        for y in y0 as usize..=y1 as usize {
            let py = (y as f64 + 0.5) * cell;
            let row = &mut best[y * n..y * n + n];
            for (x, slot) in row.iter_mut().enumerate().take(x1 as usize + 1).skip(x0 as usize) {
                let d = s.distance2((x as f64 + 0.5) * cell, py);
                if d < *slot {
                    *slot = d;
                }
            }
        }
    }
    best.into_iter().map(f64::sqrt).collect()
}

/// Every texel learns its nearest segment from its neighbours: the texels around each segment first, then a sweep down
/// and a sweep up, each row read both ways (the nearest-feature form of Danielsson's transform). Neighbours nearly
/// always share their segment, so a texel costs a few comparisons whatever the length of the coast.
fn wide(segments: &[Segment], n: usize, cell: f64, band: f64) -> Vec<f64> {
    if segments.is_empty() {
        return vec![band; n * n];
    }
    let centre = |k: usize| (k as f64 + 0.5) * cell;
    let mut nearest: Vec<(f64, u32)> = vec![(f64::INFINITY, u32::MAX); n * n];
    // A segment lies in one square of texel centres: its corners and the ring around them.
    for (id, s) in segments.iter().enumerate() {
        let first = |v: f64| ((v / cell - 1.5).floor().max(0.0) as usize).min(n - 1);
        let last = |v: f64| ((v / cell + 0.5).ceil().max(0.0) as usize).min(n - 1);
        for y in first(s.ay.min(s.by))..=last(s.ay.max(s.by)) {
            for x in first(s.ax.min(s.bx))..=last(s.ax.max(s.bx)) {
                let d = s.distance2(centre(x), centre(y));
                if d < nearest[y * n + x].0 {
                    nearest[y * n + x] = (d, id as u32);
                }
            }
        }
    }
    let offer = |slot: &mut (f64, u32), id: u32, x: usize, py: f64| {
        if id != slot.1 && id != u32::MAX {
            let d = segments[id as usize].distance2(centre(x), py);
            if d < slot.0 {
                *slot = (d, id);
            }
        }
    };
    for up in [false, true, false] {
        for k in 0..n {
            let y = if up { n - 1 - k } else { k };
            let py = centre(y);
            let (row, before) = if k == 0 {
                (&mut nearest[y * n..(y + 1) * n], None)
            } else if up {
                let (a, b) = nearest.split_at_mut((y + 1) * n);
                (&mut a[y * n..], Some(&b[..n]))
            } else {
                let (a, b) = nearest.split_at_mut(y * n);
                (&mut b[..n], Some(&a[(y - 1) * n..]))
            };
            if let Some(before) = before {
                for (x, slot) in row.iter_mut().enumerate() {
                    offer(slot, before[x].1, x, py);
                    offer(slot, before[x.saturating_sub(1)].1, x, py);
                    offer(slot, before[(x + 1).min(n - 1)].1, x, py);
                }
            }
            for x in 1..n {
                let id = row[x - 1].1;
                offer(&mut row[x], id, x, py);
            }
            for x in (1..n).rev() {
                let id = row[x].1;
                offer(&mut row[x - 1], id, x - 1, py);
            }
        }
    }
    nearest.into_iter().map(|(d, _)| d.sqrt().min(band)).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    /// Fixture dumped from the TS `coastDistances` (both branches).
    #[test]
    fn coast_distances_match_typescript_fixture() {
        let fixture: Value = serde_json::from_str(include_str!("../../tests/fixtures/render-coast.json")).unwrap();
        let n = fixture["n"].as_u64().unwrap() as usize;
        let cell = fixture["cell"].as_f64().unwrap();
        let height: Vec<f32> = fixture["height"].as_array().unwrap().iter().map(|v| v.as_f64().unwrap() as f32).collect();
        for (branch, allowed) in [("narrow", 0.0), ("wide", 0.1 * cell)] {
            let band = fixture[branch]["band"].as_f64().unwrap();
            let got = coast_distances(&height, n, cell, band);
            let want = fixture[branch]["values"].as_array().unwrap();
            assert_eq!(got.len(), want.len());
            for (i, (g, w)) in got.iter().zip(want).enumerate() {
                let w = w.as_f64().unwrap() as f32;
                assert!(f64::from((g - w).abs()) <= allowed + 1e-5 * f64::from(w.abs().max(1.0)), "{branch} texel {i}: {g} vs {w}");
            }
        }
    }
}
