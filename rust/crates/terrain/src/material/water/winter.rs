//! Seasonal fresh-water sheets and coastal sea ice from terrainRenderV2Winter
//! and the pack surface in terrainRenderV2.

use super::super::{dot, length, smooth};
use super::math::{fract, mix, offset, pattern, rgb};
use crate::forest::forest_hash;
use std::f32::consts::TAU;

#[derive(Clone, Copy, Debug)]
pub struct WaterClimate {
    pub temperature: f32,
    pub rainfall: f32,
    pub season: f32,
    pub cold_offset: f32,
    pub thaw: f32,
    /// Season-interpolated sea-ice potential of a zoned map.
    pub sea_ice: Option<f32>,
}

impl Default for WaterClimate {
    fn default() -> Self {
        Self {
            temperature: 12.0,
            rainfall: 850.0,
            season: 0.5,
            cold_offset: 0.0,
            thaw: 0.0,
            sea_ice: None,
        }
    }
}

#[derive(Clone, Copy)]
pub(in crate::material) struct Winter {
    warmest: f32,
    coldest: f32,
    rainfall: f32,
    phase: f32,
    thaw: f32,
    sea_ice: Option<f32>,
    coast_snow: f32,
}

impl Winter {
    pub(in crate::material) fn new(climate: WaterClimate) -> Self {
        let amplitude = 6.0 + 0.5 * (10.0 - climate.temperature).max(0.0);
        let mut winter = Self {
            warmest: climate.temperature + amplitude,
            coldest: climate.temperature - amplitude - climate.cold_offset,
            rainfall: climate.rainfall,
            phase: 0.5 - 0.5 * (TAU * fract(climate.season + 1.0 - 0.08)).cos(),
            thaw: climate.thaw,
            sea_ice: climate.sea_ice,
            coast_snow: 0.0,
        };
        winter.coast_snow = smooth(0.325, 0.575, winter.snow(0.0, true));
        winter
    }

    fn snow(&self, altitude: f32, perennial: bool) -> f32 {
        let cooling = 0.0065 * altitude.max(0.0);
        let warm = self.warmest - cooling;
        let cold = self.coldest - cooling;
        let supply = self.rainfall / (10.0 * (warm + cold) + 280.0).max(120.0);
        let retention = smooth(0.12, 0.7, supply);
        let seasonal = smooth(2.0, -5.0, mix(cold, warm, self.phase) + self.thaw) * retention;
        if perennial {
            seasonal.max(smooth(2.5, -2.5, warm) * retention)
        } else {
            seasonal * (1.0 - smooth(0.5, 0.8, self.phase))
        }
    }

    pub(super) fn fresh_freeze(&self, altitude: f32) -> f32 {
        smooth(0.52, 0.80, self.snow(altitude, false))
    }

    pub(super) fn sea_state(&self, temperature: f32) -> [f32; 2] {
        let concentration = self
            .sea_ice
            .unwrap_or_else(|| smooth(-2.0, -9.0, temperature));
        [
            concentration,
            (1.0 - self.coast_snow) * (1.0 - smooth(0.82, 1.0, concentration)),
        ]
    }
}

pub(super) fn shelf(freeze: f32) -> f32 {
    2.0 + 90.0 * freeze * freeze + 600.0 * smooth(0.85, 1.0, freeze)
}

fn progress(c: f32, loose: f32, depth: f32) -> f32 {
    let reach = 2.0 + 24.0 * c * c;
    let fast = ((depth - 0.5 * reach) / (0.5 * reach + 40.0))
        .max(0.0)
        .min(mix(1.0, 0.3, (c / 0.82).clamp(0.0, 1.0)));
    let shallow = smooth(0.0, 3.0, depth);
    let fringe = 0.3 * (1.0 - shallow) - 0.12 * shallow * (1.0 - smooth(5.0, 20.0, depth));
    mix(fast, 1.0 - 0.7 * c + fringe, loose)
}

fn drop_floes(c: f32, t: f32) -> f32 {
    smooth(mix(0.15, 0.45, c), 1.0, t)
}

fn mean_pack(c: f32, t: f32) -> f32 {
    (1.0 - drop_floes(c, t)) * (1.0 - 0.25 * smooth(0.3, 1.0, t))
}

fn lead(distance: f32, margin: f32, fp: f32) -> f32 {
    (((distance + 0.5 * fp).min(margin) - (distance - 0.5 * fp).max(-margin)) / fp).clamp(0.0, 1.0)
}

struct Plate {
    edge: f32,
    id: f32,
    to_seed: [f32; 2],
}

fn plate(world: [f32; 2], scale: f32, salt: u32) -> Plate {
    let q = world.map(|v| v / scale);
    let cell = q.map(|v| v.floor() as i32);
    let local = q.map(fract);
    let (mut first, mut second) = (10.0, 10.0);
    let (mut first_delta, mut second_delta) = ([0.0; 2], [0.0; 2]);
    let mut id = 0.0;
    for y in -1..=1 {
        for x in -1..=1 {
            let h = forest_hash(cell[0].wrapping_add(x), cell[1].wrapping_add(y), 0, salt);
            let delta = [
                x as f32 + 0.1 + 0.8 * (h & 1023) as f32 / 1023.0 - local[0],
                y as f32 + 0.1 + 0.8 * ((h >> 10) & 1023) as f32 / 1023.0 - local[1],
            ];
            let d = dot(delta, delta);
            if d < first {
                second = first;
                second_delta = first_delta;
                first = d;
                first_delta = delta;
                id = (h >> 20) as f32 / 4095.0;
            } else if d < second {
                second = d;
                second_delta = delta;
            }
        }
    }
    Plate {
        edge: (second - first) / (2.0 * length(offset(second_delta, first_delta, -1.0))).max(1e-5)
            * scale,
        id,
        to_seed: first_delta.map(|v| v * scale),
    }
}

#[derive(Clone, Copy)]
struct IceSite {
    world: [f32; 2],
    fp: f32,
    seed: u32,
}

impl IceSite {
    fn pattern(self, scale: f32, salt: u32) -> f32 {
        pattern(self.world, scale, self.fp, self.seed.wrapping_add(salt))
    }
}

struct Pack {
    color: [f32; 3],
    body: f32,
    cover: f32,
    fracture: f32,
}

fn pack_surface(mut water: [f32; 3], site: IceSite, c: f32, raw: f32, gradient: [f32; 2]) -> Pack {
    let t = raw.clamp(0.0, 1.0);
    let pw = site.fp.max(0.3);
    let resolved = 1.0 - smooth(25.0, 60.0, site.fp);
    let gate = smooth(0.0, 0.25, c);
    let slush = (1.0 - smooth(0.1, 0.8, t)) * gate;
    water = rgb(water, [0.40, 0.50, 0.56], 0.65 * slush);

    let mut body = 0.0;
    let mut fracture = f32::INFINITY;
    let mut id3 = 0.0;
    if resolved > 0.0 {
        let warp = [
            site.pattern(260.0, 755),
            pattern(
                offset(site.world, [517.0, -293.0], 1.0),
                260.0,
                site.fp,
                site.seed.wrapping_add(756),
            ),
        ];
        let q = offset(site.world, warp, 38.0);
        let erode = site.pattern(16.0, 757);
        let erosion = (1.0 + 0.9 * erode).max(0.15);
        let mut scale = 140.0;
        let mut floe = plate(q, scale, site.seed.wrapping_add(751));
        fracture = floe.edge;
        let mut tf = (raw + dot(gradient, floe.to_seed)).clamp(0.0, 1.0);
        let margin =
            smooth(0.0, 0.15, tf) * (0.3 + (0.6 + 1.6 * tf) * fract(floe.id * 3.17)) * erosion;
        body = 1.0 - lead(floe.edge, margin, pw);
        if tf > 0.15 + 0.55 * floe.id {
            scale = 52.0;
            floe = plate(q, scale, site.seed.wrapping_add(754));
            tf = (raw + dot(gradient, floe.to_seed)).clamp(0.0, 1.0);
            let margin = (0.3 + (0.5 + 1.4 * tf) * fract(floe.id * 3.17)) * erosion;
            fracture = fracture.min(1.6 * floe.edge);
            body *= 1.0 - lead(floe.edge, margin, pw);
        }
        let radius = scale * mix(1.3, 0.42, smooth(0.25, 1.0, tf)) * (1.0 + 0.12 * erode);
        id3 = fract(floe.id * 3.17);
        body *= ((radius - length(floe.to_seed)) / pw + 0.5).clamp(0.0, 1.0)
            * f32::from(fract(floe.id * 7.13) >= drop_floes(c, tf));
    }
    let body = mix(body, mean_pack(c, t), 1.0 - resolved) * gate;
    let grain = 0.008 * site.pattern(120.0, 753);
    let tone = rgb(
        [0.75, 0.82, 0.87],
        [0.84, 0.89, 0.91].map(|v| v * (0.96 + 0.07 * id3 * resolved)),
        smooth(0.1, 0.45, t),
    )
    .map(|v| v + grain);
    if resolved > 0.0 {
        let brash = smooth(0.25, 0.6, site.pattern(22.0, 758)) * slush;
        water = rgb(water, tone.map(|v| v * 0.92), 0.7 * brash);
    }
    Pack {
        color: rgb(water, tone, body),
        body,
        cover: body + (1.0 - body) * 0.65 * slush,
        fracture,
    }
}

pub(super) fn sea_ice(
    water: [f32; 3],
    site: super::WaterSite,
    seed: u32,
    state: [f32; 2],
    coarse: bool,
) -> ([f32; 3], f32) {
    let [c, loose] = state;
    if c <= 0.0 {
        return (water, 0.0);
    }
    let depth = (-site.height).max(0.0);
    let raw = progress(c, loose, depth);
    if coarse {
        let ice = mean_pack(c, raw.clamp(0.0, 1.0)) * smooth(0.0, 0.25, c);
        return (rgb(water, [0.84, 0.89, 0.91], ice), ice);
    }
    let mut gradient = [0.0; 2];
    if site.footprint < 60.0 {
        gradient = site.gradient.map(|slope| {
            let step = slope * site.footprint * 0.5;
            (progress(c, loose, (depth - step).max(0.0))
                - progress(c, loose, (depth + step).max(0.0)))
                / site.footprint
        });
        let limit = (0.02 / length(gradient).max(1e-6)).min(1.0);
        gradient = gradient.map(|v| v * limit);
    }
    let pack = pack_surface(
        water,
        IceSite {
            world: site.world,
            fp: site.footprint,
            seed,
        },
        c,
        raw,
        gradient,
    );
    (pack.color, pack.cover)
}

#[derive(Default)]
pub(super) struct FreshIceSite {
    pub freeze: f32,
    pub channel: f32,
    pub still: f32,
    pub shore: f32,
    pub edge: f32,
}

impl FreshIceSite {
    pub(super) fn coverage(&self) -> f32 {
        let closed = smooth(0.91, 0.99, self.freeze);
        let river = closed.max((1.0 - self.channel) * smooth(0.0, 0.08, self.freeze));
        let lake = closed.max(smooth(-0.05, 0.05, self.freeze - 0.92 * self.shore));
        mix(river, lake, self.still)
    }
}

pub(super) fn channel_ice(freeze: f32, bank: f32, fp: f32, dpr: f32, coarse: bool) -> FreshIceSite {
    let (channel, edge) = if coarse {
        (if freeze <= 0.5 { 1.0 } else { 0.0 }, 0.0)
    } else {
        let reach = shelf(freeze) / fp;
        let inward = bank / fp;
        let inner = if freeze < 0.97 {
            0.5 + inward - reach.max(1.0)
        } else {
            1.0
        };
        let rim = 0.5 + inward - (1.6 * dpr).floor();
        (
            1.0 - (1.0 - smooth(0.35, 0.85, inner)) * reach.min(1.0),
            1.0 - smooth(0.2, 0.9, rim),
        )
    };
    FreshIceSite {
        freeze,
        channel,
        edge,
        ..FreshIceSite::default()
    }
}

pub(super) fn fresh_ice(
    world: [f32; 2],
    fp: f32,
    seed: u32,
    site: &FreshIceSite,
    coarse: bool,
) -> ([f32; 3], f32) {
    let cover = site.coverage();
    let FreshIceSite {
        freeze,
        still,
        edge,
        ..
    } = *site;
    let closed = smooth(0.91, 0.99, freeze);
    let mut ice = [0.75, 0.82, 0.87];
    if cover > 0.0 && !coarse {
        let frequency = if still < 0.5 { 9.0 } else { 1.35 };
        let p = IceSite {
            world: world.map(|v| v * frequency),
            fp: fp * frequency,
            seed,
        };
        let drift = p.pattern(96.0, 771);
        let frost = p.pattern(19.0, 773);
        let snow = smooth(-1.1, 1.2, drift + 0.30 * frost);
        let opening = 0.59 * (1.0 - smooth(0.32, 0.98, freeze)) + 0.24 * smooth(0.32, 1.3, -drift);
        let pack = pack_surface([0.30, 0.47, 0.55], p, 1.0, opening, [0.0; 2]);
        let dark = [0.72, 0.85, 0.92];
        ice = rgb(
            pack.color,
            std::array::from_fn(|i| pack.color[i] * dark[i]),
            0.75 * (1.0 - snow) * pack.body,
        );
        let width =
            mix(0.72, 1.25, still) * smooth(-0.65, 0.85, 0.24 - 0.68 * drift + 0.48 * frost);
        let seam = lead(pack.fracture, width, p.fp.max(0.3));
        ice = rgb(
            ice,
            [0.36, 0.50, 0.59],
            0.72 * pack.body * seam * (1.0 - smooth(16.0, 42.0, p.fp)),
        );
    }
    (
        rgb(
            ice,
            [0.47, 0.60, 0.67],
            0.42 * edge * mix(1.0, closed, still),
        ),
        cover,
    )
}
