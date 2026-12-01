//! Satellite stand and crown material from terrainForest.ts and Render V2.

use super::climate::{ClimateZone, Season};
use super::identity::{Digest, Footprint};
use super::land::{LandInputs, pattern, quintic};
use super::occupation::Paint;
use super::raster::Bilinear;
use super::variants::{PaperContext, brush};
use super::water::RiverTile;
use super::{
    Color, MaterialSample, Point, Tile, dot, dot3, length, mix, mix_color, smooth, tint,
    to_display, to_linear, unit,
};
use crate::forest::forest_hash;
use std::{array::from_fn, sync::Arc};

const BARE: f32 = 0.085;
const TAU_TABLE: [f32; 33] = [
    0.0, 0.0211, 0.0446, 0.066, 0.0881, 0.1113, 0.1338, 0.1573, 0.182, 0.2051, 0.2303, 0.2538,
    0.2796, 0.3045, 0.3293, 0.3546, 0.3816, 0.4091, 0.435, 0.4636, 0.4895, 0.5188, 0.5472, 0.5668,
    0.586, 0.6063, 0.6289, 0.6524, 0.6805, 0.7112, 0.751, 0.8099, 1.0,
];
const PATCH_CDF: [f32; 17] = [
    0.0, 0.0, 0.0001, 0.001, 0.0085, 0.0401, 0.1202, 0.2729, 0.5009, 0.7274, 0.8801, 0.9598,
    0.9914, 0.999, 0.9999, 1.0, 1.0,
];
const CROWN_CDF: [f32; 17] = [
    0.0, 0.0, 0.0, 0.0005, 0.0063, 0.0336, 0.1125, 0.2742, 0.4998, 0.7261, 0.8874, 0.9665, 0.9936,
    0.9994, 1.0, 1.0, 1.0,
];

pub(super) struct ByteTexture {
    origin: Point,
    width: f32,
    size: usize,
    levels: Vec<Vec<[u8; 4]>>,
}

impl ByteTexture {
    fn new(origin: Point, width: f32, size: usize, rgba: &[u8], mipmaps: bool) -> Self {
        assert!(width.is_finite() && width > 0.0 && size > 0);
        assert_eq!(
            size.checked_mul(size).and_then(|n| n.checked_mul(4)),
            Some(rgba.len())
        );
        let mut levels: Vec<Vec<[u8; 4]>> = vec![
            rgba.chunks_exact(4)
                .map(|p| p.try_into().unwrap())
                .collect::<Vec<_>>(),
        ];
        let mut side = size;
        while mipmaps && side >= 2 {
            let previous = levels.last().unwrap();
            let next_side = side / 2;
            let level = (0..next_side * next_side)
                .map(|i| {
                    let x = i % next_side;
                    let y = i / next_side;
                    let taps = Bilinear::at(
                        [x as f32 + 0.5, y as f32 + 0.5],
                        [0.0; 2],
                        next_side as f32,
                        side,
                    );
                    from_fn(|c| taps.sample(|p| f32::from(previous[p][c])).round() as u8)
                })
                .collect();
            levels.push(level);
            side = next_side;
        }
        Self {
            origin,
            width,
            size,
            levels,
        }
    }

    pub(super) fn dependencies(&self, digest: &mut Digest, region: Footprint, footprint: f32) {
        // Stand softening uses up to two extra levels and holdings contrast uses 1.5.
        let highest = ((footprint / self.cell()).log2().max(0.0) + 2.0).ceil() as usize;
        self.level_dependencies(digest, region, highest);
    }

    fn level_dependencies(&self, digest: &mut Digest, region: Footprint, highest: usize) {
        let last = highest.min(self.levels.len() - 1);
        digest.u32(last as u32);
        for (lod, data) in self.levels.iter().enumerate().take(last + 1) {
            let side = self.size >> lod;
            region.expand(4.0 * self.width / side as f32).grid(
                digest,
                self.origin,
                self.width,
                side,
                data,
                |d, v| d.bytes(v),
            );
        }
    }

    pub(super) fn contains(&self, world: Point) -> bool {
        (0..2).all(|c| world[c] >= self.origin[c] && world[c] <= self.origin[c] + self.width)
    }

    pub(super) fn cell(&self) -> f32 {
        self.width / self.size as f32
    }

    pub(super) fn brush_texel(&self, world: Point) -> Option<[u8; 4]> {
        let xy = from_fn::<_, 2, _>(|axis| (world[axis] - self.origin[axis]) / self.cell());
        if xy.iter().all(|v| (0.0..self.size as f32).contains(v)) {
            Some(self.levels[0][xy[1] as usize * self.size + xy[0] as usize])
        } else {
            None
        }
    }

    pub(super) fn level(&self, world: Point, lod: usize) -> [f32; 4] {
        let grid = Bilinear::at(world, self.origin, self.width, self.size >> lod);
        from_fn(|c| grid.sample(|i| f32::from(self.levels[lod][i][c])) / 255.0)
    }

    pub(super) fn sample(&self, world: Point, lod: f32) -> [f32; 4] {
        let lod = lod.clamp(0.0, (self.levels.len() - 1) as f32);
        let low = self.level(world, lod as usize);
        let t = lod.fract();
        if t == 0.0 {
            return low;
        }
        let high = self.level(world, lod as usize + 1);
        from_fn(|c| mix(low[c], high[c], t))
    }

    pub(super) fn edge(&self, world: Point) -> f32 {
        Bilinear::at(world, self.origin, self.width, self.size)
            .sample(|i| f32::from(self.levels[0][i][3]))
            / 255.0
    }

    pub(super) fn classes(&self, world: Point) -> [f32; 13] {
        let [x, y] = from_fn(|i| {
            ((world[i] - self.origin[i]) / self.width * self.size as f32 - 0.5)
                .clamp(0.0, (self.size - 1) as f32)
        });
        let (ix, iy) = (x as usize, y as usize);
        let (u, v) = (x.fract(), y.fract());
        let mut classes = [0.0; 13];
        for (dy, wy) in [1.0 - v, v].into_iter().enumerate() {
            let row = (iy + dy).min(self.size - 1) * self.size;
            for (dx, wx) in [1.0 - u, u].into_iter().enumerate() {
                let i = row + (ix + dx).min(self.size - 1);
                let class = usize::from(self.levels[0][i][2]).min(12);
                classes[class] += wx * wy;
            }
        }
        classes
    }
}

/// Retained forest textures. Level zero is RGBA8 cover, height / 50 m, needle share and tone.
#[derive(Clone)]
pub struct ForestField {
    stand: Arc<ByteTexture>,
    has_stands: bool,
    bank: Option<Arc<ByteTexture>>,
    occupation: Option<Arc<ByteTexture>>,
    land_detail: Option<Arc<ByteTexture>>,
    beach: Option<Arc<Beach>>,
}

struct Beach {
    origin: Point,
    width: f32,
    size: usize,
    data: Vec<u8>,
}

impl ForestField {
    pub fn new(origin: Point, width: f32, size: usize, rgba: &[u8]) -> Self {
        Self {
            stand: Arc::new(ByteTexture::new(origin, width, size, rgba, true)),
            has_stands: true,
            bank: None,
            occupation: None,
            land_detail: None,
            beach: None,
        }
    }

    /// Retain the land rasters when the forest layer is disabled.
    pub fn land_only(origin: Point, width: f32) -> Self {
        let mut field = Self::new(origin, width, 1, &[0; 4]);
        field.has_stands = false;
        field
    }

    /// Add or replace the stand raster on an existing retained source.
    pub fn with_stands(mut self, origin: Point, width: f32, size: usize, rgba: &[u8]) -> Self {
        self.stand = Arc::new(ByteTexture::new(origin, width, size, rgba, true));
        self.has_stands = true;
        self
    }

    pub(super) fn accepts_bank(&self, origin: Point, width: f32, size: usize) -> bool {
        self.has_stands
            && self.stand.origin == origin
            && self.stand.width == width
            && self.stand.size == size
    }

    pub(super) fn dependencies(
        &self,
        digest: &mut Digest,
        region: Footprint,
        footprint: f32,
        paper: bool,
    ) {
        digest.bytes(&[u8::from(self.has_stands)]);
        if self.has_stands {
            self.stand.dependencies(digest, region, footprint);
        }
        for (index, field) in [&self.bank, &self.occupation, &self.land_detail]
            .into_iter()
            .enumerate()
        {
            digest.bytes(&[u8::from(field.is_some())]);
            if let Some(field) = field {
                if index == 1 {
                    field.level_dependencies(digest, region, if paper { 5 } else { 0 });
                } else {
                    field.dependencies(digest, region, footprint);
                }
            }
        }
        digest.bytes(&[u8::from(self.beach.is_some())]);
        if let Some(beach) = &self.beach {
            region.expand(2.0 * beach.width / beach.size as f32).grid(
                digest,
                beach.origin,
                beach.width,
                beach.size,
                &beach.data,
                |d, v| d.bytes(&[*v]),
            );
        }
    }

    /// The retained bank texture uses the same extent as the stand.
    pub fn with_bank(mut self, rgba: &[u8]) -> Self {
        self.bank = Some(Arc::new(ByteTexture::new(
            self.stand.origin,
            self.stand.width,
            self.stand.size,
            rgba,
            true,
        )));
        self
    }

    /// Retained R8 beach coverage, in its own world rectangle.
    pub fn with_beach(mut self, origin: Point, width: f32, size: usize, data: Vec<u8>) -> Self {
        assert!(width.is_finite() && width > 0.0 && size > 0);
        assert_eq!(size.checked_mul(size), Some(data.len()));
        self.beach = Some(Arc::new(Beach {
            origin,
            width,
            size,
            data,
        }));
        self
    }

    /// Retained RGBA8 occupation, including signed open/wood distances and class.
    pub fn with_occupation(mut self, origin: Point, width: f32, size: usize, rgba: &[u8]) -> Self {
        self.occupation = Some(Arc::new(ByteTexture::new(origin, width, size, rgba, true)));
        self
    }

    /// Retained holdings: crop, double-angle row direction and signed strip-edge distance.
    pub fn with_land_detail(mut self, origin: Point, width: f32, size: usize, rgba: &[u8]) -> Self {
        self.land_detail = Some(Arc::new(ByteTexture::new(origin, width, size, rgba, true)));
        self
    }

    pub(super) fn land_occupation(&self) -> Option<(&ByteTexture, Option<&ByteTexture>)> {
        self.occupation
            .as_deref()
            .map(|classes| (classes, self.land_detail.as_deref()))
    }

    pub(super) fn brush_cover(&self, world: Point) -> Option<f32> {
        self.has_stands.then(|| {
            let stand = &self.stand;
            let point = from_fn(|axis| {
                world[axis].clamp(
                    stand.origin[axis],
                    stand.origin[axis] + stand.width - stand.cell() * 0.5,
                )
            });
            f32::from(stand.brush_texel(point).map_or(0, |r| r[0])) / 255.0
        })
    }

    pub(super) fn brush_dependencies(&self, digest: &mut Digest, region: Footprint) {
        for texture in [
            self.has_stands.then_some(self.stand.as_ref()),
            self.occupation.as_deref(),
            self.land_detail.as_deref(),
        ] {
            digest.bytes(&[u8::from(texture.is_some())]);
            if let Some(texture) = texture {
                region.grid(
                    digest,
                    texture.origin,
                    texture.width,
                    texture.size,
                    &texture.levels[0],
                    |d, v| d.bytes(v),
                );
            }
        }
    }

    fn beach_at(&self, world: Point) -> Option<f32> {
        self.beach.as_ref().map(|b| {
            if (0..2).any(|c| world[c] < b.origin[c] || world[c] > b.origin[c] + b.width) {
                return 0.0;
            }
            Bilinear::at(world, b.origin, b.width, b.size).sample(|i| f32::from(b.data[i])) / 255.0
        })
    }

    pub(super) fn occupation(&self, world: Point) -> Occupation {
        self.occupation
            .as_ref()
            .filter(|r| r.contains(world))
            .map_or(Occupation::default(), |r| {
                let [open, woods, _, clearing] = r.level(world, 0);
                let xy: Point =
                    from_fn(|axis| ((world[axis] - r.origin[axis]) / r.cell()).max(0.0));
                let i =
                    (xy[0] as usize).min(r.size - 1) + (xy[1] as usize).min(r.size - 1) * r.size;
                let class = r.levels[0][i][2];
                Occupation {
                    open: (open * 255.0 - 128.0) * r.cell() / 16.0,
                    woods: (woods * 255.0 - 128.0) * r.cell() / 16.0,
                    clearing: clearing * 255.0 <= 128.0,
                    class,
                    cell: r.cell(),
                }
            })
    }

    fn stand(&self, world: Point, lod: f32, climate: Climate, season: Season) -> Stand {
        let [cover, height, needle, tone] = self.stand.sample(world, lod);
        let [cover_scale, target, weight, _] = season.art().forest;
        Stand {
            cover: (cover * cover_scale).min(1.0),
            height: height
                * 50.0
                * if season.zone == Some(ClimateZone::Arctic) {
                    0.35
                } else {
                    1.0
                },
            needle: mix(needle, target, weight),
            tone,
            climate,
        }
    }

    fn bank_margin(&self, world: Point) -> [f32; 2] {
        let Some(bank) = self.bank.as_ref().filter(|b| b.contains(world)) else {
            return [-1000.0, 0.0];
        };
        let [x, y, width, _] = bank.level(world, 0);
        let width = width * 255.0 / 2.0;
        let range = (48.0 + 3.0 * bank.cell()) / 127.0;
        [
            width - length([x * 255.0 - 128.0, y * 255.0 - 128.0]) * range,
            width,
        ]
    }

    fn bank_cover(&self, world: Point, fp: f32) -> f32 {
        let Some(bank) = self.bank.as_ref().filter(|b| b.contains(world)) else {
            return 0.0;
        };
        let [margin, width] = self.bank_margin(world);
        let cell = bank.cell();
        let area = bank.sample(world, (fp / cell).log2().max(0.0))[3];
        let resolved =
            (margin / fp.max(0.05) + 0.5).clamp(0.0, 1.0) * gallery([margin.max(0.0), width]);
        mix(resolved, area, smooth(0.5 * cell, 2.0 * cell, fp))
    }
}

#[derive(Clone, Copy)]
pub(super) struct Occupation {
    pub open: f32,
    pub woods: f32,
    pub cell: f32,
    pub class: u8,
    pub clearing: bool,
}

impl Default for Occupation {
    fn default() -> Self {
        Self {
            open: -1000.0,
            woods: -1000.0,
            cell: 0.0,
            class: 0,
            clearing: false,
        }
    }
}

impl Occupation {
    pub(super) fn cave_clearance(self, footprint: f32) -> f32 {
        if self.clearing || matches!(self.class, 7 | 8 | 9) {
            0.0
        } else {
            1.0 - smooth(-footprint, footprint, self.open)
        }
    }

    fn allow(self, height: f32) -> f32 {
        let allow = match self.class {
            2 => 0.02,
            3 => 0.05,
            6 => 0.12,
            7 => 0.03,
            _ => 0.0,
        };
        allow * smooth(2.0, 6.0, height)
    }

    fn hedge(self, height: f32, dry: f32) -> f32 {
        if (1..=3).contains(&self.class) {
            0.6 * smooth(3.0, 8.0, height) * (1.0 - dry)
        } else {
            0.0
        }
    }

    fn trees(self, height: f32, dry: f32) -> f32 {
        let reach = if self.class == 1 { 2.5 } else { 5.0 };
        let hedge = if self.open < reach {
            self.hedge(height, dry)
        } else {
            0.0
        };
        self.allow(height) + hedge
    }
}

#[derive(Clone, Copy)]
struct Climate {
    humid: f32,
    cold: f32,
    dry: f32,
    trop: f32,
    kind: Color,
}

impl Climate {
    fn new(temperature: f32, rainfall: f32) -> Self {
        let humid = rainfall / (20.0 * temperature + 280.0).max(120.0);
        let dry = 1.0 - smooth(0.8, 2.0, humid);
        let trop = smooth(13.0, 19.0, temperature - 6.0);
        let savanna = trop * smooth(0.3, 0.6, dry);
        let mediterranean = (1.0 - trop) * smooth(10.0, 14.0, temperature) * smooth(0.35, 0.7, dry);
        Self {
            humid,
            cold: 1.0 - smooth(8.0, 16.0, temperature + 6.0),
            dry,
            trop,
            kind: [mediterranean, trop - savanna, savanna],
        }
    }

    fn kappa(self, height: f32, needle: f32) -> f32 {
        mix(0.25, 0.78, smooth(0.9, 1.8, self.humid))
            * mix(0.55, 1.0, smooth(3.0, 10.0, height))
            * mix(1.0, 0.85, needle)
            * (1.0 - 0.6 * self.trop)
            * (1.0 - 0.5 * self.kind[0])
            * (1.0 - 0.85 * self.kind[2])
    }
}

#[derive(Clone, Copy)]
struct Stand {
    cover: f32,
    height: f32,
    needle: f32,
    tone: f32,
    climate: Climate,
}

impl Stand {
    fn density(self) -> f32 {
        let c = self.cover.min(0.985);
        c + self.climate.kappa(self.height, self.needle)
            * (1.0 - 0.5 * smooth(0.55, 0.9, c))
            * (0.985 - c)
    }

    fn radius(self) -> f32 {
        mix(
            (0.24 * self.height + 1.0) * (1.0 + 0.45 * self.climate.dry) * 0.95,
            (0.07 * self.height + 0.55) * 1.15,
            self.needle,
        )
    }

    fn krummholz(self) -> f32 {
        (1.0 - smooth(3.0, 7.0, self.height)) * smooth(0.35, 0.7, self.needle)
    }

    fn foliage(self, season: Season) -> f32 {
        mix(season.broadleaf, 1.0, self.needle * (1.0 - season.larch))
    }
}

fn table<const N: usize>(values: &[f32; N], index: f32) -> (f32, f32) {
    let i = (index as usize).min(N - 2);
    let delta = values[i + 1] - values[i];
    (values[i] + delta * (index - i as f32), delta)
}

fn tau(density: f32) -> f32 {
    table(&TAU_TABLE, density.clamp(0.0, 0.985) * 32.0).0
}

fn rho(tau: f32) -> f32 {
    0.5 + 0.4 * ((tau - 0.55) / 0.45).max(0.0)
}

fn gallery([margin, width]: Point) -> f32 {
    if margin < 0.0 || width <= 0.0 {
        return 0.0;
    }
    let density = 0.55 + 0.35 * smooth(8.0, 36.0, width);
    density * (1.0 - 0.6 * smooth(0.35, 1.0, 1.0 - margin / width.max(1.0)))
}

fn draw(hash: u32, shift: u32) -> f32 {
    (((hash >> shift) & 255) as f32 + 0.5) / 256.0
}

fn forest_noise(point: Point, offset: [i32; 2], seed: u32) -> [f32; 3] {
    let base = point.map(f32::floor);
    let p: Point = from_fn(|i| point[i] - base[i]);
    let c = [base[0] as i32 + offset[0], base[1] as i32 + offset[1]];
    let grad = |x, y| {
        let h = forest_hash(c[0] + x, c[1] + y, 991, seed ^ 0x6a09_e667);
        [draw(h, 0) * 2.0 - 1.0, draw(h, 8) * 2.0 - 1.0]
    };
    let a = grad(0, 0);
    let b = grad(1, 0);
    let c = grad(0, 1);
    let d = grad(1, 1);
    let n00 = dot(a, p);
    let n10 = dot(b, [p[0] - 1.0, p[1]]);
    let n01 = dot(c, [p[0], p[1] - 1.0]);
    let n11 = dot(d, p.map(|x| x - 1.0));
    let k = n00 - n10 - n01 + n11;
    let [u, v] = p.map(quintic);
    let [du, dv] = p.map(|x| 30.0 * x * x * (x * (x - 2.0) + 1.0));
    let gradient: Point = from_fn(|i| {
        a[i] + u * (b[i] - a[i]) + v * (c[i] - a[i]) + u * v * (a[i] - b[i] - c[i] + d[i])
    });
    [
        n00 + u * (n10 - n00) + v * (n01 - n00) + u * v * k,
        gradient[0] + du * (n10 - n00 + v * k),
        gradient[1] + dv * (n01 - n00 + u * k),
    ]
}

fn patch(world: Point, seed: u32) -> [f32; 3] {
    let fine = forest_noise(world.map(|x| x / 56.0), [0; 2], seed);
    let [n, x, y] = forest_noise(
        [
            dot(world, [0.83, -0.21]) / 210.0 + 43.1,
            dot(world, [0.39, 1.27]) / 210.0 - 17.7,
        ],
        [7919, -4421],
        seed,
    );
    [
        0.5 * fine[0] + 0.866 * n,
        0.5 * fine[1] / 56.0 + 0.866 * (0.83 * x + 0.39 * y) / 210.0,
        0.5 * fine[2] / 56.0 + 0.866 * (-0.21 * x + 1.27 * y) / 210.0,
    ]
}

pub(super) fn stand_mosaic(world: Point, seed: u32) -> (f32, f32) {
    let glade = patch(world, seed)[0];
    let grade = (glade * 0.6 + 0.5).clamp(0.0, 1.0);
    (glade, table(&PATCH_CDF, grade * 16.0).0)
}

/// A short-lived crown lookup owned by one serial scan or one Rayon job.
#[derive(Default)]
pub(super) struct CrownCache {
    entries: Vec<CrownEntry>,
}

#[derive(Clone, Copy)]
struct CrownEntry {
    key: [i32; 3],
    crown: Option<Crown>,
}

impl CrownCache {
    fn get(&mut self, key: [i32; 3], tile: &ForestTile<'_>, spacing: f32) -> Option<Crown> {
        const SLOTS: usize = 8192;
        if self.entries.is_empty() {
            self.entries.resize(
                SLOTS,
                CrownEntry {
                    key: [0, 0, -1],
                    crown: None,
                },
            );
        }
        let [x, y, level] = key;
        let slot = (forest_hash(x, y, level, 0) as usize) & (SLOTS - 1);
        let entry = &mut self.entries[slot];
        if entry.key != key {
            *entry = CrownEntry {
                key,
                crown: tile.crown([x, y], level, spacing),
            };
        }
        entry.crown
    }
}

pub(super) struct ForestTile<'a> {
    field: &'a ForestField,
    inputs: &'a LandInputs<'a>,
    climate: Climate,
    season: Season,
    footprint: f32,
    lod: f32,
    stand_lod: f32,
    reveal: f32,
    pub(super) brushes: bool,
    pub(super) rivers: Option<&'a RiverTile>,
}

pub(super) struct ForestMaterial<'a> {
    pub open: Color,
    pub occupied_open: Color,
    pub paint: Option<&'a Paint>,
    pub occupation: Occupation,
    pub closed: Color,
    pub woods: f32,
    pub flats: f32,
    pub sediment: Color,
    pub floor: f32,
    pub beach: f32,
    pub water: f32,
    pub bare: f32,
    pub gradient: Point,
    pub temperature: f32,
    pub physical_canopy: bool,
}

impl<'a> ForestTile<'a> {
    pub fn new(
        field: &'a ForestField,
        tile: Tile,
        inputs: &'a LandInputs<'a>,
        season: Season,
    ) -> Self {
        let footprint = tile.metres_per_pixel.max(0.02);
        let lod = (footprint / field.stand.cell()).log2().max(0.0);
        let reveal = 1.0 - smooth(1.0, 5.0, footprint.log2());
        let stand_lod = lod + 2.0 * (1.0 - reveal) * smooth(4.0, 16.0, footprint);
        Self {
            field,
            inputs,
            climate: Climate::new(inputs.temperature, inputs.rainfall),
            season,
            footprint,
            lod,
            stand_lod,
            reveal,
            brushes: false,
            rivers: None,
        }
    }

    fn stand(&self, world: Point, lod: f32) -> Stand {
        self.field.stand(world, lod, self.climate, self.season)
    }

    pub fn environment(&self, world: Point) -> [f32; 3] {
        if !self.field.has_stands || !self.field.stand.contains(world) {
            return [0.0, self.season.broadleaf, 0.0];
        }
        let st = self.stand(world, 0.0);
        [st.cover, st.foliage(self.season), st.needle]
    }

    pub fn paper_context(
        &self,
        world: Point,
        macro_woods: f32,
        paint: Option<&Paint>,
    ) -> PaperContext {
        let [_, leaf, _] = self.environment(world);
        let bare_ink = macro_woods * crown_show(leaf) * (1.0 - leaf);
        let Some(grid) = self.field.occupation.as_ref().filter(|r| r.contains(world)) else {
            return PaperContext {
                bare_ink,
                ..PaperContext::default()
            };
        };
        let weights = grid.classes(world);
        PaperContext {
            woods_far: grid.sample(world, 5.0)[1],
            woods_near: grid.sample(world, 3.5)[1],
            commons: paint.map_or(weights[super::occupation::HEATH], |paint| paint.heath),
            tended: super::occupation::tended_share(weights),
            bare_ink,
        }
    }

    pub fn beach(&self, world: Point) -> Option<f32> {
        self.field.beach_at(world)
    }

    pub fn bank_ribbon(&self, world: Point) -> f32 {
        self.field
            .bank
            .as_ref()
            .filter(|bank| bank.contains(world))
            .map_or(0.0, |bank| {
                let lod = (self.footprint / bank.cell()).log2().max(1.0);
                bank.sample(world, lod)[3] / 0.90
            })
    }

    pub fn apply(
        &self,
        world: Point,
        base: ForestMaterial<'_>,
        material: &mut MaterialSample,
        cache: &mut CrownCache,
    ) -> f32 {
        if !self.field.has_stands || !self.field.stand.contains(world) {
            return 0.0;
        }
        let fp = self.footprint;
        let seed = self.inputs.seed;
        let season = self.season;
        let snow = material.snow;
        let crown_snow = snow * (season.crown_snow / 0.7);
        let mut st = self.stand(world, self.stand_lod);
        let occupation = base.occupation;
        let beach_available = 1.0 - base.beach;
        let open_width = fp.max(occupation.cell * 0.5);
        let open_cover = |distance: f32| (distance / open_width + 0.5).clamp(0.0, 1.0);
        let mut opened = open_cover(occupation.open);
        let mut forced = open_cover(occupation.woods) * (1.0 - opened);
        let (field, wild) = if opened > 0.0 {
            self.field.occupation.as_ref().map_or((0.0, 0.0), |grid| {
                let classes = grid.classes(world);
                let classed = 1.0 - classes[0];
                if classed > 0.0 {
                    (classes[1] / classed, classes[6] / classed)
                } else {
                    (0.0, 0.0)
                }
            })
        } else {
            (0.0, 0.0)
        };
        let hedge = (opened - open_cover(occupation.open - mix(5.0, 2.5, field))) * (1.0 - wild);
        opened *= 1.0 - wild;
        if occupation.clearing {
            st.cover = 0.0;
            opened = 1.0;
            forced = 0.0;
        }
        let open_tree_cover = occupation.allow(st.height) * 0.7
            + (hedge / opened.max(0.001)).min(1.0)
                * occupation.hedge(st.height, self.climate.dry)
                * 0.6;
        let open_trees = opened * open_tree_cover;
        let gallery_area = self.field.bank_cover(world, fp) * (1.0 - mix(0.5, 1.0, field) * opened);
        if st.cover < 0.002
            && st.height < 2.0
            && gallery_area <= 0.0
            && forced <= 0.0
            && open_trees <= 0.0
        {
            return 0.0;
        }
        let crown_vis = smooth(0.9, 2.0, st.radius() / fp);
        let patch_detail = smooth(0.2, 0.7, st.radius() / fp);
        let crisp = smooth(0.5, 1.4, st.radius() / fp);
        let krumm = st.krummholz();
        let snowy_mosaic = snow * (1.0 - smooth(8.0, 20.0, fp)) * (1.0 - krumm);
        let reveal = self.reveal.max(snowy_mosaic)
            * mix(
                0.06,
                1.0,
                (crown_vis * crown_vis)
                    .max(patch_detail * (1.0 - krumm))
                    .max(snowy_mosaic),
            );
        let local = self.stand(world, 0.0);
        // Keep the retained clearing boundary. Average the smaller gaps between densely
        // snow-covered needles when their footprint can no longer resolve the crowns.
        let snowy_needles = if season.zone.is_some() {
            snow * local.needle * smooth(0.48, 0.82, local.cover) * smooth(2.0, 6.0, fp)
        } else {
            0.0
        };
        let leaf = local.foliage(season);
        let show = crown_show(leaf);
        let available = beach_available * (1.0 - base.water) * (1.0 - base.bare);
        let guide = seasonal_guide(base.closed, local.needle, leaf, base.temperature);
        let snowed_guide = mix_color(
            wood_mean(guide, leaf),
            [0.72, 0.79, 0.77],
            crown_snow * snow_load(local.needle),
        );
        if occupation.class == 4 && !occupation.clearing {
            let share = base.paint.map_or(1.0, |paint| paint.orchard);
            let cover =
                0.31 * crown_show(season.broadleaf) * smooth(2.0, 6.0, local.height) * share;
            let summer = 0.5 - 0.5 * (season.date * std::f32::consts::TAU).cos();
            let palette = mix_color([0.25, 0.34, 0.15], [0.22, 0.37, 0.16], summer);
            let bark = mix_color([0.41, 0.375, 0.34], [0.21, 0.18, 0.16], 0.25);
            let crown = snowed(
                mix_color(palette, bark, 1.0 - season.broadleaf),
                crown_snow * snow_load(0.0),
            );
            let floor = to_linear(base.occupied_open.map(|v| v * base.floor));
            let current = mix_color(to_linear(material.albedo), floor, share);
            material.albedo = to_display(mix_color(current, to_linear(crown), cover));
            material.canopy = cover;
            material.height += 7.0 * cover;
            material.roughness = mix(material.roughness, 0.9, cover);
            return 0.0;
        }
        let crown = snowed(
            wood_mean(crown_color(st, guide, st.needle, season), leaf),
            crown_snow * snow_load(st.needle),
        );
        let gallery_leaf = season.broadleaf;
        let gallery_tint = [1.06, 1.08, 0.96];
        let gallery_color = wood_mean(
            tint(crown_color(st, guide, 0.0, season), gallery_tint),
            gallery_leaf,
        );
        let gallery_show = gallery_area * show * beach_available;
        let floor = |color: Color| to_linear(color.map(|v| v * base.floor));
        let open = floor(base.occupied_open);
        let litter = forest_floor(base.occupied_open, st, snow);
        let close = to_linear(crown);

        // Physical footprint (groundStandMeanGlsl) and the resolved stand mosaic
        // both use the same foliage and litter pigments.
        let mean = self.stand(world, self.lod);
        let use_mean = self.field.occupation.is_none() && gallery_area < 0.001;
        let (mean_color, mean_cover) = if use_mean {
            let mean_canopy = mean.cover * show * available;
            let mean_stand = (mean.cover / mean.density().max(1e-3)
                * available
                * smooth(0.12, 0.45, mean.cover))
            .max(mean_canopy);
            let mean_crown = snowed(
                wood_mean(crown_color(mean, guide, mean.needle, season), leaf),
                crown_snow * snow_load(mean.needle),
            );
            (
                stand_color(
                    open,
                    floor(forest_floor(base.occupied_open, mean, snow)),
                    to_linear(mean_crown),
                    mean_canopy,
                    mean_stand,
                ),
                mean_canopy,
            )
        } else {
            let snow_stands = mean.cover * beach_available * snow;
            let macro_cover = (mix(
                base.woods,
                base.woods.max(mean.cover * beach_available),
                snow,
            ) * show
                * (1.0 - base.bare))
                .max(snow_stands * show);
            let stand_floor = mix_color(
                base.open,
                from_fn(|i| base.open[i] * [0.45, 0.48, 0.50][i] + [0.03, 0.04, 0.03][i]),
                snow_stands * local.needle,
            );
            let macro_crown = to_linear(mix_color(
                snowed_guide,
                base.sediment.map(|v| v * 0.9),
                base.flats * (1.0 - snow),
            ));
            let (mut reference, cover) = if opened + forced > 0.0 {
                let cover = mix(macro_cover, open_tree_cover, opened);
                let cover = mix(cover, cover.max(0.25 * smooth(2.0, 6.0, st.height)), forced)
                    * beach_available;
                (mix_color(open, macro_crown, cover), cover)
            } else {
                let reference = mix_color(floor(stand_floor), macro_crown, macro_cover);
                let reference = base
                    .paint
                    .map_or(reference, |p| p.apply_albedo(reference, base.floor));
                (reference, macro_cover)
            };
            reference = tint(
                reference,
                mix_color(
                    [1.0; 3],
                    to_linear(forest_grade(st, st.needle, season)),
                    cover,
                ),
            );
            if season.date > 0.5 {
                let base_crown = crown_base_color(st, guide, st.needle, season);
                let fall_crown = crown_color(st, guide, st.needle, season);
                let ratio = to_linear(from_fn(|i| fall_crown[i] / base_crown[i].max(0.02)));
                reference = tint(
                    reference,
                    mix_color(
                        [1.0; 3],
                        ratio,
                        cover * (1.0 - crown_snow * snow_load(st.needle)) * leaf,
                    ),
                );
            }
            (reference, cover)
        };
        let mean_color = mix_color(
            mean_color,
            to_linear(gallery_color),
            mix(0.5, 1.0, self.reveal) * gallery_show,
        );

        let cover = mix(
            st.cover,
            st.cover.max(0.25 * smooth(2.0, 6.0, st.height)),
            forced,
        );
        let fringe = (1.0 - smooth(0.38, 0.85, self.climate.humid)) * (1.0 - crown_vis);
        let cover = mix(cover, cover * cover, fringe);
        let density = Stand { cover, ..st }.density();
        let share = cover / density.max(1e-3);
        let patch_vis = ((1.0 - smooth(6.0, 14.0, fp))
            * mix(0.18, 1.0, patch_detail)
            * mix(0.6, 1.0, crisp)
            * (1.0 - krumm))
            .max(snowy_mosaic);
        let mut stand_mask = share;
        let mut grain = 0.0;
        let mut margin = 0.0;
        let mut lone = 0.0;
        if patch_vis > 0.0 && cover > 0.002 {
            let [value, dx, dy] = patch(world, seed);
            let u = (value * 0.6 + 0.5).clamp(0.0, 1.0);
            let (threshold, delta) = table(&PATCH_CDF, u * 16.0);
            let edge_gradient = delta * 16.0 * 0.6 * length([dx, dy]);
            let feather = mix(
                mix((2.0 * share.min(1.0 - share)).clamp(0.12, 0.5), 0.04, crisp),
                0.015,
                crown_vis,
            );
            let edge_vis = (1.0 - crown_vis) * crisp * (1.0 - smooth(5.0, 10.0, fp));
            let grain_vis = (1.0 - crown_vis)
                * smooth(0.35, 1.2, st.radius() / fp)
                * (1.0 - smooth(6.0, 12.0, fp));
            let lobe = if grain_vis > 0.0 || edge_vis > 0.0 {
                forest_noise(
                    [world[0] / 14.0 + 17.3, world[1] / 14.0 - 41.9],
                    [0; 2],
                    seed,
                )[0]
            } else {
                0.0
            };
            let edge_shift = 2.0 * st.radius() * lobe * edge_vis;
            stand_mask = mix(
                share,
                ((share - threshold + edge_gradient * edge_shift)
                    / (edge_gradient * fp).max(feather)
                    + 0.5)
                    .clamp(0.0, 1.0),
                patch_vis,
            );
            let edge_sd = (-occupation.open - edge_shift)
                .min((share - threshold) / edge_gradient.max(1e-3) + edge_shift);
            margin = (1.0 - (edge_sd / (2.5 * st.radius())).clamp(0.0, 1.0)) * edge_vis;
            grain = lobe * grain_vis;
            if edge_vis > 0.0
                && edge_sd < 0.0
                && edge_sd > -5.0 * st.radius()
                && occupation.class != 1
            {
                lone = lone_near_edge(world, seed, st, edge_sd, fp) * edge_vis;
            }
        }
        let natural = stand_mask * density * (1.0 - opened);
        let mut canopy = (natural + open_trees).max(lone * leaf).min(1.0) * show * available;
        let stand_share =
            stand_mask * smooth(0.12, 0.45, st.cover) * (1.0 - opened) * beach_available;
        let detailed_close =
            close.map(|v| v * (1.0 + mix(0.5, 0.9, st.needle) * grain) * (1.0 - 0.2 * margin));
        let mut albedo = mix_color(
            floor(mix_color(base.occupied_open, litter, stand_share)),
            detailed_close,
            canopy,
        );
        if snow > 0.0 {
            let grain = 0.45 * pattern(world, 38.0, fp, seed.wrapping_add(761))
                + 0.3 * pattern(world, 110.0, fp, seed.wrapping_add(762));
            albedo = albedo.map(|v| v * (1.0 + snow * st.needle * stand_share * grain));
        }
        albedo = mix_color(
            albedo,
            to_linear(gallery_color),
            gallery_show * (1.0 - canopy),
        );
        canopy += gallery_show * (1.0 - canopy);

        let macro_normal = unit([-base.gradient[0], -base.gradient[1], 1.0]);
        let original_normal = material.normal;
        // The packed normal represents both the canopy and its exposed
        // floor. The crown mean follows the landform, while rock facets
        // and chutes perturb only the visible floor.
        let stand_normal = mix_color(original_normal, macro_normal, canopy);
        let mut normal = stand_normal;
        let mut crown_height = st.height * (1.0 - base.water) * (1.0 - base.beach) * canopy;
        let mut resolved_crown = 0.0;
        if crown_vis > 0.0 {
            let hit = self.crowns(world, cache);
            let mut shown = 0.0;
            if let Some(crown_hit) = hit.crown {
                let crown_leaf = if crown_hit.crown.needle && !crown_hit.crown.larch(season) {
                    1.0
                } else {
                    season.broadleaf
                };
                let bare = if crown_leaf < 1.0 {
                    bare_crown(&crown_hit, fp)
                } else {
                    0.0
                };
                shown = hit.cover * mix(bare, 1.0, crown_leaf);
                resolved_crown = shown * crown_vis * reveal;
                let relief = if self.brushes {
                    0.25
                } else {
                    mix(0.2, 1.0, crown_leaf)
                };
                let mut slope = crown_hit.slope.map(|v| v * relief);
                if crown_hit.crown.needle && !self.brushes {
                    slope = slope.map(|v| {
                        v * (0.34 * crown_hit.relative / length(slope).max(0.001)).min(1.0)
                    });
                }
                let clump = if self.brushes {
                    [0.0; 3]
                } else {
                    leaf_clump(world, crown_hit.crown, fp, seed)
                };
                let foliage_detail = if crown_hit.crown.needle {
                    0.3
                } else {
                    crown_leaf
                } * mix(0.55, 1.0, crown_hit.relative);
                if !crown_hit.crown.needle {
                    slope = [
                        slope[0] + foliage_detail * clump[1],
                        slope[1] + foliage_detail * clump[2],
                    ];
                }
                let crown_normal = unit([
                    -base.gradient[0] - slope[0],
                    -base.gradient[1] - slope[1],
                    1.0,
                ]);
                let crown = resolved_color(
                    st,
                    &crown_hit,
                    crown_leaf,
                    snow,
                    season,
                    fp,
                    foliage_detail * clump[0],
                );
                let under = (1.0 - smooth(1.0, 1.8, hit.near)) * crown_leaf;
                let near = mix_color(
                    floor(mix_color(base.occupied_open, litter, under)),
                    to_linear(crown),
                    shown,
                );
                let vis = crown_vis;
                albedo = mix_color(albedo, near, vis);
                normal = mix_color(
                    stand_normal,
                    mix_color(original_normal, crown_normal, shown),
                    vis,
                );
                crown_height = mix(crown_height, crown_hit.top * shown, vis);
            } else {
                albedo = mix_color(
                    albedo,
                    floor(mix_color(
                        base.occupied_open,
                        litter,
                        (1.0 - smooth(1.0, 1.8, hit.near)) * leaf,
                    )),
                    crown_vis,
                );
                normal = mix_color(stand_normal, original_normal, crown_vis);
                crown_height *= 1.0 - crown_vis;
            }
            canopy = mix(canopy, shown, crown_vis);
        }
        material.canopy = mix(
            mean_cover + gallery_show * (1.0 - mean_cover),
            canopy,
            reveal,
        );
        let mut appearance = mix_color(mean_color, albedo, reveal);
        let natural_area = (1.0 - opened) * available;
        let footprint_mean = smooth(1.5, 5.0, fp);
        let nordic = base.physical_canopy && season.zone == Some(ClimateZone::Nordic);
        let snow_mean = if nordic {
            snow * smooth(0.35, 0.80, local.cover) * footprint_mean * natural_area
        } else {
            snowy_needles * (1.0 - opened) * available
        };
        if snow_mean > 0.0 {
            let guide = if nordic {
                // Rime over needle shade is cooler than exposed surface snow.
                tint(snowed_guide, [0.96, 0.93, 0.98])
            } else {
                snowed_guide
            };
            appearance = mix_color(appearance, to_linear(guide), snow_mean);
        }
        // Pack the diffuse share of the stand's self-occlusion into its colour. The
        // footprint averages crown shadows before the live sun models individual crowns.
        let occlusion = if season.zone == Some(ClimateZone::Temperate) {
            let closure = smooth(0.25, 0.65, local.cover) * (1.0 - opened) * available;
            let stand_ambient = mix(1.0, 0.72, closure * leaf);
            mix(1.0, stand_ambient, 0.5 * smooth(1.5, 5.0, fp))
        } else {
            1.0
        };
        if base.physical_canopy && base.paint.is_none() {
            let area = natural_area * footprint_mean * (1.0 - snow);
            match season.zone {
                Some(ClimateZone::Nordic) => {
                    // Humus shows through boreal glades. The stand response
                    // transitions to the diffuse needle mean as the canopy closes.
                    let glade = (1.0 - smooth(0.06, 0.48, local.cover))
                        * smooth(2.0, 24.0, local.height)
                        * (1.0 - smooth(0.05, 0.22, length(base.gradient)));
                    let closed = smooth(0.45, 0.92, local.cover);
                    let glade_pigment = mix_color([1.0; 3], [0.74, 0.79, 0.82], glade * area);
                    let canopy_pigment = mix_color([1.0; 3], [1.12, 1.115, 1.06], closed * area);
                    appearance = tint(appearance, tint(glade_pigment, canopy_pigment));
                }
                Some(ClimateZone::Tropical) => {
                    // A tall, closed broadleaf stand loses skylight between the
                    // overlapping crowns, most visibly in the green foliage.
                    let closure = smooth(0.25, 0.9, local.cover);
                    let pigment = mix_color([1.0; 3], [0.83, 0.76, 0.86], closure * area * leaf);
                    appearance = tint(appearance, pigment);
                }
                Some(ClimateZone::Steppe) => {
                    // In dry country the gallery casts shade on both its crowns
                    // and the narrow strip of exposed ground beneath them.
                    let pigment = mix_color([1.0; 3], [0.8, 0.8, 0.76], area * gallery_show);
                    appearance = tint(appearance, pigment);
                }
                _ => {}
            }
        }
        material.albedo = to_display(appearance.map(|v| v * occlusion));
        let mean_normal = mix_color(original_normal, macro_normal, mean_cover);
        // Average crown relief over the same snowy stand area as the pigment.
        // Otherwise short sunward height taps can still see individual crowns.
        let relief_reveal = if nordic {
            reveal * (1.0 - snow_mean)
        } else {
            reveal
        };
        material.normal = unit(mix_color(mean_normal, normal, relief_reveal));
        material.height += mix(mean.height * mean_cover, crown_height, relief_reveal);
        material.roughness = mix(
            material.roughness,
            0.9,
            if nordic {
                mix(canopy * reveal, mean_cover, snow_mean)
            } else {
                canopy * reveal
            },
        );
        resolved_crown
    }

    fn crowns(&self, world: Point, cache: &mut CrownCache) -> Hit {
        let aa = self.footprint * 0.75;
        let mut hit = Hit {
            cover: 0.0,
            near: 9.0,
            crown: None,
        };
        for level in 0..=6 {
            let spacing = 2.0 * (0.5 * level as f32).exp2();
            let grid = world.map(|p| p / spacing);
            let reach = 1.36 + (aa / spacing).min(0.5);
            let lo: [i32; 2] = grid.map(|x| (x - reach - 0.85).ceil() as i32);
            let hi: [i32; 2] = grid.map(|x| (x + reach - 0.15).floor() as i32);
            for y in lo[1]..=hi[1] {
                for x in lo[0]..=hi[0] {
                    if let Some(crown) = cache.get([x, y, level], self, spacing) {
                        hit.add(crown, world, aa, self.climate.kind[2], self.brushes);
                    }
                }
            }
        }
        hit
    }

    fn crown(&self, [x, y]: [i32; 2], level: i32, spacing: f32) -> Option<Crown> {
        let seed = self.inputs.seed ^ 0x2c1b_3c6d;
        let h = forest_hash(x, y, level * 2, seed);
        let id = forest_hash(x, y, level * 2 + 1, seed);
        let centre = [
            (x as f32 + 0.15 + 0.7 * draw(h, 0)) * spacing,
            (y as f32 + 0.15 + 0.7 * draw(h, 8)) * spacing,
        ];
        if !self.field.stand.contains(centre) {
            return None;
        }
        let mut st = self.stand(centre, 0.0);
        let occupation = self.field.occupation(centre);
        if occupation.clearing || matches!(occupation.class, 4 | 5 | 8 | 9 | 11 | 12) {
            return None;
        }
        if occupation.woods > 0.0 {
            st.cover = st.cover.max(0.25 * smooth(2.0, 6.0, st.height));
        }
        let treeline_shift = self.season.art().wet[3];
        if treeline_shift > 0.0 {
            let temp = self.inputs.temperature;
            let warm = temp + 6.0 + 0.5 * (10.0 - temp).max(0.0)
                - 0.0065 * self.inputs.height.height_level(centre, 0).max(0.0);
            st.cover *= smooth(6.0 + treeline_shift, 8.0 + treeline_shift, warm);
        }
        let gallery = gallery(self.field.bank_margin(centre));
        let riparian = gallery > st.cover;
        if riparian {
            st.cover = gallery;
            st.needle *= 0.3;
        }
        if st.cover <= 0.0 || st.height <= 0.0 {
            return None;
        }
        let density = if riparian { st.cover } else { st.density() };
        let share = st.cover / density.max(1e-3);
        let radius = st.radius();
        let centre_level = (2.0 * (radius / rho(tau(density)) / 2.0).log2()).clamp(0.0, 5.999);
        let weight = 1.0 - (centre_level - level as f32).abs();
        if weight <= 0.0 {
            return None;
        }
        let tau = tau(1.0 - (1.0 - density).powf(weight));
        let lone = occupation.class != 6
            && occupation.open + (draw(h.wrapping_mul(0x1656_67b1), 8) - 0.5) * radius > 0.0;
        if !lone && draw(h, 16) >= (tau / 0.55).min(1.0) {
            return None;
        }
        let krumm = st.krummholz();
        let value = (patch(centre, self.inputs.seed)[0] * 0.6 + 0.5).clamp(0.0, 1.0);
        let threshold = mix(
            table(&CROWN_CDF, (0.8 * value + 0.2 * draw(id, 0)) * 16.0).0,
            draw(id, 0),
            krumm,
        );
        let edge = if lone {
            1.0
        } else {
            1.0 - smooth(0.0, 0.1, share - threshold)
        };
        let survives = if lone {
            let stray = if occupation.class == 1 {
                0.0
            } else {
                0.18 * (1.0 - smooth(0.0, 4.0 * radius, occupation.open))
                    * (st.cover * 3.0).min(1.0)
            };
            let bank = if matches!(occupation.class, 1 | 7) {
                0.0
            } else {
                0.5 * gallery
            };
            draw(id.wrapping_mul(0x27d4_eb2d), 24)
                < (occupation.trees(st.height, self.climate.dry) + stray).max(bank)
        } else {
            threshold < share
        };
        if !survives
            || !self.inputs.root_is_dry(centre)
            || self
                .rivers
                .is_some_and(|rivers| !rivers.root_is_dry(centre))
            || draw(forest_hash(x, y, level * 2 + 37, seed), 0)
                < self.field.beach_at(centre).unwrap_or(0.0)
        {
            return None;
        }
        let needle = draw(id, 8) < st.needle;
        let edge_margin = if occupation.open > -1000.0 {
            1.0 - smooth(0.0, 2.5 * radius, -occupation.open)
        } else {
            0.0
        };
        let margin = edge.max(edge_margin).max(if riparian { 0.6 } else { 0.0 });
        let closure = smooth(0.55, 0.9, density) * smooth(8.0, 18.0, st.height) * (1.0 - margin);
        let size = draw(h, 24);
        let v = draw(id.wrapping_mul(0x85eb_ca6b), 24);
        let [height, width] = social(
            draw(id, 16),
            v,
            size,
            margin,
            closure,
            krumm,
            self.climate.kind[1],
            lone,
        );
        let giant_share = 0.012 * (1.0 - krumm) * smooth(4.0, 10.0, st.height);
        let giant = if lone {
            draw(id, 24) < giant_share * 10.0
        } else {
            giant(centre, draw(id, 24), giant_share, seed)
        };
        let widening = if lone {
            if occupation.open < 5.0 { 0.825 } else { 1.4 }
        } else {
            1.0 + 0.2 * margin
        };
        let radius = (rho(tau)
            * spacing
            * (0.8 + 0.4 * size)
            * if giant { 1.7 } else { width }
            * widening
            * (1.0 + 0.3 * krumm))
            .min(1.14 * spacing);
        let depth = radius
            * if needle {
                mix(3.2, 1.1, krumm)
            } else {
                mix(0.55, 0.22, self.climate.kind[2])
            };
        let height = st.height * if giant { 1.2 + 0.5 } else { height };
        Some(Crown {
            centre,
            radius,
            spacing,
            height,
            depth,
            needle,
            riparian,
            edge,
            id,
            phases: crown_phases(id),
        })
    }
}

fn lone_near_edge(world: Point, seed: u32, st: Stand, edge: f32, fp: f32) -> f32 {
    let c = world.map(|p| (p / 24.0).floor());
    let h = forest_hash(c[0] as i32, c[1] as i32, 719, seed ^ 0x2c1b_3c6d);
    let radius = st.radius();
    let chance = 0.35
        * (1.0 + edge / (5.0 * radius))
        * (st.cover * 3.0).min(1.0)
        * smooth(2.0, 6.0, st.height);
    if draw(h, 16) >= chance {
        return 0.0;
    }
    let centre = [
        (c[0] + 0.3 + 0.4 * draw(h, 0)) * 24.0,
        (c[1] + 0.3 + 0.4 * draw(h, 8)) * 24.0,
    ];
    ((radius.min(7.2) - length(from_fn(|i| world[i] - centre[i]))) / fp + 0.5).clamp(0.0, 1.0)
}

fn social(
    u: f32,
    v: f32,
    size: f32,
    margin: f32,
    closure: f32,
    krumm: f32,
    tropical: f32,
    lone: bool,
) -> Point {
    let (height, width) = if lone {
        (0.6 + 0.4 * v, 1.0)
    } else {
        let young = 0.3 * margin + 0.06 * (1.0 - closure);
        let suppressed = young + mix(0.16, 0.04, closure) + 0.12 * tropical;
        let intermediate = suppressed + 0.14;
        let codominant = intermediate + 0.3 - 0.1 * margin;
        let pick = (u + 0.35 * (size - 0.5)).clamp(0.0, 0.999);
        let (height, width) = if pick < young {
            (0.38 + 0.24 * v, 0.9)
        } else if pick < suppressed {
            (0.45 + 0.19 * v, 0.9)
        } else if pick < intermediate {
            (0.66 + 0.16 * v, 0.98)
        } else if pick < codominant {
            (0.82 + 0.12 * v, 1.04)
        } else {
            (0.94 + 0.3 * v * v * v, 1.04)
        };
        (height * (1.0 - 0.12 * margin), width)
    };
    [mix(height, 0.55 + 0.6 * v, krumm), width]
}

fn giant(p: Point, draw_value: f32, share: f32, seed: u32) -> bool {
    let c = p.map(|x| (x / 160.0).floor());
    let h = forest_hash(c[0] as i32, c[1] as i32, 727, seed);
    let centre = [
        (c[0] + 0.3 + 0.4 * draw(h, 0)) * 160.0,
        (c[1] + 0.3 + 0.4 * draw(h, 8)) * 160.0,
    ];
    let radius = (0.12 + 0.18 * draw(h, 16)) * 160.0;
    let in_grove = length(from_fn(|i| p[i] - centre[i])) < radius;
    draw_value < share * if in_grove { 3.7 } else { 0.15 }
}

#[derive(Clone, Copy)]
struct Crown {
    centre: Point,
    radius: f32,
    spacing: f32,
    height: f32,
    depth: f32,
    needle: bool,
    riparian: bool,
    edge: f32,
    id: u32,
    phases: [Point; 2],
}

fn crown_phases(id: u32) -> [Point; 2] {
    let h = id.wrapping_mul(0x9e37_79b9);
    [0, 8].map(|shift| {
        let phase = draw(h, shift) * std::f32::consts::TAU;
        let (sin, cos) = phase.sin_cos();
        [cos, sin]
    })
}

impl Crown {
    fn larch(self, season: Season) -> bool {
        self.needle
            && season.larch > 0.0
            && draw(self.id.wrapping_mul(0x85eb_ca6b), 16) < season.larch
    }

    fn outline(self, n: Point, aa: f32) -> f32 {
        let h = self.id.wrapping_mul(0x9e37_79b9);
        let [phase, phase3] = self.phases;
        let amp = if self.needle { 0.07 } else { 0.13 };
        let lobes = if self.needle { 0.6 } else { 0.28 };
        let [x, y] = n;
        let c2 = [x * x - y * y, 2.0 * x * y];
        let c3 = [x * (4.0 * x * x - 3.0), y * (3.0 - 4.0 * y * y)];
        let star = smooth(1.5, 5.0, self.radius / aa.max(1e-4));
        let extras = if self.needle && star > 0.0 {
            let c5 = complex(c2, c3);
            let c7 = complex(c2, c5);
            let branches = 8.0 + (draw(h, 16) * 4.0).floor();
            let (sin, cos) = (y.atan2(x) * branches).sin_cos();
            let boughs = -0.035 + 0.055 * (0.5 + 0.5 * (cos * phase[0] - sin * phase[1]));
            star * ((0.02 + 0.012 * draw(h, 16)) * dot(c5, complex(phase, phase3))
                + 0.015 * dot(c7, phase3)
                + 0.015 * dot(n, phase)
                + boughs)
        } else {
            0.0
        };
        self.radius
            * (1.0
                + dot(c2, phase) * 0.35 * amp
                + dot(c3, phase3)
                    * lobes
                    * amp
                    * if self.needle {
                        mix(0.3, 0.8, star)
                    } else {
                        1.0
                    }
                + extras)
    }
}

fn complex([x, y]: Point, [u, v]: Point) -> Point {
    [x * u - y * v, x * v + y * u]
}

#[derive(Clone, Copy)]
struct CrownHit {
    crown: Crown,
    top: f32,
    relative: f32,
    slope: Point,
    ink: f32,
}

struct Hit {
    cover: f32,
    near: f32,
    crown: Option<CrownHit>,
}

impl Hit {
    fn add(&mut self, crown: Crown, world: Point, aa: f32, umbrella: f32, brushes: bool) {
        let mut d: Point = from_fn(|i| world[i] - crown.centre[i]);
        if crown.needle {
            let reach = (length(d) / crown.radius.max(0.001)).min(1.0);
            let lean = [draw(crown.id, 16) - 0.5, draw(crown.id, 24) - 0.5];
            d = from_fn(|i| d[i] - lean[i] * crown.radius * 0.24 * (1.0 - reach));
        }
        let dist = length(d);
        if dist >= 2.0 * crown.radius + aa {
            return;
        }
        let radial = d.map(|p| p / dist.max(1e-4));
        let radius = crown.outline(radial, aa);
        self.near = self.near.min(dist / radius);
        let [alpha, ink] = if brushes {
            brush(
                from_fn(|i| world[i] - crown.centre[i]),
                crown.radius,
                crown.spacing,
                aa,
                crown.id,
                crown.needle,
            )
        } else {
            [((radius - dist) / aa + 0.5).clamp(0.0, 1.0), 1.0]
        };
        if alpha <= 0.0 {
            return;
        }
        self.cover = 1.0 - (1.0 - self.cover) * (1.0 - alpha);
        let relative = (dist / radius).min(1.0);
        let r2 = relative * relative;
        let tip = (r2 + 0.006).sqrt();
        let top = crown.height
            - crown.depth
                * if crown.needle {
                    tip
                } else {
                    mix(r2, r2 * r2, umbrella)
                };
        if self.crown.is_some_and(|hit| hit.top >= top) {
            return;
        }
        let slope = crown.depth / crown.radius
            * if crown.needle {
                relative / tip
            } else {
                mix(2.0 * relative, 4.0 * r2 * relative, umbrella)
            };
        self.crown = Some(CrownHit {
            crown,
            top: top.max(0.0),
            relative,
            slope: radial.map(|v| -slope * v),
            ink,
        });
    }
}

fn crown_show(leaf: f32) -> f32 {
    leaf + BARE * (1.0 - leaf)
}

/// Area-mean pigment for a style that keeps forest colour with crown detail disabled.
pub(super) fn apply_regional_forest(
    material: &mut MaterialSample,
    closed: Color,
    cover: f32,
    needle: f32,
    temperature: f32,
    season: Season,
) {
    let leaf = mix(season.broadleaf, 1.0, needle * (1.0 - season.larch));
    let guide = seasonal_guide(closed, needle, leaf, temperature);
    let frost = material.snow * (season.crown_snow / 0.7) * snow_load(needle);
    let canopy = mix_color(wood_mean(guide, leaf), [0.72, 0.79, 0.77], frost);
    material.albedo = to_display(mix_color(
        to_linear(material.albedo),
        to_linear(canopy),
        cover * crown_show(leaf),
    ));
}

fn snow_load(needle: f32) -> f32 {
    mix(0.62, 0.506, needle)
}

fn snowed(crown: Color, load: f32) -> Color {
    mix_color(crown, [0.84, 0.88, 0.90], load)
}

fn stand_color(open: Color, litter: Color, crown: Color, canopy: f32, stand: f32) -> Color {
    let floor = (stand - canopy).max(0.0);
    from_fn(|i| open[i] * (1.0 - floor - canopy) + litter[i] * floor + crown[i] * canopy)
}

fn forest_floor(mut ground: Color, st: Stand, snow: f32) -> Color {
    let [med, trop, savanna] = st.climate.kind;
    let dry = st.climate.dry;
    let mut litter = mix_color([0.26, 0.21, 0.15], [0.24, 0.21, 0.15], st.needle);
    litter = mix_color(litter, [0.15, 0.24, 0.10], trop);
    litter = mix_color(litter, [0.6, 0.54, 0.42], med + savanna);
    litter = mix_color(
        litter,
        mix_color([0.27, 0.32, 0.18], [0.58, 0.58, 0.48], 0.7 * dry),
        st.climate.cold * st.needle,
    );
    ground = ground.map(|v| v * mix(1.0, 0.42, snow * st.needle));
    litter = mix_color(litter, ground, snow * (1.0 - 0.6 * st.needle));
    mix_color(ground, litter, 0.65 * (1.0 - 0.6 * dry))
}

fn palette(st: Stand, needle: f32) -> Color {
    let broad = mix_color([0.21, 0.31, 0.13], [0.16, 0.30, 0.11], st.climate.trop);
    let broad = mix_color(
        broad,
        [0.31, 0.32, 0.19],
        st.climate.dry * (1.0 - 0.5 * st.climate.trop),
    );
    mix_color(
        broad,
        mix_color([0.15, 0.25, 0.16], [0.20, 0.24, 0.15], st.climate.dry),
        needle,
    )
}

fn seasonal_guide(closed: Color, needle: f32, leaf: f32, temperature: f32) -> Color {
    let evergreen = mix_color([0.16, 0.235, 0.14], [0.12, 0.205, 0.15], needle);
    let brown = mix_color(
        [0.34, 0.29, 0.215],
        [0.43, 0.335, 0.205],
        smooth(4.0, 12.0, temperature),
    );
    let seasonal = mix_color(brown, evergreen, smooth(0.3, 0.9, leaf));
    from_fn(|i| closed[i] * seasonal[i] / evergreen[i])
}

fn forest_grade(st: Stand, needle: f32, season: Season) -> Color {
    let [med, trop, savanna] = st.climate.kind;
    let date = season.date * std::f32::consts::TAU;
    let wave = date.sin();
    let summer = 0.5 - 0.5 * date.cos();
    let temperate = mix_color(
        mix_color([1.02, 1.04, 0.92], [1.1, 1.1, 0.82], wave.max(0.0)),
        [1.5, 0.98, 0.5],
        0.75 * (-wave).max(0.0),
    );
    let savanna_grade = mix_color([1.12, 1.0, 0.66], [0.94, 1.02, 0.76], summer);
    let broad = from_fn(|i| {
        temperate[i] * (1.0 - med - trop - savanna)
            + [0.58, 0.68, 0.66][i] * med
            + [0.7, 1.06, 0.62][i] * trop
            + savanna_grade[i] * savanna
    });
    mix_color(
        broad,
        mix_color([0.60, 0.70, 0.70], [0.62, 0.76, 0.74], summer),
        needle,
    )
}

fn crown_color(st: Stand, guide: Color, needle: f32, season: Season) -> Color {
    let base = crown_base_color(st, guide, needle, season);
    let fall = (-(season.date * std::f32::consts::TAU).sin()).max(0.0)
        * (1.0 - st.climate.kind.iter().sum::<f32>());
    if fall <= 0.0 || (needle >= 1.0 && season.larch == 0.0) {
        return base;
    }
    let broad = crown_base_color(st, guide, 0.0, season);
    let luma = dot3(broad, LUMA);
    // Mean of the 256 discrete tint draws in terrainForestSeason.ts.
    let hue = [1.541_294_8, 0.866_267_9, 0.161_478_8];
    let larch = needle * season.larch * fall;
    from_fn(|i| {
        let broad_turn = (luma * hue[i] - broad[i] * 0.739_982_9) * fall * (1.0 - needle);
        mix(base[i] + broad_turn, [0.62, 0.41, 0.10][i], larch)
    })
}

const LUMA: Color = [0.2126, 0.7152, 0.0722];

fn crown_base_color(st: Stand, guide: Color, needle: f32, season: Season) -> Color {
    let palette_needle = palette(st, needle);
    let mean = palette(st, st.needle);
    let t = st.tone - 0.5;
    let tone = mix_color([1.0; 3], [1.12, 1.07, 0.78], t.max(0.0) * 0.9);
    let tone = mix_color(tone, tint(tone, [0.9, 0.97, 1.08]), (-t).max(0.0) * 0.7);
    let grade = forest_grade(st, needle, season);
    from_fn(|i| {
        guide[i] * grade[i] * palette_needle[i] / mean[i].max(0.02) * tone[i] * (1.0 + 0.34 * t)
    })
}

fn wood_mean(crown: Color, leaf: f32) -> Color {
    mix_color(
        crown,
        [0.21, 0.18, 0.16],
        (1.0 - leaf) * BARE / crown_show(leaf).max(0.001),
    )
}

fn resolved_color(
    st: Stand,
    hit: &CrownHit,
    leaf: f32,
    snow: f32,
    season: Season,
    fp: f32,
    clump: f32,
) -> Color {
    let crown = hit.crown;
    let tone = draw(crown.id.wrapping_mul(0x9e37_79b9), 0);
    let needle = u8::from(crown.needle) as f32;
    let special = (tone * 13.17).fract();
    let n = palette(st, needle);
    let mut color = n.map(|v| {
        v * (0.86 + 0.28 * tone)
            * (1.0 + 0.34 * (st.tone - 0.5))
            * (1.0 - mix(0.12, 0.3, st.climate.trop) * crown.edge)
    });
    let mut bough = 0.64 + clump;
    let rel = hit.relative;
    if crown.needle {
        let jitter = [2.0 * tone - 1.0, 2.0 * (tone * 7.31).fract() - 1.0];
        let band = dot(hit.slope, jitter) / (1.0 + dot(hit.slope, hit.slope)).sqrt();
        bough = (hit.slope[1].atan2(hit.slope[0]) * (3.5 + (tone * 3.0).floor())
            + std::f32::consts::TAU * tone)
            .cos()
            .abs();
        let tiers = rel * (19.0 + 11.0 * special)
            + std::f32::consts::TAU * tone
            + 0.9 * band
            + 2.2 * bough * rel;
        let whorl = (0.025
            * ((tiers + 1.2 * (rel * 7.0 + tone * 9.0).sin()).cos()
                + 0.35 * (tiers * 1.73 + special * 8.0).cos())
            + 0.14 * (bough * bough - 0.45) * rel
            + 0.22 * (0.33 - rel * rel))
            * smooth(2.0, 6.0, crown.radius / fp);
        color = tint(
            color.map(|v| v * (1.0 + whorl)),
            mix_color([1.22, 1.36, 1.1], [1.0; 3], st.needle),
        );
    } else {
        let temperate = 1.0 - st.climate.kind.iter().sum::<f32>();
        let fall = (-(season.date * std::f32::consts::TAU).sin()).max(0.0) * temperate;
        let pick = (tone * 5.31).fract();
        let (hue, lift, turn) = if pick < 0.38 {
            ([0.86, 0.46, 0.07], 1.35, 0.92)
        } else if pick < 0.56 {
            ([0.64, 0.18, 0.07], 1.08, 0.92)
        } else if pick < 0.86 {
            ([0.86, 0.66, 0.1], 1.4, 0.92)
        } else {
            ([0.3, 0.4, 0.12], 1.0, 0.4)
        };
        let scale = dot3(color, LUMA) * lift / dot3(hue, LUMA);
        color = mix_color(
            color,
            hue.map(|v| v * scale),
            fall * turn * (0.75 + 0.25 * (tone * 3.77).fract()),
        );
    }
    color = color.map(|v| v * (1.0 + 0.3 * clump));
    if crown.riparian {
        color = tint(color, [1.06, 1.08, 0.96]);
    }
    if crown.larch(season) {
        let fall = (-(season.date * std::f32::consts::TAU).sin()).max(0.0);
        color = mix_color(color, [0.62, 0.41, 0.10], fall);
    }
    let [red, green, blue, _] = season.art().canopy;
    color = tint(color, [red, green, blue]).map(|v| v * hit.ink);
    color = mix_color(
        color,
        [0.21, 0.18, 0.16].map(|v| v * (0.88 + 0.24 * tone)),
        1.0 - leaf,
    );
    // Snow deposition follows the dome and boughs. Sunward response is live.
    let cap = smooth(
        0.06,
        0.66,
        0.75 * (1.0 - rel) + 0.3 * (bough - 0.5) + 0.3 * ((tone * 9.71).fract() - 0.5),
    );
    let thin = mix(0.395, 0.12, needle);
    let load = (thin + (snow_load(needle) - thin) / 0.54 * cap)
        * (1.0 + 0.3 * ((tone * 4.37).fract() - 0.5));
    snowed(
        color,
        (snow * load * mix(0.4, 1.0, leaf) * (season.crown_snow / 0.7)).clamp(0.0, 0.97),
    )
}

fn leaf_clump(world: Point, crown: Crown, fp: f32, seed: u32) -> [f32; 3] {
    if crown.radius <= fp * 2.5 {
        return [0.0; 3];
    }
    let e = (0.7 * crown.radius.max(0.5)).log2();
    let lower = e.floor();
    let weight = e - lower;
    let tint = draw(crown.id.wrapping_mul(0x9e37_79b9), 0);
    let offsets = [(tint * 5.83).fract() * 97.0, (tint * 11.37).fract() * 97.0];
    let mut norm = 0.0;
    let mut out = [0.0; 3];
    for (i, blend) in [1.0 - weight, weight].into_iter().enumerate() {
        let scale = (lower + i as f32).exp2();
        let amplitude = blend * (1.0 - smooth(scale * 0.16, scale * 0.4, fp));
        if amplitude <= 0.0 {
            continue;
        }
        let [value, dx, dy] =
            forest_noise(from_fn(|i| world[i] / scale + offsets[i]), [0; 2], seed);
        out[0] += amplitude * value;
        out[1] += amplitude * dx / scale;
        out[2] += amplitude * dy / scale;
        norm += amplitude * amplitude;
    }
    let norm = norm.sqrt();
    let amp = smooth(0.0, 0.6, norm) * smooth(2.5, 5.0, crown.radius / fp);
    let [value, dx, dy] = out.map(|v| v / norm.max(0.001));
    let relief = amp * 0.7 * e.exp2() * value / (value * value + 0.0009).sqrt();
    [
        amp * (smooth(0.0, 0.26, value.abs()) - 0.48),
        relief * dx,
        relief * dy,
    ]
}

fn bare_crown(hit: &CrownHit, fp: f32) -> f32 {
    let pixels = hit.crown.radius / fp.max(0.01);
    let tint = draw(hit.crown.id.wrapping_mul(0x9e37_79b9), 0);
    let (sin, cos) = (tint * std::f32::consts::TAU).sin_cos();
    let radial = hit
        .slope
        .map(|v| -v * hit.relative / length(hit.slope).max(0.0001));
    let p = [
        cos * radial[0] + sin * radial[1],
        -sin * radial[0] + cos * radial[1],
    ];
    let mut wood = 0.0_f32;
    // The projected version of bareTree.ts's tapered limbs, in crown radii.
    const JOINTS: [[f32; 3]; 17] = [
        [0.0, 0.0, 0.095],
        [0.035, -0.025, 0.078],
        [-0.09, 0.12, 0.052],
        [-0.22, 0.19, 0.025],
        [0.34, 0.18, 0.05],
        [0.67, 0.32, 0.027],
        [0.47, 0.47, 0.0],
        [-0.36, 0.22, 0.052],
        [-0.8, 0.12, 0.0],
        [-0.56, 0.52, 0.0],
        [0.08, -0.42, 0.043],
        [0.29, -0.85, 0.0],
        [-0.19, -0.68, 0.0],
        [-0.15, 0.32, 0.0],
        [-0.38, 0.22, 0.0],
        [0.91, 0.37, 0.0],
        [0.73, 0.19, 0.0],
    ];
    const LINKS: [[usize; 2]; 16] = [
        [0, 1],
        [1, 2],
        [2, 3],
        [1, 4],
        [4, 5],
        [4, 6],
        [1, 7],
        [7, 8],
        [7, 9],
        [2, 10],
        [10, 11],
        [10, 12],
        [3, 13],
        [3, 14],
        [5, 15],
        [5, 16],
    ];
    for [a, b] in LINKS {
        let [x, y, ar] = JOINTS[a];
        let [u, v, br] = JOINTS[b];
        let ab = [u - x, v - y];
        let ap = [p[0] - x, p[1] - y];
        let t = (dot(ap, ab) / dot(ab, ab).max(0.0001)).clamp(0.0, 1.0);
        let width = mix(ar, br, t);
        let d = length([ap[0] - t * ab[0], ap[1] - t * ab[1]]);
        wood = wood.max((0.5 + (width - d) * pixels).clamp(0.0, (2.0 * width * pixels).min(1.0)));
    }
    wood
}
