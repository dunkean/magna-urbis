//! Retained world grids with GL's linear/clamp-to-edge addressing, as the GPU ground samples them.

use super::{Point, mix};
use std::array::from_fn;

/// Retained scalar texture already in the material's units.
#[derive(Clone, Copy)]
pub struct ScalarGrid<'a> {
    origin: Point,
    width: f32,
    size: usize,
    samples: &'a [f32],
}

impl<'a> ScalarGrid<'a> {
    pub fn new(origin: Point, width: f32, size: usize, samples: &'a [f32]) -> Self {
        assert!(width.is_finite() && width > 0.0 && size > 0);
        assert_eq!(size.checked_mul(size), Some(samples.len()));
        Self {
            origin,
            width,
            size,
            samples,
        }
    }

    pub fn sample(&self, world: Point) -> f32 {
        Bilinear::at(world, self.origin, self.width, self.size).sample(|i| self.samples[i])
    }

    /// Side and texels.
    pub(super) fn texels(&self) -> (usize, &'a [f32]) {
        (self.size, self.samples)
    }
}

pub(super) struct Bilinear {
    corners: [usize; 4],
    fraction: Point,
}

impl Bilinear {
    pub fn at(world: Point, origin: Point, width: f32, n: usize) -> Self {
        let [x, y] = from_fn(|i| {
            (((world[i] - origin[i]) / width) * n as f32 - 0.5).clamp(0.0, (n - 1) as f32)
        });
        let (ix, iy) = (x as usize, y as usize);
        let (jx, jy) = ((ix + 1).min(n - 1), (iy + 1).min(n - 1));
        Self {
            corners: [iy * n + ix, iy * n + jx, jy * n + ix, jy * n + jx],
            fraction: [x - ix as f32, y - iy as f32],
        }
    }

    pub fn sample(&self, texel: impl Fn(usize) -> f32) -> f32 {
        let [a, b, c, d] = self.corners.map(texel);
        let [u, v] = self.fraction;
        mix(mix(a, b, u), mix(c, d, u), v)
    }
}
