//! Water surfaces, beds and ice sampled from terrain and retained hydrology.

mod cave;
mod coast;
mod math;
mod raster;
mod recipe;
mod river;
#[cfg(test)]
mod tests;
mod winter;

pub use super::LandSite as WaterSite;
use super::{MaterialSample, dot, length, smooth, unit};
use coast::{Coast, sea_cover};
use math::{mix, normal, offset, pattern, rgb};
use raster::LakeSite;
pub use raster::{InlandWater, WaterGrid};
pub use recipe::{RiverInks, RiverWidth, WaterLook, WaterRamp, WaterRecipe};
pub use river::RiverTile;
use winter::FreshIceSite;
pub use winter::WaterClimate;
pub(super) use winter::Winter;

/// Seasonal suspended sediment and the world-scale reach palette.
#[derive(Clone, Copy)]
pub struct FreshWaterPalette {
    /// Seasonal tint RGB and weight, in the shader's display space.
    pub seasonal: [f32; 4],
    pub reach: [f32; 3],
    pub bed: [f32; 3],
}

impl Default for FreshWaterPalette {
    fn default() -> Self {
        Self {
            seasonal: [0.0; 4],
            reach: [0.12, 0.38, 0.30],
            bed: [0.63, 0.46, 0.28],
        }
    }
}

#[derive(Clone, Copy)]
pub struct WaterInputs<'a> {
    pub seed: u32,
    pub climate: WaterClimate,
    pub palette: FreshWaterPalette,
    pub visible: bool,
    pub coastal: bool,
    pub coast_distance: Option<WaterGrid<'a, f32>>,
    pub coast_waves: f32,
    pub inland: Option<InlandWater<'a>>,
    /// Raw cubic shore control in R, signed distance in metres in G.
    pub lake: Option<WaterGrid<'a, [f32; 2]>>,
    pub procedural_lake_shore: bool,
    /// UNORM estuary and lake inlet share (the existing water overlay's G).
    pub inlet: Option<WaterGrid<'a, u8>>,
    pub map_width: f32,
    pub city_water: bool,
    pub natural_water: bool,
    pub dry_bed_through_crowns: bool,
    pub lake_drawdown: f32,
    /// Device pixels per CSS pixel, used by the retained bank bands.
    pub device_pixel_ratio: f32,
    /// Selects the legacy display tier's area-mean water and ice.
    pub coarse: bool,
}

impl Default for WaterInputs<'_> {
    fn default() -> Self {
        Self {
            seed: 0,
            climate: WaterClimate::default(),
            palette: FreshWaterPalette::default(),
            visible: true,
            coastal: false,
            coast_distance: None,
            coast_waves: 0.0,
            inland: None,
            lake: None,
            procedural_lake_shore: true,
            inlet: None,
            map_width: 6000.0,
            city_water: false,
            natural_water: true,
            dry_bed_through_crowns: false,
            lake_drawdown: 0.0,
            device_pixel_ratio: 1.0,
            coarse: false,
        }
    }
}

/// Map-wide water state prepared once per source/season revision.
pub struct WaterMaterial<'a> {
    input: WaterInputs<'a>,
    coast: Option<Coast<'a>>,
    winter: Winter,
    rivers: Option<&'a RiverTile>,
    river_mouths: bool,
    sea_in_material: bool,
    look: Option<&'a WaterLook>,
}

impl<'a> WaterMaterial<'a> {
    pub fn new(input: WaterInputs<'a>) -> Self {
        Self::with_winter(input, Winter::new(input.climate))
    }

    pub(super) fn with_winter(input: WaterInputs<'a>, winter: Winter) -> Self {
        let coast = input
            .coast_distance
            .filter(|_| input.coastal && input.coast_waves > 0.0)
            .map(|distance| Coast::new(distance, input.seed, input.coast_waves));
        Self {
            input,
            coast,
            winter,
            rivers: None,
            river_mouths: false,
            sea_in_material: true,
            look: None,
        }
    }

    pub(super) fn with_recipe(mut self, recipe: &'a WaterRecipe) -> Self {
        self.sea_in_material = recipe.sea_in_material;
        self.look = recipe.look.as_ref();
        if !self.sea_in_material || self.cave() {
            self.coast = None;
        }
        self
    }

    fn cave(&self) -> bool {
        matches!(self.look, Some(WaterLook::Cave))
    }

    pub fn with_rivers(mut self, rivers: &'a RiverTile, has_mouths: bool) -> Self {
        self.rivers = Some(rivers);
        self.river_mouths = has_mouths;
        self
    }

    pub fn rivers(&self) -> Option<&RiverTile> {
        self.rivers.filter(|_| self.input.visible)
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
enum Kind {
    Sea,
    Lake,
    River,
}

struct Water<'a> {
    material: &'a WaterMaterial<'a>,
    site: WaterSite,
    slope: f32,
    crown_transmission: f32,
}

#[derive(Default)]
struct Fresh {
    wet: f32,
    depth: f32,
    transmission: f32,
    light: f32,
    foam: f32,
    inlet: f32,
    ice: FreshIceSite,
    bank: f32,
    fit_river: f32,
}

impl Water<'_> {
    fn inks(&self) -> Option<&RiverInks> {
        self.material.look.and_then(WaterLook::inks)
    }

    fn bed_ink(&self) -> [f32; 3] {
        self.inks()
            .map_or(self.material.input.palette.bed, |ink| ink.bed)
    }

    fn authored_pigment(&self, kind: Kind, bank: f32, light: f32) -> Option<[f32; 3]> {
        let input = &self.material.input;
        match self.material.look? {
            WaterLook::Painted { ramp, river, .. } => {
                let [r, g, b, weight] = input.palette.seasonal;
                let luma = (0.2126 * r + 0.7152 * g + 0.0722 * b).max(0.05);
                let color = if kind == Kind::River {
                    river.map(|v| v * (1.0 + 0.24 * light))
                } else {
                    ramp.sample(bank, input.map_width)
                };
                Some(std::array::from_fn(|i| {
                    color[i] * mix(1.0, [r, g, b][i] / luma, 0.3 * weight)
                }))
            }
            WaterLook::Multiscale { ramp, .. } => {
                let depth_px = bank / self.site.footprint;
                let shelf = 1.0 - smooth(0.0, 3.0, depth_px);
                let rim = smooth(0.2, 0.9, depth_px) * (1.0 - smooth(1.2, 2.4, depth_px));
                let distance = if kind == Kind::Sea { bank } else { 0.85 * bank };
                let color = ramp.sample(distance, input.map_width);
                let color = rgb(color, [0.16, 0.33, 0.32], shelf * 0.30);
                let color = rgb(color, [0.40, 0.55, 0.52], rim * 0.18);
                Some(color.map(|v| v * (1.0 + 0.06 * self.pattern(170.0, 821))))
            }
            WaterLook::Cave => None,
        }
    }

    fn pattern(&self, scale: f32, salt: u32) -> f32 {
        pattern(
            self.site.world,
            scale,
            self.site.footprint,
            self.material.input.seed.wrapping_add(salt),
        )
    }

    fn optical(&self, kind: Kind, depth: f32, cover: f32) -> [f32; 3] {
        let sea = kind == Kind::Sea;
        let optical = match kind {
            Kind::Sea => depth.max(0.0),
            Kind::Lake => depth.clamp(2.5, 12.0),
            Kind::River => depth.max(2.5),
        };
        let share = if sea { cover } else { 1.0 };
        let sediment = if sea {
            smooth(0.1, 0.9, self.site.sand) * smooth(0.1, 1.0, self.site.moisture)
        } else {
            0.5
        };
        let m = self.site.mineral;
        let mineral = rgb(
            rgb(
                [0.19, 0.19, 0.175],
                [0.39, 0.335, 0.27],
                smooth(0.08, 0.35, m),
            ),
            rgb(
                [0.68, 0.655, 0.57],
                [0.49, 0.37, 0.285],
                smooth(0.68, 0.94, m),
            ),
            smooth(0.34, 0.66, m),
        );
        let bed = rgb(mineral.map(|v| v * 0.65), [0.20, 0.33, 0.24], sediment);
        let shallow = rgb(bed, [0.12, 0.31, 0.32], 0.60);
        let (deep, attenuation) = if sea {
            (
                rgb(
                    [0.045, 0.16, 0.27],
                    [0.018, 0.065, 0.15],
                    smooth(150.0, 3000.0, depth),
                ),
                0.035,
            )
        } else {
            ([0.025, 0.12, 0.21], 0.15)
        };
        rgb(
            shallow,
            deep,
            1.0 - (-optical * attenuation * (share * share).max(0.08)).exp(),
        )
    }

    fn sea_color(&self, depth: f32, cover: f32) -> ([f32; 3], f32) {
        let input = &self.material.input;
        if self.material.cave() {
            return (
                cave::pigment(self.site.world, self.site.footprint, depth, cover),
                0.0,
            );
        }
        let shore = || {
            input
                .coast_distance
                .map_or(depth / self.slope.max(0.004), |distance| {
                    distance.quad(self.site.world, |v| v).value().max(0.0)
                })
        };
        if let Some(color) = self
            .material
            .look
            .and_then(|_| self.authored_pigment(Kind::Sea, shore(), 0.0))
        {
            return winter::sea_ice(
                color,
                self.site,
                input.seed,
                self.material.winter.sea_state(self.site.temperature),
                input.coarse,
            );
        }
        let mut color = self.optical(Kind::Sea, depth, cover);
        let t = self.site.temperature;
        if !input.coarse {
            let warm = smooth(17.0, 25.0, t);
            let cold = smooth(6.0, -1.0, t);
            let arid = smooth(500.0, 150.0, input.climate.rainfall);
            let shelf = (-depth * 0.06).exp();
            color = rgb(color, [0.07, 0.40, 0.46], warm * shelf * 0.65);
            color = rgb(
                color,
                [0.36, 0.70, 0.66],
                warm * (-depth * 0.35).exp() * 0.5,
            );
            color = rgb(color, [0.03, 0.16, 0.33], arid * (1.0 - shelf) * 0.35);
            color = rgb(
                color,
                [0.80 * color[0], 0.90 * color[1] + 0.01, color[2] + 0.02],
                cold * 0.6,
            );
        }
        winter::sea_ice(
            color,
            self.site,
            input.seed,
            self.material.winter.sea_state(t),
            input.coarse,
        )
    }

    fn exposed_shore(&self) -> [f32; 3] {
        let world = self.site.world;
        let noise = |scale| {
            let p = world.map(|x| x / scale);
            let cell = p.map(f32::floor);
            let frac = std::array::from_fn::<_, 2, _>(|i| p[i] - cell[i]);
            let [u, v] = frac.map(|f| f * f * (3.0 - 2.0 * f));
            let hash = |x, y| {
                let [mut x, mut y] =
                    [(cell[0] + x) * 127.1, (cell[1] + y) * 311.7].map(math::fract);
                let d = x * (x + 19.19) + y * (y + 19.19);
                x += d;
                y += d;
                math::fract(x * y)
            };
            mix(
                mix(hash(0.0, 0.0), hash(1.0, 0.0), u),
                mix(hash(0.0, 1.0), hash(1.0, 1.0), u),
                v,
            )
        };
        let n = 0.6 * noise(48.0) + 0.4 * noise(11.0);
        self.bed_ink().map(|v| v * mix(0.92, 1.05, n))
    }

    fn fresh_tone(&self, water: [f32; 3], share: f32) -> [f32; 3] {
        let palette = self.material.input.palette;
        let [r, g, b, weight] = palette.seasonal;
        if share <= 0.0 || weight <= 0.0 {
            return water;
        }
        let blend = smooth(
            -0.55,
            1.25,
            self.pattern(2600.0, 903) + 0.22 * self.pattern(420.0, 904),
        );
        let luma = 0.213 * water[0] + 0.715 * water[1] + 0.072 * water[2];
        let tone = rgb([r, g, b], palette.reach, blend).map(|v| v * (0.83 + 0.85 * luma));
        rgb(water, tone, share * (weight + 0.12).min(0.88))
    }

    fn lake_surface(&self, color: [f32; 3], distance: f32, cover: f32) -> [f32; 3] {
        let open = smooth(150.0, 600.0, distance);
        if open <= 0.0 {
            return color;
        }
        let world = self.site.world;
        let q = [dot(world, [0.8, 0.6]), 3.0 * dot(world, [-0.6, 0.8])];
        let n = pattern(
            q,
            1800.0,
            3.0 * self.site.footprint,
            self.material.input.seed.wrapping_add(781),
        );
        let drift = color.map(|x| x * (1.0 + 0.05 * n * open));
        let lane = [
            1.03 * drift[0] + 0.01,
            1.06 * drift[1] + 0.01,
            1.07 * drift[2] + 0.01,
        ];
        rgb(
            color,
            rgb(drift, lane, 0.6 * smooth(0.25, 0.75, n) * open),
            cover,
        )
    }

    fn sediment(&self, water: [f32; 3], shallow: f32, cover: f32) -> [f32; 3] {
        let sediment = smooth(-0.075, 0.23, water[0] - water[2]);
        let gravel = rgb([0.47, 0.49, 0.33], [0.63, 0.46, 0.28], sediment);
        let grains = self.pattern(2.8, 908).clamp(-1.2, 1.2);
        let strength = [0.075, 0.067, 0.050];
        let bed = std::array::from_fn(|i| gravel[i] + grains * strength[i]);
        let bottom = shallow * mix(shallow.sqrt(), 0.88, sediment) * (0.60 - 0.18 * sediment);
        rgb(water, bed, bottom * cover)
    }

    fn inland(
        &self,
        paint: [f32; 3],
        alpha: f32,
        base: &mut MaterialSample,
        lake: Option<&LakeSite>,
    ) -> Fresh {
        let input = &self.material.input;
        let fp = self.site.footprint;
        let bare = 1.0 - base.snow;
        let crown = self.crown_transmission;
        let mut fresh = Fresh {
            wet: alpha * crown,
            depth: 8.0,
            ..Fresh::default()
        };
        if self.material.cave() {
            return fresh;
        }
        if matches!(input.inland, Some(InlandWater::Painted(_))) {
            if input.natural_water {
                fresh.light = (paint[2] - 92.0 / 255.0).clamp(-0.18, 0.35);
                fresh.foam = ((paint[1] - 0.30) / 0.28).clamp(0.0, 1.0);
            }
            let solid = dry_fraction(paint);
            let shadow = 1.0 - smooth(0.10, 0.16, paint[0].max(paint[1]).max(paint[2]));
            let damp =
                (1.0 - solid) * shadow * smooth(0.005, 0.025, paint[1] - paint[0].max(paint[2]));
            let bed = if input.dry_bed_through_crowns {
                mix(fresh.wet, alpha, solid)
            } else {
                fresh.wet
            };
            let natural = if input.natural_water { 0.72 } else { 1.0 };
            let pigment = self.inks().map_or(paint, |ink| ink.bed);
            base.albedo = rgb(base.albedo, pigment, bed * solid * bare * natural);
            fresh.wet *= 1.0 - solid;
            base.albedo = base.albedo.map(|v| v * (1.0 - 0.3 * fresh.wet * damp));
            fresh.wet *= 1.0 - damp;
        }
        if fresh.wet <= 0.0 {
            return fresh;
        }

        if let Some(lake) = lake {
            fresh.bank = lake.distance.max(0.0);
            // Unpainted lake coverage is the box-filtered continuous outline.
            if input.inland.is_none() {
                fresh.depth = lake_depth(lake.distance, self.slope) * alpha;
            } else {
                fresh.depth = lake_depth(lake.distance, self.slope);
            }
            let inside = lake.inside_px.max(0.0) * fp;
            let opening = self.overlay(true).unwrap_or(0.0);
            fresh.inlet = opening * (-inside / 22.0).exp2();
            if input.natural_water {
                let distance = mix(
                    inside,
                    lake.distance.max(0.0),
                    smooth(0.16, 0.75, lake.shore),
                );
                let deposit = self.pattern(92.0, 909);
                let shelf = mix(9.0, 42.0, smooth(-1.0, 1.0, deposit)) / (1.0 + 7.0 * self.slope);
                fresh.transmission = (-distance / shelf).exp2()
                    * (1.0 - smooth(0.010 * input.map_width, 0.016 * input.map_width, distance))
                    * (1.0 - fresh.inlet);
            }
            fresh.light = mix(fresh.light, -0.10, fresh.inlet);
            fresh.foam *= 1.0 - fresh.inlet;
            let drop = input.lake_drawdown * 80.0;
            if drop > 1.0 && lake.inside_px >= 0.0 {
                let deposit = self.pattern(180.0, 905);
                let retreat =
                    drop * mix(0.16, 1.0, smooth(-1.0, 1.0, deposit)) / (1.0 + 8.0 * self.slope);
                let ring = (1.0 - smooth(0.58 * retreat, retreat, inside)) * (1.0 - opening);
                base.albedo = rgb(base.albedo, self.exposed_shore(), fresh.wet * ring * bare);
                fresh.wet *= 1.0 - ring;
            }
        } else if input.city_water && alpha > 0.002 {
            fresh.depth = (0.07 * self.city_bank(alpha) * fp).clamp(0.4, 6.0) * alpha;
        }
        if fresh.wet > 0.0 {
            fresh.ice = self.fresh_ice_site(lake);
        }
        fresh
    }

    fn channel(&self, channel: &river::Channel, base: &mut MaterialSample) -> Fresh {
        let input = &self.material.input;
        let bare = 1.0 - base.snow;
        let crown = self.crown_transmission;
        if self.material.cave() {
            return Fresh {
                wet: channel.liquid * crown,
                depth: 8.0,
                ..Fresh::default()
            };
        }
        if channel.bed > 0.0 {
            let [x, y] = self.site.world;
            let q = [0.83 * x + 0.56 * y, -0.56 * x + 0.83 * y];
            let bend = river::noise([x / 38.0, y / 38.0]);
            let wash = river::noise([q[0] / 53.0 + 1.7 * bend, q[1] / 53.0 - 0.8 * bend]);
            let lens = river::noise([q[0] / 21.0 - 2.3 * wash, q[1] / 9.0 + 1.6 * wash]);
            let deposits = smooth(0.19, 0.85, 0.65 * wash + 0.35 * lens);
            let fp = self.site.footprint;
            let fine = if fp < 1.8 {
                (river::noise([x / 2.1 + 1.8 * lens, y / 2.1 - 2.4 * lens]) - 0.5)
                    * (1.0 - smooth(0.45, 1.8, fp))
            } else {
                0.0
            };
            let palette_bed = self.bed_ink();
            let gravel = rgb(palette_bed, [0.66, 0.63, 0.56], 0.5);
            let mut bed = rgb(
                gravel,
                palette_bed.map(|v| v * 1.07),
                deposits * (1.0 - 0.45 * channel.scour),
            )
            .map(|v| v * mix(1.0, 0.47, channel.scour) + 0.055 * (wash - 0.5) + 0.048 * fine);
            if let Some(ink) = self.inks() {
                bed = rgb(bed, ink.dry, 0.5 * (1.0 - channel.bed_interior));
            } else {
                bed[2] = bed[2].min(bed[0] - 0.155);
            }
            let visible = if input.dry_bed_through_crowns {
                1.0
            } else {
                crown
            };
            let natural = if input.natural_water { 0.72 } else { 1.0 };
            base.albedo = rgb(base.albedo, bed, channel.bed * bare * visible * natural);
        }
        if channel.damp > 0.0 {
            let running = smooth(0.2, 0.7, channel.damp_running);
            base.albedo = base
                .albedo
                .map(|v| v * (1.0 - 0.3 * channel.damp * running * crown));
            base.albedo = rgb(
                base.albedo,
                self.bed_ink(),
                0.4 * channel.damp * (1.0 - running) * bare * crown,
            );
        }
        let fp = self.site.footprint;
        let wet = channel.liquid.max(channel.pools) * crown;
        let freeze = if matches!(self.material.look, Some(WaterLook::Multiscale { .. })) {
            channel.freeze
        } else {
            self.material.winter.fresh_freeze(self.site.height)
        };
        let ice = if wet > 0.0 && freeze > 0.001 {
            winter::channel_ice(
                freeze,
                channel.bank,
                fp,
                input.device_pixel_ratio,
                input.coarse,
            )
        } else {
            FreshIceSite::default()
        };
        let depth = if input.city_water {
            (0.07 * channel.bank).clamp(0.4, 6.0) * channel.liquid
        } else {
            8.0
        };
        Fresh {
            wet,
            depth,
            fit_river: if channel.liquid > 0.0 {
                river::fit_response(fp)
            } else {
                0.0
            },
            light: if input.natural_water {
                (0.255 + 0.26 * (1.0 - channel.depth) - 92.0 / 255.0).clamp(-0.18, 0.35)
            } else {
                0.0
            },
            foam: if input.natural_water {
                channel.foam
            } else {
                0.0
            },
            ice,
            bank: channel.bank.max(0.0),
            ..Fresh::default()
        }
    }

    fn overlay(&self, lake: bool) -> Option<f32> {
        if let Some(rivers) = self.material.rivers.filter(|_| self.material.river_mouths) {
            return Some(rivers.mouth(self.site.world, self.site.footprint, lake));
        }
        self.material
            .input
            .inlet
            .map(|grid| grid.nearest(self.site.world).unwrap_or_default() as f32 / 255.0)
    }

    fn fresh_ice_site(&self, lake: Option<&LakeSite>) -> FreshIceSite {
        let input = &self.material.input;
        let freeze = if let Some(WaterLook::Multiscale {
            lake_ice: Some(lake_ice),
            ..
        }) = self.material.look
        {
            *lake_ice
        } else {
            self.material.winter.fresh_freeze(self.site.height)
        };
        if freeze <= 0.001 {
            return FreshIceSite::default();
        }
        let dpr = input.device_pixel_ratio;
        let mut still = 0.0;
        let mut shore = 0.0;
        let mut lake_edge = 0.0;
        if let Some(lake) = lake {
            still = if input.inland.is_some() {
                smooth(0.0, 2.0, lake.inside_px)
            } else {
                1.0
            };
            shore = 1.0 - smooth(0.0, 24.0 * dpr, lake.inside_px);
            lake_edge = 1.0 - smooth(0.5, 3.5 * dpr, lake.inside_px);
        }
        let mut channel = if freeze <= 0.5 { 1.0 } else { 0.0 };
        let mut rim = 0.0;
        if let Some(raster) = input.inland.filter(|_| !input.coarse) {
            let reach = winter::shelf(freeze) / self.site.footprint;
            let cardinals = [[1.0, 0.0], [0.0, 1.0], [-1.0, 0.0], [0.0, -1.0]];
            rim = 1.0 - smooth(0.2, 0.9, self.ring_min(raster, &cardinals, 1.6 * dpr));
            let mut inner: f32 = 1.0;
            if freeze < 0.97 && still < 1.0 {
                inner = self
                    .ring_min(raster, &BANK_RAYS, reach.max(1.0))
                    .min(self.ring_min(raster, &ROTATED_BANK_RAYS, (0.5 * reach).max(1.0)));
            }
            channel = 1.0 - (1.0 - smooth(0.35, 0.85, inner)) * reach.min(1.0);
        }
        FreshIceSite {
            freeze,
            channel,
            still,
            shore,
            edge: mix(rim, lake_edge, still),
        }
    }

    fn ring_min(&self, raster: InlandWater<'_>, dirs: &[[f32; 2]], radius: f32) -> f32 {
        dirs.iter().fold(1.0_f32, |min, dir| {
            let delta = dir.map(|x| (x * radius).trunc());
            min.min(raster.coverage(offset(self.site.world, delta, self.site.footprint)))
        })
    }

    fn city_bank(&self, alpha: f32) -> f32 {
        let Some(raster) = self.material.input.inland else {
            return 128.0;
        };
        if self.material.input.coarse {
            let [x, y] = self.site.world;
            let h = 0.5 * self.site.footprint;
            let gradient = [
                raster.coverage([x + h, y]) - raster.coverage([x - h, y]),
                raster.coverage([x, y + h]) - raster.coverage([x, y - h]),
            ];
            return alpha / length(gradient).max(0.001);
        }
        for r in [1.0, 2.0, 4.0, 8.0, 16.0, 32.0, 64.0] {
            if self.ring_min(raster, &BANK_RAYS, r) < 0.5 {
                return r;
            }
        }
        128.0
    }

    fn stream(&self, mut color: [f32; 3], cover: f32, light: f32, foam: f32) -> [f32; 3] {
        let world = self.site.world;
        let wind = [0.28 * dot(world, [0.89, 0.46]), dot(world, [-0.46, 0.89])];
        let sheen = pattern(
            wind,
            18.0,
            self.site.footprint,
            self.material.input.seed.wrapping_add(907),
        );
        color = rgb(
            color,
            [0.51, 0.62, 0.65],
            cover * (0.035 + 0.085 * smooth(0.05, 1.45, sheen)),
        );
        if self.material.input.natural_water {
            let shallow = ((light + 0.105) / 0.26).clamp(0.0, 1.0);
            color = self.sediment(
                color.map(|v| v * (1.0 - 0.12 * cover * (1.0 - shallow))),
                shallow,
                cover,
            );
            let tint = [0.74, 0.91, 1.0];
            color = std::array::from_fn(|i| color[i] + tint[i] * 0.15 * foam * cover);
        }
        color
    }
}

const Q: f32 = std::f32::consts::FRAC_1_SQRT_2;
const BANK_RAYS: [[f32; 2]; 8] = [
    [1.0, 0.0],
    [Q, Q],
    [0.0, 1.0],
    [-Q, Q],
    [-1.0, 0.0],
    [-Q, -Q],
    [0.0, -1.0],
    [Q, -Q],
];
const ROTATED_BANK_RAYS: [[f32; 2]; 8] = [
    [0.9238795, 0.38268343],
    [0.38268343, 0.9238795],
    [-0.38268343, 0.9238795],
    [-0.9238795, 0.38268343],
    [-0.9238795, -0.38268343],
    [-0.38268343, -0.9238795],
    [0.38268343, -0.9238795],
    [0.9238795, -0.38268343],
];

fn dry_fraction(paint: [f32; 3]) -> f32 {
    smooth(0.05, 0.15, paint[0] - paint[2])
}

fn lake_depth(shore: f32, slope: f32) -> f32 {
    0.3 + shore.max(0.0) * mix(0.04, 0.3, smooth(0.03, 0.3, slope))
}

fn apply_surface(
    sample: &mut MaterialSample,
    site: WaterSite,
    kind: Kind,
    liquid: f32,
    ice: f32,
    foam: f32,
    wave_slope: [f32; 2],
) {
    let coverage = (liquid + ice).min(1.0);
    if coverage <= 0.0 {
        return;
    }
    let open_roughness = match kind {
        Kind::Sea => 0.24,
        Kind::Lake => 0.17,
        Kind::River => 0.22,
    };
    let roughness = mix(open_roughness, 0.78, foam.clamp(0.0, 1.0));
    let new_normal = normal(wave_slope);
    sample.normal = unit(std::array::from_fn(|i| {
        sample.normal[i] * (1.0 - coverage) + new_normal[i] * liquid + [0.0, 0.0, ice][i]
    }));
    sample.roughness = sample.roughness * (1.0 - coverage) + roughness * liquid + 0.54 * ice;
    sample.snow *= 1.0 - coverage;
    sample.liquid = liquid;
    sample.ice = ice;
    // Sea-level and fresh-water surfaces are level at the sample. Keep the
    // canopy elevation where an overhanging crown remains visible.
    let surface = if kind == Kind::Sea { 0.0 } else { site.height };
    sample.height = mix(sample.height, surface, coverage);
}

/// Compose water, ice, and exposed sediment before the tile planes are encoded.
pub fn apply(
    material: &WaterMaterial<'_>,
    site: WaterSite,
    base: MaterialSample,
) -> MaterialSample {
    apply_with_freshwater_pigment(material, site, base, None)
}

pub(super) fn apply_with_freshwater_pigment(
    material: &WaterMaterial<'_>,
    site: WaterSite,
    mut base: MaterialSample,
    freshwater_pigment: Option<&dyn Fn(f32) -> [f32; 3]>,
) -> MaterialSample {
    let input = &material.input;
    if !input.visible {
        return base;
    }
    let sea = if input.coastal && material.sea_in_material {
        sea_cover(site)
    } else {
        0.0
    };
    let (paint, alpha) = input
        .inland
        .map_or(([0.0; 3], 0.0), |field| field.read(site.world));
    let channels = material
        .rivers
        .map(|rivers| rivers.channel(site.world, site.footprint));
    if sea <= 0.0
        && alpha <= 0.0
        && (input.inland.is_some() || input.lake.is_none())
        && channels
            .as_ref()
            .is_none_or(|river| river.liquid == 0.0 && river.bed == 0.0 && river.damp == 0.0)
    {
        return base;
    }
    let water = Water {
        material,
        site,
        slope: length(site.gradient),
        crown_transmission: 1.0 - site.resolved_crown.unwrap_or(base.canopy).clamp(0.0, 1.0),
    };
    let lake = input
        .lake
        .filter(|_| {
            (site.height >= 0.0 || !input.coastal) && (input.inland.is_none() || alpha > 0.0)
        })
        .map(|lake| lake.lake(site.world, site.footprint, input.procedural_lake_shore));
    let alpha = if input.inland.is_some() {
        alpha
    } else {
        lake.as_ref()
            .map_or(0.0, |lake| (lake.inside_px + 0.5).clamp(0.0, 1.0))
    };
    let channel = channels.as_ref().filter(|channel| {
        lake.as_ref().is_none_or(|lake| lake.shore <= 0.0) && (alpha <= 0.0 || channel.liquid > 0.0)
    });
    let interior = lake.as_ref().filter(|lake| {
        lake.shore > 0.0 || (input.inland.is_none() && alpha > 0.0 && channel.is_none())
    });
    let mut fresh = Fresh::default();
    let mut freeze = 0.0;
    let mut inland_base = base;
    if site.height >= 0.0 || !input.coastal {
        if let Some(channel) = channel {
            fresh = water.channel(channel, &mut inland_base);
        } else if alpha > 0.0 {
            fresh = water.inland(paint, alpha, &mut inland_base, interior);
        }
        if fresh.ice.freeze > 0.001 {
            let (sheet, cover) = if let Some(ink) = water.inks() {
                let grain = 0.04 * water.pattern(37.0, 773);
                (
                    rgb(
                        ink.ice.map(|v| v * (1.0 + grain)),
                        ink.ice_line,
                        fresh.ice.edge * 0.9,
                    ),
                    fresh.ice.coverage(),
                )
            } else {
                winter::fresh_ice(
                    site.world,
                    site.footprint,
                    input.seed,
                    &fresh.ice,
                    input.coarse,
                )
            };
            freeze = fresh.wet * cover;
            inland_base.albedo = rgb(inland_base.albedo, sheet, freeze);
            fresh.wet *= 1.0 - cover;
        }
    }
    if sea > 0.0 {
        let depth = (-site.height).max(0.0);
        let cover = (sea + (1.0 - sea) * fresh.wet) * water.crown_transmission;
        if cover <= 0.0 {
            return base;
        }
        let (sea_rgb, ice) = water.sea_color(depth, cover);
        let estuary = if site.height >= 0.0 {
            fresh.wet
        } else if let Some(plume) = water.overlay(false) {
            plume
        } else {
            let running = channels.as_ref().map_or_else(
                || alpha * (1.0 - dry_fraction(paint)),
                |channel| channel.liquid,
            );
            let mixing_depth = (3.0
                + if running > 0.002 {
                    1.4 * water.pattern(95.0, 906)
                } else {
                    0.0
                })
            .max(1.0);
            running * (1.0 - smooth(0.0, mixing_depth, depth))
        };
        let open = (1.0 - ice) * cover;
        let pigment = if estuary > 0.002 && !material.cave() {
            rgb(
                sea_rgb,
                water
                    .authored_pigment(Kind::River, 0.0, fresh.light)
                    .unwrap_or_else(|| water.optical(Kind::River, 8.0, cover)),
                estuary * (1.0 - ice),
            )
        } else {
            sea_rgb
        };
        let color = rgb(base.albedo, pigment, cover);
        let color = if material.look.is_none() {
            water.fresh_tone(color, estuary * open)
        } else {
            color
        };
        let surf = material.coast.as_ref().map_or(
            coast::Surf {
                color,
                foam: 0.0,
                wave_slope: [0.0; 2],
            },
            |coast| coast.apply(color, site, input.seed, open),
        );
        base.albedo = surf.color;
        apply_surface(
            &mut base,
            site,
            Kind::Sea,
            open,
            cover * ice,
            surf.foam,
            surf.wave_slope,
        );
        return base;
    }

    let kind = if interior.is_some() {
        Kind::Lake
    } else {
        Kind::River
    };
    if fresh.wet > 0.0 {
        if material.cave() {
            let pigment = cave::pigment(site.world, site.footprint, fresh.depth, fresh.wet);
            inland_base.albedo = rgb(inland_base.albedo, pigment, fresh.wet);
        } else if let Some(pigment) = freshwater_pigment {
            inland_base.albedo = rgb(inland_base.albedo, pigment(fresh.bank), fresh.wet);
        } else if let Some(mut pigment) = water.authored_pigment(kind, fresh.bank, fresh.light) {
            if matches!(material.look, Some(WaterLook::Multiscale { .. })) {
                let [r, g, b, weight] = input.palette.seasonal;
                pigment = rgb(pigment, [r, g, b], weight);
                pigment = rgb(pigment, [0.63, 0.74, 0.75], 0.34 * fresh.foam);
            }
            inland_base.albedo = rgb(inland_base.albedo, pigment, fresh.wet);
        } else {
            inland_base.albedo = water.physical_fresh(kind, &fresh, interior, inland_base.albedo);
        }
    }
    apply_surface(
        &mut inland_base,
        site,
        kind,
        fresh.wet,
        freeze,
        fresh.foam,
        [0.0; 2],
    );
    inland_base
}

impl Water<'_> {
    fn physical_fresh(
        &self,
        kind: Kind,
        fresh: &Fresh,
        lake: Option<&LakeSite>,
        ground: [f32; 3],
    ) -> [f32; 3] {
        let mut pigment = self.optical(kind, fresh.depth, fresh.wet);
        if fresh.inlet > 0.002 {
            pigment = rgb(
                pigment,
                self.optical(Kind::River, 8.0, fresh.wet),
                fresh.inlet,
            );
        }
        let mut color = rgb(ground, pigment, fresh.wet);
        if let Some(lake) = lake {
            color = self.lake_surface(color, lake.distance, fresh.wet);
        }
        color = self.fresh_tone(color, fresh.wet);
        if kind == Kind::Lake && self.material.input.natural_water && fresh.transmission > 0.002 {
            color = self.sediment(color, fresh.transmission, fresh.wet);
        }
        let stream = if kind == Kind::River {
            fresh.wet
        } else {
            fresh.wet * fresh.inlet
        };
        if stream > 0.0 {
            color = self.stream(color, stream, fresh.light, fresh.foam);
        }
        if fresh.fit_river > 0.0 {
            // Recover the dark running ribbon where the tile mixes clear water,
            // wet banks and the land light response in the same display texel.
            let absorption = [0.11, 0.08, 0.105];
            color = std::array::from_fn(|i| {
                color[i] * (1.0 - absorption[i] * fresh.fit_river * stream)
            });
        }
        color
    }
}
