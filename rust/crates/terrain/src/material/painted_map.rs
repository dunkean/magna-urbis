//! Pigment, shore contours and tree stamps for the painted town map.

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use super::{
    Color, ConfiguredMaterial, HeightEncoding, LandInputs, LandSite, MaterialError, MaterialRecipe,
    MaterialSample, Point, RECIPE_SCHEMA_VERSION, ScalarGrid, Tile, active_capsules, dot,
    forest::ForestTile,
    identity::Digest,
    land::pattern,
    length, mix, mix_color,
    planes::write_rows,
    recipe::{ClimateRecipe, PreparedPhysical, Sampler},
    smooth, unit,
    water::{self, WaterMaterial, WaterRecipe},
};
use crate::forest::forest_hash;

pub(super) const VERSION: &str = "painted-map/1";

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Paint {
    pub grass: Color,
    pub moss: Color,
    pub dry_grass: Color,
    pub stone: Color,
    pub town: Color,
    pub sand: Color,
    pub sea_deep: Color,
    pub sea_middle: Color,
    pub sea_shallow: Color,
    pub water_line: Color,
    pub field_ink: Color,
    pub crops: [Color; 4],
    pub orchard: Color,
    pub wood: Color,
    pub crown_ink: Color,
    pub crowns: [Color; 4],
    pub glaze: Color,
    pub grain: f32,
    pub beach_width: f32,
    pub shelf_width: f32,
    pub crown_spacing: f32,
    pub row_spacing: f32,
}

impl Paint {
    fn valid(&self) -> bool {
        [
            self.grass,
            self.moss,
            self.dry_grass,
            self.stone,
            self.town,
            self.sand,
            self.sea_deep,
            self.sea_middle,
            self.sea_shallow,
            self.water_line,
            self.field_ink,
            self.orchard,
            self.wood,
            self.crown_ink,
            self.glaze,
        ]
        .into_iter()
        .chain(self.crops)
        .chain(self.crowns)
        .flatten()
        .chain([self.grain])
        .all(|v| (0.0..=1.0).contains(&v))
            && (1.0..=200.0).contains(&self.beach_width)
            && (10.0..=1000.0).contains(&self.shelf_width)
            && (4.0..=32.0).contains(&self.crown_spacing)
            && (1.0..=64.0).contains(&self.row_spacing)
    }
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct PaintedMapRecipe {
    pub seed: u32,
    pub climate: ClimateRecipe,
    pub water: WaterRecipe,
    pub forest: bool,
    pub paint: Paint,
}

pub(super) struct PaintedMap {
    shared: PreparedPhysical,
    paint: Paint,
    forest: bool,
    sea_lines: f32,
}

impl PaintedMapRecipe {
    pub(super) fn prepare(&self, encoding: HeightEncoding) -> Result<PaintedMap, MaterialError> {
        if !self.paint.valid() || !self.water.valid() {
            return Err(MaterialError::InvalidRecipe);
        }
        let sea_lines = if self.water.visible {
            self.water.waves
        } else {
            0.0
        };
        let mut water = self.water.clone();
        water.waves = 0.0;
        water.sea_in_material = false;
        water.canonicalize();
        let Sampler::Physical(shared) = (MaterialRecipe::Physical {
            schema_version: RECIPE_SCHEMA_VERSION,
            seed: self.seed,
            climate: self.climate.clone(),
            water,
            terrain: None,
            appearance: None,
            forest: None,
        })
        .prepare(encoding)?
        else {
            unreachable!("physical recipe prepares a physical sampler");
        };
        Ok(PaintedMap {
            shared,
            paint: self.paint.clone(),
            forest: self.forest,
            sea_lines,
        })
    }

    pub(super) fn canonicalize(&mut self) {
        let lines = if self.water.visible {
            self.water.waves
        } else {
            0.0
        };
        self.water.sea_in_material = false;
        self.water.canonicalize();
        self.water.waves = lines;
    }
}

impl ConfiguredMaterial {
    pub(super) fn bake_painted_map(
        &self,
        look: &PaintedMap,
        tile: Tile,
        capsules: &[[f32; 12]],
        parallel: bool,
        cancelled: impl Fn() -> bool + Sync,
    ) -> Result<Vec<u8>, MaterialError> {
        let shared = &look.shared;
        let capsules = active_capsules(shared.water.visible, capsules)?;
        let rivers = shared.water.rivers(tile, capsules)?;
        let land = self.source.land(shared);
        let water = self.source.water(shared, tile, &rivers);
        let forest = land
            .forest
            .map(|field| ForestTile::new(field, tile, &land, shared.season));
        let painter = Painter {
            look,
            land: &land,
            forest,
            water: &water,
            coast: self.source.brush_inputs().coast,
            fp: tile.metres_per_pixel,
            lod: land.height.lod(tile.metres_per_pixel),
            strokes: GrassStroke::at_footprint(tile.metres_per_pixel),
            summer: (1.0 - (land.season * std::f32::consts::TAU).cos()) * 0.5,
        };
        let stride = tile.size * tile.size * 4;
        let mut bytes = vec![0; stride * 3];
        let (albedo, rest) = bytes.split_at_mut(stride);
        let (relief, masks) = rest.split_at_mut(stride);
        write_rows(
            [albedo, relief, masks],
            tile,
            self.encoding,
            parallel,
            cancelled,
            |at, cache| painter.sample(at, cache),
        )?;
        Ok(bytes)
    }

    pub(super) fn painted_map_dependencies(
        &self,
        key: &mut Digest,
        look: &PaintedMap,
        tile: Tile,
        capsules: &[[f32; 12]],
    ) -> Result<(), MaterialError> {
        self.source.dependencies(key, &look.shared, tile);
        let capsules = active_capsules(look.shared.water.visible, capsules)?;
        key.u32(capsules.len() as u32);
        for &value in capsules.iter().flatten() {
            key.f32(value);
        }
        Ok(())
    }
}

struct Painter<'a> {
    look: &'a PaintedMap,
    land: &'a LandInputs<'a>,
    forest: Option<ForestTile<'a>>,
    water: &'a WaterMaterial<'a>,
    coast: Option<ScalarGrid<'a>>,
    fp: f32,
    lod: f32,
    summer: f32,
    strokes: Vec<GrassStroke>,
}

struct GrassStroke {
    size: f32,
    axis: Point,
    salt: u32,
    weight: f32,
}

impl GrassStroke {
    fn at_footprint(fp: f32) -> Vec<Self> {
        [
            (2.8, [0.93, 0.37], 260),
            (11.0, [0.78, -0.63], 267),
            (43.0, [0.56, 0.83], 274),
            (168.0, [0.86, -0.51], 281),
            (650.0, [0.74, 0.67], 288),
            (2500.0, [0.98, 0.20], 295),
        ]
        .into_iter()
        .enumerate()
        .filter_map(|(i, (size, axis, salt))| {
            let ratio = fp / size;
            let reveal = if i == 0 {
                1.0
            } else {
                smooth(0.065, 0.16, ratio)
            };
            let weight = reveal * (1.0 - smooth(0.28, 0.54, ratio));
            (weight > 0.0).then_some(Self {
                size,
                axis,
                salt,
                weight,
            })
        })
        .collect()
    }
}

fn wash([x, y]: Point, seed: u32) -> f32 {
    let [a, b] = [x.floor(), y.floor()];
    let [u, v] = [x - a, y - b].map(|t| t * t * (3.0 - 2.0 * t));
    let h = |i, j| {
        let hash = forest_hash(
            (a as i32).wrapping_add(i),
            (b as i32).wrapping_add(j),
            0,
            seed,
        );
        (hash & 1023) as f32 / 511.5 - 1.0
    };
    mix(mix(h(0, 0), h(1, 0), u), mix(h(0, 1), h(1, 1), u), v)
}

fn tone(color: Color, delta: f32) -> Color {
    color.map(|v| v + delta)
}

fn line(distance: f32, width: f32, aa: f32) -> f32 {
    (1.0 - smooth((width - aa).max(0.0), width + aa, distance.abs())) * (width / aa).min(1.0)
}

impl Painter<'_> {
    fn pigment(&self, at: Point, size: Point, salt: u32) -> f32 {
        let fade = 1.0 - smooth(0.22, 0.64, self.fp / size[0].min(size[1]));
        if fade == 0.0 {
            return 0.0;
        }
        wash(
            [at[0] / size[0], at[1] / size[1]],
            self.land.seed.wrapping_add(salt),
        ) * fade
    }

    fn grass_strokes(&self, at: Point, bloom: f32) -> f32 {
        // The narrow marks give way to broader brushwork as their widths become subpixel.
        let mut pigment = 0.0;
        for &GrassStroke {
            size,
            axis,
            salt,
            weight,
        } in &self.strokes
        {
            let along = dot(at, axis) / (size * 3.2);
            let across = dot(at, [-axis[1], axis[0]]) / size + 0.32 * bloom;
            let dry = wash([along, across], self.land.seed.wrapping_add(salt));
            pigment +=
                weight * (0.053 * smooth(0.12, 0.78, dry) - 0.037 * smooth(0.22, 0.78, -dry));
        }
        // The finest wash supplies continuous pigment even beyond the closest practical camera.
        pigment + 0.025 * self.pigment([at[0] + at[1] * 0.4, at[1] - at[0] * 0.4], [4.5, 1.6], 106)
    }

    fn sample(&self, at: Point, cache: &mut HashMap<[i32; 2], Option<Stamp>>) -> MaterialSample {
        let p = &self.look.paint;
        if !self.land.height.contains(at) {
            return MaterialSample {
                albedo: p.grass,
                ..MaterialSample::default()
            };
        }
        let fp = self.fp;
        let coast = self
            .coast
            .as_ref()
            .filter(|_| self.look.shared.water.visible)
            .map_or(f32::NEG_INFINITY, |grid| grid.sample(at));
        if coast >= fp {
            return self.sea(at, coast);
        }
        let surface = self.land.height.filtered(at, self.lod);
        let grade = length(surface.gradient);
        let mottle = self.pigment(at, [205.0; 2], 41);
        let bloom = self.pigment(at, [58.0; 2], 85);
        let grain = p.grain * self.pigment(at, [5.0; 2], 106);
        let green = mix_color(p.dry_grass, p.grass, 0.48 + 0.44 * self.summer);
        let grass = mix_color(
            green,
            p.moss,
            smooth(-0.15, 0.65, -mottle + 0.31 * bloom) * 0.76,
        );
        let rock = smooth(0.20, 0.65, grade + 0.10 * mottle);
        let mut sample = MaterialSample {
            albedo: tone(
                mix_color(grass, p.stone, rock * 0.72),
                0.018 * bloom + grain + self.grass_strokes(at, bloom),
            ),
            height: surface.height,
            normal: unit([
                -surface.gradient[0] * 0.47,
                -surface.gradient[1] * 0.47,
                1.0,
            ]),
            ..MaterialSample::default()
        };
        let width = p.beach_width * (0.92 + 0.58 * mottle + 0.19 * bloom);
        let beach = if coast.is_finite() {
            let dry_sand = (1.0 - smooth(0.32 * width, width + fp * 0.5, -coast))
                * (1.0 - smooth(0.13, 0.37, grade));
            self.forest
                .as_ref()
                .and_then(|forest| forest.beach(at))
                .unwrap_or(0.0)
                .max(dry_sand)
        } else {
            0.0
        };
        if beach < 0.98 {
            self.holdings(&mut sample, at, grain + bloom * 0.012);
            if let Some(forest) = self
                .forest
                .as_ref()
                .filter(|_| self.look.forest && beach < 0.66)
            {
                self.trees(&mut sample, forest, at, mottle, cache);
            }
        }
        sample.albedo = mix_color(sample.albedo, tone(p.sand, grain + 0.025 * bloom), beach);
        if self.look.shared.water.visible {
            sample = water::apply(
                self.water,
                LandSite {
                    world: at,
                    inside: true,
                    footprint: fp,
                    height: surface.height,
                    temperature: self.land.temperature,
                    gradient: surface.gradient,
                    beach,
                    sediment: p.sand,
                    // Crown ink belongs on dry ground and cannot blot out a river or lake.
                    resolved_crown: Some(0.0),
                    ..LandSite::default()
                },
                sample,
            );
        }
        if coast > -fp {
            let cover = smooth(-0.55 * fp, 0.55 * fp, coast);
            let sea = self.sea(at, coast);
            sample.albedo = mix_color(sample.albedo, sea.albedo, cover);
            sample.height *= 1.0 - cover;
            sample.normal = unit(mix_color(sample.normal, sea.normal, cover));
            sample.liquid = mix(sample.liquid, 1.0, cover);
            sample.canopy *= 1.0 - cover;
            sample.ice *= 1.0 - cover;
        }
        sample
    }

    fn sea(&self, at: Point, coast: f32) -> MaterialSample {
        let p = &self.look.paint;
        let broad = pattern(at, 380.0, self.fp, self.land.seed.wrapping_add(312));
        let bloom = pattern(at, 110.0, self.fp, self.land.seed.wrapping_add(381));
        let pigment = pattern(at, 43.0, self.fp, self.land.seed.wrapping_add(357));
        let shelf = p.shelf_width;
        let shallow = smooth(0.0, shelf * 0.96, coast + 22.0 * bloom);
        let deep = smooth(
            shelf * 0.52,
            shelf * 4.1,
            coast + 84.0 * broad + 23.0 * bloom,
        );
        let wash = mix_color(
            mix_color(p.sea_shallow, p.sea_middle, shallow),
            p.sea_deep,
            deep,
        );
        let wash = tone(
            wash,
            0.039 * broad + 0.025 * bloom + (0.005 + 0.45 * p.grain) * pigment,
        );
        // Pale, footprint-filtered contours follow the actual retained shore.
        let aa = (0.66 * self.fp).max(0.5);
        let contour = |distance: f32, width: f32| line(coast - distance, width.max(aa * 0.25), aa);
        let ink = 0.72 * contour(4.0, 1.8)
            + 0.52 * contour(shelf * 0.24, 1.55)
            + 0.43 * contour(shelf * 0.55, 1.4)
            + 0.36 * contour(shelf * 1.03, 1.25);
        MaterialSample {
            albedo: mix_color(wash, p.water_line, (ink * self.look.sea_lines).min(1.0)),
            liquid: 1.0,
            ..MaterialSample::default()
        }
    }

    fn holdings(&self, sample: &mut MaterialSample, at: Point, texture: f32) {
        let Some((classes, detail)) = self
            .land
            .forest
            .and_then(|field| field.land_occupation())
            .filter(|(grid, _)| grid.contains(at))
        else {
            return;
        };
        let p = &self.look.paint;
        let k = classes.classes(at);
        sample.albedo = mix_color(
            sample.albedo,
            tone(p.town, texture),
            (k[7] + k[8] + k[9]) * 0.81,
        );
        let cultivated = k[1] + k[4] + k[5];
        if cultivated < 0.001 {
            return;
        }
        let detail = detail.filter(|grid| grid.contains(at));
        let [crop, cos2, sin2, _] = detail.map_or([0.38, 0.5, 1.0, 0.0], |grid| grid.level(at, 0));
        let index = [0.19, 0.48, 0.71].partition_point(|&stop| crop >= stop);
        let orchard = k[4] / cultivated;
        let mut fill = mix_color(p.crops[index], p.orchard, orchard);
        let fade = 1.0 - smooth(0.18, 0.86, self.fp / p.row_spacing);
        if fade > 0.0 {
            let angle = 0.5 * (2.0 * sin2 - 1.0).atan2(2.0 * cos2 - 1.0);
            let (s, c) = angle.sin_cos();
            let band = |x: f32| (x - x.round()).abs();
            let across = dot(at, [-s, c]) / p.row_spacing;
            let along = dot(at, [c, s]) / (0.86 * p.row_spacing);
            let row = band(across);
            let dots = length([row, band(along + 0.5 * across.round())]);
            fill = mix_color(
                fill,
                p.crown_ink,
                orchard * fade * (1.0 - smooth(0.10, 0.29, dots)) * 0.82,
            );
            fill = tone(
                fill,
                (1.0 - orchard) * (1.0 - smooth(0.02, 0.28, row)) * fade * 0.041,
            );
        }
        let edge = detail.map_or(0.0, |grid| {
            let scale = grid.cell().max(2.4);
            line(
                grid.edge(at) - 0.5,
                0.23 / scale,
                self.fp.max(0.4) / (5.0 * scale),
            )
        });
        let boundary = ((1.0 - cultivated) * 1.6).min(1.0) * (5.0 / self.fp).min(1.0);
        fill = mix_color(
            tone(fill, texture),
            p.field_ink,
            (edge * 0.74).max(boundary * 0.58),
        );
        sample.albedo = mix_color(sample.albedo, fill, cultivated);
    }

    fn trees(
        &self,
        sample: &mut MaterialSample,
        forest: &ForestTile<'_>,
        at: Point,
        mottle: f32,
        cache: &mut HashMap<[i32; 2], Option<Stamp>>,
    ) {
        let field = self.land.forest.expect("forest tile requires a field");
        let p = &self.look.paint;
        let local = field.occupation(at);
        if local.clearing || (local.open > 9.0 && local.woods < 0.0) {
            return;
        }
        let [cover, foliage, _] = forest.environment(at);
        let cover = cover.max(smooth(-8.0, 15.0, local.woods) * 0.88);
        let gap = p.crown_spacing;
        let coarse = smooth(gap * 0.20, gap * 0.86, self.fp);
        sample.albedo = mix_color(sample.albedo, p.wood, cover * (0.25 + 0.55 * coarse));
        sample.canopy = cover * coarse * 0.75;
        if coarse >= 1.0 || (cover < 0.012 && local.open > 0.0) {
            return;
        }
        let [ix, iy] = at.map(|v| (v / gap).floor() as i32);
        let mut front: Option<(Stamp, f32, f32, Color)> = None;
        let mut shadow: f32 = 0.0;
        for dy in -1..=1 {
            for dx in -1..=1 {
                let cell = [ix.wrapping_add(dx), iy.wrapping_add(dy)];
                let Some(stamp) = *cache
                    .entry(cell)
                    .or_insert_with(|| self.stamp(forest, cell))
                else {
                    continue;
                };
                let [x, y] = std::array::from_fn(|i| (at[i] - stamp.root[i]) / stamp.radius);
                let aa = (0.58 * self.fp / stamp.radius).clamp(0.018, 0.48);
                if x.abs().max(y.abs()) > 1.78 {
                    continue;
                }
                let shade = 1.0
                    - smooth(
                        0.83 - aa * 0.25,
                        1.02 + aa * 0.46,
                        length([x - 0.25, y - 0.32]),
                    );
                shadow = shadow.max(0.49 * shade);
                let lobes = 0.100 * (3.8 * x + 0.8 * y + stamp.phase).sin()
                    + 0.073 * (x - 4.0 * y + stamp.phase * 1.37).sin();
                let distance = length([x * 1.04, y * 0.96]) - lobes;
                let alpha = 1.0 - smooth(1.0 - aa, 1.0 + aa, distance);
                if alpha > 0.0 && front.is_none_or(|(other, ..)| stamp.root[1] > other.root[1]) {
                    let glaze = 1.0 - smooth(0.10, 0.92, length([x + 0.32, y + 0.37]));
                    let pigment = 0.016
                        * (9.0 * y + x + stamp.phase).sin()
                        * (8.0 * x - 5.0 * y + stamp.phase * 1.5).sin();
                    let leaf = mix_color(p.crowns[stamp.color], p.wood, (1.0 - foliage) * 0.32);
                    let leaf =
                        mix_color(tone(leaf, pigment + mottle * 0.026), p.glaze, glaze * 0.30);
                    let ink = smooth(0.82 - 0.14 * aa, 0.98 + 0.25 * aa, distance);
                    front = Some((
                        stamp,
                        distance,
                        alpha,
                        mix_color(leaf, p.crown_ink, ink * 0.98),
                    ));
                }
            }
        }
        let detail = 1.0 - coarse;
        sample.albedo = mix_color(sample.albedo, p.crown_ink, shadow * detail);
        if let Some((stamp, distance, alpha, color)) = front {
            sample.albedo = mix_color(sample.albedo, color, alpha * detail);
            sample.canopy = sample.canopy.max(alpha * detail);
            sample.height += stamp.radius * (1.9 - distance.min(1.0)) * alpha * detail;
        }
    }

    fn stamp(&self, forest: &ForestTile<'_>, [x, y]: [i32; 2]) -> Option<Stamp> {
        let gap = self.look.paint.crown_spacing;
        let h = forest_hash(x, y, 0, self.land.seed.wrapping_add(911));
        let fraction = |shift| ((h >> shift) & 255_u32) as f32 / 255.0;
        let root = [
            (x as f32 + 0.16 + 0.68 * fraction(0)) * gap,
            (y as f32 + 0.16 + 0.68 * fraction(8)) * gap,
        ];
        let field = self.land.forest?;
        let place = field.occupation(root);
        if place.clearing
            || (place.open > 0.0 && place.woods < 0.0)
            || matches!(place.class, 1 | 4 | 5 | 7..=9)
        {
            return None;
        }
        let [cover, _, _] = forest.environment(root);
        let cover = cover.max(smooth(-6.0, 16.0, place.woods) * 0.97);
        if cover < 0.018
            || fraction(24) > 0.13 + 0.94 * cover
            || !self.land.root_is_dry(root)
            || self
                .water
                .rivers()
                .is_some_and(|river| !river.root_is_dry(root))
        {
            return None;
        }
        Some(Stamp {
            root,
            radius: gap * mix(0.24, 0.51, fraction(16)),
            phase: fraction(16) * std::f32::consts::TAU,
            color: ((h >> 21) & 3) as usize,
        })
    }
}

#[derive(Clone, Copy)]
struct Stamp {
    root: Point,
    radius: f32,
    phase: f32,
    color: usize,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::material::{MaterialSourceBuilder, SourceIdentity, TileRequest};

    fn recipe() -> MaterialRecipe {
        let grass = [0.52, 0.58, 0.40];
        let blue = [0.20, 0.39, 0.61];
        let water = WaterRecipe {
            visible: true,
            lakes: true,
            waves: 1.0,
            cold_offset: 0.0,
            thaw: 0.0,
            sea_ice: None,
            lake_drawdown: 0.0,
            river_mouths: false,
            procedural_lake_shore: true,
            fresh: [0.0; 4],
            reach: blue,
            bed: [0.57, 0.47, 0.30],
            sea_in_material: true,
            river_width: water::RiverWidth::Physical,
            look: None,
        };
        MaterialRecipe::PaintedMap {
            schema_version: RECIPE_SCHEMA_VERSION,
            painted_map: PaintedMapRecipe {
                seed: 303,
                climate: ClimateRecipe {
                    temperature: 12.0,
                    rainfall: 850.0,
                    date: 0.5,
                },
                water,
                forest: true,
                paint: Paint {
                    grass,
                    moss: [0.35, 0.46, 0.33],
                    dry_grass: grass,
                    stone: grass,
                    town: grass,
                    sand: [0.81, 0.77, 0.61],
                    sea_deep: blue,
                    sea_middle: blue,
                    sea_shallow: [0.55, 0.75, 0.63],
                    water_line: [0.79, 0.88, 0.76],
                    field_ink: grass,
                    crops: [grass; 4],
                    orchard: grass,
                    wood: [0.25, 0.32, 0.20],
                    crown_ink: [0.15, 0.21, 0.14],
                    crowns: [grass; 4],
                    glaze: [0.82, 0.85, 0.63],
                    grain: 0.018,
                    beach_width: 13.0,
                    shelf_width: 95.0,
                    crown_spacing: 18.0,
                    row_spacing: 8.0,
                },
            },
        }
    }

    fn source(forest: u8) -> MaterialSourceBuilder {
        let n = 32;
        let mut source = MaterialSourceBuilder::new(0.0, 0.0, 256.0, n, vec![28.0; n * n]).unwrap();
        let coast = (0..n * n).map(|i| (i / n) as f32 * 8.0 - 120.0).collect();
        source
            .set_float_raster("coast", 0.0, 0.0, 256.0, n, coast)
            .unwrap();
        source
            .set_byte_raster(
                "forest",
                0.0,
                0.0,
                256.0,
                n,
                [forest, 155, 30, 125].repeat(n * n),
            )
            .unwrap();
        source
    }

    fn request(material: &ConfiguredMaterial, x: i32) -> TileRequest {
        TileRequest {
            source_handle: 1,
            material_identity: material.material_identity(),
            request_id: x as u32 + 1,
            level: 2,
            signed_pixel_origin: [x, 25],
            interior_size: 64,
            gutter: 12,
            metres_per_texel: 2.0,
        }
    }

    const ENCODING: HeightEncoding = HeightEncoding {
        min: -64.0,
        span: 256.0,
    };

    #[test]
    fn painted_map_is_deterministic_across_execution_modes_and_tile_gutters() {
        let json = serde_json::to_value(recipe()).unwrap();
        assert_eq!(json["kind"], "paintedMap");
        let material = source(180)
            .register(1, None)
            .unwrap()
            .configure(serde_json::from_value(json).unwrap(), ENCODING)
            .unwrap();
        let bake = |x, parallel| {
            material
                .bake_tile(request(&material, x), &[], parallel, || false)
                .unwrap()
                .bytes
        };
        let first = bake(0, false);
        assert_eq!(first, bake(0, true));
        let next = bake(64, true);
        let side = 88;
        let stride = side * side * 4;
        assert!(first[..stride].chunks_exact(4).any(|p| p[3] > 170));
        assert!(first[2 * stride..].chunks_exact(4).any(|p| p[0] == 255));
        for plane in 0..3 {
            for row in 0..side {
                let left = plane * stride + row * side * 4;
                assert_eq!(
                    &first[left + 64 * 4..left + side * 4],
                    &next[left..left + 24 * 4]
                );
            }
        }
        assert!(matches!(
            material.bake_tile(request(&material, 0), &[], true, || true),
            Err(MaterialError::Cancelled)
        ));
    }

    #[test]
    fn painted_map_keys_track_retained_cover_and_validate_paint() {
        let configure = |forest, recipe| {
            source(forest)
                .register(
                    1,
                    Some(SourceIdentity {
                        world: "town".into(),
                        products: format!("cover-{forest}"),
                    }),
                )
                .unwrap()
                .configure(recipe, ENCODING)
        };
        let material = configure(180, recipe()).unwrap();
        let clear = configure(0, recipe()).unwrap();
        let key = |m: &ConfiguredMaterial| m.tile_cache_key(request(m, 0), &[]).unwrap().unwrap();
        assert_ne!(key(&material), key(&clear));
        let mut invalid = recipe();
        if let MaterialRecipe::PaintedMap { painted_map, .. } = &mut invalid {
            painted_map.paint.crown_spacing = 40.0;
        }
        assert!(matches!(
            configure(180, invalid),
            Err(MaterialError::InvalidRecipe)
        ));
    }
}
