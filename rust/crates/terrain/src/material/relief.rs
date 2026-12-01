//! Terrain height pyramid and cubic reconstruction.

use std::array::from_fn;

use super::{
    Point,
    identity::{Digest, Footprint},
};

/// Retained controls and the renderer's box-filtered levels.
pub struct HeightPyramid {
    origin: Point,
    width: f32,
    size: usize,
    controls: Vec<f32>,
    mips: Vec<Vec<f32>>,
}

impl HeightPyramid {
    pub fn new(origin: Point, width: f32, size: usize, controls: Vec<f32>) -> Self {
        assert!(width.is_finite() && width > 0.0 && size > 0);
        assert_eq!(size.checked_mul(size), Some(controls.len()));
        let mut mips = Vec::<Vec<f32>>::new();
        let mut n = size;
        while n > 1 && n.is_multiple_of(2) {
            let prev = mips.last().map_or(controls.as_slice(), Vec::as_slice);
            let half = n / 2;
            let level = (0..half * half)
                .map(|i| {
                    let j = 2 * ((i / half) * n + i % half);
                    // The JS pyramid sums the f32 controls as Numbers.
                    ((f64::from(prev[j])
                        + f64::from(prev[j + 1])
                        + f64::from(prev[j + n])
                        + f64::from(prev[j + n + 1]))
                        * 0.25) as f32
                })
                .collect();
            mips.push(level);
            n = half;
        }
        Self {
            origin,
            width,
            size,
            controls,
            mips,
        }
    }

    pub(super) fn lod(&self, footprint: f32) -> f32 {
        ((footprint / self.cell()).max(1.0).log2() - 0.5).clamp(0.0, self.mip_count() as f32)
    }

    pub(super) fn dependencies(&self, digest: &mut Digest, region: Footprint, spacing: f32) {
        let lod = self.lod(spacing);
        let lower = lod as usize;
        let upper = if lod.fract() > 0.001 && lower < self.mip_count() {
            lower + 1
        } else {
            lower
        };
        // The landform reads four height taps at this radius in addition to the local surface.
        let region = region.expand(300.0_f32.max(self.cell() * 2.0) + 32.0);
        for level in 0..=upper {
            if level != 0 && level != lower && level != upper {
                continue;
            }
            let side = self.size >> level;
            let controls = if level == 0 {
                &self.controls
            } else {
                &self.mips[level - 1]
            };
            digest.u32(level as u32);
            region.expand(4.0 * self.width / side as f32).grid(
                digest,
                self.origin,
                self.width,
                side,
                controls,
                |d, v| d.f32(*v),
            );
        }
    }

    pub(super) fn mip_count(&self) -> usize {
        self.mips.len()
    }

    pub(super) fn contains(&self, world: Point) -> bool {
        (0..2).all(|i| world[i] >= self.origin[i] && world[i] <= self.origin[i] + self.width)
    }

    pub fn bytes(&self) -> usize {
        (self.controls.len() + self.mips.iter().map(Vec::len).sum::<usize>()) * size_of::<f32>()
    }

    pub(super) fn cell(&self) -> f32 {
        self.width / self.size as f32
    }

    pub(super) fn controls(&self) -> (usize, &[f32]) {
        (self.size, &self.controls)
    }

    pub(super) fn controls_at(&self, origin: Point, width: f32, size: usize) -> Option<&[f32]> {
        (self.origin == origin && self.width == width && self.size == size)
            .then_some(&self.controls)
    }

    pub(super) fn level(&self, world: Point, lod: usize) -> Surface {
        self.sample_level::<true>(world, lod)
    }

    pub(super) fn filtered(&self, world: Point, lod: f32) -> Surface {
        let level = lod as usize;
        let lower = self.level(world, level);
        self.blend_surface(world, level, lod.fract(), lower)
    }

    pub(super) fn blend_surface(
        &self,
        world: Point,
        level: usize,
        blend: f32,
        lower: Surface,
    ) -> Surface {
        if blend <= 0.001 || level == self.mip_count() {
            return lower;
        }
        let upper = self.level(world, level + 1);
        Surface {
            height: super::mix(lower.height, upper.height, blend),
            gradient: from_fn(|i| super::mix(lower.gradient[i], upper.gradient[i], blend)),
        }
    }

    pub(super) fn height_level(&self, world: Point, lod: usize) -> f32 {
        self.sample_level::<false>(world, lod).height
    }

    fn sample_level<const GRADIENT: bool>(&self, world: Point, lod: usize) -> Surface {
        let n = self.size >> lod;
        let cell = self.cell() * (1 << lod) as f32;
        let data = if lod == 0 {
            &self.controls
        } else {
            &self.mips[lod - 1]
        };
        let [x, y] = from_fn(|i| (world[i] - self.origin[i]) / cell - 0.5);
        let (ix, wx, dx) = spline_weights(x);
        let (iy, wy, dy) = spline_weights(y);
        let last = n as isize - 1;
        let mut height = 0.0;
        let mut gradient = [0.0; 2];
        let cols: [usize; 4] = from_fn(|i| (ix + i as isize).clamp(0, last) as usize);
        for j in 0..4 {
            let row = (iy + j as isize).clamp(0, last) as usize * n;
            let mut value = 0.0;
            let mut derivative = 0.0;
            for i in 0..4 {
                let v = data[row + cols[i]];
                value += v * wx[i];
                if GRADIENT {
                    derivative += v * dx[i];
                }
            }
            height += value * wy[j];
            if GRADIENT {
                gradient[0] += derivative * wy[j];
                gradient[1] += value * dy[j];
            }
        }
        Surface {
            height,
            gradient: gradient.map(|v| v / cell),
        }
    }
}

fn spline_weights(g: f32) -> (isize, [f32; 4], [f32; 4]) {
    let f = g.floor();
    let t = g - f;
    let (t2, t3, u) = (t * t, t * t * t, 1.0 - t);
    (
        f as isize - 1,
        [
            u * u * u,
            3.0 * t3 - 6.0 * t2 + 4.0,
            -3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0,
            t3,
        ]
        .map(|w| w / 6.0),
        [
            -0.5 * u * u,
            1.5 * t2 - 2.0 * t,
            -1.5 * t2 + t + 0.5,
            0.5 * t2,
        ],
    )
}

#[derive(Clone, Copy)]
pub(super) struct Surface {
    pub height: f32,
    pub gradient: Point,
}
