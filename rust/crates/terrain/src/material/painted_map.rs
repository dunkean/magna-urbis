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

pub(super) const VERSION: &str = "painted-map/6b";
const MAP_VALUE: f32 = 0.94;
/// Woodland crowns sit on a lattice this share of the crown spacing, close enough to overlap as a drawn forest does.
const WOOD_CELL: f32 = 0.6;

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
            |at, cache| {
                let mut sample = painter.sample(at, cache);
                sample.albedo = sample.albedo.map(|channel| channel * MAP_VALUE);
                sample
            },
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

/// Six rounded leaf clusters, with a seeded rotation and an edge that fades as it becomes subpixel.
fn foliage_profile(at: Point, phase: usize, aa: f32) -> (f32, f32) {
    let radial = length(at);
    if radial <= 0.40 || radial >= 1.10 + aa {
        return (radial, 0.0);
    }
    let [x, y] = at.map(|v| v / radial);
    let cos3 = x * (4.0 * x * x - 3.0);
    let sin3 = y * (3.0 - 4.0 * y * y);
    const D: f32 = std::f32::consts::FRAC_1_SQRT_2;
    const PHASES: [Point; 8] = [
        [1.0, 0.0],
        [D, D],
        [0.0, 1.0],
        [-D, D],
        [-1.0, 0.0],
        [-D, -D],
        [0.0, -1.0],
        [D, -D],
    ];
    let [c, s] = PHASES[phase];
    let cluster = (cos3 * cos3 - sin3 * sin3) * c + 2.0 * cos3 * sin3 * s;
    let weight = smooth(0.40, 0.84, radial) * (1.0 - smooth(0.18, 0.48, aa));
    (radial - 0.095 * weight * cluster, cluster * weight)
}

fn foliage_pigment(leaf: Color, ink: Color, distance: f32, cluster: f32, aa: f32) -> Color {
    let rim = smooth(0.56, 0.92, distance + 0.14 * cluster);
    let edge = smooth(0.85 - 0.14 * aa, 0.99 + 0.25 * aa, distance);
    mix_color(leaf, ink, mix(rim * 0.48, 0.98, edge))
}

/// Distance from a woodland root in crown radii: a smooth ovoid, slightly longer along its seeded axis.
fn ovoid_crown([x, y]: Point, phase: f32) -> f32 {
    let [c, s] = [phase.cos(), phase.sin()];
    length([(x * c + y * s) * 0.93, (y * c - x * s) * 1.06])
}

/// Away from the shared northwest sun: the side of a crown and of each leaf clump that falls in shade.
const SHADE_SIDE: Point = [0.6, 0.8];

/// A woodland crown's outline in crown radii, with the angle around its root: the ovoid swells into a few rounded lobes
/// with soft creases between them, of uneven size per tree, as a drawn cumulus edge (never a star: no outward points).
fn lobed_crown(at: Point, stamp: &Stamp) -> (f32, f32) {
    let radial = ovoid_crown(at, stamp.phase);
    // The lobes never reach past 1.1 radii: farther out the crown is not drawn.
    if radial > 1.2 {
        return (radial, 0.0);
    }
    let angle = at[1].atan2(at[0]);
    let seed = stamp.seed;
    let turn = |shift: u32| ((seed >> shift) & 255) as f32 / 255.0 * std::f32::consts::TAU;
    let lobes = (5 + ((seed >> 28) & 3)) as f32;
    let swell = (0.5 * lobes * angle + turn(0)).cos().abs() - 0.64;
    let uneven = 1.0 + 0.45 * (3.0 * angle + turn(8)).sin();
    let lobe = 0.12 * swell * uneven + 0.035 * (2.0 * angle + turn(16)).sin();
    (radial / (1.0 + lobe), angle)
}

/// A woodland crown seen from above, as the drawn maps show it: darker leaf clumps scattered toward the rim (two
/// staggered broken arcs, irregular in angle, radius and size), each lit on its northwest side with a dark crescent to
/// the southeast, around a calmer centre; the rim darkens on the shade side under an ink outline. The clumps fade
/// before they turn subpixel, leaving the shaded crown.
fn woodland_crown_pigment(
    leaf: Color,
    ink: Color,
    glaze: Color,
    distance: f32,
    angle: f32,
    seed: u32,
    aa: f32,
) -> Color {
    let detail = 1.0 - smooth(0.10, 0.26, aa);
    let [c, s] = [angle.cos(), angle.sin()];
    let shaded = 0.5 + 0.5 * (c * SHADE_SIDE[0] + s * SHADE_SIDE[1]);
    let mut dark = smooth(0.50, 1.0, distance) * (0.14 + 0.36 * shaded);
    let mut light: f32 = 0.0;
    // The clumps lie between 0.38 and 0.98 radii.
    if detail > 0.0 && (0.38..0.98).contains(&distance) {
        let at = [distance * c, distance * s];
        for (band, (radius, arcs, size)) in [(0.62_f32, 6_u32, 0.15_f32), (0.80, 9, 0.10)]
            .into_iter()
            .enumerate()
        {
            let arcs = arcs + ((seed >> (24 + band)) & 1);
            let offset = ((seed >> (8 * band)) & 255) as f32 / 255.0;
            let along = (angle / std::f32::consts::TAU + 0.5) * arcs as f32 + offset;
            let slot = along.floor();
            let h = forest_hash((slot as i32).rem_euclid(arcs as i32), band as i32, 0, seed);
            // About a third of the clumps are missing: the arcs stay broken.
            if (h >> 24) > 170 {
                continue;
            }
            let unit = |shift: u32| ((h >> shift) & 255) as f32 / 255.0 - 0.5;
            let centre_angle =
                ((slot + 0.5 + 0.6 * unit(0) - offset) / arcs as f32 - 0.5) * std::f32::consts::TAU;
            let centre_radius = radius + 0.08 * unit(8);
            let clump = size * (1.0 + 0.4 * unit(16));
            let v = [
                at[0] - centre_radius * centre_angle.cos(),
                at[1] - centre_radius * centre_angle.sin(),
            ];
            let reach = length(v);
            let q = reach / clump;
            let aq = aa / clump;
            if q >= 1.0 + aq {
                continue;
            }
            let facing = (v[0] * SHADE_SIDE[0] + v[1] * SHADE_SIDE[1]) / reach.max(1e-4);
            let crescent = smooth(0.45, 0.92, q)
                * (1.0 - smooth(1.0 - aq, 1.0 + aq, q))
                * smooth(-0.35, 0.5, facing);
            dark = dark.max(0.46 * crescent * detail);
            light = light
                .max(0.26 * (1.0 - smooth(0.15, 0.85, q)) * smooth(-0.2, 0.7, -facing) * detail);
        }
    }
    let edge = smooth(0.86 - 0.14 * aa, 0.99 + 0.25 * aa, distance);
    mix_color(mix_color(leaf, glaze, light), ink, mix(dark, 0.96, edge))
}

fn line(distance: f32, width: f32, aa: f32) -> f32 {
    (1.0 - smooth((width - aa).max(0.0), width + aa, distance.abs())) * (width / aa).min(1.0)
}

fn holding_edge(grid: &super::forest::ByteTexture, at: Point) -> Option<f32> {
    let edge = grid.edge(at);
    // At either end of the range the raster only says that no edge is nearby.
    (edge > 0.0 && edge < 1.0).then(|| (2.0 * edge - 1.0) * (2.5 * grid.cell()).max(6.0))
}

#[derive(Default)]
struct Stamps {
    woods: HashMap<[i32; 2], Option<Stamp>>,
    hedges: HashMap<[i32; 2], Option<Stamp>>,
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

    fn sample(&self, at: Point, cache: &mut Stamps) -> MaterialSample {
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
            let parcel_edge = self.holdings(&mut sample, at, grain + bloom * 0.012);
            if let Some(forest) = self
                .forest
                .as_ref()
                .filter(|_| self.look.forest && beach < 0.66)
            {
                self.trees(&mut sample, forest, at, mottle, parcel_edge, cache);
            }
        }
        sample.albedo = mix_color(sample.albedo, tone(p.sand, grain + 0.025 * bloom), beach);
        if self.look.shared.water.visible {
            sample = water::apply_with_freshwater_pigment(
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
                Some(&|bank| self.water_wash(at, bank, 11.0)),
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
        MaterialSample {
            albedo: self.water_wash(at, coast, self.look.paint.shelf_width),
            liquid: 1.0,
            ..MaterialSample::default()
        }
    }

    fn water_wash(&self, at: Point, distance: f32, shelf: f32) -> Color {
        let p = &self.look.paint;
        let scale = (shelf / p.shelf_width).min(1.0);
        let broad = pattern(at, 380.0 * scale, self.fp, self.land.seed.wrapping_add(312));
        let bloom = pattern(at, 110.0 * scale, self.fp, self.land.seed.wrapping_add(381));
        let pigment = pattern(at, 43.0 * scale, self.fp, self.land.seed.wrapping_add(357));
        let shallow = smooth(0.0, shelf * 0.96, distance + 22.0 * scale * bloom);
        let deep = smooth(
            shelf * 0.52,
            shelf * 4.1,
            distance + scale * (84.0 * broad + 23.0 * bloom),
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
        let aa = (0.66 * self.fp).max(0.5 * scale);
        let contour = |edge: f32, width: f32| line(distance - edge, width.max(aa * 0.25), aa);
        let stroke = scale.sqrt();
        let ink = 0.72 * contour(4.0 * stroke, 1.8 * stroke)
            + 0.52 * contour(shelf * 0.24, 1.55 * stroke)
            + 0.43 * contour(shelf * 0.55, 1.4 * stroke)
            + 0.36 * contour(shelf * 1.03, 1.25 * stroke);
        mix_color(wash, p.water_line, (ink * self.look.sea_lines).min(1.0))
    }

    fn holdings(&self, sample: &mut MaterialSample, at: Point, texture: f32) -> Option<f32> {
        let (classes, detail) = self
            .land
            .forest
            .and_then(|field| field.land_occupation())
            .filter(|(grid, _)| grid.contains(at))?;
        let p = &self.look.paint;
        let k = classes.classes(at);
        sample.albedo = mix_color(
            sample.albedo,
            tone(p.town, texture),
            (k[7] + k[8] + k[9]) * 0.81,
        );
        sample.albedo = mix_color(sample.albedo, tone(p.crops[3], 1.8 * texture), k[2] * 0.82);
        let detail = detail.filter(|grid| grid.contains(at));
        let distance = detail
            .filter(|_| self.fp < 8.0)
            .and_then(|grid| holding_edge(grid, at));
        let edge = distance.map_or(0.0, |edge| {
            line(edge, 0.70, (self.fp * 0.55).max(0.26)) * (1.0 - smooth(4.0, 8.0, self.fp))
        });
        let cultivated = k[1] + k[4] + k[5];
        if cultivated < 0.001 {
            sample.albedo = mix_color(sample.albedo, p.field_ink, edge * 0.83);
            return distance;
        }
        let [crop, cos2, sin2, _] = detail.map_or([0.38, 0.5, 1.0, 0.0], |grid| grid.level(at, 0));
        let index = [0.19, 0.48, 0.71].partition_point(|&stop| crop >= stop);
        let orchard = k[4] / cultivated;
        let mut fill = mix_color(p.crops[index], p.orchard, orchard);
        let fade = 1.0 - smooth(0.18, 0.86, self.fp / p.row_spacing);
        // The retained crop ramp groups wheat and barley with stubble in the light palette band.
        // Paint their rows by crop position within that band, not by its colour index.
        let plough = if index == 0 {
            0.46 * (1.0 - orchard)
        } else {
            0.0
        };
        let planted = smooth(0.25, 0.29, crop);
        let plants = orchard + (1.0 - orchard) * planted;
        if fade > 0.0 && (plough > 0.0 || plants > 0.0) {
            let angle = 0.5 * (2.0 * sin2 - 1.0).atan2(2.0 * cos2 - 1.0);
            let (s, c) = angle.sin_cos();
            let spacing = p.row_spacing * mix(0.58, 0.54, orchard);
            let across = dot(at, [-s, c]) / spacing;
            let row = across - across.round();
            fill = mix_color(
                fill,
                p.field_ink,
                plough * fade * (1.0 - smooth(0.045, 0.15, row.abs())),
            );
            if plants > 0.0 {
                let along = dot(at, [c, s]) / (0.78 * spacing) + 0.5 * across.round();
                let seed = forest_hash(
                    across.round() as i32,
                    along.round() as i32,
                    0,
                    self.land.seed.wrapping_add(496),
                );
                let variation = |shift| ((seed >> shift) & 255_u32) as f32 / 255.0;
                let x = row + (variation(0) - 0.5) * 0.16;
                let y = along - along.round() + (variation(8) - 0.5) * 0.28;
                let radius = 1.08 * (mix(0.18, 0.24, variation(16)) + 0.03 * orchard);
                let feather = (0.60 * self.fp / spacing).clamp(0.025, 0.16);
                let wash = plants * fade * mix(0.82, 1.0, variation(24));
                let disk = |radius: f32, x, y| {
                    1.0 - smooth(
                        (radius - feather).max(0.0),
                        radius + feather,
                        length([x, y]),
                    )
                };
                fill = mix_color(
                    fill,
                    p.field_ink,
                    wash * disk(radius, x - 0.07, y - 0.06) * 0.57,
                );
                let leaf = mix_color(p.crowns[0], p.crowns[1], variation(24) * 0.74);
                if orchard > 0.0 {
                    let aa = feather / radius;
                    let local = [x * mix(1.22, 1.0, orchard) / radius, y / radius];
                    let (distance, cluster) =
                        foliage_profile(local, ((seed >> 24) & 7) as usize, aa);
                    let crown = foliage_pigment(leaf, p.crown_ink, distance, cluster, aa);
                    fill = mix_color(
                        fill,
                        crown,
                        wash * (1.0 - smooth(1.0 - aa, 1.0 + aa, distance)),
                    );
                } else {
                    fill = mix_color(fill, p.crown_ink, wash * disk(radius, x * 1.22, y));
                    fill = mix_color(
                        fill,
                        leaf,
                        wash * disk(radius * 0.61, (x + 0.03) * 1.22, y + 0.024),
                    );
                }
            }
        }
        sample.albedo = mix_color(sample.albedo, tone(fill, texture), cultivated);
        sample.albedo = mix_color(sample.albedo, p.field_ink, edge * 0.83);
        distance
    }

    fn holding_distance(&self, at: Point) -> Option<f32> {
        self.land
            .forest
            .and_then(|field| field.land_occupation())
            .and_then(|(_, detail)| detail)
            .filter(|grid| grid.contains(at))
            .and_then(|grid| holding_edge(grid, at))
    }

    fn trees(
        &self,
        sample: &mut MaterialSample,
        forest: &ForestTile<'_>,
        at: Point,
        mottle: f32,
        parcel_edge: Option<f32>,
        cache: &mut Stamps,
    ) {
        let field = self.land.forest.expect("forest tile requires a field");
        let p = &self.look.paint;
        let local = field.occupation(at);
        let open = local.clearing || (local.open > 9.0 && local.woods < 0.0);
        let gap = p.crown_spacing;
        let hedge_gap = 5.2;
        let hedges = self.fp < 3.0 && parcel_edge.is_some_and(|edge| (-5.0..=2.7).contains(&edge));
        if open && !hedges {
            return;
        }
        let [cover, foliage, _] = forest.environment(at);
        let cover = if open {
            0.0
        } else {
            cover.max(smooth(-8.0, 15.0, local.woods) * 0.88)
        };
        let coarse = smooth(gap * 0.20, gap * 0.86, self.fp);
        sample.albedo = mix_color(sample.albedo, p.wood, cover * (0.25 + 0.55 * coarse));
        sample.canopy = cover * coarse * 0.75;
        let woods = !open && coarse < 1.0 && !(cover < 0.012 && local.open > 0.0);
        // The crown in front (the southernmost root) is the only one painted: dense woods overlap two or three deep.
        let mut front: Option<(Stamp, f32, f32, f32, Point, f32, bool)> = None;
        let mut shadow: f32 = 0.0;
        for (enabled, spacing, stamps, hedge) in [
            (woods, gap * WOOD_CELL, &mut cache.woods, false),
            (hedges, hedge_gap, &mut cache.hedges, true),
        ] {
            if !enabled {
                continue;
            }
            let [ix, iy] = at.map(|v| (v / spacing).floor() as i32);
            for (dx, dy) in [
                (-1, -1),
                (0, -1),
                (1, -1),
                (-1, 0),
                (0, 0),
                (1, 0),
                (-1, 1),
                (0, 1),
                (1, 1),
            ] {
                let cell = [ix.wrapping_add(dx), iy.wrapping_add(dy)];
                let Some(stamp) = *stamps.entry(cell).or_insert_with(|| {
                    if hedge {
                        self.hedge(cell, spacing)
                    } else {
                        self.stamp(forest, cell)
                    }
                }) else {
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
                // Hedge plants keep their small leaf clusters; woodland crowns swell into soft lobes.
                let (distance, cluster) = if hedge {
                    foliage_profile([x, y], stamp.leaf_phase, aa)
                } else {
                    lobed_crown([x, y], &stamp)
                };
                let alpha = 1.0 - smooth(1.0 - aa, 1.0 + aa, distance);
                if alpha > 0.0 && front.is_none_or(|(other, ..)| stamp.root[1] > other.root[1]) {
                    front = Some((stamp, distance, cluster, alpha, [x, y], aa, hedge));
                }
            }
        }
        let detail = 1.0 - coarse;
        sample.albedo = mix_color(sample.albedo, p.crown_ink, shadow * detail);
        if let Some((stamp, distance, cluster, alpha, [x, y], aa, hedge)) = front {
            let glaze = 1.0 - smooth(0.10, 0.92, length([x + 0.32, y + 0.37]));
            let pigment = 0.016
                * (9.0 * y + x + stamp.phase).sin()
                * (8.0 * x - 5.0 * y + stamp.phase * 1.5).sin();
            let leaf = mix_color(p.crowns[stamp.color], p.wood, (1.0 - foliage) * 0.32);
            let leaf = mix_color(tone(leaf, pigment + mottle * 0.026), p.glaze, glaze * 0.30);
            let color = if hedge {
                foliage_pigment(leaf, p.crown_ink, distance, cluster, aa)
            } else {
                woodland_crown_pigment(
                    leaf,
                    p.crown_ink,
                    p.glaze,
                    distance,
                    cluster,
                    stamp.seed,
                    aa,
                )
            };
            sample.albedo = mix_color(sample.albedo, color, alpha * detail);
            sample.canopy = sample.canopy.max(alpha * detail);
            sample.height += stamp.radius * (1.9 - distance.min(1.0)) * alpha * detail;
        }
    }

    fn stamp(&self, forest: &ForestTile<'_>, [x, y]: [i32; 2]) -> Option<Stamp> {
        let gap = self.look.paint.crown_spacing * WOOD_CELL;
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
        if cover < 0.018 || fraction(24) > 0.13 + 0.94 * cover || !self.dry_root(root) {
            return None;
        }
        Some(Stamp {
            root,
            radius: gap * mix(0.46, 0.72, fraction(16)),
            phase: fraction(16) * std::f32::consts::TAU,
            leaf_phase: ((h >> 16) & 7) as usize,
            color: ((h >> 21) & 3) as usize,
            seed: forest_hash(x, y, 1, self.land.seed.wrapping_add(912)),
        })
    }

    fn dry_root(&self, root: Point) -> bool {
        self.land.root_is_dry(root)
            && self
                .water
                .rivers()
                .is_none_or(|river| river.root_is_dry(root))
    }

    fn hedge(&self, [x, y]: [i32; 2], gap: f32) -> Option<Stamp> {
        let seed = forest_hash(x, y, 0, self.land.seed.wrapping_add(614));
        let fraction = |shift| ((seed >> shift) & 255_u32) as f32 / 255.0;
        let site = [
            (x as f32 + 0.20 + 0.60 * fraction(0)) * gap,
            (y as f32 + 0.20 + 0.60 * fraction(8)) * gap,
        ];
        let edge = self.holding_distance(site)?;
        if !(-3.7..=0.0).contains(&edge)
            || wash(site.map(|v| v / 55.0), self.land.seed.wrapping_add(615)) < 0.06
        {
            return None;
        }
        let [x, y] = site;
        let gradient = [
            self.holding_distance([x + 0.7, y])? - self.holding_distance([x - 0.7, y])?,
            self.holding_distance([x, y + 0.7])? - self.holding_distance([x, y - 0.7])?,
        ];
        let norm = length(gradient);
        if norm < 0.60 {
            return None;
        }
        let root = std::array::from_fn(|i| site[i] + gradient[i] / norm * (-0.9 - edge));
        let place = self.land.forest?.occupation(root);
        if matches!(place.class, 7..=10) || !self.dry_root(root) {
            return None;
        }
        Some(Stamp {
            root,
            radius: mix(1.02, 1.55, fraction(16)),
            phase: fraction(16) * std::f32::consts::TAU,
            leaf_phase: ((seed >> 16) & 7) as usize,
            color: ((seed >> 21) & 3) as usize,
            seed,
        })
    }
}

#[derive(Clone, Copy)]
struct Stamp {
    root: Point,
    radius: f32,
    phase: f32,
    leaf_phase: usize,
    color: usize,
    /// Lobes and leaf clumps of a woodland crown.
    seed: u32,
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
        // The outer gutter contains the untextured grass pigment, graded before encoding.
        assert_eq!(&first[..3], &[125, 139, 96]);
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
    fn painted_map_holding_has_an_inked_edge_and_dry_hedge_stamps() {
        let n = 64;
        let mut source = source(0);
        let occupation = (0..n * n)
            .flat_map(|i| [210, 80, u8::from(i % n >= 24), 0])
            .collect();
        let detail = (0..n * n)
            .flat_map(|i| {
                let distance = (i % n) as f32 * 4.0 + 2.0 - 96.0;
                let edge = (0.5 + distance / 20.0).clamp(0.0, 1.0);
                [52, 255, 128, (255.0 * edge).round() as u8]
            })
            .collect();
        source
            .set_byte_raster("occupation", 0.0, 0.0, 256.0, n, occupation)
            .unwrap();
        source
            .set_byte_raster("landDetail", 0.0, 0.0, 256.0, n, detail)
            .unwrap();
        let mut recipe = recipe();
        if let MaterialRecipe::PaintedMap { painted_map, .. } = &mut recipe {
            painted_map.water.visible = false;
            painted_map.paint.crops[1] = [0.87, 0.83, 0.68];
            painted_map.paint.field_ink = [0.23, 0.25, 0.19];
        }
        let material = source
            .register(1, None)
            .unwrap()
            .configure(recipe, ENCODING)
            .unwrap();
        let mut tile = request(&material, 0);
        // The middle of this tile crosses the retained edge at x=96.
        tile.signed_pixel_origin = [16, 25];
        let result = material.bake_tile(tile, &[], false, || false).unwrap();
        let pixel = |x: usize, y: usize| &result.bytes[4 * (y * 88 + x)..][..4];
        let boundary = 44;
        assert!(pixel(boundary, 20)[0] + 28 < pixel(boundary + 6, 20)[0]);
        assert!((12..76).any(|y| (boundary - 5..=boundary).any(|x| pixel(x, y)[3] > 170)));
        assert!((12..76).all(|y| pixel(boundary + 6, y)[3] == 0));
    }

    #[test]
    fn painted_map_channel_shares_the_sea_wash_without_changing_coverage() {
        let material = source(0)
            .register(1, None)
            .unwrap()
            .configure(recipe(), ENCODING)
            .unwrap();
        let channel = [
            54.0, 0.0, 54.0, 112.0, 46.0, 46.0, 1.0, 0.0, 0.0, 0.0, 0.0, 0.0,
        ];
        let result = material
            .bake_tile(request(&material, 0), &[channel], false, || false)
            .unwrap();
        let pixel = |x: usize| 4 * (20 * 88 + x);
        let near_bank = pixel(28);
        let midstream = pixel(38);
        let mask = 2 * 88 * 88 * 4;
        assert!(result.bytes[mask + near_bank] > 230);
        assert_eq!(result.bytes[mask + midstream], 255);
        assert!(result.bytes[near_bank] > result.bytes[midstream] + 33);
    }

    #[test]
    fn painted_map_saturated_parcel_distance_leaves_the_woods_alone() {
        let baked = |detail: bool| {
            let n = 128;
            let mut source = source(180);
            source
                .set_byte_raster(
                    "occupation",
                    0.0,
                    0.0,
                    256.0,
                    n,
                    [128, 160, 0, 255].repeat(n * n),
                )
                .unwrap();
            if detail {
                source
                    .set_byte_raster("landDetail", 0.0, 0.0, 256.0, n, vec![0; n * n * 4])
                    .unwrap();
            }
            let material = source
                .register(1, None)
                .unwrap()
                .configure(recipe(), ENCODING)
                .unwrap();
            material
                .bake_tile(request(&material, 0), &[], true, || false)
                .unwrap()
                .bytes
        };
        assert_eq!(baked(false), baked(true));
    }

    #[test]
    fn painted_map_woodland_crowns_swell_into_lobes_with_clumps_toward_the_rim() {
        let stamp = Stamp {
            root: [0.0, 0.0],
            radius: 7.0,
            phase: 0.7,
            leaf_phase: 0,
            color: 0,
            seed: 0x5d3a_91c7,
        };
        let around: Vec<f32> = (0..360)
            .map(|i| {
                let a = i as f32 * std::f32::consts::TAU / 360.0;
                lobed_crown([a.cos(), a.sin()], &stamp).0
            })
            .collect();
        let [low, high] = [
            around.iter().copied().fold(f32::MAX, f32::min),
            around.iter().copied().fold(f32::MIN, f32::max),
        ];
        // Lobed, not a disc, yet without jumps or points along the outline.
        assert!(high - low > 0.05 && low > 0.8 && high < 1.25);
        assert!(around.windows(2).all(|w| (w[0] - w[1]).abs() < 0.02));

        let leaf = [0.45, 0.60, 0.30];
        let ink = [0.15, 0.24, 0.14];
        let glaze = [0.82, 0.85, 0.63];
        let green = |d: f32, a: f32, aa: f32| {
            woodland_crown_pigment(leaf, ink, glaze, d, a, stamp.seed, aa)[1]
        };
        // The rim darkens on the southeast side, away from the northwest sun.
        let southeast = SHADE_SIDE[1].atan2(SHADE_SIDE[0]);
        assert!(
            green(0.9, southeast - std::f32::consts::PI, 0.3) > green(0.9, southeast, 0.3) + 0.03
        );
        // Along the outer arc some clumps darken the crown and some gaps remain; far out they merge.
        let arc: Vec<[f32; 2]> = (0..720)
            .map(|i| {
                let a = i as f32 * std::f32::consts::TAU / 720.0 - std::f32::consts::PI;
                [green(0.72, a, 0.03), green(0.72, a, 0.3)]
            })
            .collect();
        assert!(arc.iter().any(|[near, far]| *near < far - 0.05));
        assert!(
            arc.iter()
                .filter(|[near, far]| (near - far).abs() < 1e-4)
                .count()
                > 20
        );
    }

    #[test]
    fn painted_map_hedge_plants_have_scallops_and_a_leafy_rim() {
        let (tip, _) = foliage_profile([1.0, 0.0], 0, 0.04);
        let (recess, _) = foliage_profile([0.866_025_4, 0.5], 0, 0.04);
        assert!(tip < 0.92 && recess > 1.08);

        let leaf = [0.45, 0.60, 0.30];
        let ink = [0.15, 0.24, 0.14];
        let pigment = |distance, cluster| foliage_pigment(leaf, ink, distance, cluster, 0.04)[1];
        assert!(pigment(0.30, 0.0) > pigment(0.76, 0.6));
        assert!(pigment(0.76, -0.6) > pigment(0.76, 0.6));
        assert!(pigment(0.76, 0.6) > pigment(0.99, 0.0));
    }

    #[test]
    fn painted_map_wheat_keeps_plant_marks_in_the_stubble_colour_band() {
        let n = 64;
        let mut source = source(0);
        source
            .set_byte_raster(
                "occupation",
                0.0,
                0.0,
                256.0,
                n,
                [210, 80, 1, 0].repeat(n * n),
            )
            .unwrap();
        source
            .set_byte_raster(
                "landDetail",
                0.0,
                0.0,
                256.0,
                n,
                [82, 255, 128, 255].repeat(n * n),
            )
            .unwrap();
        let mut recipe = recipe();
        if let MaterialRecipe::PaintedMap { painted_map, .. } = &mut recipe {
            painted_map.water.visible = false;
            painted_map.paint.crops[1] = [0.87, 0.83, 0.68];
        }
        let material = source
            .register(1, None)
            .unwrap()
            .configure(recipe, ENCODING)
            .unwrap();
        let result = material
            .bake_tile(request(&material, 0), &[], false, || false)
            .unwrap();
        let pigment = |x: usize, y: usize| result.bytes[4 * (y * 88 + x)];
        assert!((24..70).any(|x| (12..68).any(|y| pigment(x, y) < 135)));
        assert!((24..70).any(|x| (12..68).any(|y| pigment(x, y) > 192)));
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
