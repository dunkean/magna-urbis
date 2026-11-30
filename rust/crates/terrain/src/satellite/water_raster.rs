//! World-space views of the retained water textures.

use super::super::smooth;
use super::math::{fract, mix};

/// A borrowed, north-first row-major raster. Its origin is the northwest
/// corner of its first cell. Use the same raster for every tile of a revision.
#[derive(Clone, Copy)]
pub struct WaterGrid<'a, T> {
    origin: [f32; 2],
    size: [usize; 2],
    pub(super) spacing: f32,
    data: &'a [T],
}

pub(super) struct Quad {
    values: [f32; 4],
    fraction: [f32; 2],
}

impl Quad {
    pub(super) fn value(&self) -> f32 {
        let [a, b, c, d] = self.values;
        let [u, v] = self.fraction;
        mix(mix(a, b, u), mix(c, d, u), v)
    }

    pub(super) fn gradient(&self, spacing: f32) -> [f32; 2] {
        let [a, b, c, d] = self.values;
        let [u, v] = self.fraction;
        [
            mix(b - a, d - c, v) / spacing,
            mix(c - a, d - b, u) / spacing,
        ]
    }
}

impl<'a, T: Copy> WaterGrid<'a, T> {
    pub fn new(origin: [f32; 2], size: [usize; 2], spacing: f32, data: &'a [T]) -> Self {
        assert!(origin.into_iter().all(f32::is_finite));
        assert!(spacing.is_finite() && spacing > 0.0 && size.into_iter().all(|n| n > 0));
        assert_eq!(size[0].checked_mul(size[1]), Some(data.len()));
        Self {
            origin,
            size,
            spacing,
            data,
        }
    }

    fn coordinates(&self, world: [f32; 2]) -> [f32; 2] {
        std::array::from_fn(|i| (world[i] - self.origin[i]) / self.spacing)
    }

    fn at(&self, [x, y]: [usize; 2]) -> T {
        self.data[y * self.size[0] + x]
    }

    pub(super) fn nearest(&self, world: [f32; 2]) -> Option<T> {
        let p = self.coordinates(world);
        if (0..2).all(|i| (0.0..self.size[i] as f32).contains(&p[i])) {
            Some(self.at(p.map(|v| v as usize)))
        } else {
            None
        }
    }

    pub(super) fn quad(&self, world: [f32; 2], read: impl Fn(T) -> f32) -> Quad {
        self.quad_at(self.coordinates(world).map(|p| p - 0.5), read)
    }

    fn quad_at(&self, coordinates: [f32; 2], read: impl Fn(T) -> f32) -> Quad {
        let last = self.size.map(|n| n - 1);
        let p: [f32; 2] = std::array::from_fn(|i| coordinates[i].clamp(0.0, last[i] as f32));
        let [x, y] = p.map(|v| v as usize);
        let (right, below) = ((x + 1).min(last[0]), (y + 1).min(last[1]));
        Quad {
            values: [[x, y], [right, y], [x, below], [right, below]].map(|p| read(self.at(p))),
            fraction: p.map(fract),
        }
    }
}

pub(super) struct LakeSite {
    pub shore: f32,
    pub inside_px: f32,
    pub distance: f32,
}

impl WaterGrid<'_, [f32; 2]> {
    // Same cubic control field and sub-cell shoreline as lakeGeometry.ts.
    fn lake_shore(&self, p: [f32; 2], procedural: bool) -> f32 {
        let weights = |t: f32| {
            let t2 = t * t;
            let t3 = t * t2;
            let u = 1.0 - t;
            [
                u * u * u,
                3.0 * t3 - 6.0 * t2 + 4.0,
                -3.0 * t3 + 3.0 * t2 + 3.0 * t + 1.0,
                t3,
            ]
            .map(|w| w / 6.0)
        };
        let [x, y] = p.map(|t| t.floor() as i32 - 1);
        let [wx, wy] = p.map(|t| weights(fract(t)));
        let mut shore = 0.0;
        for (j, v) in wy.into_iter().enumerate() {
            let sy = y + j as i32;
            for (i, u) in wx.into_iter().enumerate() {
                let sx = x + i as i32;
                let height = if (0..self.size[0] as i32).contains(&sx)
                    && (0..self.size[1] as i32).contains(&sy)
                {
                    self.at([sx as usize, sy as usize])[0]
                } else {
                    -4.0
                };
                shore += height * u * v;
            }
        }
        if procedural && shore.abs() < 0.8 {
            let hash = |x: i32, y: i32| {
                let h = (x as u32).wrapping_mul(374761393)
                    ^ (y as u32).wrapping_mul(668265263)
                    ^ 1597334677;
                let h = (h ^ (h >> 13)).wrapping_mul(1274126177);
                (h ^ (h >> 16)) as f32 / 4294967296.0 * 2.0 - 1.0
            };
            let noise = |scale| {
                let [gx, gy]: [f32; 2] = p.map(|v| v * scale);
                let [a, b] = [gx.floor() as i32, gy.floor() as i32];
                let [u, v] = [fract(gx), fract(gy)].map(|f| f * f * (3.0 - 2.0 * f));
                mix(
                    mix(hash(a, b), hash(a + 1, b), u),
                    mix(hash(a, b + 1), hash(a + 1, b + 1), u),
                    v,
                )
            };
            shore += (1.0 - smooth(0.5, 0.8, shore.abs()))
                * (0.18 * noise(0.7) + 0.055 * noise(2.3) + 0.018 * noise(6.1));
        }
        shore
    }

    pub(super) fn lake(&self, world: [f32; 2], fp: f32, procedural: bool) -> LakeSite {
        let p = self.coordinates(world).map(|v| v - 0.5);
        let shore = self.lake_shore(p, procedural);
        let d = 0.5 * fp / self.spacing;
        let dx = self.lake_shore([p[0] + d, p[1]], procedural)
            - self.lake_shore([p[0] - d, p[1]], procedural);
        let dy = self.lake_shore([p[0], p[1] + d], procedural)
            - self.lake_shore([p[0], p[1] - d], procedural);
        LakeSite {
            shore,
            inside_px: shore / (dx.abs() + dy.abs()).max(1e-4),
            distance: self.quad_at(p, |v| v[1]).value(),
        }
    }
}

/// Retained-water GPU bake, replayed against a common world raster.
#[derive(Clone, Copy)]
pub enum InlandWater<'a> {
    /// Premultiplied painted-water RGBA, including dry beds and bank damp.
    Painted(WaterGrid<'a, [u8; 4]>),
    /// Wet coverage from an unpainted retained path raster.
    Coverage(WaterGrid<'a, u8>),
}

impl InlandWater<'_> {
    pub(super) fn read(self, world: [f32; 2]) -> ([f32; 3], f32) {
        match self {
            Self::Painted(grid) => {
                let [r, g, b, a] = grid.nearest(world).unwrap_or_default();
                if a == 0 {
                    return ([0.0; 3], 0.0);
                }
                let coverage = a as f32 / 255.0;
                ([r, g, b].map(|v| v as f32 / a as f32), coverage)
            }
            Self::Coverage(grid) => (
                [0.0; 3],
                grid.nearest(world).unwrap_or_default() as f32 / 255.0,
            ),
        }
    }

    pub(super) fn coverage(self, world: [f32; 2]) -> f32 {
        let a = match self {
            Self::Painted(grid) => grid.nearest(world).unwrap_or_default()[3],
            Self::Coverage(grid) => grid.nearest(world).unwrap_or_default(),
        };
        a as f32 / 255.0
    }
}
