//! Filtered analytic ground fields from terrainGround.ts.

use super::{Point, dot, land::quintic};
use crate::forest::forest_hash;

const BANDS: [(f32, f32, f32, f32, Point, f32); 4] = [
    (8.0, 0.17, 0.35, 1.0, [0.8, 0.6], 0.2),
    (2.2, 0.04, 0.24, 0.5, [-0.6, 0.8], 1.8),
    (0.32, 0.012, 0.85, 0.5, [0.28, 0.96], 1.3),
    (0.055, 0.002, 0.72, 1.0, [-0.96, 0.28], 0.4),
];

pub(super) fn visibility(wavelength: f32, footprint: f32) -> f32 {
    1.0 - quintic(((footprint / wavelength - 0.18) / 0.24).clamp(0.0, 1.0))
}

pub(super) fn field(
    world: Point,
    seed: u32,
    footprint: f32,
    dry: f32,
    rock: f32,
) -> ([f32; 3], f32) {
    let mut field = [0.0; 3];
    let mut variance = 0.0;
    for (band, (wavelength, amplitude, aspect, width, [c, s], unresolved)) in
        BANDS.into_iter().enumerate()
    {
        let keep = visibility(wavelength * aspect * width, footprint);
        let slope = amplitude / wavelength;
        variance +=
            slope * slope * (1.0 + 1.0 / (aspect * aspect)) * unresolved * (1.0 - keep * keep);
        if keep <= 0.0 || dry <= 0.0 {
            continue;
        }
        let [c, s] = match (seed >> 29) & 3 {
            1 => [-s, c],
            2 => [-c, -s],
            3 => [s, -c],
            _ => [c, s],
        };
        let x = dot(world, [c, s]);
        let y = dot(world, [-s, c]);
        let salt = seed.wrapping_add(((band + 1) as u32).wrapping_mul(0x6c8e_9cf5));
        let amplitude = amplitude * keep * dry;
        let [value, gx, gy] = if band == 2 {
            let [h, dx, dy] = gravel([x / wavelength, y / (wavelength * aspect)], salt);
            let clasts = super::smooth(0.30, 0.75, rock);
            [
                (h - 0.1) * clasts,
                dx / wavelength * clasts,
                dy / (wavelength * aspect) * clasts,
            ]
        } else {
            let k = band as f32;
            let [n, dx, dy, dz] = noise_gradient(
                [
                    (0.36 * x + 0.48 * y) / wavelength + 17.137 + k * 9.173,
                    (0.48 * x + 0.64 * y) / (wavelength * aspect) + 3.731 - k * 5.731,
                    (-0.8 * x + 0.6 * y) / wavelength - 11.517 + k * 7.337,
                ],
                salt,
            );
            let inverse = (1.0 + n * n).sqrt().recip();
            let shape = if band < 2 { 0.5 } else { 1.0 };
            let derivative = shape * 0.72 * inverse * inverse * inverse / wavelength;
            [
                shape * 0.72 * n * inverse,
                (0.36 * dx + 0.48 * dy / aspect - 0.8 * dz) * derivative,
                (0.48 * dx + 0.64 * dy / aspect + 0.6 * dz) * derivative,
            ]
        };
        field[0] += value * amplitude;
        field[1] += (c * gx - s * gy) * amplitude;
        field[2] += (s * gx + c * gy) * amplitude;
    }
    (field, variance)
}

fn noise_gradient(point: [f32; 3], seed: u32) -> [f32; 4] {
    let floor = point.map(f32::floor);
    let cell = floor.map(|v| v as i32);
    let f: [f32; 3] = std::array::from_fn(|i| point[i] - floor[i]);
    let u = f.map(quintic);
    let du = f.map(|v| 30.0 * v * v * (v * (v - 2.0) + 1.0));
    let mut out = [0.0; 4];
    for k in 0..8 {
        let off = [k & 1, (k >> 1) & 1, k >> 2];
        let h = forest_hash(cell[0] + off[0], cell[1] + off[1], cell[2] + off[2], seed);
        let g = [h, h >> 10, h >> 20].map(|v| (v & 1023) as f32 / 511.5 - 1.0);
        let w: [f32; 3] = std::array::from_fn(|i| if off[i] == 0 { 1.0 - u[i] } else { u[i] });
        let d: [f32; 3] = std::array::from_fn(|i| if off[i] == 0 { -du[i] } else { du[i] });
        let n = (0..3).map(|i| g[i] * (f[i] - off[i] as f32)).sum::<f32>();
        let weight = w[0] * w[1] * w[2];
        out[0] += n * weight;
        for i in 0..3 {
            out[i + 1] += g[i] * weight + n * d[i] * w[(i + 1) % 3] * w[(i + 2) % 3];
        }
    }
    out.map(|v| v * 1.7)
}

fn gravel(point: Point, seed: u32) -> [f32; 3] {
    let [x, y] = point.map(f32::floor);
    let [fx, fy] = [point[0] - x, point[1] - y];
    let mut sum = [0.0; 3];
    for j in -1..=1 {
        for i in -1..=1 {
            let h = forest_hash(x as i32 + i, 0, y as i32 + j, seed);
            if h & 7 > 4 {
                continue;
            }
            let d = [
                fx - i as f32 - (h & 255) as f32 / 255.0,
                fy - j as f32 - ((h >> 8) & 255) as f32 / 255.0,
            ];
            let diagonal = std::f32::consts::FRAC_1_SQRT_2;
            let [c, s] = [
                [1.0, 0.0],
                [diagonal, diagonal],
                [0.0, 1.0],
                [-diagonal, diagonal],
            ][((h >> 24) & 3) as usize];
            let rx = 0.1 + 0.3 * ((h >> 16) & 15) as f32 / 15.0;
            let ry = 0.1 + 0.3 * ((h >> 20) & 15) as f32 / 15.0;
            let (u, v) = (dot(d, [c, s]) / rx, dot(d, [-s, c]) / ry);
            let t = 1.0 - u * u - v * v;
            if t > 0.0 {
                let weight = 0.6 + 1.8 * (h >> 28) as f32 / 15.0;
                let derivative = -4.0 * weight * t;
                sum[0] += weight * t * t;
                sum[1] += derivative * (c * u / rx - s * v / ry);
                sum[2] += derivative * (s * u / rx + c * v / ry);
            }
        }
    }
    let attenuation = (-sum[0]).exp();
    [
        1.0 - attenuation,
        sum[1] * attenuation,
        sum[2] * attenuation,
    ]
}
