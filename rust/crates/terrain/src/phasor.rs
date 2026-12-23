//! Fine erosion ridges of the procedural relief: phasor noise carried along the slopes.
//!
//! Finite-support complex Gabor convolution followed by a rounded triangle profile (a new adaptation of Grenier 2024,
//! not upstream byte parity). Carriers use the slope at their immutable impulses, not a query-local rotation. The
//! WebGPU path computes the same relief in `rust/bridge/terrainCompactErosion.ts`.
use crate::terrain_par;
use std::f64::consts::{PI, TAU};

/// One impulse of an octave: its position (m), carrier direction, frequency and phase.
#[derive(Clone, Copy, Default)]
struct Impulse {
    x: f64,
    y: f64,
    ax: f64,
    ay: f64,
    frequency: f64,
    phase: f64,
}
/// The impulses of one octave over a square map, one per cell of `wave` metres, two cells beyond each edge: they do not
/// depend on the queried point.
struct Octave {
    wave: f64,
    /// Share of the octave the grid can show.
    resolved: f64,
    side: usize,
    impulses: Vec<Impulse>,
}

fn smooth(a: f64, b: f64, v: f64) -> f64 {
    let t = ((v - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}
fn hash(x: i32, y: i32, seed: i32) -> f64 {
    let mut h = (x.wrapping_mul(0x1f12_3bb5) ^ y.wrapping_mul(0x5f35_6495) ^ seed) as u32;
    h = (h ^ (h >> 16)).wrapping_mul(0x7feb_352d);
    h = (h ^ (h >> 15)).wrapping_mul(0x846c_a68b);
    f64::from(h ^ (h >> 16)) / 4_294_967_296.0
}
fn length(x: f64, y: f64) -> f64 {
    (x * x + y * y).sqrt()
}

fn octaves(width: f64, cell: f64, seed: i32, wavelength: f64, height: &(impl Fn(f64, f64) -> f64 + Sync)) -> Vec<Octave> {
    let mut out = vec![];
    for octave in 0..3 {
        let wave = wavelength / 3_f64.powi(octave);
        let resolved = smooth(4.0, 7.0, wave / cell);
        if resolved == 0.0 {
            break;
        }
        let side = (width / wave).floor() as usize + 5;
        let radius = cell.max(wave * 0.4);
        let mut impulses = vec![Impulse::default(); side * side];
        terrain_par::rows(&mut impulses, side, |j, row| {
            for (i, impulse) in row.iter_mut().enumerate() {
                let (ix, iy) = (i as i32 - 2, j as i32 - 2);
                let own = seed + octave * 17;
                let x = (f64::from(ix) + 0.15 + 0.7 * hash(ix, iy, own)) * wave;
                let y = (f64::from(iy) + 0.15 + 0.7 * hash(ix, iy, own + 1)) * wave;
                let sx = height(x + radius, y) - height(x - radius, y);
                let sy = height(x, y + radius) - height(x, y - radius);
                let len = length(sx, sy).max(1e-6);
                let (sn, cs) = ((hash(ix, iy, own + 2) - 0.5) * 0.5).sin_cos();
                *impulse = Impulse {
                    x,
                    y,
                    ax: (-sy * cs - sx * sn) / len,
                    ay: (-sy * sn + sx * cs) / len,
                    frequency: 0.85 + 0.3 * hash(ix, iy, seed + 3),
                    phase: hash(ix, iy, seed + 4),
                };
            }
        });
        out.push(Octave { wave, resolved, side, impulses });
    }
    out
}

fn relief_at(x: f64, y: f64, cell: f64, wavelength: f64, intensity: f64, octaves: &[Octave], height: &impl Fn(f64, f64) -> f64) -> f64 {
    let span = cell.max(wavelength * 0.3);
    let h = height(x, y);
    let (east, west, south, north) = (height(x + span, y), height(x - span, y), height(x, y + span), height(x, y - span));
    let slope = length((east - west) / (2.0 * span), (south - north) / (2.0 * span));
    let curvature = (east + west + south + north - 4.0 * h) / (span * span);
    let mask = smooth(0.012, 0.2, slope) * (1.0 - smooth(0.0005, 0.004, curvature)) * smooth(1.0, 12.0, h);
    if mask == 0.0 || intensity == 0.0 {
        return h;
    }
    let (mut delta, mut parent) = (0.0, 1.0);
    for octave in octaves {
        let wave = octave.wave;
        let (mut real, mut imag, mut weight) = (0.0, 0.0, 0.0);
        // The first of the five cells around the point's own, in a field that starts two cells before the map.
        let (cx, cy) = ((x / wave).floor() as usize, (y / wave).floor() as usize);
        for row in cy..cy + 5 {
            for impulse in &octave.impulses[row * octave.side + cx..][..5] {
                let (rx, ry) = ((x - impulse.x) / wave, (y - impulse.y) / wave);
                let rr = rx * rx + ry * ry;
                if rr >= 4.0 {
                    continue;
                }
                // The window only falls over the outer ring (1.3 to 2 wavelengths).
                let window = if rr < 1.69 { 1.0 } else { 1.0 - smooth(1.3, 2.0, rr.sqrt()) };
                let w = (-2.0 * rr).exp() * window;
                let (sn, cs) = (TAU * ((rx * impulse.ax + ry * impulse.ay) * impulse.frequency + impulse.phase)).sin_cos();
                real += w * cs;
                imag += w * sn;
                weight += w;
            }
        }
        let c = real / (real * real + imag * imag + 0.015 * weight * weight + 1e-12).sqrt();
        let pattern = 2.0 / PI * c.clamp(-1.0, 1.0).asin();
        delta += (wave * 0.025).min(slope * wave * 0.12) * intensity * mask * octave.resolved * parent * pattern;
        parent *= 0.2 * smooth(-0.8, 0.7, pattern);
    }
    (h + delta).max(0.3)
}

/// Adds the ridges to a square relief of `width` metres; flat, hollow and submerged ground keeps its height.
pub fn phasor_field(heights: &[f32], width: f64, seed: i32, wavelength: f64, intensity: f64) -> Vec<f32> {
    let n = heights.len().isqrt();
    assert!(n >= 2 && n * n == heights.len() && width > 0.0 && wavelength > 0.0);
    let cell = width / n as f64;
    let last = (n - 1) as f64;
    let height = |x: f64, y: f64| {
        let (px, py) = ((x / cell - 0.5).clamp(0.0, last), (y / cell - 0.5).clamp(0.0, last));
        let (ix, iy) = (px as usize, py as usize);
        let (tx, ty) = (px - ix as f64, py - iy as f64);
        let (jx, jy) = ((ix + 1).min(n - 1), (iy + 1).min(n - 1));
        let at = |a: usize, b: usize| f64::from(heights[b * n + a]);
        (at(ix, iy) * (1.0 - tx) + at(jx, iy) * tx) * (1.0 - ty) + (at(ix, jy) * (1.0 - tx) + at(jx, jy) * tx) * ty
    };
    let octaves = octaves(width, cell, seed, wavelength, &height);
    let mut out = vec![0.0; heights.len()];
    terrain_par::rows(&mut out, n, |y, row| {
        for (x, value) in row.iter_mut().enumerate() {
            *value = relief_at((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell, cell, wavelength, intensity, &octaves, &height) as f32;
        }
    });
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const N: usize = 256;
    fn field(f: impl Fn(f64, f64) -> f64) -> Vec<f32> {
        (0..N * N).map(|i| f((i % N) as f64 * 8.0, (i / N) as f64 * 8.0) as f32).collect()
    }
    const WIDTH: f64 = N as f64 * 8.0;

    #[test]
    fn flat_ground_submerged_ground_and_zero_intensity_keep_their_heights() {
        let slope = field(|x, y| 100.0 + 0.1 * x + 0.2 * y);
        for (input, intensity) in [(field(|_, _| 90.0), 1.0), (field(|x, _| -10.0 - 0.1 * x), 1.0), (slope.clone(), 0.0)] {
            assert_eq!(phasor_field(&input, WIDTH, 17, 90.0, intensity), input);
        }
        assert_ne!(phasor_field(&slope, WIDTH, 17, 90.0, 1.0), phasor_field(&slope, WIDTH, 19, 90.0, 1.0));
    }

    #[test]
    fn ridges_are_bounded_and_continuous_across_impulse_cells() {
        let input = field(|x, y| 200.0 + 0.15 * x + 0.2 * y + 3.0 * (x / 150.0).sin());
        let out = phasor_field(&input, WIDTH, 17, 90.0, 1.0);
        let changed = out.iter().zip(&input).filter(|(a, b)| (*a - *b).abs() > 0.01).count();
        assert!(changed > N * N / 2, "{changed}");
        assert!(out.iter().zip(&input).all(|(a, b)| (a - b).abs() < 4.0));
        let cell = WIDTH / N as f64;
        let height = |x: f64, y: f64| 200.0 + 0.15 * x + 0.2 * y + 3.0 * (x / 150.0).sin();
        let octaves = octaves(WIDTH, cell, 17, 90.0, &height);
        for boundary in [90.0, 180.0, 900.0] {
            let at = |x: f64| relief_at(x, 241.0, cell, 90.0, 1.0, &octaves, &height);
            assert!((at(boundary - 1e-4) - at(boundary + 1e-4)).abs() < 0.005, "{boundary}");
        }
    }
}
