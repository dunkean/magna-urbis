//! Retained physical terrain. Camera sampling never reruns erosion or changes the seed.
//! Regional erosion is prepared in geographic coordinates across the map;
//! analytic world noise and finite features are evaluated at fixed physical scales.
use crate::{
    CavernShape, FiniteShape, Noise, PreparedTerrain, Relief, Rng, Terrain, channels::Channels,
    generate_motif, smooth,
};

const SOURCE_N: usize = 1024;

fn checked_source_n(n: usize) -> Result<usize, String> {
    if !(2..=8192).contains(&n) { return Err("Résolution physique invalide (2 à 8192 cellules).".into()); }
    Ok(n)
}

fn square_source_n(len: usize) -> Result<usize, String> {
    let n = (len as f64).sqrt() as usize;
    if n.checked_mul(n) != Some(len) { return Err("Surface préparée non carrée.".into()); }
    checked_source_n(n)
}

pub struct TerrainGenerator {
    map_width: f64,
    source_n: usize,
    motif: f64,
    relief: Relief,
    erosion: f64,
    source: Surface,
    delta: Surface,
    background: Surface,
    feature: Option<FiniteShape>,
    feature_origin: (f64, f64),
    noise: Noise,
    noise2: Noise,
    down: (f64, f64),
    channels: Channels,
    phase: f64,
    amp: f64,
    max_height: f64,
    cave: Option<CavernShape>,
    /// Underdark rock mask on the source grid (1 = rock), empty when the relief is not carved.
    cave_raster: Vec<u8>,
    /// Underdark wall distance on the source grid (cells, > 0 in rock): smooth walls when sampled.
    cave_sdf: Vec<f32>,
    /// Natural Underdark tunnels in wire form (`underdark::tunnels_wire`), empty when none were carved.
    cave_tunnels: Vec<f32>,
    coast: crate::coast::Coast,
    coastal_surface: Surface,
    edited_surface: Surface,
    /// Captured before the first coast operation, including any neural zone sea.
    bare_prepared_surface: Option<Vec<f32>>,
    /// Externally prepared signed surface, with no procedural relief added.
    prepared: bool,
}

impl TerrainGenerator {
    pub fn new(
        seed: &str,
        map_width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
    ) -> Result<Self, String> {
        Self::new_mixed(seed, map_width, relief, erosion, motif, 0.5)
    }

    pub fn new_mixed(
        seed: &str,
        map_width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
        mountain_mix: f64,
    ) -> Result<Self, String> {
        Self::new_with_environment(seed, map_width, relief, erosion, motif, mountain_mix, None)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn new_with_environment(
        seed: &str,
        map_width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
        mountain_mix: f64,
        environment: Option<&str>,
    ) -> Result<Self, String> {
        Self::new_mixed_with_noise(
            seed,
            map_width,
            relief,
            erosion,
            motif,
            mountain_mix,
            None,
            environment,
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn new_mixed_with_noise(
        seed: &str,
        map_width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
        mountain_mix: f64,
        generation_noise: Option<&crate::GenerationNoise<'_>>,
        environment: Option<&str>,
    ) -> Result<Self, String> {
        Self::new_prepared(
            seed,
            map_width,
            relief,
            erosion,
            motif,
            mountain_mix,
            generation_noise,
            None,
            environment,
            SOURCE_N,
        )
    }
    #[allow(clippy::too_many_arguments)]
    pub fn new_mixed_with_noise_at_resolution(
        seed: &str, map_width: f64, relief: &str, erosion: f64, motif: f64,
        mountain_mix: f64, generation_noise: Option<&crate::GenerationNoise<'_>>,
        environment: Option<&str>, source_n: usize,
    ) -> Result<Self, String> {
        Self::new_prepared(seed,map_width,relief,erosion,motif,mountain_mix,generation_noise,None,environment,source_n)
    }
    #[allow(clippy::too_many_arguments)]
    pub fn new_mixed_with_source(
        seed: &str,
        map_width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
        mountain_mix: f64,
        source: Vec<f32>,
        environment: Option<&str>,
    ) -> Result<Self, String> {
        // The engine takes ownership of the pipeline output: no copy of the field.
        let planes = if Relief::parse(relief)?.is_geological() { 2 } else { 1 };
        if source.len() % planes != 0 { return Err("Champ de relief externe invalide.".into()); }
        let source_n = square_source_n(source.len() / planes)?;
        Self::new_prepared(
            seed,
            map_width,
            relief,
            erosion,
            motif,
            mountain_mix,
            None,
            Some(source),
            environment,
            source_n,
        )
    }
    #[allow(clippy::too_many_arguments)]
    pub fn new_mixed_with_source_at_resolution(
        seed: &str, map_width: f64, relief: &str, erosion: f64, motif: f64,
        mountain_mix: f64, source: Vec<f32>, environment: Option<&str>, source_n: usize,
    ) -> Result<Self, String> {
        Self::new_prepared(seed,map_width,relief,erosion,motif,mountain_mix,None,Some(source),environment,source_n)
    }
    #[allow(clippy::too_many_arguments)] // Temporary prepared numeric interchange.
    fn new_prepared(
        seed: &str,
        map_width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
        mountain_mix: f64,
        generation_noise: Option<&crate::GenerationNoise<'_>>,
        external_source: Option<Vec<f32>>,
        environment: Option<&str>,
        source_n: usize,
    ) -> Result<Self, String> {
        let source_n = checked_source_n(source_n)?;
        if seed.len() > 4096 {
            return Err("La graine ne doit pas dépasser 4 096 octets.".into());
        }
        if !mountain_mix.is_finite() || !(0.0..=1.0).contains(&mountain_mix) {
            return Err("La proportion de montagnes doit être comprise entre 0 et 1.".into());
        }
        let width_limit = if external_source.is_some() { 200000.0 } else { 100000.0 };
        if !map_width.is_finite() || !(500.0..=width_limit).contains(&map_width) {
            return Err(format!("La largeur doit être comprise entre 500 et {width_limit:.0} mètres."));
        }
        if !motif.is_finite() || !(250.0..=50000.0).contains(&motif) {
            return Err("La taille du motif doit être comprise entre 250 et 50 000 mètres.".into());
        }
        if !erosion.is_finite() || !(0.0..=2.0).contains(&erosion) {
            return Err("Le niveau d’érosion doit être compris entre 0 et 2.".into());
        }
        let kind = Relief::parse(relief)?;
        let environment = if kind.is_geological() {
            environment.unwrap_or("mixed")
        } else {
            "mixed"
        };
        Relief::environment(environment)?;
        let mountain_mix = if kind == Relief::Mixed {
            mountain_mix
        } else {
            0.5
        };
        let erosion = if kind == Relief::Cavern { 0.0 } else { erosion };
        let finite = matches!(
            kind,
            Relief::Plateau | Relief::Volcano | Relief::Caldera | Relief::Cavern
        );
        let source_relief = if kind == Relief::Valley {
            "mixed"
        } else {
            relief
        };
        let source_width = if finite || kind == Relief::Flat {
            motif
        } else {
            map_width
        };
        let source_motif = if kind == Relief::Valley {
            motif * kind.environment_scale()
        } else {
            motif
        };
        let source_erosion = erosion;
        let flat_base = if kind == Relief::Flat && erosion > 0.0 {
            Some(
                crate::generate_motif_base(
                    seed,
                    source_width,
                    source_relief,
                    0.0,
                    source_n,
                    source_motif,
                    mountain_mix,
                )?
                .height,
            )
        } else {
            None
        };
        // Geological reliefs carry their background after the source field.
        let mut external_background = None;
        let prepared = if let Some(mut source) = external_source {
            if source.is_empty() {
                PreparedTerrain::default()
            } else {
                if !matches!(
                    kind,
                    Relief::Hills
                        | Relief::Mountains
                        | Relief::Mixed
                        | Relief::HighMountains
                        | Relief::Valley
                        | Relief::Canyon
                        | Relief::Volcano
                        | Relief::Caldera
                        | Relief::Plateau
                ) || source.len() != source_n * source_n * if kind.is_geological() { 2 } else { 1 }
                    || !source.iter().all(|h| h.is_finite() && *h >= 0.3)
                {
                    return Err("Champ de relief externe invalide.".into());
                }
                if kind.is_geological() {
                    external_background = Some(source.split_off(source_n * source_n));
                }
                PreparedTerrain { height: source }
            }
        } else if let Some(base) = &flat_base {
            let mut height = base.clone();
            crate::erosion::erode_shape(
                &mut height,
                source_n,
                source_width / source_n as f64,
                source_erosion,
                0.03,
            );
            crate::normalize(height)?
        } else if kind == Relief::Cavern {
            // Cave geometry is continuous and sampled analytically, without an unused raster.
            PreparedTerrain::default()
        } else {
            crate::normalize(
                crate::generate_motif_base_with_noise(
                    seed,
                    source_width,
                    source_relief,
                    source_erosion,
                    source_n,
                    source_motif,
                    mountain_mix,
                    generation_noise,
                    None,
                )?
                .height,
            )?
        };
        let amp = kind.mixed_amplitude(motif, mountain_mix);
        let background = if let Some(height) = external_background {
            PreparedTerrain { height }
        } else if finite && kind != Relief::Cavern {
            let environment_motif = motif * kind.environment_scale();
            generate_motif(
                seed,
                map_width,
                environment,
                erosion,
                source_n,
                environment_motif,
                0.5,
            )?
        } else {
            PreparedTerrain::default()
        };
        let delta = if kind == Relief::Flat && erosion > 0.0 {
            let initial = crate::normalize(flat_base.unwrap())?;
            prepared
                .height
                .iter()
                .zip(initial.height)
                .map(|(&h, base)| h - base)
                .collect()
        } else {
            Vec::new()
        };
        let root = Rng::new(&format!("magna-urbis:{seed}")).fork("terrain");
        let noise = Noise::new(root.fork("noise"));
        let noise2 = Noise::new(root.fork("noise2"));
        let mut params = root.fork("params");
        let side = [(0.0, -1.0), (1.0, 0.0), (0.0, 1.0), (-1.0, 0.0)]
            [(params.float() * 4.0).floor() as usize];
        let angle = params.range(-0.3, 0.3);
        let down = (
            side.0 * angle.cos() - side.1 * angle.sin(),
            side.0 * angle.sin() + side.1 * angle.cos(),
        );
        let phase = params.range(0.0, 1000.0);
        let _valley_floor = params.range(180.0, 320.0) * motif / 2400.0;
        let valley_offset = params.range(-0.08, 0.08) * motif;
        let source_max = prepared.height.iter().copied().fold(0.0_f32, f32::max) as f64;
        let limit: f64 = match kind {
            Relief::Flat => 80.0,
            Relief::Hills => 1000.0,
            Relief::Valley => 1500.0,
            Relief::Canyon => 2500.0,
            Relief::Mountains | Relief::Mixed => 3500.0,
            Relief::Plateau => 3500.0,
            Relief::HighMountains => 7000.0,
            Relief::Volcano | Relief::Caldera => 5000.0,
            Relief::Cavern => 240.0,
        };
        let background_max = background.height.iter().copied().fold(0.0_f32, f32::max) as f64;
        let estimated = if kind == Relief::Flat {
            amp * 2.0 + 10.0
        } else if kind == Relief::Cavern {
            amp * 1.2 + 2.0
        } else {
            source_max * 1.6 + background_max + amp * 0.5 + 10.0
        };
        let cave = (kind == Relief::Cavern).then(|| CavernShape::new(root.fork("cavern")));
        let channels = Channels::new(motif, phase, valley_offset, map_width, &noise, &noise2);
        let feature = FiniteShape::new(kind, motif, &root);
        let slack = (map_width - motif).max(0.0);
        let mut placement = root.fork("geological-placement");
        let feature_origin = (
            (map_width - motif) * 0.5 + placement.range(-0.42, 0.42) * slack,
            (map_width - motif) * 0.5 + placement.range(-0.42, 0.42) * slack,
        );
        let result = Self {
            map_width,
            source_n,
            motif,
            relief: kind,
            erosion,
            source: Surface::new(prepared.height),
            delta: Surface::new(delta),
            background: Surface::new(background.height),
            feature,
            feature_origin,
            noise,
            noise2,
            down,
            channels,
            phase,
            amp,
            max_height: estimated.min(if kind.is_geological() {
                limit.max(source_max + background_max + amp * 0.18)
            } else {
                limit
            }),
            cave,
            cave_raster: Vec::new(),
            cave_sdf: Vec::new(),
            cave_tunnels: Vec::new(),
            coast: crate::coast::Coast::new(
                root.fork("coast"),
                map_width,
                motif,
                amp,
                if kind == Relief::Flat {
                    amp * 0.35
                } else {
                    0.0
                },
            ),
            coastal_surface: Surface::new(Vec::new()),
            edited_surface: Surface::new(Vec::new()),
            bare_prepared_surface: None,
            prepared: false,
        };
        Ok(result)
    }

    /// Retains an externally prepared square signed surface in metres over the
    /// map, row-major from the north-west corner, sea level at zero. Sampling
    /// reads it as is until an explicit coast operation is requested.
    pub fn with_surface(seed: &str, map_width: f64, heights: &[f32]) -> Result<Self, String> {
        Self::with_surface_owned(seed, map_width, heights.to_vec())
    }
    /// `with_surface` taking ownership of the heights (no copy).
    pub fn with_surface_owned(seed: &str, map_width: f64, heights: Vec<f32>) -> Result<Self, String> {
        let source_n = square_source_n(heights.len())?;
        if !heights.iter().all(|h| h.is_finite()) {
            return Err("Surface préparée invalide.".into());
        }
        // An empty external source skips procedural generation without allocating
        // a duplicate N² placeholder or its mip pyramid.
        let mut generator = Self::new_prepared(
            seed,
            map_width,
            "hills",
            0.0,
            map_width.clamp(250.0, 50000.0),
            0.5,
            None,
            Some(Vec::new()),
            None,
            source_n,
        )?;
        let max = heights.iter().copied().fold(f32::MIN, f32::max) as f64;
        generator.max_height = max;
        generator.coastal_surface = Surface::new(heights);
        generator.prepared = true;
        Ok(generator)
    }

    /// Apply the same marine mask operation to a neural result, without replacing
    /// its landforms. Mountains remain generated by the networks upstream.
    pub fn with_zoned_surface(
        seed: &str,
        width: f64,
        motif: f64,
        heights: &[f32],
        zones: &crate::TerrainZones,
    ) -> Result<Self, String> {
        zones.validate()?;
        if !motif.is_finite() || !(250.0..=50000.0).contains(&motif) {
            return Err("Échelle de relief invalide.".into());
        }
        let mut generator = Self::with_surface(seed, width, heights)?;
        let mut field = heights.to_vec();
        generator.cut_zone_sea(&mut field, zones, motif);
        generator.max_height = field.iter().copied().fold(f32::NEG_INFINITY, f32::max) as f64;
        generator.coastal_surface = Surface::new(field);
        Ok(generator)
    }

    /// Painted sea on a prepared surface. The shore lies where the painted share reaches one half;
    /// behind it the land tapers under a ceiling rising at the shore talus, so a range never stands
    /// in the water (a linear scale by the share dropped it within one zone cell), and relief well
    /// under the ceiling keeps its height. The sea floor deepens with the painted share.
    fn cut_zone_sea(&self, field: &mut [f32], zones: &crate::TerrainZones, motif: f64) {
        if zones
            .weights
            .iter()
            .step_by(crate::ZONE_CHANNELS)
            .all(|&w| w == 0)
        {
            return;
        }
        let n = self.source_n;
        let cell = self.map_width / n as f64;
        let sea: Vec<f64> = (0..n * n)
            .map(|i| zones.sample(((i % n) as f64 + 0.5) / n as f64, ((i / n) as f64 + 0.5) / n as f64)[1])
            .collect();
        let shore = shore_distance(&sea.iter().map(|&s| s >= 0.5).collect::<Vec<_>>(), n, cell);
        for (i, value) in field.iter_mut().enumerate() {
            let (x, y) = (i % n, i / n);
            if sea[i] >= 0.5 {
                let depth = 220.0 + 70.0 * self.noise.fbm((x as f64 + 0.5) * cell / motif, (y as f64 + 0.5) * cell / motif, 3);
                *value = (-depth * (sea[i] * 2.0 - 1.0)) as f32;
            } else if *value > 0.0 {
                let limit = crate::coast::SHORE_TALUS * (shore[i] - 0.5 * cell).max(0.0);
                let (low, high) = ((*value as f64).min(limit), (*value as f64).max(limit));
                // Soft minimum near the cap only: land far below its shore limit keeps its height exactly.
                if (*value as f64) > 0.25 * limit { *value = (low / (1.0 + (low / high).powi(4)).powf(0.25)) as f32; }
            }
        }
    }

    /// Generate uplift, ridge structure and erosion from painted operation masks.
    #[allow(clippy::too_many_arguments)]
    pub fn with_zones(
        seed: &str,
        width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
        mix: f64,
        environment: Option<&str>,
        zones: &crate::TerrainZones,
    ) -> Result<Self, String> {
        Self::with_zones_at_resolution(seed,width,relief,erosion,motif,mix,environment,zones,SOURCE_N)
    }
    #[allow(clippy::too_many_arguments)]
    pub fn with_zones_at_resolution(
        seed: &str, width: f64, relief: &str, erosion: f64, motif: f64, mix: f64,
        environment: Option<&str>, zones: &crate::TerrainZones, source_n: usize,
    ) -> Result<Self, String> {
        zones.validate()?;
        let zones = &zones.naturalized(seed, width, motif);
        let mut base = Self::new_mixed_with_noise_at_resolution(seed,width,relief,erosion,motif,mix,None,environment,source_n)?;
        if base.relief == Relief::Cavern {
            return Err("Les zones de relief ne s’appliquent pas aux cavernes.".into());
        }
        if zones.weights.iter().all(|&w| w == 0) {
            return Ok(base);
        }
        let mut field = crate::generate_motif_base_with_noise(
            seed,
            width,
            relief,
            erosion,
            base.source_n,
            motif,
            mix,
            None,
            Some(zones),
        )?
        .height;
        let n = base.source_n;
        let cell = width / n as f64;
        for y in 0..n {
            for x in 0..n {
                let i = y * n + x;
                let (px, py) = ((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell);
                let weights = zones.sample(px / width, py / width);
                let coverage = 1.0 - weights[0];
                field[i] =
                    (base.height_at(px, py, cell) * weights[0] + field[i] as f64 * coverage) as f32;
            }
        }
        // Painted reliefs settle at the ordinary mountain talus, like the generated ones.
        crate::erosion::erode_surface(&mut field, n, cell, erosion, crate::MOUNTAIN_TALUS, motif, false);
        base.max_height = field.iter().copied().fold(f32::NEG_INFINITY, f32::max) as f64;
        base.edited_surface = Surface::new(field);
        Ok(base)
    }

    /// Replace regional elevations while retaining procedural detail, then erode once.
    pub fn set_edited_surface(&mut self, heights: &[f32]) -> Result<(), String> {
        if self.prepared
            || self.relief == Relief::Cavern
            || heights.len() != self.source_n * self.source_n
            || !heights.iter().all(|h| h.is_finite())
        {
            return Err("Surface éditée invalide.".into());
        }
        let mut field = heights.to_vec();
        crate::erosion::erode_surface(
            &mut field,
            self.source_n,
            self.map_width / self.source_n as f64,
            self.erosion,
            self.coast_talus(),
            self.motif,
            false,
        );
        self.max_height = field.iter().copied().fold(f32::NEG_INFINITY, f32::max) as f64;
        self.edited_surface = Surface::new(field);
        self.coastal_surface = Surface::new(Vec::new());
        Ok(())
    }

    /// Retained mip levels, largest first. Empty correction means no field for plains.
    pub fn sampling_field(&self) -> Vec<f32> {
        let physical = if !self.coastal_surface.levels.is_empty() {
            &self.coastal_surface
        } else {
            &self.edited_surface
        };
        if !physical.levels.is_empty() {
            return physical.levels.iter().flatten().copied().collect();
        }
        let mut values: Vec<f32> = self
            .sampling_surface()
            .levels
            .iter()
            .flatten()
            .copied()
            .collect();
        if self.relief.is_geological() {
            values.extend(self.background.levels.iter().flatten());
        }
        values
    }
    pub fn sampling_base_field(&self) -> Vec<f32> {
        let physical = if !self.coastal_surface.levels.is_empty() {
            &self.coastal_surface
        } else if !self.edited_surface.levels.is_empty() {
            &self.edited_surface
        } else {
            self.sampling_surface()
        };
        physical.levels.first().cloned().unwrap_or_default()
    }
    /// One authoritative physical height plane for native consumers. This
    /// evaluates finite analytic features at the selected generation spacing.
    pub fn physical_height_field(&self) -> Vec<f32> {
        let n = self.source_n;
        let cell = self.map_width / n as f64;
        let mut field = vec![0.0; n * n];
        crate::terrain_par::rows(&mut field, n, |y, row| {
            for (x, h) in row.iter_mut().enumerate() {
                *h = self.height_at((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell, cell) as f32;
            }
        });
        field
    }
    /// Underdark: carve the current physical relief into caves and tunnels (`crate::underdark`),
    /// then retain the carved surface and its rock mask. Coasts and erosion stay as they were.
    pub fn carve_underdark(&mut self, seed: &str) -> Result<(), String> {
        self.carve_underdark_with(seed, &crate::underdark::UnderdarkOptions::default())
    }
    /// `carve_underdark` with explicit options (natural tunnels amount).
    pub fn carve_underdark_with(&mut self, seed: &str, options: &crate::underdark::UnderdarkOptions) -> Result<(), String> {
        let field = self.physical_height_field();
        let carved = crate::underdark::carve_with(seed, self.map_width, &field, options)?;
        let mut next = Self::with_surface_owned(seed, self.map_width, carved.height)?;
        next.cave_raster = carved.rock;
        next.cave_sdf = carved.sdf;
        next.cave_tunnels = crate::underdark::tunnels_wire(&carved.tunnels);
        *self = next;
        Ok(())
    }
    /// Natural Underdark tunnels, flattened `[kind, half_width, count, x0, y0, …]` in metres.
    pub fn underdark_tunnels(&self) -> Vec<f32> { self.cave_tunnels.clone() }
    pub fn is_underdark(&self) -> bool { !self.cave_raster.is_empty() }
    pub fn physical_cave_field(&self) -> Vec<u8> {
        // Soft mask: 128 on the wall, saturated within a cell; bilinear sampling draws curved walls.
        if !self.cave_sdf.is_empty() {
            return self.cave_sdf.iter().map(|&d| (128.0 + d * 96.0).round().clamp(0.0, 255.0) as u8).collect();
        }
        if self.cave.is_none() { return Vec::new(); }
        let n = self.source_n;
        let cell = self.map_width / n as f64;
        let mut field = vec![0; n * n];
        crate::terrain_par::rows(&mut field, n, |y, row| {
            for (x, value) in row.iter_mut().enumerate() {
                *value = self.rock_at((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell) * 255;
            }
        });
        field
    }
    /// Retained physical field, including its filtered pyramid.
    fn sampling_surface(&self) -> &Surface {
        if self.relief == Relief::Flat {
            &self.delta
        } else {
            &self.source
        }
    }
    /// Temporary sampler parameters: map/motif meters, phase, amplitude, clamp,
    /// family (0 plain, 1 regional, 2 valley, 3 finite), then the geographic channel direction.
    pub fn sampling_parameters(&self) -> Vec<f64> {
        let mut values = vec![
            self.map_width,
            self.motif,
            self.phase,
            self.amp,
            self.max_height,
            if self.relief == Relief::Flat {
                0.0
            } else if self.relief == Relief::Valley {
                2.0
            } else if self.relief.is_geological() {
                3.0
            } else {
                1.0
            },
            self.down.0,
            self.down.1,
        ];
        match &self.feature {
            Some(FiniteShape::Volcano(shape)) => {
                values.extend(shape.parameters(self.amp).iter().map(|&v| v as f64))
            }
            Some(FiniteShape::Plateau(shape)) => values.extend(
                shape
                    .parameters(self.amp, self.erosion)
                    .iter()
                    .map(|&v| v as f64),
            ),
            None => {}
        }
        if self.relief.is_geological() {
            // Reserved sampler slots: local field origin in map meters.
            values[21] = self.feature_origin.0;
            values[22] = self.feature_origin.1;
        }
        if !self.coastal_surface.levels.is_empty() || !self.edited_surface.levels.is_empty() {
            values[5] = 4.0;
        }
        values
    }

    pub fn prepare_environment(
        seed: &str,
        width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
    ) -> Result<Vec<f32>, String> {
        // The legacy GPU erosion path is explicitly limited to 1024².
        Self::prepare_environment_at_resolution(seed,width,relief,erosion,motif,SOURCE_N)
    }
    pub fn prepare_environment_at_resolution(
        seed: &str, width: f64, relief: &str, erosion: f64, motif: f64, source_n: usize,
    ) -> Result<Vec<f32>, String> {
        Relief::environment(relief)?;
        if !motif.is_finite() || !(250.0..=150000.0).contains(&motif) {
            return Err("Taille du motif environnant invalide.".into());
        }
        Ok(generate_motif(seed, width, relief, erosion, checked_source_n(source_n)?, motif, 0.5)?.height)
    }
    pub fn sampling_permutations(&self) -> Vec<u32> {
        self.noise
            .perm
            .iter()
            .chain(self.noise2.perm.iter())
            .chain(self.coast.noise.perm.iter())
            .map(|&v| v as u32)
            .collect()
    }
    pub fn sampling_gradients(&self) -> Vec<f32> {
        self.noise
            .gradients
            .iter()
            .chain(self.noise2.gradients.iter())
            .chain(self.coast.noise.gradients.iter())
            .flat_map(|&(x, y)| [x as f32, y as f32])
            .collect()
    }
    pub fn sampling_branches(&self) -> Vec<f32> {
        self.channels.sampling_branches()
    }
    /// Optional surface sea. Caverns intentionally retain their underground floor.
    pub fn set_coast_profile(&mut self, profile: crate::CoastProfile) -> Result<(), String> {
        self.coast.set_profile(profile)
    }

    pub fn set_coast(&mut self, mask: u32, mode: &str) -> Result<(), String> {
        self.configure_coast(mask, mode)?;
        if !self.coast.active() {
            return Ok(());
        }
        let n = self.source_n;
        let cell = self.map_width / n as f64;
        let mut field = if let Some(bare) = &self.bare_prepared_surface {
            // Use exact source samples, avoiding a second reconstruction filter.
            let mut field = bare.clone();
            crate::terrain_par::rows(&mut field, n, |y, row| {
                for (x, h) in row.iter_mut().enumerate() {
                    let cut = self.coast.apply((x as f64 + 0.5) * cell,
                        (y as f64 + 0.5) * cell, self.map_width, *h as f64, cell) as f32;
                    *h = if *h <= 0.0 { (*h).min(cut) } else { cut };
                }
            });
            field
        } else {
            self.physical_height_field()
        };
        crate::erosion::erode_surface(
            &mut field,
            n,
            cell,
            self.coast_erosion_strength(),
            self.coast_talus(),
            self.motif,
            true,
        );
        self.set_coast_surface(&field)
    }

    /// Shape only, for GPU assembly followed by physical surface erosion.
    pub fn configure_coast(&mut self, mask: u32, mode: &str) -> Result<(), String> {
        if self.relief == Relief::Cavern && mask != 0 {
            return Err("Les côtes ne s’appliquent pas aux cavernes.".into());
        }
        // Avoid duplicating an untouched prepared surface when no coast is requested.
        if self.prepared && mask == 0 && self.bare_prepared_surface.is_none() {
            return self.coast.configure(0, mode);
        }
        // The coast is fitted to the bare relief: sample it with the coast off.
        if self.prepared {
            let bare = self.bare_prepared_surface.get_or_insert_with(||
                self.coastal_surface.levels[0].clone());
            self.max_height = bare.iter().copied().fold(f32::NEG_INFINITY, f32::max) as f64;
            self.coastal_surface = Surface::new(bare.clone());
        } else {
            self.coastal_surface = Surface::new(Vec::new());
        }
        self.coast.configure(0, mode)?;
        if mask == 0 {
            return Ok(());
        }
        const FIT: usize = 64;
        let cell = self.map_width / FIT as f64;
        let mut relief = vec![0.0_f32; FIT * FIT];
        crate::terrain_par::rows(&mut relief, FIT, |y, row| {
            for (x, h) in row.iter_mut().enumerate() {
                *h = self.height_at((x as f64 + 0.5) * cell, (y as f64 + 0.5) * cell, cell) as f32;
            }
        });
        if let Some(bare) = &self.bare_prepared_surface {
            // A high inland pedestal must not dictate the coastal ramp. Keep zero
            // as the datum whenever the input already reaches sea level. Otherwise
            // the datum is the lowest ground of the input: the marine relief maps
            // all ground below its datum onto a flat at 0.3 m, and a low quantile
            // (5 %) left the lowest twentieth of a neural map as a dead flat apron,
            // not sea, where the courses stopped. At the minimum, the marine relief
            // keeps at least half of every gradient.
            let datum = if bare.iter().any(|&h| h <= 5.0) {
                0.0
            } else {
                bare.iter().copied().fold(f32::INFINITY, f32::min) as f64
            };
            self.coast.set_marine_datum(datum);
        }
        self.coast.configure(mask, mode)?;
        self.coast.fit(&relief, FIT)
    }

    fn coast_talus(&self) -> f64 {
        crate::mountain_parameters(self.relief, self.map_width, self.motif, 0.5)
            .talus
            .clamp(0.2, 0.85)
    }

    fn coast_erosion_strength(&self) -> f64 {
        // Prepared inputs skip regional erosion, but still need the standard
        // coastal finishing pass. Surface tuning controls its dose separately.
        if self.prepared { 1.0 } else { self.erosion }
    }

    pub fn coast_erosion_parameters(&self) -> Vec<f32> {
        crate::erosion::surface_parameters(
            self.map_width,
            self.motif,
            self.coast_erosion_strength(),
            self.coast_talus(),
        )
        .to_vec()
    }

    /// Retain an already cut surface, including GPU output and checkpoints.
    pub fn set_coast_surface(&mut self, heights: &[f32]) -> Result<(), String> {
        if !self.coast.active()
            || heights.len() != self.source_n * self.source_n
            || !heights.iter().all(|h| h.is_finite())
        {
            return Err("Surface littorale préparée invalide.".into());
        }
        let mut field = heights.to_vec();
        if let Some(bare) = &self.bare_prepared_surface {
            // Neither coastal erosion nor a restored checkpoint may raise old sea.
            for (h, &original) in field.iter_mut().zip(bare) {
                if original <= 0.0 { *h = (*h).min(original); }
            }
            self.max_height = field.iter().copied().fold(f32::NEG_INFINITY, f32::max) as f64;
        }
        self.coastal_surface = Surface::new(field);
        Ok(())
    }

    pub fn coast_parameters(&self) -> Vec<f32> {
        self.coast.parameters.clone()
    }

    pub fn width(&self) -> f64 {
        self.map_width
    }
    pub fn source_resolution(&self) -> usize { self.source_n }
    pub fn erosion_spacing(&self) -> Option<f64> {
        if self.prepared || self.erosion == 0.0 || self.relief == Relief::Cavern { return None; }
        let baseline = if self.relief == Relief::Flat { 320 }
            else { crate::erosion::surface_resolution(self.map_width, self.motif) };
        let n = crate::erosion::physical_erosion_resolution(self.source_n, baseline).min(self.source_n);
        Some(self.map_width / n as f64)
    }
    pub fn motif_size(&self) -> f64 {
        self.motif
    }
    pub fn min_height(&self) -> f64 {
        if let Some(field) = self.coastal_surface.levels.first() {
            return field.iter().copied().fold(f32::INFINITY, f32::min) as f64;
        }
        if self.coast.active() {
            -self.coast.depth()
        } else if let Some(field) = self.edited_surface.levels.first() {
            field.iter().copied().fold(f32::INFINITY, f32::min) as f64
        } else {
            0.3
        }
    }
    pub fn max_height(&self) -> f64 {
        self.max_height
    }

    pub fn sample_region(
        &self,
        x: f64,
        y: f64,
        extent: f64,
        resolution: usize,
    ) -> Result<Terrain, String> {
        if !x.is_finite()
            || !y.is_finite()
            || !extent.is_finite()
            || extent <= 0.0
            || x < 0.0
            || y < 0.0
            || x + extent > self.map_width + 0.0001
            || y + extent > self.map_width + 0.0001
        {
            return Err("La région doit être un carré fini à l’intérieur de la carte.".into());
        }
        if !(64..=1024).contains(&resolution) {
            return Err("La résolution doit être comprise entre 64 et 1 024.".into());
        }
        let count = resolution * resolution;
        let mut height = vec![0.0_f32; count];
        let mut cave_mask = if self.cave.is_some() || !self.cave_raster.is_empty() {
            vec![1; count]
        } else {
            Vec::new()
        };
        let mut normal_x = vec![0.0_f32; count];
        let mut normal_y = vec![0.0_f32; count];
        let mut normal_z = vec![0.0_f32; count];
        let cell = extent / resolution as f64;
        let epsilon = (self.motif / 65536.0).max(cell * 0.5);
        let mut min = f32::INFINITY;
        let mut max = f32::NEG_INFINITY;
        let mut vertical = vec![(f64::NAN, 0.0_f64); resolution];
        for row in 0..resolution {
            let mut horizontal = (f64::NAN, 0.0_f64);
            for (col, vertical_sample) in vertical.iter_mut().enumerate() {
                let wx = x + (col as f64 + 0.5) * cell;
                let wy = y + (row as f64 + 0.5) * cell;
                let i = row * resolution + col;
                let rock = self.rock_at(wx, wy);
                let h = self.height_at(wx, wy, cell);
                height[i] = h as f32;
                if !cave_mask.is_empty() {
                    cave_mask[i] = rock;
                }
                // Shade the same filtered surface as the contours, not subpixel gullies.
                let left_x = wx - epsilon;
                let right_x = wx + epsilon;
                let upper_y = wy - epsilon;
                let lower_y = wy + epsilon;
                let left = if horizontal.0.to_bits() == left_x.to_bits() {
                    horizontal.1
                } else {
                    self.height_at(left_x, wy, cell)
                };
                let upper = if vertical_sample.0.to_bits() == upper_y.to_bits() {
                    vertical_sample.1
                } else {
                    self.height_at(wx, upper_y, cell)
                };
                let right = self.height_at(right_x, wy, cell);
                let lower = self.height_at(wx, lower_y, cell);
                horizontal = (right_x, right);
                *vertical_sample = (lower_y, lower);
                let gx = (right - left) / (2.0 * epsilon);
                let gy = (lower - upper) / (2.0 * epsilon);
                let norm = (1.0 + gx * gx + gy * gy).sqrt();
                normal_x[i] = (-gx / norm) as f32;
                normal_y[i] = (-gy / norm) as f32;
                normal_z[i] = (1.0 / norm) as f32;
                min = min.min(height[i]);
                max = max.max(height[i]);
            }
        }
        Ok(Terrain {
            x,
            y,
            width: extent,
            resolution,
            min_height: min,
            max_height: max,
            height,
            cave_mask,
            normal_x,
            normal_y,
            normal_z,
        })
    }

    fn rock_at(&self, x: f64, y: f64) -> u8 {
        if !self.cave_sdf.is_empty() {
            // Bilinear wall distance: the rock outline is a curve at any sampling resolution.
            let n = self.source_n;
            let gx = (x / self.map_width * n as f64 - 0.5).clamp(0.0, (n - 1) as f64);
            let gy = (y / self.map_width * n as f64 - 0.5).clamp(0.0, (n - 1) as f64);
            let (x0, y0) = (gx.floor() as usize, gy.floor() as usize);
            let (x1, y1) = ((x0 + 1).min(n - 1), (y0 + 1).min(n - 1));
            let (tx, ty) = ((gx - x0 as f64) as f32, (gy - y0 as f64) as f32);
            let at = |xx: usize, yy: usize| self.cave_sdf[yy * n + xx];
            let top = at(x0, y0) * (1.0 - tx) + at(x1, y0) * tx;
            let bottom = at(x0, y1) * (1.0 - tx) + at(x1, y1) * tx;
            return u8::from(top * (1.0 - ty) + bottom * ty > 0.0);
        }
        let Some(cave) = &self.cave else {
            return 0;
        };
        let px = (x - self.map_width * 0.5) / self.motif + 0.5;
        let py = (y - self.map_width * 0.5) / self.motif + 0.5;
        u8::from(cave.distance(px, py, &self.noise) >= 0.0)
    }

    fn height_at(&self, x: f64, y: f64, footprint: f64) -> f64 {
        if !self.coastal_surface.levels.is_empty() {
            return self.regional(&self.coastal_surface, x, y, footprint);
        }
        if !self.edited_surface.levels.is_empty() {
            return self.coast.apply(
                x,
                y,
                self.map_width,
                self.regional(&self.edited_surface, x, y, footprint),
                footprint,
            );
        }
        let fbm = |noise: &Noise, x: f64, y: f64, wavelength: f64, octaves: usize| {
            noise.fbm_filtered(
                x / wavelength,
                y / wavelength,
                octaves,
                0.5,
                footprint / wavelength,
            )
        };
        let scale = self.motif / 2400.0;
        let rough = || fbm(&self.noise, x + self.phase, y, 720.0 * scale, 4);
        let height = match self.relief {
            Relief::Cavern => {
                let px = (x - self.map_width * 0.5) / self.motif + 0.5;
                let py = (y - self.map_width * 0.5) / self.motif + 0.5;
                let distance = self.cave.as_ref().unwrap().distance(px, py, &self.noise);
                let floor = self.amp * (0.08 + 0.035 * fbm(&self.noise2, x, y, 480.0 * scale, 3));
                floor + self.amp * smooth(distance / 0.035)
            }
            Relief::Plateau | Relief::Volcano | Relief::Caldera => {
                let px = (x - self.feature_origin.0) / self.motif;
                let py = (y - self.feature_origin.1) / self.motif;
                let edge = px.min(1.0 - px).min(py).min(1.0 - py);
                let weight = match self.feature.as_ref().unwrap() {
                    FiniteShape::Plateau(shape) => {
                        smoother(edge / 0.045)
                            * shape.influence(
                                px * self.motif,
                                py * self.motif,
                                &self.noise,
                                &self.noise2,
                            )
                    }
                    FiniteShape::Volcano(shape) => {
                        shape.influence(px * self.motif, py * self.motif, &self.noise, &self.noise2)
                    }
                };
                let surroundings = self.regional(&self.background, x, y, footprint);
                if weight == 0.0 {
                    surroundings
                } else {
                    let local = self.source.sample(px, py, footprint / self.motif);
                    // A low-frequency foundation lifts the complete crater with its
                    // surroundings; smooth union blends gradients over a physical apron.
                    let foundation = if matches!(
                        self.relief,
                        Relief::Volcano | Relief::Caldera | Relief::Plateau
                    ) {
                        self.regional(
                            &self.background,
                            self.feature_origin.0 + self.motif * 0.5,
                            self.feature_origin.1 + self.motif * 0.5,
                            self.motif * 0.35,
                        )
                    } else {
                        0.0
                    };
                    let local = local + foundation;
                    let protection = self.feature.as_ref().unwrap().protection(
                        px * self.motif,
                        py * self.motif,
                        self.erosion,
                        &self.noise,
                        &self.noise2,
                    );
                    let k = self.amp * 0.18;
                    let overlap = (1.0 - (local - surroundings).abs() / k).max(0.0);
                    let union = local.max(surroundings) + k * overlap * overlap * 0.25;
                    let joined = local * protection + union * (1.0 - protection);
                    surroundings * (1.0 - weight) + joined * weight
                }
            }
            Relief::Flat => {
                let swell = self.noise.fbm_filtered(
                    (x + self.phase) / (1200.0 * scale),
                    y / (1200.0 * scale),
                    4,
                    0.42,
                    footprint / (1200.0 * scale),
                );
                self.amp * (0.45 + 0.275 * swell + 0.065 * rough())
                    + self.delta.sample(
                        0.5 + 0.44 * self.noise2.fbm(x / self.motif + 11.3, y / self.motif, 2),
                        0.5 + 0.44
                            * self
                                .noise2
                                .fbm(x / self.motif - 4.7, y / self.motif + 2.9, 2),
                        footprint * 2.0 / self.motif,
                    )
            }
            Relief::Hills
            | Relief::Mountains
            | Relief::Mixed
            | Relief::HighMountains
            | Relief::Valley
            | Relief::Canyon => {
                let terrain = self.regional(&self.source, x, y, footprint);
                if self.relief == Relief::Valley {
                    let (along, across) = self.channel_coordinates(x, y);
                    let wall = self.channels.wall(
                        along,
                        across,
                        footprint,
                        &self.noise,
                        &self.noise2,
                    );
                    self.amp * (0.06 + 0.012 * rough()) + terrain * wall.powf(1.2)
                } else {
                    terrain
                }
            }
        };
        self.coast.apply(
            x,
            y,
            self.map_width,
            height.clamp(0.3, self.max_height),
            footprint,
        )
    }

    fn channel_coordinates(&self, x: f64, y: f64) -> (f64, f64) {
        let dx = x - self.map_width * 0.5;
        let dy = y - self.map_width * 0.5;
        (
            dx * self.down.0 + dy * self.down.1,
            -dx * self.down.1 + dy * self.down.0,
        )
    }

    fn regional(&self, field: &Surface, x: f64, y: f64, footprint: f64) -> f64 {
        // Sample the actual geographic raster. A noise projection folded drainage
        // back over itself and destroyed the recognizable erosion valleys.
        field.sample(
            x / self.map_width,
            y / self.map_width,
            footprint / self.map_width,
        )
    }
}

fn smoother(t: f64) -> f64 {
    let t = t.clamp(0.0, 1.0);
    t * t * t * (t * (t * 6.0 - 15.0) + 10.0)
}

// Positive cubic B-splines interpolate the prepared physical raster without grid creases or overshoot.
fn sample_c2(field: &[f32], n: usize, fx: f64, fy: f64) -> f64 {
    let x = fx.floor() as isize;
    let y = fy.floor() as isize;
    let weights = |t: f64| {
        [
            (1.0 - t).powi(3) / 6.0,
            (3.0 * t.powi(3) - 6.0 * t * t + 4.0) / 6.0,
            (-3.0 * t.powi(3) + 3.0 * t * t + 3.0 * t + 1.0) / 6.0,
            t.powi(3) / 6.0,
        ]
    };
    let wx = weights(fx - x as f64);
    let wy = weights(fy - y as f64);
    let mut value = 0.0;
    for (j, &weight_y) in wy.iter().enumerate() {
        let row = (y + j as isize - 1).clamp(0, n as isize - 1) as usize;
        for (i, &weight_x) in wx.iter().enumerate() {
            let col = (x + i as isize - 1).clamp(0, n as isize - 1) as usize;
            value += field[row * n + col] as f64 * weight_x * weight_y;
        }
    }
    value
}

// Box-filtered physical source pyramid. Heights, normals and contours share the
// same smoothly interpolated level, including finite features and erosion deltas.
struct Surface {
    levels: Vec<Vec<f32>>,
    dimensions: Vec<usize>,
}

impl Surface {
    fn new(field: Vec<f32>) -> Self {
        if field.is_empty() {
            return Self { levels: Vec::new(), dimensions: Vec::new() };
        }
        let mut n = (field.len() as f64).sqrt() as usize;
        debug_assert_eq!(n * n, field.len());
        let mut levels = vec![field];
        let mut dimensions = vec![n];
        while n > 1 {
            let previous = levels.last().unwrap();
            let half = n / 2;
            let mut next = vec![0.0; half * half];
            let ratio = n as f64 / half as f64;
            for y in 0..half {
                let y0 = y as f64 * ratio;
                let y1 = (y + 1) as f64 * ratio;
                for x in 0..half {
                    if n % 2 == 0 {
                        let i = 2 * y * n + 2 * x;
                        next[y * half + x] = (previous[i] + previous[i + 1] + previous[i + n] + previous[i + n + 1]) * 0.25;
                        continue;
                    }
                    let x0 = x as f64 * ratio;
                    let x1 = (x + 1) as f64 * ratio;
                    let mut weighted = 0.0;
                    for iy in y0.floor() as usize..(y1.ceil() as usize).min(n) {
                        let wy = (y1.min((iy + 1) as f64) - y0.max(iy as f64)).max(0.0);
                        for ix in x0.floor() as usize..(x1.ceil() as usize).min(n) {
                            let wx = (x1.min((ix + 1) as f64) - x0.max(ix as f64)).max(0.0);
                            weighted += previous[iy * n + ix] as f64 * wx * wy;
                        }
                    }
                    next[y * half + x] = (weighted / (ratio * ratio)) as f32;
                }
            }
            levels.push(next);
            n = half;
            dimensions.push(n);
        }
        Self { levels, dimensions }
    }

    fn sample(&self, u: f64, v: f64, footprint: f64) -> f64 {
        if self.levels.is_empty() {
            return 0.0;
        }
        let lod = (footprint * self.dimensions[0] as f64)
            .max(1.0)
            .log2()
            .min((self.levels.len() - 1) as f64);
        let lower = lod.floor() as usize;
        let upper = (lower + 1).min(self.levels.len() - 1);
        let at = |level: usize| {
            let n = self.dimensions[level];
            sample_c2(
                &self.levels[level],
                n,
                u * n as f64 - 0.5,
                v * n as f64 - 0.5,
            )
        };
        let t = lod - lower as f64;
        if t == 0.0 {
            at(lower)
        } else {
            at(lower) * (1.0 - t) + at(upper) * t
        }
    }
}

/// Metres from each cell centre to the nearest `sea` cell centre by a two-pass 3x3 chamfer
/// (within 8 % of the Euclidean distance); infinite without sea.
fn shore_distance(sea: &[bool], n: usize, cell: f64) -> Vec<f64> {
    let diagonal = cell * std::f64::consts::SQRT_2;
    let mut d: Vec<f64> = sea.iter().map(|&s| if s { 0.0 } else { f64::INFINITY }).collect();
    for y in 0..n {
        for x in 0..n {
            let i = y * n + x;
            let mut v = d[i];
            if x > 0 { v = v.min(d[i - 1] + cell); }
            if y > 0 {
                v = v.min(d[i - n] + cell);
                if x > 0 { v = v.min(d[i - n - 1] + diagonal); }
                if x + 1 < n { v = v.min(d[i - n + 1] + diagonal); }
            }
            d[i] = v;
        }
    }
    for y in (0..n).rev() {
        for x in (0..n).rev() {
            let i = y * n + x;
            let mut v = d[i];
            if x + 1 < n { v = v.min(d[i + 1] + cell); }
            if y + 1 < n {
                v = v.min(d[i + n] + cell);
                if x + 1 < n { v = v.min(d[i + n + 1] + diagonal); }
                if x > 0 { v = v.min(d[i + n - 1] + diagonal); }
            }
            d[i] = v;
        }
    }
    d
}

#[cfg(test)]
mod physical_resolution_tests {
    use super::*;

    #[test]
    fn odd_mips_cover_the_entire_physical_extent() {
        for source_n in [33, 1334] {
            let ramp: Vec<f32> = (0..source_n*source_n)
                .map(|i| ((i % source_n) as f64 + 0.5) as f32 / source_n as f32)
                .collect();
            let surface = Surface::new(ramp);
            for (level, &n) in surface.dimensions.iter().enumerate() {
                if n < 4 { continue; }
                for x in [0, n/4, n/2, n*3/4, n-1] {
                    let expected = (x as f64 + 0.5) / n as f64;
                    let actual = surface.levels[level][(n/2)*n+x] as f64;
                    assert!((actual-expected).abs() < 0.002, "N={source_n}, level={level}, x={x}: {actual} vs {expected}");
                }
            }
        }
    }

    #[test]
    fn prepared_surface_retains_native_cell_centers_and_pyramid() {
        let n = 17;
        let height: Vec<f32> = (0..n*n).map(|i| i as f32 - 100.0).collect();
        let terrain = TerrainGenerator::with_surface_owned("physical", 500.0, height.clone()).unwrap();
        assert_eq!(terrain.source_resolution(), n);
        assert!(terrain.source.levels.is_empty());
        assert_eq!(terrain.sampling_base_field(), height);
        assert_eq!(&terrain.sampling_field()[..n*n], height.as_slice());
        assert_eq!(terrain.physical_height_field().len(), n*n);
        assert!((terrain.width() / terrain.source_resolution() as f64 - 500.0 / 17.0).abs() < 1e-12);
    }

    #[test]
    fn prepared_coasts_recut_from_bare_surface_and_restore_exact_samples() {
        let n = 64;
        let bare: Vec<f32> = (0..n*n).map(|i| 1200.0 + (i % n) as f32 * 3.0).collect();
        let mut terrain = TerrainGenerator::with_surface("prepared-coasts", 12000.0, &bare).unwrap();
        terrain.set_coast(64, "island").unwrap();
        assert!(terrain.min_height() < 0.0);
        assert!(terrain.coast_parameters()[7] > 1000.0);
        assert!(terrain.max_height() < 500.0);
        terrain.set_coast(4, "island").unwrap();
        let mut fresh = TerrainGenerator::with_surface("prepared-coasts", 12000.0, &bare).unwrap();
        fresh.set_coast(4, "island").unwrap();
        assert_eq!(terrain.sampling_base_field(), fresh.sampling_base_field());
        let cut = terrain.sampling_base_field();
        assert_eq!(terrain.max_height(), cut.iter().copied().fold(f32::NEG_INFINITY, f32::max) as f64);
        terrain.set_coast(0, "island").unwrap();
        assert_eq!(terrain.sampling_base_field(), bare);
        assert_eq!(terrain.min_height(), 1200.0);
        assert_eq!(terrain.max_height(), 1389.0);
        // A checkpoint is retained as a finished cut, while mask zero still restores bare.
        terrain.configure_coast(4, "island").unwrap();
        terrain.set_coast_surface(&cut).unwrap();
        assert_eq!(terrain.sampling_base_field(), cut);
        terrain.set_coast(0, "island").unwrap();
        assert_eq!(terrain.sampling_base_field(), bare);
    }

    /// Invariant: a coast on a prepared surface leaves no flat apron of land. The lowest ground once fell under the
    /// 5th-percentile marine datum and collapsed to an even 0.3 m floor, not sea, where rivers stopped (6 % of a neural
    /// map). Here a plane rising 3 m a row towards the southern sea and 1 m a column: its lowest ground lies in the
    /// north, away from the coast (a low strip by the sea is drowned into a ria, which is sea, not a floor).
    #[test]
    fn prepared_coast_keeps_the_gradient_of_the_lowest_land() {
        let n = 64;
        let bare: Vec<f32> = (0..n * n).map(|i| 40.0 + 3.0 * (i / n) as f32 + (i % n) as f32).collect();
        let mut terrain = TerrainGenerator::with_surface("low-plain", 12000.0, &bare).unwrap();
        terrain.set_coast(16, "island").unwrap();
        // The datum is the lowest ground: the marine relief keeps at least half of every gradient above it.
        assert_eq!(terrain.coast_parameters()[7], 40.0);
        let cut = terrain.sampling_base_field();
        let land: Vec<f32> = cut.iter().copied().filter(|&h| h > 0.0).collect();
        let lowest = land.iter().copied().fold(f32::INFINITY, f32::min);
        let flat = land.iter().filter(|&&h| h < lowest + 0.5).count();
        assert!(flat * 100 < land.len(), "{flat} of {} land cells within 0.5 m of the land minimum {lowest}", land.len());
        // The lowest land keeps its slope: 20 m of the input along a northern row is still more than 5 m.
        assert!(cut[2 * n + 20] - cut[2 * n] > 5.0, "row 2 rises {} m over 20 columns", cut[2 * n + 20] - cut[2 * n]);
    }

    #[test]
    fn prepared_coasts_preserve_existing_sea_and_zero_datum() {
        let n = 64;
        let bare: Vec<f32> = (0..n*n).map(|i| if i % n >= 48 { -400.0 } else { 900.0 }).collect();
        let mut terrain = TerrainGenerator::with_surface("existing-sea", 12000.0, &bare).unwrap();
        terrain.set_coast(64, "island").unwrap();
        assert_eq!(terrain.coast_parameters()[7], 0.0);
        let cut = terrain.sampling_base_field();
        assert!(bare.iter().zip(&cut).all(|(&old, &new)| old > 0.0 || new <= old));
        // Even an externally supplied coast checkpoint cannot raise existing sea.
        terrain.set_coast_surface(&vec![100.0; n*n]).unwrap();
        assert_eq!(terrain.sampling_base_field()[32*n+56], -400.0);
        terrain.set_coast(0, "island").unwrap();
        assert_eq!(terrain.sampling_base_field(), bare);
    }

    /// A painted sea beside a 1500 m plateau: the land tapers to the shore at the shore talus
    /// instead of dropping 1100 m within one zone cell, and keeps its height inland.
    #[test]
    fn painted_sea_tapers_the_land_to_the_shore() {
        let (n, width) = (64, 6400.0);
        let mut weights = vec![0u8; 16 * 16 * crate::ZONE_CHANNELS];
        for cell in 0..16 * 16 {
            if cell % 16 < 6 {
                weights[cell * crate::ZONE_CHANNELS] = 255;
            }
        }
        let zones = crate::TerrainZones { version: 1, resolution: 16, weights };
        let terrain = TerrainGenerator::with_zoned_surface("painted-sea", width, 3000.0, &vec![1500.0; n * n], &zones).unwrap();
        let field = terrain.sampling_base_field();
        let cell = width / n as f64;
        for y in 0..n {
            let row = &field[y * n..(y + 1) * n];
            let shore = row.iter().position(|&h| h > 0.0).unwrap();
            assert_eq!(shore, 24, "row {y}: the shore moved");
            for (x, &h) in row.iter().enumerate().skip(shore) {
                let metres = (x - shore) as f64 * cell + 0.5 * cell;
                assert!(h as f64 <= crate::coast::SHORE_TALUS * metres + 1.0, "row {y}: {h} m at {metres} m from the sea");
            }
            assert!(row[n - 1] > 1400.0, "row {y}: the inland plateau fell to {} m", row[n - 1]);
        }
    }

    #[test]
    fn prepared_surface_accepts_large_neural_extent_without_changing_n() {
        let n = 19;
        let terrain = TerrainGenerator::with_surface_owned("wide", 200000.0, vec![42.0; n*n]).unwrap();
        assert_eq!(terrain.source_resolution(), n);
        assert_eq!(terrain.sampling_field()[0], 42.0);
        assert!(TerrainGenerator::with_surface_owned("bad", 200000.0, vec![0.0; n*n+1]).is_err());
    }
}
