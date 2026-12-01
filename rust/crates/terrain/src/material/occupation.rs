//! Retained land-use material from terrainMaterialOccupation.ts.

use super::forest::ByteTexture;
use super::land::noise;
use super::{
    Color, MaterialSample, Point, dot, length, mix, mix_color, smooth, tint, to_display, to_linear,
    unit,
};
use crate::forest::forest_hash;
use std::array::from_fn;

const FIELD: usize = 1;
const MEADOW: usize = 2;
const PASTURE: usize = 3;
const ORCHARD: usize = 4;
const GARDEN: usize = 5;
pub(super) const HEATH: usize = 6;
const TOWN: usize = 7;
const BUILDING: usize = 8;
const LANE: usize = 9;
const MARSH: usize = 10;

pub(super) fn tended_share(classes: [f32; 13]) -> f32 {
    classes[FIELD]
        + classes[ORCHARD]
        + classes[GARDEN]
        + classes[TOWN]
        + classes[BUILDING]
        + classes[LANE]
}

pub(super) struct Site {
    pub world: Point,
    pub footprint: f32,
    pub seed: u32,
    pub date: f32,
    pub humidity: f32,
    pub wet: f32,
    pub snow: f32,
    pub floor: f32,
    pub micro: Color,
    pub gradient: Point,
}

pub(super) struct Paint {
    target: Color,
    roughness: f32,
    opacity: f32,
    extra_snow: f32,
    field_share: f32,
    field_slope: Point,
    marsh: f32,
    pub orchard: f32,
    pub heath: f32,
}

impl Paint {
    pub fn guide(&self, open: Color) -> Color {
        mix_color(
            mix_color(open, self.target, self.opacity),
            [0.88, 0.91, 0.91],
            self.extra_snow,
        )
    }

    pub fn apply_albedo(&self, albedo: Color, floor: f32) -> Color {
        let target = to_linear(self.target.map(|v| v * floor));
        let snow = to_linear([0.88, 0.91, 0.91].map(|v| v * floor));
        mix_color(
            mix_color(albedo, target, self.opacity),
            snow,
            self.extra_snow,
        )
    }

    pub fn apply(&self, site: &Site, material: &mut MaterialSample) {
        if self.opacity <= 0.0 && self.extra_snow <= 0.0 {
            return;
        }
        material.albedo = to_display(self.apply_albedo(to_linear(material.albedo), site.floor));
        material.roughness = mix(material.roughness, self.roughness, self.opacity);
        let [dx, dy] = site.gradient;
        let normal = mix_color(
            material.normal,
            unit([-dx, -dy, 1.0]),
            self.opacity * self.marsh * 0.6,
        );
        material.normal = unit([
            normal[0] - self.field_slope[0] * self.opacity * self.field_share,
            normal[1] - self.field_slope[1] * self.opacity * self.field_share,
            normal[2],
        ]);
    }
}

fn surface(world: Point, scale: f32, salt: u32) -> f32 {
    noise([world[0] / scale, world[1] / scale, 0.0], salt)
}

pub(super) fn paint(
    classes: &ByteTexture,
    detail: Option<&ByteTexture>,
    signed_distances: Point,
    site: &Site,
    open: Color,
) -> Option<Paint> {
    let [open_distance, wood_distance] = signed_distances;
    let distance = open_distance.min(-wood_distance);
    if distance <= 0.0 {
        return None;
    }
    let Site {
        world,
        footprint: fp,
        seed,
        date,
        humidity,
        wet,
        snow,
        ..
    } = *site;
    let dry = (1.0 - smooth(0.8, 2.0, humidity)) * (1.0 - wet);
    let green = 0.5 - 0.5 * (date * std::f32::consts::TAU).cos();
    let micro = site.micro.map(|v| v.clamp(0.35, 1.65));
    let bare = from_fn(|i| open[i] / micro[i]);
    let cell = classes.cell();
    let salt = seed.wrapping_add(1091);
    let ws = (cell / 24.0).max(1.0);
    let broad = [
        surface(world, 43.0 * ws, salt),
        surface(world, 43.0 * ws, salt.wrapping_add(1)),
    ];
    let drift = (0.35 * cell).min(8.0);
    let mut weights = classes.classes(from_fn(|i| world[i] + broad[i] * drift));
    weights[TOWN] += weights[BUILDING];
    let mut hard = weights[0] + weights[12];
    let detail = detail.filter(|grid| grid.contains(world));
    let detailed = weights[FIELD] + weights[ORCHARD] + weights[GARDEN];
    if let Some(detail) =
        detail.filter(|_| detailed > 0.0 && detailed < 1.0 && weights[TOWN] < 0.001)
    {
        let near = 1.0 - smooth(detail.cell(), 2.0 * detail.cell(), fp);
        if near > 0.0 {
            let w = 0.5 * fp.max(0.25);
            let share = mix(detailed, smooth(-w, w, edge_distance(detail, world)), near);
            let rest = 1.0 - detailed;
            let other = if rest > 0.001 {
                (1.0 - share) / rest
            } else {
                0.0
            };
            hard *= other;
            weights[LANE] *= other;
            for class in [FIELD, ORCHARD, GARDEN] {
                weights[class] *= share / detailed;
            }
        }
    }
    let tended =
        weights[FIELD] + weights[ORCHARD] + weights[GARDEN] + weights[TOWN] + weights[LANE];
    let wild = (1.0 - tended - hard).max(0.0);
    let covered = tended + wild;
    if covered <= 0.0 {
        return None;
    }
    if wild > 0.001 {
        let wandered = from_fn(|i| {
            world[i]
                + (broad[i] * 16.0
                    + surface(world, 13.0 * ws, salt.wrapping_add(2 + i as u32)) * 6.0)
                    * ws
        });
        let wild_weights = classes.classes(wandered);
        weights[MEADOW] = wild
            * (1.0 - wild_weights[PASTURE] - wild_weights[HEATH] - wild_weights[MARSH]).max(0.0);
        for class in [PASTURE, HEATH, MARSH] {
            weights[class] = wild * wild_weights[class];
        }
    } else {
        for class in [MEADOW, PASTURE, HEATH, MARSH] {
            weights[class] = 0.0;
        }
    }

    let mut target = [0.0; 3];
    let mut roughness = 0.0;
    let mut field = None;
    for class in [
        FIELD, ORCHARD, GARDEN, TOWN, LANE, MEADOW, PASTURE, HEATH, MARSH,
    ] {
        let weight = weights[class] / covered;
        if weight <= 0.0 {
            continue;
        }
        let (color, rough) = if let (FIELD, Some(grid)) = (class, detail) {
            let sample = holding(grid, site, green, bare, dry);
            let result = (sample.color, sample.roughness);
            field = Some(sample);
            result
        } else {
            class_material(class, site, green, bare, dry)
        };
        for i in 0..3 {
            target[i] += weight * (color[i] * micro[i]).clamp(0.0, 1.0);
        }
        roughness += weight * rough;
    }

    let field_share = field.as_ref().map_or(0.0, |_| weights[FIELD]);
    let edge_width = if field_share > 0.5 * covered {
        fp.max((cell * 0.6).min(12.0))
    } else {
        (fp * 2.0).max((cell * 3.0).min(45.0))
    };
    let width = (edge_width * (1.0 + 1.5 * dry)).min(cell * 6.0);
    let paint_snow = field
        .as_ref()
        .and_then(|sample| sample.crop.map(|crop| (sample, crop)))
        .filter(|_| (0.0..1.0).contains(&snow))
        .map_or(snow, |(sample, crop)| {
            let h = 0.5 + 0.5 * (crop * 211.0 + 0.7).sin();
            let limit = 1.0 - smooth(0.0, (fp * 0.8).max(1.5), sample.edge);
            let own = (snow + (h - 0.5) * 2.8 * snow * (1.0 - snow)).clamp(0.0, 1.0)
                * (1.0 - 0.3 * limit);
            mix(snow, own, field_share / covered)
        });
    let wild_dry = 0.3 * (weights[MEADOW] + weights[MARSH]) + weights[PASTURE] + weights[HEATH];
    let opacity = smooth(0.0, width, distance)
        * (1.0 - dry * wild_dry / covered)
        * (1.0 - paint_snow)
        * covered;
    Some(Paint {
        target,
        roughness,
        opacity,
        extra_snow: (paint_snow - snow).max(0.0) * covered,
        field_share,
        field_slope: field.map_or([0.0; 2], |sample| sample.slope),
        marsh: weights[MARSH],
        orchard: (2.0 * weights[ORCHARD] - 1.0).clamp(0.0, 1.0),
        heath: weights[HEATH],
    })
}

fn edge_range(grid: &ByteTexture) -> f32 {
    (2.5 * grid.cell()).max(6.0)
}

fn edge_distance(grid: &ByteTexture, world: Point) -> f32 {
    (2.0 * grid.edge(world) - 1.0) * edge_range(grid)
}

fn holding_position(grid: &ByteTexture, world: Point, fp: f32) -> (Point, f32) {
    let cell = grid.cell();
    let sd = edge_distance(grid, world);
    let mut at = world;
    if fp < cell * 2.0 && sd.abs() < cell * 1.2 {
        let stencil = [[0.0, 1.0], [-0.866_025_4, -0.5], [0.866_025_4, -0.5]];
        let mut g = [0.0; 2];
        for dir in stencil {
            let alpha = grid.edge(from_fn(|i| world[i] + dir[i] * cell * 0.5));
            for i in 0..2 {
                g[i] += alpha * dir[i];
            }
        }
        let magnitude = length(g);
        if magnitude * 4.0 * edge_range(grid) / (1.5 * cell) > 0.5 {
            at = from_fn(|i| world[i] + g[i] / magnitude * (cell * 1.2 - sd));
        }
    }
    (at, sd.max(0.0))
}

struct Holding {
    color: Color,
    roughness: f32,
    slope: Point,
    crop: Option<f32>,
    edge: f32,
}

fn holding(grid: &ByteTexture, site: &Site, green: f32, bare: Color, dry: f32) -> Holding {
    let Site {
        world,
        footprint: fp,
        seed,
        date,
        ..
    } = *site;
    let (at, edge) = holding_position(grid, world, fp);
    let lod = (fp / grid.cell()).log2().max(0.0);
    let [crop_byte, row_cos, row_sin, alpha] = grid.sample(at, lod);
    let mut holding = Holding {
        color: mix_color(bare, [0.39, 0.36, 0.22], 0.5),
        roughness: 0.94,
        slope: [0.0; 2],
        crop: None,
        edge,
    };
    if alpha <= 0.0 {
        return holding;
    }
    holding.crop = Some(crop_byte);
    let salt = seed.wrapping_add(977);
    let patchy = noise([world[0] / 70.0, world[1] / 70.0, crop_byte * 23.0], salt);
    let soil = noise(
        [world[0] / 23.0, world[1] / 23.0, crop_byte * 23.0],
        salt.wrapping_add(1),
    );
    let crop = (crop_byte + patchy * 0.012).clamp(0.0, 1.0);
    let mut color = mix_color(
        field_tone(crop, green, date),
        field_dry(crop, green, bare),
        dry,
    );
    let yellow = smooth(0.45, 0.52, crop) * (1.0 - smooth(0.62, 0.69, crop));
    if yellow > 0.0 {
        color = mix_color(color, yellow_crop(crop, date), yellow);
    }
    let mottle = smooth(0.25, 0.9, 0.5 + 0.5 * (crop_byte * 157.0 + 1.3).sin());
    color = color.map(|v| v * (1.0 + mottle * (0.025 * patchy + 0.02 * soil)));

    let ridge = (1.0 - smooth(2.4, 5.0, fp))
        * (1.0 - smooth(0.16, 0.24, crop))
        * smooth(0.35, 0.75, 0.5 + 0.5 * (crop_byte * 97.0 + 0.4).sin());
    let row = 1.0 - smooth(0.35, 0.95, fp);
    if ridge > 0.0 || row > 0.0 {
        let angle = 0.5 * (row_sin * 2.0 - 1.0).atan2(row_cos * 2.0 - 1.0);
        let (sin, cos) = angle.sin_cos();
        let across = [-sin, cos];
        let u = dot(world, across);
        let (sin, cos) = (u * std::f32::consts::TAU / 10.0).sin_cos();
        color = color.map(|v| v * (1.0 + 0.018 * cos * ridge));
        let mut slope = -sin * 0.04 * ridge;
        if row > 0.0 {
            let v = dot(world, [across[1], -across[0]]);
            let wander = noise([v / 70.0, u / 240.0, 0.0], salt.wrapping_add(2)) * 3.0;
            let (sin, cos) = ((u + wander * 0.2) * 3.3069).sin_cos();
            let grain = noise([u * 2.4, v * 0.35, 0.0], salt.wrapping_add(3));
            color = color.map(|v| v * (1.0 + row * (0.06 * cos + 0.05 * grain)));
            slope -= sin * 0.14 * row;
        }
        holding.slope = across.map(|v| v * slope);
    }
    let speck = 1.0 - smooth(0.25, 0.7, fp);
    if speck > 0.0 {
        let n = surface(world, 1.0 / 1.7, salt.wrapping_add(4));
        color = color.map(|v| v * (1.0 + speck * 0.05 * n));
    }
    let close = 1.0 - smooth(0.7, 2.6, fp);
    if close > 0.0 {
        let balk =
            close * smooth(-0.15, 0.35, patchy) * (1.0 - smooth(0.12, 0.55, edge + 0.15 * soil));
        let grass = mix_color([0.33, 0.31, 0.21], [0.32, 0.38, 0.22], green)
            .map(|v| v * (1.0 + 0.08 * patchy));
        color = mix_color(color, grass, balk * 0.45);
        holding.roughness = mix(0.94, 0.86, balk);
    }
    let limit = (1.0 - smooth(0.0, (fp * 0.8).max(1.2), edge))
        * (1.0 - close)
        * (1.0 - smooth(14.0, 40.0, fp));
    if limit > 0.0 {
        let contrast = smooth(
            0.04,
            0.15,
            (grid.sample(world, lod + 1.5)[0] - crop_byte).abs(),
        );
        color = color
            .map(|v| v * (1.0 - 0.1 * limit * contrast * smooth(-0.3, 0.3, soil + 0.5 * patchy)));
    }
    holding.color = color;
    holding
}

fn ramp<const N: usize>(value: f32, stops: [(f32, Color); N]) -> Color {
    for pair in stops.windows(2) {
        let [(a, low), (b, high)] = [pair[0], pair[1]];
        if value < b {
            return mix_color(low, high, (value - a) / (b - a));
        }
    }
    stops[N - 1].1
}

fn winter_crop(crop: f32) -> Color {
    mix_color(
        [0.31, 0.25, 0.19],
        [0.25, 0.35, 0.19],
        smooth(0.3, 0.8, crop),
    )
}

fn field_tone(crop: f32, green: f32, date: f32) -> Color {
    let ripe = smooth(0.42, 0.5, date) * (1.0 - smooth(0.62, 0.68, date));
    let wheat = mix_color([0.58, 0.51, 0.32], [0.60, 0.54, 0.37], ripe);
    let color = ramp(
        crop,
        [
            (0.0, [0.31, 0.25, 0.19]),
            (0.07, [0.39, 0.32, 0.24]),
            (0.14, [0.44, 0.40, 0.31]),
            (0.21, [0.55, 0.49, 0.36]),
            (0.32, wheat),
            (0.43, [0.53, 0.51, 0.32]),
            (0.70, [0.45, 0.47, 0.34]),
            (0.79, [0.40, 0.45, 0.25]),
            (0.89, [0.33, 0.44, 0.22]),
            (1.0, [0.31, 0.39, 0.21]),
        ],
    );
    mix_color(winter_crop(crop), color, green)
}

fn field_dry(crop: f32, green: f32, bare: Color) -> Color {
    let turned = mix_color(bare, [0.40, 0.31, 0.22], 0.55);
    let fallow = mix_color(bare, [0.58, 0.50, 0.37], 0.45);
    let irrigated = mix_color([0.33, 0.38, 0.20], [0.25, 0.37, 0.17], green);
    let color = mix_color(turned, fallow, smooth(0.03, 0.17, crop));
    let color = mix_color(color, [0.66, 0.59, 0.42], smooth(0.17, 0.3, crop));
    let color = mix_color(color, irrigated, smooth(0.7, 0.8, crop));
    let winter = mix_color(turned, [0.31, 0.37, 0.20], smooth(0.3, 0.8, crop));
    mix_color(winter, color, green)
}

fn yellow_crop(crop: f32, date: f32) -> Color {
    let rape = [
        (0.12, 0.22, [0.33, 0.42, 0.21]),
        (0.28, 0.32, [0.58, 0.57, 0.31]),
        (0.40, 0.45, [0.47, 0.46, 0.29]),
        (0.58, 0.63, [0.55, 0.49, 0.36]),
        (0.78, 0.88, [0.28, 0.32, 0.20]),
    ]
    .into_iter()
    .fold([0.28, 0.32, 0.20], |c, (a, b, next)| {
        mix_color(c, next, smooth(a, b, date))
    });
    let sunflower = [
        (0.30, 0.40, [0.35, 0.42, 0.23]),
        (0.45, 0.50, [0.53, 0.50, 0.31]),
        (0.60, 0.66, [0.37, 0.33, 0.24]),
        (0.76, 0.84, [0.42, 0.36, 0.27]),
    ]
    .into_iter()
    .fold([0.35, 0.29, 0.21], |c, (a, b, next)| {
        mix_color(c, next, smooth(a, b, date))
    });
    mix_color(rape, sunflower, smooth(0.555, 0.585, crop))
}

fn class_material(class: usize, site: &Site, green: f32, bare: Color, dry: f32) -> (Color, f32) {
    let mut roughness = 0.9;
    let color = match class {
        FIELD => mix_color(
            mix_color([0.39, 0.32, 0.19], [0.38, 0.43, 0.20], green),
            bare,
            0.34,
        ),
        MEADOW | PASTURE => {
            let grazed = class == PASTURE;
            roughness = if grazed { 0.87 } else { 0.84 };
            grass(site, green, bare, grazed)
        }
        ORCHARD => {
            roughness = 0.87;
            mix_color(
                bare,
                mix_color([0.45, 0.43, 0.27], [0.42, 0.50, 0.27], green),
                0.85,
            )
        }
        GARDEN => {
            roughness = 0.86;
            mix_color(
                bare,
                mix_color([0.39, 0.35, 0.25], [0.33, 0.40, 0.24], green),
                0.75,
            )
        }
        HEATH => heath(site, green, bare),
        MARSH => {
            let (color, rough) = marsh(site, bare);
            roughness = rough;
            color
        }
        TOWN => town(site, green, bare),
        _ => {
            roughness = 0.91;
            mix_color(bare, [0.45, 0.40, 0.31], 0.55)
        }
    };
    let color = match class {
        FIELD => mix_color(color, field_dry(0.32, green, bare), dry),
        MEADOW => mix_color(
            color,
            mix_color(
                bare,
                [0.33, 0.40, 0.21].map(|v| v * (0.8 + 0.4 * green)),
                0.3,
            ),
            dry,
        ),
        PASTURE | HEATH => mix_color(color, bare, dry),
        ORCHARD | GARDEN => mix_color(color, mix_color(bare, [0.55, 0.47, 0.30], 0.55), 0.45 * dry),
        _ => color,
    };
    (color, roughness)
}

fn grass(site: &Site, green: f32, bare: Color, grazed: bool) -> Color {
    let Site {
        world,
        footprint: fp,
        seed,
        ..
    } = *site;
    let salt = seed.wrapping_add(1013);
    let broad = surface(world, 120.0, salt);
    let mid = surface(world, 34.0, salt.wrapping_add(1));
    let lush = mix_color([0.36, 0.38, 0.24], [0.30, 0.42, 0.21], green);
    let rank = mix_color([0.40, 0.37, 0.25], [0.40, 0.43, 0.24], green);
    let ragged = 0.12 + 0.05 * fp;
    let community =
        (1.0 - smooth(4.0, 14.0, fp)) * (smooth(-ragged, ragged, broad + 0.6 * mid) - 0.5);
    let mut color = mix_color(lush, rank, 0.5 + community);
    if grazed {
        color = mix_color(
            color,
            mix_color([0.42, 0.39, 0.28], [0.42, 0.44, 0.27], green),
            0.45,
        )
        .map(|v| v * (1.0 + 0.03 * community));
    } else {
        let keep = 1.0 - smooth(0.8, 2.2, fp);
        if keep > 0.0 {
            color = color.map(|v| {
                v * (1.0 + keep * 0.03 * (dot(world, [0.31, 0.95]) * 1.05 + 2.0 * broad).cos())
            });
        }
    }
    mix_color(bare, color, 0.62).map(|v| v * (1.0 + 0.035 * community))
}

fn heath(site: &Site, green: f32, bare: Color) -> Color {
    let Site {
        world,
        footprint: fp,
        seed,
        ..
    } = *site;
    let salt = seed.wrapping_add(1039);
    let broad = surface(world, 58.0, salt);
    let mid = surface(world, 15.0, salt.wrapping_add(1));
    let t = (0.5 + 0.8 * broad + 0.5 * mid).clamp(0.0, 1.0);
    let bracken = mix_color([0.40, 0.33, 0.23], [0.34, 0.37, 0.21], green);
    let gorse = mix_color([0.28, 0.30, 0.20], [0.25, 0.32, 0.18], green);
    let mut ground = mix_color(bare, mix_color(bracken, gorse, smooth(0.35, 0.75, t)), 0.5);
    if fp < 0.8 && t > 0.4 {
        let cell: Point = from_fn(|i| world[i] / 3.8 + [mid, broad][i]);
        let h = forest_hash(
            cell[0].floor() as i32,
            cell[1].floor() as i32,
            0,
            salt.wrapping_add(2),
        );
        let byte = |shift: u32| ((h >> shift) & 255) as f32 / 255.0;
        let d: Point =
            from_fn(|i| cell[i].rem_euclid(1.0) - 0.5 - 0.34 * (byte(8 * i as u32) - 0.5));
        let size = 0.14 + 0.08 * byte(16);
        let a = [d[0] / size, d[1] / (0.72 * size)];
        let b = [
            (d[0] - 0.6 * size) / (0.67 * size),
            (d[1] + 0.3 * size) / (0.8 * size),
        ];
        let tuft = (1.0 - dot(a, a).min(dot(b, b))).max(0.0);
        let seen = (1.0 - smooth(0.18, 0.8, fp)) * smooth(0.4, 0.68, t);
        ground = mix_color(
            ground,
            gorse.map(|v| v * (0.72 + 0.55 * tuft - 0.18 * a[1])),
            seen * smooth(0.0, 0.45, tuft),
        );
    }
    ground
}

fn marsh(site: &Site, bare: Color) -> (Color, f32) {
    let Site {
        world,
        footprint: fp,
        seed,
        ..
    } = *site;
    let salt = seed.wrapping_add(1061);
    let broad = surface(world, 41.0, salt);
    let mid = surface(world, 13.0, salt.wrapping_add(1));
    let keep = 1.0 - smooth(0.6, 1.8, fp);
    let seen = 1.0 - smooth(5.0, 12.0, fp);
    let ragged = (0.06 * fp).clamp(0.04, 0.5);
    let tussock = if keep > 0.0 {
        surface(world, 2.1, salt.wrapping_add(2)) * keep
    } else {
        0.0
    };
    let channel = broad - 0.3 * mid;
    let thread =
        (-1100.0 / (fp * fp).max(1.0) * channel * channel).exp2() * (1.0 - smooth(2.5, 6.0, fp));
    let pool = mix(
        0.33,
        smooth(
            0.47 - ragged,
            0.47 + ragged,
            broad + 0.45 * mid + 0.1 * tussock,
        )
        .max(0.85 * thread),
        seen,
    );
    let sedge = mix(
        0.5,
        smooth(-ragged, ragged, mid - 0.4 * broad + 0.3 * tussock),
        seen,
    );
    let rush = mix_color([0.30, 0.34, 0.20], [0.38, 0.36, 0.22], sedge)
        .map(|v| v * (1.0 + 0.09 * (smooth(0.1, 0.4, tussock) - 0.4 * keep)));
    (
        mix_color(mix_color(bare, rush, 0.6), [0.24, 0.29, 0.26], pool * 0.55),
        mix(0.78, 0.16, pool),
    )
}

fn town(site: &Site, green: f32, bare: Color) -> Color {
    let Site {
        world,
        footprint: fp,
        seed,
        ..
    } = *site;
    let salt = seed.wrapping_add(1103);
    let mid = surface(world, 19.0, salt);
    let keep = 1.0 - smooth(1.0, 3.0, fp);
    let fine = if keep > 0.0 {
        surface(world, 5.3, salt.wrapping_add(1)) * keep
    } else {
        0.0
    };
    let earth = mix_color(
        mix_color(
            winter_crop(0.3),
            mix_color([0.55, 0.49, 0.36], [0.58, 0.51, 0.32], (0.3 - 0.18) / 0.18),
            green,
        ),
        [0.56, 0.50, 0.38],
        0.25,
    );
    let soil = [bare[0], bare[1].min(mix(bare[0], bare[2], 0.35)), bare[2]];
    let luminance = |c: Color| c[0] * 0.2126 + c[1] * 0.7152 + c[2] * 0.0722;
    let ratio = luminance(earth) / luminance(soil).max(0.001);
    let earth = mix_color(earth, soil.map(|v| v * ratio), 0.4).map(|v| v * (1.0 + 0.08 * fine));
    let grass = mix_color([0.45, 0.42, 0.30], [0.41, 0.44, 0.28], green);
    let yard = mix_color(earth, grass, 0.6 * smooth(-0.1, 0.5, mid + 0.3 * fine));
    let lightness = mix(1.0, luminance(bare) / luminance(yard).max(0.001), 0.24);
    tint(yard, [lightness; 3])
}
