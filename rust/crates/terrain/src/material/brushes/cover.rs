//! Climate cover and lattice noise of the brush stamp plan (placement.rs).

use super::BrushClimate;
use crate::material::{Point, smooth};

pub(super) fn hash(x: i32, y: i32, seed: u32) -> f64 {
    let mut h = (x as u32).wrapping_mul(0x9e3779b9) ^ (y as u32).wrapping_mul(0x85ebca6b) ^ seed;
    h = (h ^ (h >> 16)).wrapping_mul(0x7feb352d);
    h = (h ^ (h >> 15)).wrapping_mul(0x846ca68b);
    f64::from(h ^ (h >> 16)) / 4294967296.0
}

pub(super) fn noise([x, y]: Point, seed: u32) -> f32 {
    let (ix, iy) = (x.floor() as i32, y.floor() as i32);
    let (u, v) = (f64::from(x - x.floor()), f64::from(y - y.floor()));
    let curve = |t| t * t * (3.0 - 2.0 * t);
    let (u, v) = (curve(u), curve(v));
    let (jx, jy) = (ix.wrapping_add(1), iy.wrapping_add(1));
    let top = hash(ix, iy, seed) * (1.0 - u) + hash(jx, iy, seed) * u;
    let bottom = hash(ix, jy, seed) * (1.0 - u) + hash(jx, jy, seed) * u;
    (top * (1.0 - v) + bottom * v) as f32
}

pub(super) struct Cover {
    pub woods: f32,
    pub mountain: f32,
    pub dry: f32,
    pub wet: f32,
    pub snow: f32,
    pub temperature: f32,
}

pub(super) fn cover(
    climate: BrushClimate,
    height: f32,
    slope: f32,
    relief: f32,
    tpi: f32,
) -> Cover {
    let t = climate.temperature - 0.0065 * height;
    let valley = smooth(0.0, -0.12, tpi);
    let ridge = smooth(0.0, 0.12, tpi);
    let humid =
        climate.rainfall / (20.0 * t + 280.0).max(120.0) * (1.0 + 0.7 * valley - 0.18 * ridge);
    let rock = 0.83909965;
    let rock_eff = rock * (0.55 + 0.45 * smooth(0.3, 1.3, humid));
    let exposure = (smooth(rock_eff * 0.5, rock_eff * 1.3, slope) + 0.35 * ridge - 0.3 * valley)
        .clamp(0.0, 1.0);
    let hot = t + 6.0;
    let woods = (smooth(0.65, 2.1, humid)
        * smooth(5.5, 13.5, hot + 0.8 * valley)
        * (1.0 - smooth(rock * 0.9, rock * 1.6, slope))
        * (1.0 - 0.22 * ridge)
        + 0.14 * valley * smooth(2.0, 10.0, hot) * smooth(0.4, 1.2, humid))
        * (1.0 - exposure);
    let rugged = smooth(100.0, 850.0, relief);
    let mountain = (smooth(850.0, 2600.0, height) * (0.45 + 0.55 * rugged))
        .max(smooth(0.2, 0.65, slope) * rugged)
        * (1.0 - 0.94 * valley);
    Cover {
        woods: woods.clamp(0.0, 1.0),
        mountain: mountain.clamp(0.0, 1.0),
        dry: 1.0 - smooth(0.35, 1.0, humid),
        wet: smooth(1.8, 3.5, humid)
            * (1.0 - smooth(0.015, 0.08, slope))
            * (1.0 - smooth(50.0, 250.0, height)),
        snow: smooth(2.5, -2.5, hot) * smooth(60.0, 400.0, climate.rainfall),
        temperature: t - 6.0,
    }
}
