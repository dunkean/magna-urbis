use std::{f64::consts::TAU, sync::OnceLock};

use super::{
    Color, Crown, ForestField, Mark, Point, SPACING, WoodSymbols, length, mix, mix_color, smooth,
};
use crate::forest::forest_hash;

const VARIANTS: usize = 24;
const SAMPLES: usize = 72;

// Keep negative results as well as crowns. Neighbouring pixel cells share most of their marks.
#[derive(Default)]
pub(super) struct MarkCache(Vec<Option<([i32; 2], Option<Mark>)>>);

impl MarkCache {
    pub(super) fn get(
        &mut self,
        key: [i32; 2],
        make: impl FnOnce() -> Option<Mark>,
    ) -> Option<Mark> {
        const SLOTS: usize = 1024;
        if self.0.is_empty() {
            self.0.resize(SLOTS, None);
        }
        let entry = &mut self.0[forest_hash(key[0], key[1], 0, 0) as usize & (SLOTS - 1)];
        if let Some((stored, mark)) = *entry {
            if stored == key {
                return mark;
            }
        }
        let mark = make();
        *entry = Some((key, mark));
        mark
    }
}

impl WoodSymbols {
    pub(super) fn scalloped_mark(
        &self,
        forest: &ForestField,
        x: i32,
        y: i32,
        seed: u32,
    ) -> Option<Mark> {
        let salt = ((u64::from(brush_hash(seed, 0.0, 0.0, 101)) * 0x7fff_ffff) >> 32) as u32;
        let candidate = |x: i32, y: i32| {
            let cx = (f64::from(x) + field_hash(x, y, salt)) * f64::from(SPACING);
            let cy = (f64::from(y) + field_hash(x, y, salt + 7)) * f64::from(SPACING);
            ([cx, cy], field_hash(x, y, salt + 17))
        };
        let (point, priority) = candidate(x, y);
        let center = point.map(|p| p as f32);
        let occupation = forest.occupation(center);
        let size = field_hash(x, y, salt + 23);
        let scale = if size > 0.94 {
            1.35 + (size - 0.94) * 4.0
        } else {
            0.72 + 0.55 * size * size
        } as f32;
        let pick = field_hash(x, y, salt + 29);
        let depth = smooth(0.0, 7.5 * occupation.cell.max(0.01), occupation.woods);
        if occupation.woods < 6.1 * scale
            || occupation.clearing
            || matches!(occupation.class, 4 | 5 | 8 | 9 | 11 | 12)
            || pick >= f64::from(self.density * (0.65 + 0.35 * depth))
        {
            return None;
        }
        for dy in -1..=1 {
            for dx in -1..=1 {
                let (neighbour, rank) = candidate(x.wrapping_add(dx), y.wrapping_add(dy));
                if rank < priority
                    && (point[0] - neighbour[0]).powi(2) + (point[1] - neighbour[1]).powi(2)
                        < 4.5_f64.powi(2)
                {
                    return None;
                }
            }
        }
        let needle = self.conifer > 0.0
            && (pick * 53.3).fract()
                < (f64::from(self.conifer) + (species_noise(point) - 0.5) * 1.3).clamp(0.0, 1.0);
        let variant = (pick * VARIANTS as f64) as usize;
        let tone =
            ((f64::from(brush_hash(seed, point[0], point[1], 83)) / 4294967296.0) * 12.0) as usize;
        let base = mix_color(self.fill, self.ink, 0.06 + (tone % 4) as f32 * 0.075);
        Some(Mark {
            center,
            radius: scale * if needle { needle_radius(variant) } else { 6.1 },
            kind: if needle {
                Crown::Needle
            } else {
                Crown::Broadleaf
            },
            fill: if needle {
                mix_color(base, self.ink, 0.38)
            } else {
                base
            },
            snow: self.snow,
            variant: variant as f32,
        })
    }
}

impl Mark {
    pub(super) fn paint_scalloped(
        &self,
        mut color: Color,
        style: &WoodSymbols,
        world: Point,
        footprint: f32,
        visible: f32,
    ) -> Color {
        let [x, y] = std::array::from_fn(|i| (world[i] - self.center[i]) / self.radius);
        let edge = (0.5 * footprint / self.radius).max(0.02);
        if x.abs().max(y.abs()) >= 1.32 + edge {
            return color;
        }
        let needle = matches!(self.kind, Crown::Needle);
        let ring = &silhouettes()[usize::from(needle)][self.variant as usize];
        let [x, y] = [x / ring.stretch, y];
        let phase = (y.atan2(x) / std::f32::consts::TAU).rem_euclid(1.0) * SAMPLES as f32;
        let at = phase as usize % SAMPLES;
        let radius = mix(
            ring.radius[at],
            ring.radius[(at + 1) % SAMPLES],
            phase.fract(),
        );
        let cover = |scale: f32, dx: f32, dy: f32| {
            1.0 - smooth(-edge, edge, length([x - dx, y - dy]) - radius * scale)
        };
        let body = cover(1.0, 0.0, 0.0);
        let dark = mix_color(self.fill, style.ink, if needle { 0.55 } else { 0.50 });
        let light = mix_color(self.fill, style.fill, if needle { 0.32 } else { 0.38 });
        let shadow = if needle { 0.28 } else { 0.22 };
        color = mix_color(color, style.ink, visible * shadow * cover(1.0, 0.12, 0.16));
        color = mix_color(color, self.fill, visible * 0.96 * body);
        color = mix_color(color, dark, visible * 0.57 * body * cover(0.82, 0.14, 0.16));
        color = mix_color(
            color,
            light,
            visible * (if needle { 0.5 } else { 0.82 }) * body * cover(0.60, -0.19, -0.19),
        );
        if self.snow > 0.0 {
            color = mix_color(
                color,
                [0.96, 0.965, 0.95],
                visible * 0.8 * self.snow * body * cover(0.7, -0.15, -0.17),
            );
        }
        if needle {
            color = mix_color(color, dark, visible * 0.6 * cover(0.30, 0.03, 0.04));
        } else {
            let diagonal = (x + y) * std::f32::consts::FRAC_1_SQRT_2;
            let line = ((diagonal - 0.30) / 0.15).round().clamp(0.0, 2.0) * 0.15 + 0.30;
            let hatch = (1.0 - smooth(0.018, 0.018 + edge, (diagonal - line).abs()))
                * cover(0.78, 0.0, 0.0);
            color = mix_color(color, style.ink, visible * 0.42 * hatch);
        }
        let rim = (1.0 - smooth(0.025, 0.025 + edge, (length([x, y]) - radius).abs()))
            * (if needle { 0.30 } else { 0.66 });
        mix_color(color, style.ink, visible * rim)
    }
}

struct Silhouette {
    radius: [f32; SAMPLES],
    stretch: f32,
}

fn silhouettes() -> &'static [[Silhouette; VARIANTS]; 2] {
    static SILHOUETTES: OnceLock<[[Silhouette; VARIANTS]; 2]> = OnceLock::new();
    SILHOUETTES.get_or_init(|| {
        std::array::from_fn(|species| {
            std::array::from_fn(|variant| {
                let h =
                    |salt| field_hash(variant as i32, if species == 0 { 101 } else { 307 }, salt);
                let (phase, phase2, bumps, stretch) = if species == 0 {
                    (
                        h(4) * TAU,
                        h(7) * TAU,
                        7 + (h(6) * 4.0) as usize,
                        1.0 + 0.12 * h(5),
                    )
                } else {
                    (
                        h(3) * TAU,
                        h(5) * TAU,
                        9 + (h(2) * 4.0) as usize,
                        1.0 + 0.1 * h(6),
                    )
                };
                let radius = std::array::from_fn(|k| {
                    let angle = k as f64 * TAU / SAMPLES as f64;
                    let tuft = h(40 + (k * bumps / SAMPLES) as u32);
                    let scallop = (angle * bumps as f64 * 0.5 + phase).sin().abs();
                    if species == 0 {
                        ((0.8
                            + 0.1 * (angle * 2.0 + phase2).sin()
                            + 0.06 * (angle * 3.0 + phase).sin()
                            + 0.05 * tuft)
                            * (0.8 + 0.2 * scallop.powf(0.4))) as f32
                    } else {
                        ((0.86
                            + 0.07 * (angle * 2.0 + phase2).sin()
                            + 0.04 * (angle * 3.0 + phase).sin()
                            + 0.04 * tuft)
                            * (0.93 + 0.07 * scallop.powf(0.6))) as f32
                    }
                });
                Silhouette {
                    radius,
                    stretch: stretch as f32,
                }
            })
        })
    })
}

fn needle_radius(variant: usize) -> f32 {
    (4.7 * (0.92 + 0.16 * field_hash(variant as i32, 307, 1))) as f32
}

fn field_hash(x: i32, y: i32, salt: u32) -> f64 {
    let h = (x as u32)
        .wrapping_mul(374761393)
        .wrapping_add((y as u32).wrapping_mul(668265263))
        .wrapping_add(salt.wrapping_mul(2246822519));
    let h = (h ^ (h >> 13)).wrapping_mul(1274126177);
    f64::from(h ^ (h >> 16)) / 4294967296.0
}

fn brush_hash(seed: u32, x: f64, y: f64, salt: u32) -> u32 {
    let h = (seed ^ (x * 1000.0 + 0.5).floor() as i64 as u32).wrapping_mul(0x85ebca6b);
    let h = (h ^ (y * 1000.0 + 0.5).floor() as i64 as u32 ^ salt).wrapping_mul(0xc2b2ae35);
    h ^ (h >> 16)
}

fn species_noise(point: [f64; 2]) -> f64 {
    [(1.0, 0.65), (3.1, 0.35)]
        .into_iter()
        .map(|(f, weight)| {
            let [x, y] = point.map(|v| v * f / 420.0);
            let [ix, iy] = [x.floor(), y.floor()];
            let [u, v] = [x - ix, y - iy].map(|v| v * v * (3.0 - 2.0 * v));
            let hash = |i, j| {
                let n = f64::sin(i * 127.1 + j * 311.7 + (9.0 + f * 13.0) * 74.7) * 43758.5453;
                n - n.floor()
            };
            let top = hash(ix, iy) * (1.0 - u) + hash(ix + 1.0, iy) * u;
            let bottom = hash(ix, iy + 1.0) * (1.0 - u) + hash(ix + 1.0, iy + 1.0) * u;
            weight * (top * (1.0 - v) + bottom * v)
        })
        .sum()
}
