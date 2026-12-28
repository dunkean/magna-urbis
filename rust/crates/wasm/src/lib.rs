use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub fn urban_free_plot(request: &str) -> Result<String, JsValue> {
    let input = serde_json::from_str(request).map_err(|e| JsValue::from_str(&e.to_string()))?;
    magna_urbis_core::urban::free_plot::building(input)
        .map(|building| building.to_string())
        .map_err(|e| JsValue::from_str(&e))
}

mod fast_math;
mod flood;
mod landuse;
mod forest;
mod render_geometry;
mod resident;
mod material;
mod pooled;
mod settlements;
mod site;
mod water;
pub use flood::{Flood, erode_relief, flood_hydrology};
pub use site::site_choose;
#[cfg(feature = "threads")]
pub use wasm_bindgen_rayon::init_thread_pool;
// Measured: a clear win with the rayon pool, neutral single-threaded.
#[cfg(all(target_arch = "wasm32", feature = "threads"))]
mod thread_alloc;
#[cfg(all(target_arch = "wasm32", feature = "threads"))]
#[global_allocator]
static ALLOCATOR: thread_alloc::ThreadCachingAlloc = thread_alloc::ThreadCachingAlloc;

/// Whether this build runs the urban stages on a rayon pool (`threads`
/// feature, shared memory). The JS loader still has to call `initThreadPool`.
#[wasm_bindgen]
pub fn wasm_threads() -> bool {
    cfg!(feature = "threads")
}

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(js_namespace = performance, js_name = now)]
    fn performance_now() -> f64;
}

/// Cached terrain drainage. Vector regeneration does not repeat terrain/coast preparation.
#[wasm_bindgen]
pub struct HydrologyEngine {
    engine: magna_urbis_core::HydrologyEngine,
}
// Unwinding builds (`-C panic=unwind`, pkg/wasm-threads) catch panics at the
// export boundary and require this. The stage cache is a memo of pure results:
// a panic mid-stage leaves at worst a missing entry, recomputed on next use.
impl std::panic::UnwindSafe for HydrologyEngine {}
impl std::panic::RefUnwindSafe for HydrologyEngine {}

#[wasm_bindgen]
impl HydrologyEngine {
    #[wasm_bindgen(constructor)]
    pub fn new(
        seed: &str,
        width: f64,
        resolution: f64,
        height: &[f32],
        sea_enabled: bool,
    ) -> Result<HydrologyEngine, JsValue> {
        magna_urbis_core::HydrologyEngine::new(
            seed,
            width,
            raster_resolution(resolution)?,
            height,
            sea_enabled,
        )
        .map(|engine| Self { engine })
        .map_err(|e| JsValue::from_str(&e))
    }
    #[allow(clippy::too_many_arguments)]
    pub fn with_drainage(
        seed: &str,
        width: f64,
        resolution: f64,
        height: &[f32],
        sea_enabled: bool,
        filled: &[f32],
        receivers: &[u32],
        accumulation: &[f32],
    ) -> Result<HydrologyEngine, JsValue> {
        magna_urbis_core::HydrologyEngine::with_drainage(
            seed,
            width,
            raster_resolution(resolution)?,
            height,
            sea_enabled,
            filled,
            receivers,
            accumulation,
        )
        .map(|engine| Self { engine })
        .map_err(|e| JsValue::from_str(&e))
    }
    pub fn filled(&self) -> Vec<f32> {
        self.engine.filled().to_vec()
    }
    pub fn receivers(&self) -> Vec<u32> {
        self.engine.receivers().to_vec()
    }
    pub fn accumulation(&self) -> Vec<f32> {
        self.engine.accumulation().to_vec()
    }
    #[allow(clippy::too_many_arguments)]
    pub fn generate(
        &self,
        main: &str,
        density: f32,
        wetness: f32,
        lakes: &str,
        meanders: &str,
        meander_intensity: f32,
        estuary: &str,
        width_scale: f32,
        incision: f32,
        min_lake_area: f32,
        lake_abundance: Option<f32>,
        lake_coverage: Option<f32>,
        max_lake_area: Option<f32>,
        depression_policy: Option<String>,
        max_breach_depth: Option<f32>,
        max_breach_length: Option<f32>,
        min_lake_depth: Option<f32>,
        temperature: Option<f32>,
        precipitation: Option<f32>,
        coastal_streams: Option<f32>,
        shore_cell: Option<f32>,
    ) -> Result<HydrologyOutput, JsValue> {
        let defaults = magna_urbis_core::HydrologyConfig::default();
        let cfg = magna_urbis_core::HydrologyConfig {
            main: main.into(),
            density,
            wetness,
            lakes: lakes.into(),
            meanders: meanders.into(),
            meander_intensity,
            estuary: estuary.into(),
            width_scale,
            incision,
            min_lake_area,
            lake_abundance: lake_abundance.unwrap_or(defaults.lake_abundance),
            lake_coverage: lake_coverage.unwrap_or(defaults.lake_coverage),
            max_lake_area: max_lake_area.unwrap_or(defaults.max_lake_area),
            depression_policy: depression_policy.unwrap_or(defaults.depression_policy),
            max_breach_depth: max_breach_depth.unwrap_or(defaults.max_breach_depth),
            max_breach_length: max_breach_length.unwrap_or(defaults.max_breach_length),
            min_lake_depth: min_lake_depth.unwrap_or(defaults.min_lake_depth),
            temperature: temperature.unwrap_or(defaults.temperature),
            precipitation: precipitation.unwrap_or(defaults.precipitation),
            coastal_streams: coastal_streams.unwrap_or(defaults.coastal_streams),
            shore_cell: shore_cell.unwrap_or(defaults.shore_cell),
        };
        let mut previous = performance_now();
        let mut stage_ms = Vec::new();
        let mut stage_labels = Vec::new();
        self.engine
            .generate_profiled(&cfg, &mut |label| {
                let now = performance_now();
                stage_ms.push(now - previous);
                previous = now;
                stage_labels.push(label);
            })
            .map(|output| HydrologyOutput {
                output,
                stage_ms,
                stage_labels: stage_labels.join(","),
            })
            .map_err(|e| JsValue::from_str(&e))
    }
}

/// Batch-copy getters; JS owns arrays independently of this wrapper's lifetime.
#[wasm_bindgen]
pub struct HydrologyOutput {
    output: magna_urbis_core::HydrologyOutput,
    stage_ms: Vec<f64>,
    stage_labels: String,
}

#[wasm_bindgen]
impl HydrologyOutput {
    #[wasm_bindgen(getter)]
    pub fn stage_ms(&self) -> Vec<f64> {
        self.stage_ms.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn stage_labels(&self) -> String {
        self.stage_labels.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> f32 {
        self.output.width
    }
    #[wasm_bindgen(getter)]
    pub fn resolution(&self) -> u32 {
        self.output.resolution as u32
    }
    #[wasm_bindgen(getter)]
    pub fn receivers(&self) -> Vec<u32> {
        self.output.receivers.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn accumulation(&self) -> Vec<f32> {
        self.output.accumulation.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn basins(&self) -> Vec<u32> {
        self.output.basins.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn filled(&self) -> Vec<f32> {
        self.output.filled.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn raw_receivers(&self) -> Vec<u32> {
        self.output.raw_receivers.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn raw_accumulation(&self) -> Vec<f32> {
        self.output.raw_accumulation.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn raw_basins(&self) -> Vec<u32> {
        self.output.raw_basins.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn flat_labels(&self) -> Vec<u32> {
        self.output.flat_labels.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn flat_rank(&self) -> Vec<u32> {
        self.output.flat_rank.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn external_inflow_area(&self) -> f32 {
        self.output.external_inflow_area
    }
    #[wasm_bindgen(getter)]
    pub fn raw_filled(&self) -> Vec<f32> {
        self.output.raw_filled.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn raw_drainage_height(&self) -> Vec<f32> {
        self.output.raw_drainage_height.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn breach_count(&self) -> u32 {
        self.output.breach_count
    }
    #[wasm_bindgen(getter)]
    pub fn breach_cut_volume_m3(&self) -> f32 {
        self.output.breach_cut_volume_m3
    }
    #[wasm_bindgen(getter)]
    pub fn avoided_fill_volume_m3(&self) -> f32 {
        self.output.avoided_fill_volume_m3
    }
    #[wasm_bindgen(getter)]
    pub fn lake_depth(&self) -> Vec<f32> {
        self.output.lake_depth.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn lake_labels(&self) -> Vec<u32> {
        self.output.lake_labels.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn drainage_height(&self) -> Vec<f32> {
        self.output.drainage_height.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn surface_height(&self) -> Vec<f32> {
        self.output.surface_height.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn adjusted_height(&self) -> Vec<f32> {
        self.output.adjusted_height.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn river_points(&self) -> Vec<f32> {
        self.output.river_points.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn river_offsets(&self) -> Vec<u32> {
        self.output.river_offsets.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn river_meta(&self) -> Vec<u32> {
        self.output.river_meta.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn river_flare(&self) -> Vec<f32> {
        self.output.river_flare.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn node_points(&self) -> Vec<f32> {
        self.output.node_points.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn node_meta(&self) -> Vec<u32> {
        self.output.node_meta.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn lake_points(&self) -> Vec<f32> {
        self.output.lake_points.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn lake_offsets(&self) -> Vec<u32> {
        self.output.lake_offsets.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn lake_ring_meta(&self) -> Vec<u32> {
        self.output.lake_ring_meta.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn lake_meta(&self) -> Vec<f32> {
        self.output.lake_meta.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn lake_closed(&self) -> Vec<u32> {
        self.output.lake_closed.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn water_field(&self) -> Vec<f32> {
        self.output.water_field.clone()
    }
}

/// A square raster in meters. Cell centers are ((x + .5) * width / resolution, ...).
/// Array getters copy in a single batch: JS owns them independently of free().
#[wasm_bindgen]
pub struct TerrainOutput {
    terrain: magna_urbis_core::Terrain,
}

#[wasm_bindgen]
impl TerrainOutput {
    #[wasm_bindgen(getter)]
    pub fn x(&self) -> f64 {
        self.terrain.x
    }
    #[wasm_bindgen(getter)]
    pub fn y(&self) -> f64 {
        self.terrain.y
    }
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> f64 {
        self.terrain.width
    }

    #[wasm_bindgen(getter)]
    pub fn resolution(&self) -> u32 {
        self.terrain.resolution as u32
    }

    #[wasm_bindgen(getter)]
    pub fn min_height(&self) -> f32 {
        self.terrain.min_height
    }

    #[wasm_bindgen(getter)]
    pub fn max_height(&self) -> f32 {
        self.terrain.max_height
    }

    #[wasm_bindgen(getter)]
    pub fn height(&self) -> Vec<f32> {
        self.terrain.height.clone()
    }

    #[wasm_bindgen(getter)]
    pub fn cave_mask(&self) -> Vec<u8> {
        self.terrain.cave_mask.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn normal_x(&self) -> Vec<f32> {
        self.terrain.normal_x.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn normal_y(&self) -> Vec<f32> {
        self.terrain.normal_y.clone()
    }
    #[wasm_bindgen(getter)]
    pub fn normal_z(&self) -> Vec<f32> {
        self.terrain.normal_z.clone()
    }
}

/// Owns the prepared physical erosion field. Retain this object across camera changes.
#[wasm_bindgen]
pub struct TerrainEngine {
    generator: magna_urbis_core::TerrainGenerator,
}

#[wasm_bindgen]
impl TerrainEngine {
    #[allow(clippy::too_many_arguments)]
    pub fn at_resolution(
        seed: &str, width: f64, relief: &str, erosion: f64, motif_size: f64,
        mountain_mix: f64, environment: Option<String>, source_n: u32,
    ) -> Result<TerrainEngine, JsValue> {
        magna_urbis_core::TerrainGenerator::new_mixed_with_noise_at_resolution(
            seed,width,relief,erosion,motif_size,mountain_mix,None,environment.as_deref(),source_n as usize,
        ).map(|generator| TerrainEngine { generator }).map_err(|e| JsValue::from_str(&e))
    }
    #[allow(clippy::too_many_arguments)]
    pub fn with_zones_at_resolution(
        seed: &str, width: f64, relief: &str, erosion: f64, motif_size: f64,
        mountain_mix: f64, environment: Option<String>, zones_json: &str, source_n: u32,
    ) -> Result<TerrainEngine, JsValue> {
        let zones = serde_json::from_str(zones_json)
            .map_err(|e| JsValue::from_str(&format!("Zones : {e}")))?;
        magna_urbis_core::TerrainGenerator::with_zones_at_resolution(
            seed,width,relief,erosion,motif_size,mountain_mix,environment.as_deref(),&zones,source_n as usize,
        ).map(|generator| TerrainEngine { generator }).map_err(|e| JsValue::from_str(&e))
    }
    pub fn with_zoned_surface(
        seed: &str,
        width: f64,
        motif_size: f64,
        heights: &[f32],
        zones_json: &str,
    ) -> Result<TerrainEngine, JsValue> {
        let zones = serde_json::from_str(zones_json)
            .map_err(|e| JsValue::from_str(&format!("Zones : {e}")))?;
        magna_urbis_core::TerrainGenerator::with_zoned_surface(
            seed, width, motif_size, heights, &zones,
        )
        .map(|generator| TerrainEngine { generator })
        .map_err(|e| JsValue::from_str(&e))
    }
    #[allow(clippy::too_many_arguments)]
    pub fn with_zones(
        seed: &str,
        width: f64,
        relief: &str,
        erosion: f64,
        motif_size: f64,
        mountain_mix: f64,
        environment: Option<String>,
        zones_json: &str,
    ) -> Result<TerrainEngine, JsValue> {
        let zones = serde_json::from_str(zones_json)
            .map_err(|e| JsValue::from_str(&format!("Zones : {e}")))?;
        magna_urbis_core::TerrainGenerator::with_zones(
            seed,
            width,
            relief,
            erosion,
            motif_size,
            mountain_mix,
            environment.as_deref(),
            &zones,
        )
        .map(|generator| TerrainEngine { generator })
        .map_err(|e| JsValue::from_str(&e))
    }
    pub fn set_edited_surface(&mut self, heights: &[f32]) -> Result<(), JsValue> {
        self.generator
            .set_edited_surface(heights)
            .map_err(|e| JsValue::from_str(&e))
    }
    #[allow(clippy::too_many_arguments)]
    pub fn with_source(
        seed: &str,
        width: f64,
        relief: &str,
        erosion: f64,
        motif_size: f64,
        mountain_mix: f64,
        // Owned: wasm-bindgen copies the Float32Array into WASM memory once and
        // the engine keeps that buffer (no second copy of the physical field).
        source: Vec<f32>,
        environment: Option<String>,
    ) -> Result<TerrainEngine, JsValue> {
        magna_urbis_core::TerrainGenerator::new_mixed_with_source(
            seed,
            width,
            relief,
            erosion,
            motif_size,
            mountain_mix,
            source,
            environment.as_deref(),
        )
        .map(|generator| TerrainEngine { generator })
        .map_err(|e| JsValue::from_str(&e))
    }
    /// Prepared signed square surface (neural relief) in metres over the map.
    pub fn with_surface(seed: &str, width: f64, heights: Vec<f32>) -> Result<TerrainEngine, JsValue> {
        magna_urbis_core::TerrainGenerator::with_surface_owned(seed, width, heights)
            .map(|generator| TerrainEngine { generator })
            .map_err(|e| JsValue::from_str(&e))
    }
    /// Temporary interchange: externally evaluated FP32 noises, unchanged CPU erosion.
    #[allow(clippy::too_many_arguments)]
    pub fn with_generation_noise(
        seed: &str,
        width: f64,
        relief: &str,
        erosion: f64,
        motif_size: f64,
        mountain_mix: f64,
        coarse: &[f32],
        fine: &[f32],
        environment: Option<String>,
    ) -> Result<TerrainEngine, JsValue> {
        magna_urbis_core::TerrainGenerator::new_mixed_with_noise(
            seed,
            width,
            relief,
            erosion,
            motif_size,
            mountain_mix,
            Some(&magna_urbis_core::GenerationNoise { coarse, fine }),
            environment.as_deref(),
        )
        .map(|generator| TerrainEngine { generator })
        .map_err(|error| JsValue::from_str(&error))
    }
    #[wasm_bindgen(constructor)]
    pub fn new(
        seed: &str,
        width: f64,
        relief: &str,
        erosion: f64,
        motif_size: f64,
        mountain_mix: Option<f64>,
        environment: Option<String>,
    ) -> Result<TerrainEngine, JsValue> {
        magna_urbis_core::TerrainGenerator::new_with_environment(
            seed,
            width,
            relief,
            erosion,
            motif_size,
            mountain_mix.unwrap_or(0.5),
            environment.as_deref(),
        )
        .map(|generator| TerrainEngine { generator })
        .map_err(|error| JsValue::from_str(&error))
    }
    #[wasm_bindgen(getter)]
    pub fn width(&self) -> f64 {
        self.generator.width()
    }

    pub fn prepare_environment(
        seed: &str,
        width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
    ) -> Result<Vec<f32>, JsValue> {
        magna_urbis_core::TerrainGenerator::prepare_environment(seed, width, relief, erosion, motif)
            .map_err(|error| JsValue::from_str(&error))
    }
    pub fn prepare_environment_at_resolution(
        seed: &str, width: f64, relief: &str, erosion: f64, motif: f64, source_n: u32,
    ) -> Result<Vec<f32>, JsValue> {
        magna_urbis_core::TerrainGenerator::prepare_environment_at_resolution(seed,width,relief,erosion,motif,source_n as usize)
            .map_err(|error| JsValue::from_str(&error))
    }
    #[wasm_bindgen(getter)]
    pub fn motif_size(&self) -> f64 {
        self.generator.motif_size()
    }
    #[wasm_bindgen(getter)]
    pub fn min_height(&self) -> f64 {
        self.generator.min_height()
    }
    #[wasm_bindgen(getter)]
    pub fn max_height(&self) -> f64 {
        self.generator.max_height()
    }

    pub fn set_coast(&mut self, mask: f64, mode: &str, profile: Option<String>) -> Result<(), JsValue> {
        self.generator.set_coast_profile(serde_json::from_str(profile.as_deref().unwrap_or("{}")).map_err(|e| JsValue::from_str(&e.to_string()))?)
            .map_err(|e| JsValue::from_str(&e))?;
        if !mask.is_finite() || mask.fract() != 0.0 || !(0.0..=255.0).contains(&mask) {
            return Err(JsValue::from_str(
                "Masque de côtes invalide (entier de 0 à 255).",
            ));
        }
        self.generator
            .set_coast(mask as u32, mode)
            .map_err(|e| JsValue::from_str(&e))
    }

    pub fn coast_parameters(&self) -> Vec<f32> {
        self.generator.coast_parameters()
    }

    pub fn configure_coast(&mut self, mask: f64, mode: &str, profile: Option<String>) -> Result<(), JsValue> {
        self.generator.set_coast_profile(serde_json::from_str(profile.as_deref().unwrap_or("{}")).map_err(|e| JsValue::from_str(&e.to_string()))?)
            .map_err(|e| JsValue::from_str(&e))?;
        if !mask.is_finite() || mask.fract() != 0.0 || !(0.0..=255.0).contains(&mask) {
            return Err(JsValue::from_str(
                "Masque de côtes invalide (entier de 0 à 255).",
            ));
        }
        self.generator
            .configure_coast(mask as u32, mode)
            .map_err(|e| JsValue::from_str(&e))
    }

    pub fn coast_erosion_parameters(&self) -> Vec<f32> {
        self.generator.coast_erosion_parameters()
    }

    pub fn set_coast_surface(&mut self, heights: &[f32]) -> Result<(), JsValue> {
        self.generator
            .set_coast_surface(heights)
            .map_err(|e| JsValue::from_str(&e))
    }

    pub fn sampling_field(&self) -> Vec<f32> {
        self.generator.sampling_field()
    }
    pub fn sampling_base_field(&self) -> Vec<f32> { self.generator.sampling_base_field() }
    pub fn source_resolution(&self) -> u32 { self.generator.source_resolution() as u32 }
    pub fn erosion_spacing(&self) -> Option<f64> { self.generator.erosion_spacing() }
    pub fn physical_height_field(&self) -> Vec<f32> { self.generator.physical_height_field() }
    pub fn physical_cave_field(&self) -> Vec<u8> { self.generator.physical_cave_field() }
    /// Underdark: carve the retained relief into caves and tunnels (rock mask in `physical_cave_field`).
    /// `natural_tunnels`: natural and side tunnels amount (0 none); `caverns`: share of the map the caverns open;
    /// `lakes`: lakes amount (0 none). Absent, the defaults of `UnderdarkOptions`.
    pub fn carve_underdark(&mut self, seed: &str, natural_tunnels: Option<f64>, caverns: Option<f64>, lakes: Option<f64>) -> Result<(), JsValue> {
        let mut options = magna_urbis_core::underdark::UnderdarkOptions::default();
        if let Some(amount) = natural_tunnels { options.natural_tunnels = amount as f32; }
        if let Some(share) = caverns { options.caverns = share as f32; }
        if let Some(amount) = lakes { options.lakes = amount as f32; }
        self.generator.carve_underdark_with(seed, &options).map_err(|e| JsValue::from_str(&e))
    }
    /// Natural Underdark tunnels, flattened `[kind, half_width, count, x0, y0, …]` in metres.
    pub fn underdark_tunnels(&self) -> Vec<f32> { self.generator.underdark_tunnels() }
    pub fn sampling_parameters(&self) -> Vec<f64> {
        self.generator.sampling_parameters()
    }
    pub fn sampling_permutations(&self) -> Vec<u32> {
        self.generator.sampling_permutations()
    }
    pub fn sampling_gradients(&self) -> Vec<f32> {
        self.generator.sampling_gradients()
    }
    pub fn sampling_branches(&self) -> Vec<f32> {
        self.generator.sampling_branches()
    }
    pub fn sample_region(
        &self,
        x: f64,
        y: f64,
        extent: f64,
        resolution: f64,
    ) -> Result<TerrainOutput, JsValue> {
        let n = raster_resolution(resolution)?;
        pooled::run(|| self.generator.sample_region(x, y, extent, n))
            .map(|terrain| TerrainOutput { terrain })
            .map_err(|error| JsValue::from_str(&error))
    }
}

#[wasm_bindgen]
pub struct GenerationNoisePlan {
    plan: magna_urbis_core::GenerationNoisePlan,
}

#[wasm_bindgen]
pub struct TerrainPipeline { pipeline: magna_urbis_core::TerrainPipeline }
#[wasm_bindgen]
impl TerrainPipeline {
    #[wasm_bindgen(constructor)]
    pub fn new(seed:&str,parameters:&[f32],surface:&[f32],flags:&[u32])->Result<TerrainPipeline,JsValue>{
        magna_urbis_core::TerrainPipeline::new(seed,parameters,surface,flags).map(|pipeline|Self{pipeline}).map_err(|e|JsValue::from_str(&e))
    }
    pub fn advance(&mut self,stage:u32)->Result<(),JsValue>{pooled::run(||self.pipeline.advance(stage)).map_err(|e|JsValue::from_str(&e))}
    pub fn set_noise(&mut self,coarse:&[f32],fine:&[f32])->Result<(),JsValue>{self.pipeline.set_noise(coarse,fine).map_err(|e|JsValue::from_str(&e))}
    pub fn set_step_seeds(&mut self,json:&str)->Result<(),JsValue>{self.pipeline.set_step_seeds(json).map_err(|e|JsValue::from_str(&e))}
    pub fn checkpoint(&mut self,slot:usize)->Result<(),JsValue>{self.pipeline.checkpoint(slot).map_err(|e|JsValue::from_str(&e))}
    pub fn restore(&mut self,slot:usize,parameters:&[f32],surface:&[f32],flags:&[u32])->Result<(),JsValue>{self.pipeline.restore(slot,parameters,surface,flags).map_err(|e|JsValue::from_str(&e))}
    pub fn checkpoint_height(&self,slot:usize)->Result<Vec<f32>,JsValue>{self.pipeline.checkpoint_height(slot).map_err(|e|JsValue::from_str(&e))}
    pub fn cut_coast(&mut self,mask:u32,mode:&str,profile:Option<String>)->Result<(),JsValue>{
        let profile=serde_json::from_str(profile.as_deref().unwrap_or("{}")).map_err(|e|JsValue::from_str(&e.to_string()))?;
        self.pipeline.cut_coast(mask,mode,profile).map_err(|e|JsValue::from_str(&e))
    }
    #[allow(clippy::too_many_arguments)]
    pub fn cut_field(seed:&str,width:f64,motif:f64,amplitude:f64,mask:u32,mode:&str,n:usize,origin:f64,cell:f64,mut heights:Vec<f32>,profile:Option<String>)->Result<Vec<f32>,JsValue>{
        let profile=serde_json::from_str(profile.as_deref().unwrap_or("{}")).map_err(|e|JsValue::from_str(&e.to_string()))?;
        magna_urbis_core::cut_coast_field(seed,width,motif,amplitude,mask,mode,n,origin,cell,&mut heights,profile).map_err(|e|JsValue::from_str(&e))?;Ok(heights)
    }
    /// Fine erosion ridges added to a finished relief.
    pub fn phasor_field(heights:&[f32],width:f64,seed:i32,wavelength:f64,intensity:f64)->Vec<f32>{magna_urbis_core::phasor_field(heights,width,seed,wavelength,intensity)}
    pub fn height(&self)->Vec<f32>{self.pipeline.height()}
    /// Final field moved out of the pipeline (one copy into JS instead of two).
    pub fn take_height(&mut self)->Vec<f32>{self.pipeline.take_height()}
}

#[wasm_bindgen]
impl GenerationNoisePlan {
    pub fn erosion_at_resolution(
        seed: &str, width: f64, relief: &str, erosion: f64, motif: f64, mix: f64, n: u32,
    ) -> Result<GenerationNoisePlan, JsValue> {
        magna_urbis_core::GenerationNoisePlan::erosion_at_resolution(seed,width,relief,erosion,motif,mix,n as usize)
            .map(|plan| GenerationNoisePlan { plan })
            .map_err(|e| JsValue::from_str(&e))
    }
    pub fn generation_at_resolution(
        seed: &str, width: f64, relief: &str, motif: f64, n: u32,
    ) -> Result<GenerationNoisePlan, JsValue> {
        magna_urbis_core::GenerationNoisePlan::generation_at_resolution(seed, width, relief, motif, n as usize)
            .map(|plan| GenerationNoisePlan { plan })
            .map_err(|e| JsValue::from_str(&e))
    }
    pub fn generation(
        seed: &str,
        width: f64,
        relief: &str,
        motif: f64,
    ) -> Result<GenerationNoisePlan, JsValue> {
        magna_urbis_core::GenerationNoisePlan::generation(seed, width, relief, motif)
            .map(|plan| GenerationNoisePlan { plan })
            .map_err(|e| JsValue::from_str(&e))
    }

    pub fn finite_shape(
        seed: &str,
        motif: f64,
        relief: &str,
        erosion: f64,
    ) -> Result<GenerationNoisePlan, JsValue> {
        magna_urbis_core::GenerationNoisePlan::finite_shape(seed, motif, relief, erosion)
            .map(|plan| GenerationNoisePlan { plan })
            .map_err(|e| JsValue::from_str(&e))
    }

    pub fn erosion(
        seed: &str,
        width: f64,
        relief: &str,
        erosion: f64,
        motif: f64,
        mix: f64,
    ) -> Result<GenerationNoisePlan, JsValue> {
        magna_urbis_core::GenerationNoisePlan::erosion(seed, width, relief, erosion, motif, mix)
            .map(|plan| GenerationNoisePlan { plan })
            .map_err(|e| JsValue::from_str(&e))
    }
    #[wasm_bindgen(constructor)]
    pub fn new(seed: &str, width: f64, motif: f64) -> Result<GenerationNoisePlan, JsValue> {
        magna_urbis_core::GenerationNoisePlan::new(seed, width, motif)
            .map(|plan| GenerationNoisePlan { plan })
            .map_err(|e| JsValue::from_str(&e))
    }
    pub fn parameters(&self) -> Vec<f32> {
        self.plan.parameters.clone()
    }
    pub fn permutations(&self) -> Vec<u32> {
        self.plan.permutations.clone()
    }
    pub fn gradients(&self) -> Vec<f32> {
        self.plan.gradients.clone()
    }
}

fn raster_resolution(resolution: f64) -> Result<usize, JsValue> {
    if !resolution.is_finite()
        || resolution.fract() != 0.0
        || !(64.0..=1024.0).contains(&resolution)
    {
        return Err(JsValue::from_str(
            "La résolution doit être un entier de 64 à 1 024.",
        ));
    }
    Ok(resolution as usize)
}

#[wasm_bindgen]
pub fn generate_terrain(
    seed: &str,
    width: f64,
    relief: &str,
    erosion: f64,
    resolution: f64,
) -> Result<TerrainOutput, JsValue> {
    magna_urbis_core::generate_terrain(seed, width, relief, erosion, raster_resolution(resolution)?)
        .map(|terrain| TerrainOutput { terrain })
        .map_err(|error| JsValue::from_str(&error))
}

/// Erosion overrides (NaN: relief default) for the engines and GPU plans built next,
/// in `EROSION_TUNING` order (`crates/core/src/erosion.rs`).
#[wasm_bindgen]
pub fn set_erosion_tuning(values: &[f64]) {
    magna_urbis_core::set_erosion_tuning(values);
}

/// Effective erosion settings of a relief without overrides.
#[wasm_bindgen]
pub fn erosion_defaults(
    relief: &str,
    width: f64,
    motif: f64,
    mix: f64,
) -> Result<Vec<f64>, JsValue> {
    magna_urbis_core::erosion_defaults(relief, width, motif, mix)
        .map_err(|error| JsValue::from_str(&error))
}
