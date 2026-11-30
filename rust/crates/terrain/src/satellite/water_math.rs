use super::super::{dot, smooth, unit};
use crate::forest::forest_hash;

pub(super) fn mix(a: f32, b: f32, t: f32) -> f32 {
    a * (1.0 - t) + b * t
}

pub(super) fn rgb(a: [f32; 3], b: [f32; 3], t: f32) -> [f32; 3] {
    std::array::from_fn(|i| mix(a[i], b[i], t))
}

pub(super) fn fract(v: f32) -> f32 {
    v - v.floor()
}

pub(super) fn offset(p: [f32; 2], v: [f32; 2], k: f32) -> [f32; 2] {
    [p[0] + v[0] * k, p[1] + v[1] * k]
}

pub(super) fn normal(slope: [f32; 2]) -> [f32; 3] {
    unit([-slope[0], -slope[1], 1.0])
}

// terrainMaterial.ts surfaceNoise restricted to its z=0 lattice plane.
pub(super) fn noise(p: [f32; 2], salt: u32) -> f32 {
    let cell = p.map(|x| x.floor() as i32);
    let f = p.map(fract);
    let u = f.map(|x| x * x * x * (x * (x * 6.0 - 15.0) + 10.0));
    let corner = |x: i32, y: i32| {
        let h = forest_hash(cell[0].wrapping_add(x), cell[1].wrapping_add(y), 0, salt);
        let g = [(h & 1023) as f32, ((h >> 10) & 1023) as f32].map(|v| v / 511.5 - 1.0);
        dot(g, [f[0] - x as f32, f[1] - y as f32])
    };
    let a = corner(0, 0);
    let b = corner(0, 1);
    let x = a + (corner(1, 0) - a) * u[0];
    let y = b + (corner(1, 1) - b) * u[0];
    (x + (y - x) * u[1]) * 5.25
}

pub(super) fn pattern(p: [f32; 2], scale: f32, fp: f32, salt: u32) -> f32 {
    let keep = 1.0 - smooth(scale * 0.12, scale * 0.3, fp);
    if keep > 0.0 {
        noise(p.map(|x| x / scale), salt) * keep
    } else {
        0.0
    }
}
