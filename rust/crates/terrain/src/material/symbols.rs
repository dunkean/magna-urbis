use serde::{Deserialize, Serialize};

use super::{
    Color, ForestField, Point, forest::stand_mosaic, hypsometry::unit_value, length, mix,
    mix_color, smooth,
};
use crate::forest::forest_hash;

mod scalloped;

const SPACING: f32 = 6.0;
const MAX_TREE_REACH: f32 = 9.6;
pub(super) const WOOD_REACH: f32 = 22.0;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum WoodDrawing {
    Scalloped,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct WoodSymbols {
    pub fill: Color,
    pub ink: Color,
    pub wash: Color,
    pub wash_opacity: f32,
    pub density: f32,
    pub leaf: f32,
    pub autumn: f32,
    pub snow: f32,
    pub spring: f32,
    pub conifer: f32,
    pub palm: f32,
    pub larch: f32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub drawing: Option<WoodDrawing>,
}

impl WoodSymbols {
    pub(super) fn valid(&self) -> bool {
        self.fill
            .into_iter()
            .chain(self.ink)
            .chain(self.wash)
            .chain([
                self.wash_opacity,
                self.density,
                self.leaf,
                self.autumn,
                self.snow,
                self.spring,
                self.conifer,
                self.palm,
                self.larch,
            ])
            .all(unit_value)
    }

    pub(super) fn paint(
        &self,
        mut color: Color,
        forest: &ForestField,
        world: Point,
        footprint: f32,
        seed: u32,
        cache: &mut WoodCell,
    ) -> Color {
        let occupation = forest.occupation(world);
        let woods = occupation.woods;
        if woods <= -0.5 * footprint || occupation.class == 4 || occupation.clearing {
            return color;
        }
        let inside = (0.5 + woods / footprint).clamp(0.0, 1.0);
        let depth_scale = (7.5 * occupation.cell / 84.0).min(1.0);
        for (start, end, opacity) in [
            (0., 0., 0.18),
            (4., 12., 0.2),
            (10., 30., 0.24),
            (18., 54., 0.32),
            (28., 84., 0.46),
        ] {
            let depth = if end > 0.0 {
                smooth(start * depth_scale, end * depth_scale, woods)
            } else {
                1.0
            };
            let weight = inside * depth * opacity * self.wash_opacity;
            for (channel, wash) in color.iter_mut().zip(self.wash) {
                *channel *= mix(1.0, wash, weight);
            }
        }

        let visible = 1.0 - smooth(3.125, 4.0, footprint);
        if visible <= 0.0 || woods <= 0.0 {
            return color;
        }
        let cell = world.map(|p| (p / SPACING).floor() as i32);
        if cache.cell != Some(cell) {
            cache.cell = Some(cell);
            cache.marks.clear();
            let scalloped = self.drawing == Some(WoodDrawing::Scalloped);
            let reach = if scalloped { 3 } else { 2 };
            for dy in -reach..=reach {
                for dx in -reach..=reach {
                    let x = cell[0].wrapping_add(dx);
                    let y = cell[1].wrapping_add(dy);
                    let mark = if scalloped {
                        cache
                            .scalloped
                            .get([x, y], || self.scalloped_mark(forest, x, y, seed))
                    } else {
                        self.mark(forest, x, y, seed)
                    };
                    if let Some(mark) = mark {
                        cache.marks.push(mark);
                    }
                }
            }
            if scalloped {
                cache.marks.sort_unstable_by(|a, b| {
                    a.center[1]
                        .total_cmp(&b.center[1])
                        .then(a.center[0].total_cmp(&b.center[0]))
                });
            }
        }
        for mark in &cache.marks {
            color = if self.drawing == Some(WoodDrawing::Scalloped) {
                mark.paint_scalloped(color, self, world, footprint, visible)
            } else {
                mark.paint(color, self.ink, world, footprint, visible)
            };
        }
        color
    }

    fn mark(&self, forest: &ForestField, x: i32, y: i32, seed: u32) -> Option<Mark> {
        let salt = seed ^ 0x51ed_270b;
        let placement = forest_hash(x, y, 1201, salt);
        let species = forest_hash(x, y, 1202, salt);
        if byte(species, 0) >= self.density {
            return None;
        }
        let center = [
            (x as f32 + 0.15 + 0.7 * byte(placement, 0)) * SPACING,
            (y as f32 + 0.15 + 0.7 * byte(placement, 8)) * SPACING,
        ];
        let size = byte(placement, 16);
        let radius = if size > 0.94 {
            7.8
        } else {
            4.7 + 3.5 * size * size
        };
        let occupation = forest.occupation(center);
        let wood = occupation.woods;
        if wood < radius * 1.2
            || occupation.clearing
            || matches!(occupation.class, 4 | 5 | 8 | 9 | 11 | 12)
        {
            return None;
        }
        let (glade, threshold) = stand_mosaic(center, seed);
        if threshold >= mix(0.78, 0.95, smooth(0.0, 24.0, wood)) {
            return None;
        }
        let pick = byte(species, 24);
        let needle =
            self.conifer > 0.0 && byte(species, 8) < (self.conifer + 0.9 * glade).clamp(0.0, 1.0);
        let palm = !needle && pick < self.palm;
        let larch = needle && pick < self.larch;
        let deciduous = larch || (!needle && !palm);
        let bare = deciduous && byte(placement, 24) >= self.leaf;
        let kind = if bare {
            Crown::Bare
        } else if needle {
            Crown::Needle
        } else if palm {
            Crown::Palm
        } else {
            Crown::Broadleaf
        };
        let tone = byte(forest_hash(x, y, 1203, salt), 0);
        let mut fill = mix_color(self.fill, self.ink, 0.06 + 0.32 * tone);
        if deciduous && !bare {
            let fall = if larch || pick < 0.34 {
                [0.83, 0.64, 0.24]
            } else if pick < 0.68 {
                [0.80, 0.48, 0.18]
            } else {
                [0.66, 0.30, 0.17]
            };
            fill = mix_color(fill, fall, 0.6 * self.autumn);
            fill = mix_color(fill, [0.65, 0.74, 0.45], 0.32 * self.spring);
        }
        Some(Mark {
            center,
            radius,
            kind,
            fill,
            snow: self.snow,
            variant: byte(species, 16),
        })
    }
}

#[derive(Default)]
pub(super) struct WoodCell {
    cell: Option<[i32; 2]>,
    marks: Vec<Mark>,
    scalloped: scalloped::MarkCache,
}

#[derive(Clone, Copy)]
enum Crown {
    Broadleaf,
    Needle,
    Bare,
    Palm,
}

#[derive(Clone, Copy)]
struct Mark {
    center: Point,
    radius: f32,
    kind: Crown,
    fill: Color,
    snow: f32,
    variant: f32,
}

impl Mark {
    fn paint(&self, color: Color, ink: Color, world: Point, footprint: f32, visible: f32) -> Color {
        let [x, y] = std::array::from_fn(|i| (world[i] - self.center[i]) / self.radius);
        if x.abs().max(y.abs()) > MAX_TREE_REACH / self.radius + footprint / self.radius {
            return color;
        }
        let edge = (0.42 * footprint / self.radius).max(0.025);
        let radial = length([x, y]);
        let distance = match self.kind {
            Crown::Broadleaf => {
                let skew = (self.variant - 0.5) * 0.45;
                (length([x + 0.31, y + skew]) - 0.57)
                    .min(length([x - 0.31, y + 0.12]) - 0.55)
                    .min(length([x - skew, y + 0.38]) - 0.52)
                    .min(length([x - 0.24 - skew, y - 0.31]) - 0.51)
                    .min(length([x + 0.21, y - 0.27]) - 0.56)
            }
            Crown::Needle => {
                let angle = y.atan2(x) + std::f32::consts::TAU * self.variant;
                let teeth = 8.0 + (3.0 * self.variant).floor();
                radial - (0.61 + 0.07 * (angle * teeth).cos())
            }
            Crown::Bare => {
                let branch = (x.abs() + 0.48 * y + 0.08).abs();
                let fork = (x.abs() + 0.9 * y + 0.21).abs();
                (x.abs().min(branch).min(fork) - 0.045).max(radial - 0.76)
            }
            Crown::Palm => {
                let angle = y.atan2(x) + self.variant;
                let frond = (angle * 3.5).sin().abs() * radial;
                (frond - 0.15).max(radial - 0.92)
            }
        };
        let coverage = 1.0 - smooth(-edge, edge, distance);
        let line = smooth(-0.08 - edge, -0.08 + edge, distance);
        let shade = smooth(-0.75, 0.8, x + y);
        let snow = self.snow * (1.0 - shade) * 0.65;
        let core_ink = if matches!(self.kind, Crown::Needle) {
            0.35 * (1.0 - smooth(0.14, 0.24, radial))
        } else {
            0.0
        };
        let fill = mix_color(
            mix_color(self.fill, ink, 0.4 * shade + core_ink),
            [0.965, 0.969, 0.953],
            snow,
        );
        let symbol = if matches!(self.kind, Crown::Bare) {
            ink
        } else {
            mix_color(fill, ink, 0.68 * line)
        };
        mix_color(color, symbol, 0.9 * visible * coverage)
    }
}

fn byte(hash: u32, shift: u32) -> f32 {
    ((hash >> shift) & 255) as f32 / 256.0
}

pub(super) fn texture(world: Point, scale: f32, seed: u32) -> f32 {
    let p = world.map(|v| v / scale);
    let [x, y] = p.map(|v| v.floor() as i32);
    let [u, v] = p.map(|v| smooth(0.0, 1.0, v - v.floor()));
    let hash = |i, j| (forest_hash(i, j, 0, seed) >> 8) as f32 / 16_777_216.0;
    mix(
        mix(hash(x, y), hash(x.wrapping_add(1), y), u),
        mix(
            hash(x, y.wrapping_add(1)),
            hash(x.wrapping_add(1), y.wrapping_add(1)),
            u,
        ),
        v,
    )
}
