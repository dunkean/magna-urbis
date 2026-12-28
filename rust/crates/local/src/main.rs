//! Small loopback service sharing the exact native crates with the browser builds.
//! Independent sessions retain terrain/urban layouts; rasters cross the boundary as bytes.
#[cfg(all(windows, target_env = "msvc"))]
#[global_allocator]
static ALLOCATOR: mimalloc::MiMalloc = mimalloc::MiMalloc;

mod codex;
mod forest;
mod landuse;
mod site;
mod water;
mod terrain_session;
mod urban_session;
#[cfg(test)]
mod urban_source_tests;

use magna_urbis_core::{TerrainGenerator, TerrainZones, settlements, urban};
use magna_urbis_houses::{catalogue, model::HouseConfig};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    io::{Read, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
    time::{Duration, Instant},
};
use urban_session::{RetainedUrban, UrbanSourceHandle};

const MAX_BODY: usize = 320 * 1024 * 1024;
const MAX_SESSIONS: usize = 16;
type ApiResult<T> = Result<T, String>;

#[derive(Default)]
struct Session {
    terrain_pipeline: Option<magna_urbis_core::TerrainPipeline>,
    terrain: Option<TerrainGenerator>,
    terrain_key: String,
    field: Vec<f32>,
    field_n: usize,
    field_exact: bool,
    /// Immutable once built; city-lane sessions share one copy (see `raster_upload`).
    settlements: Option<Arc<settlements::Terrain>>,
    layouts: Option<(u64, Arc<Vec<urban::Layout>>)>,
    urban: RetainedUrban,
}
#[derive(Default)]
pub(crate) struct Sessions {
    clock: u64,
    entries: HashMap<String, (u64, Arc<Mutex<Session>>)>,
    /// Uploaded settlement terrains by client raster id. Weak: a terrain lives exactly as long
    /// as one session holds it, so releasing or evicting one lane never strips another.
    rasters: HashMap<String, std::sync::Weak<settlements::Terrain>>,
}
impl Sessions {
    /// A retained-source read must never recreate an evicted session.
    fn existing(&mut self, id: &str) -> ApiResult<Arc<Mutex<Session>>> {
        let entry = self.entries.get_mut(id).ok_or(
            "[urban_source_missing] Retained urban session expired; regenerate it explicitly.",
        )?;
        self.clock += 1;
        entry.0 = self.clock;
        Ok(Arc::clone(&entry.1))
    }

    fn get(&mut self, id: &str) -> ApiResult<Arc<Mutex<Session>>> {
        if id.is_empty() || id.len() > 128 {
            return Err("Identifiant de session invalide.".into());
        }
        self.clock += 1;
        if !self.entries.contains_key(id) && self.entries.len() >= MAX_SESSIONS {
            // Active requests keep their Arc and are never removed mid-generation.
            let oldest = self
                .entries
                .iter()
                .filter(|(_, (_, session))| Arc::strong_count(session) == 1)
                .min_by_key(|(_, (clock, _))| *clock)
                .map(|(key, _)| key.clone());
            match oldest {
                Some(key) => {
                    self.entries.remove(&key);
                }
                None => return Err("Toutes les sessions locales sont occupÃƒÆ’Ã‚Â©es. RÃƒÆ’Ã‚Â©essayez.".into()),
            }
        }
        let entry = self.entries.entry(id.into()).or_default();
        entry.0 = self.clock;
        Ok(entry.1.clone())
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct TerrainSettings {
    seed: String,
    width: f64,
    sample_spacing: Option<f64>,
    source_n: Option<usize>,
    relief: String,
    erosion: f64,
    motif_size: f64,
    mountain_mix: f64,
    environment: Option<String>,
    zones: Option<TerrainZones>,
    #[serde(default)]
    coast_mask: u32,
    #[serde(default = "island")]
    island_mode: String,
    #[serde(default)]
    coast_profile: magna_urbis_core::CoastProfile,
    #[serde(default)]
    erosion_tuning: HashMap<String, f64>,
    sketch: Option<Value>,
    surface: Option<Vec<f32>>,
    source: Option<String>,
}
fn island() -> String {
    "island".into()
}
#[derive(Deserialize)]
struct Region {
    x: f64,
    y: f64,
    extent: f64,
    resolution: usize,
}
#[derive(Deserialize)]
struct TerrainRequest {
    session: String,
    settings: Value,
    region: Region,
    #[serde(default)]
    field: bool,
}

pub(crate) struct Reply {
    pub(crate) kind: &'static str,
    pub(crate) body: Vec<u8>,
}
fn json_reply(value: impl Serialize) -> ApiResult<Reply> {
    Ok(Reply {
        kind: "application/json",
        body: serde_json::to_vec(&value).map_err(|e| e.to_string())?,
    })
}
fn decode<T: for<'de> Deserialize<'de>>(bytes: &[u8]) -> ApiResult<T> {
    serde_json::from_slice(bytes).map_err(|e| e.to_string())
}
fn value<T: for<'de> Deserialize<'de>>(v: &Value) -> ApiResult<T> {
    T::deserialize(v).map_err(|e| e.to_string())
}
/// Append f32 values as little-endian bytes: one memcpy on little-endian hosts.
fn extend_f32_le(body: &mut Vec<u8>, values: &[f32]) {
    #[cfg(target_endian = "little")]
    {
        // SAFETY: f32 has no padding and every byte of it is initialised.
        let bytes = unsafe {
            std::slice::from_raw_parts(values.as_ptr().cast::<u8>(), std::mem::size_of_val(values))
        };
        body.extend_from_slice(bytes);
    }
    #[cfg(not(target_endian = "little"))]
    for value in values {
        body.extend_from_slice(&value.to_le_bytes());
    }
}

/// `{"id":<id>,"<name>":<values>,"ms":<ms>}` written straight from the typed
/// values: no intermediate `serde_json::Value` tree of the whole product.
fn product_reply<T: Serialize>(id: &Value, name: &str, values: &T, started: Instant) -> ApiResult<Reply> {
    let mut body = b"{\"id\":".to_vec();
    serde_json::to_writer(&mut body, id).map_err(|e| e.to_string())?;
    body.extend_from_slice(format!(",\"{name}\":").as_bytes());
    serde_json::to_writer(&mut body, values).map_err(|e| e.to_string())?;
    body.extend_from_slice(b",\"ms\":");
    serde_json::to_writer(&mut body, &millis(started)).map_err(|e| e.to_string())?;
    body.push(b'}');
    Ok(Reply {
        kind: "application/json",
        body,
    })
}

fn millis(start: Instant) -> f64 {
    start.elapsed().as_secs_f64() * 1000.0
}

/// Padded JSON header followed by tightly packed arrays, all little-endian.
/// f32 blocks precede u8 blocks so TypedArray views require no copies in JS.
fn terrain_reply(input: TerrainRequest, state: &mut Session) -> ApiResult<Reply> {
    let settings: TerrainSettings = value(&input.settings)?;
    if settings
        .source
        .as_deref()
        .is_some_and(|source| source != "procedural")
    {
        return Err("Le neuronal utilise son service GPU dÃƒÆ’Ã‚Â©diÃƒÆ’Ã‚Â© ; ce point dÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢entrÃƒÆ’Ã‚Â©e prÃƒÆ’Ã‚Â©pare le terrain procÃƒÆ’Ã‚Â©dural.".into());
    }
    let key = serde_json::to_string(&input.settings).map_err(|e| e.to_string())?;
    let started = Instant::now();
    let mut prepare_ms = 0.0;
    // Tuning is thread-local in core. Install it for each request, including coast work.
    let tuning: Vec<f64> = magna_urbis_core::EROSION_TUNING
        .iter()
        .map(|name| {
            settings
                .erosion_tuning
                .get(*name)
                .copied()
                .unwrap_or(f64::NAN)
        })
        .collect();
    magna_urbis_core::set_erosion_tuning(&tuning);
    if state.terrain.is_none() || state.terrain_key != key {
        // Free old grids before creating the next ones, bounding peak session memory.
        state.terrain = None;
        state.field.clear();
        let requested_spacing = settings.sample_spacing.unwrap_or(30.0);
        if !requested_spacing.is_finite() || !(1.0..=1000.0).contains(&requested_spacing) {
            return Err("Pas physique invalide (1 à 1000 mètres).".into());
        }
        let derived_n = (settings.width / requested_spacing).ceil() as usize;
        let source_n = if let Some(heights) = settings.surface.as_ref() {
            let n = (heights.len() as f64).sqrt() as usize;
            if n * n != heights.len() { return Err("Surface importée non carrée.".into()); }
            n
        } else { derived_n };
        if settings.source_n.is_some_and(|n| n != source_n)
            || settings.surface.is_none() && source_n != derived_n {
            return Err("Résolution physique incohérente avec le pas demandé.".into());
        }
        if !(16..=8192).contains(&source_n) || source_n.saturating_mul(source_n).saturating_mul(96) > 1536 * 1024 * 1024 {
            return Err("Champ physique trop grand ; augmentez le pas de génération.".into());
        }
        let mix = if settings.relief == "mixed" {
            settings.mountain_mix
        } else {
            0.5
        };
        let processing = settings
            .sketch
            .as_ref()
            .and_then(|s| s["processing"].as_str());
        let mut terrain = if let Some(heights) = settings.surface.as_ref() {
            if processing == Some("erosion") {
                let mut generator = TerrainGenerator::new_mixed_with_noise_at_resolution(
                    &settings.seed,
                    settings.width,
                    &settings.relief,
                    settings.erosion,
                    settings.motif_size,
                    mix,
                    None,
                    settings.environment.as_deref(),
                    source_n,
                )?;
                generator.set_edited_surface(heights)?;
                TerrainGenerator::with_surface_owned(&settings.seed, settings.width, generator.sampling_base_field())?
            } else if processing == Some("surface") {
                TerrainGenerator::with_surface(&settings.seed, settings.width, heights)?
            } else {
                return Err("Mode de traitement de heightmap invalide.".into());
            }
        } else if settings.sketch.is_some() {
            return Err(
                "LÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢esquisse doit ÃƒÆ’Ã‚Âªtre appliquÃƒÆ’Ã‚Â©e aprÃƒÆ’Ã‚Â¨s la gÃƒÆ’Ã‚Â©nÃƒÆ’Ã‚Â©ration native par lÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢adaptateur."
                    .into(),
            );
        } else {
            match settings.zones.as_ref() {
                Some(zones) => TerrainGenerator::with_zones_at_resolution(
                    &settings.seed,
                    settings.width,
                    &settings.relief,
                    settings.erosion,
                    settings.motif_size,
                    mix,
                    settings.environment.as_deref(),
                    zones,
                    source_n,
                )?,
                None => TerrainGenerator::new_mixed_with_noise_at_resolution(
                    &settings.seed,
                    settings.width,
                    &settings.relief,
                    settings.erosion,
                    settings.motif_size,
                    mix,
                    None,
                    settings.environment.as_deref(),
                    source_n,
                )?,
            }
        };
        terrain.set_coast_profile(settings.coast_profile)?;
        terrain.set_coast(settings.coast_mask, &settings.island_mode)?;
        // Regional and coastal/zoned fields are already physical metre rasters.
        // Preserve their control points rather than smoothing them a second time.
        let family = terrain.sampling_parameters()[5];
        state.field_exact = (family == 1.0 || family == 4.0) && settings.relief != "cavern";
        state.field_n = terrain.source_resolution();
        state.field = if state.field_exact {
            terrain.sampling_base_field()
        } else {
            terrain.physical_height_field()
        };
        state.terrain = Some(terrain);
        state.terrain_key = key;
        prepare_ms = millis(started);
    }
    let terrain = state.terrain.as_ref().ok_or("Terrain local absent.")?;
    let sampling_started = Instant::now();
    let r = input.region;
    let data = terrain.sample_region(r.x, r.y, r.extent, r.resolution)?;
    let sampling_ms = millis(sampling_started);
    let physical = if input.field && !state.field.is_empty() { terrain.physical_height_field() } else { Vec::new() };
    let physical_cave = if input.field && settings.relief == "cavern" { terrain.physical_cave_field() } else { Vec::new() };
    let mut arrays = vec![
        ("height", data.height.as_slice()),
        ("normalX", data.normal_x.as_slice()),
        ("normalY", data.normal_y.as_slice()),
        ("normalZ", data.normal_z.as_slice()),
    ];
    if input.field && !state.field.is_empty() {
        arrays.push(("field", &state.field));
        arrays.push(("physical", &physical));
    }
    let descriptors: Vec<Value> = arrays
        .iter()
        .map(|(name, data)| json!({"name": name, "type": "f32", "count": data.len()}))
        .chain((!physical_cave.is_empty()).then_some(json!({"name": "physicalCave", "type": "u8", "count": physical_cave.len()})))
        .chain(std::iter::once(
            json!({"name": "caveMask", "type": "u8", "count": data.cave_mask.len()}),
        ))
        .collect();
    let header = json!({"session": input.session, "x": data.x, "y": data.y, "width": data.width,
        "resolution": data.resolution, "minHeight": data.min_height, "maxHeight": data.max_height,
        "globalMinHeight": terrain.min_height(), "globalMaxHeight": terrain.max_height(),
        "motifSize": settings.motif_size, "prepareMs": prepare_ms, "samplingMs": sampling_ms,
        "fieldExact": state.field_exact, "fieldN": state.field_n,
        "fieldFloor": if settings.relief != "cavern" && terrain.sampling_parameters()[5] == 1.0 { 0.3 } else { 0.0 }, "arrays": descriptors,
        "erosionDefaults": magna_urbis_core::erosion_defaults(&settings.relief, settings.width, settings.motif_size, settings.mountain_mix)?});
    let mut encoded = serde_json::to_vec(&header).map_err(|e| e.to_string())?;
    encoded.resize(encoded.len().next_multiple_of(4), b' ');
    let count: usize = arrays.iter().map(|(_, a)| a.len() * 4).sum();
    let mut body = Vec::with_capacity(4 + encoded.len() + count + physical_cave.len() + data.cave_mask.len());
    body.extend_from_slice(&(encoded.len() as u32).to_le_bytes());
    body.extend_from_slice(&encoded);
    for (_, array) in arrays {
        extend_f32_le(&mut body, array);
    }
    body.extend_from_slice(&physical_cave);
    body.extend_from_slice(&data.cave_mask);
    Ok(Reply {
        kind: "application/octet-stream",
        body,
    })
}

#[derive(Deserialize)]
struct RasterHeader {
    session: String,
    // Absent on a header-only `shared` attach; an upload is validated below.
    #[serde(default)]
    width: f64,
    #[serde(default)]
    n: usize,
    #[serde(rename = "physicalN")]
    physical_n: Option<usize>,
    #[serde(rename = "physicalInterpolation")]
    physical_interpolation: Option<String>,
    #[serde(rename = "physicalFloor")]
    physical_floor: Option<f32>,
    geometry: Option<urban::VectorGeography>,
    #[serde(default)]
    region: Option<magna_urbis_core::resources::RegionInput>,
    /// Client identity of this raster's content; later sessions may share it by id.
    #[serde(default, rename = "rasterId")]
    raster_id: Option<String>,
    /// Header-only request: attach the terrain already uploaded under `rasterId`.
    #[serde(default)]
    shared: bool,
}
/// `{"session","rasterId","shared":true}` with no planes: the city lanes upload one raster and
/// the other lane sessions take the same immutable terrain (an Arc, no copy, no parse).
fn raster_share(header: RasterHeader, sessions: &Mutex<Sessions>) -> ApiResult<Reply> {
    let id = header.raster_id.as_deref().ok_or("[raster_missing] rasterId required.")?;
    let (session, terrain) = {
        let mut sessions = sessions.lock().map_err(|_| "Sessions indisponibles.")?;
        let terrain = sessions.rasters.get(id).and_then(std::sync::Weak::upgrade);
        (sessions.get(&header.session)?, terrain)
    };
    let mut state = session.lock().map_err(|_| "Session indisponible.")?;
    // Same contract as an upload: a failed replacement leaves no previous terrain behind.
    state.settlements = None;
    state.layouts = None;
    state.urban.invalidate_terrain();
    state.settlements = Some(terrain.ok_or("[raster_missing] Shared raster released; upload it again.")?);
    state.urban.retain_terrain()?;
    json_reply(json!({"ok": true, "session": header.session, "shared": true}))
}
fn raster_upload(body: &[u8], sessions: &Mutex<Sessions>) -> ApiResult<Reply> {
    let header_len = u32::from_le_bytes(
        body.get(..4)
            .ok_or("Raster incomplet.")?
            .try_into()
            .map_err(|_| "Raster incomplet.")?,
    ) as usize;
    let end = 4_usize.checked_add(header_len).ok_or("Raster invalide.")?;
    let header: RasterHeader = decode(body.get(4..end).ok_or("Raster incomplet.")?)?;
    if header.shared {
        return raster_share(header, sessions);
    }
    if header.raster_id.as_ref().is_some_and(|id| id.is_empty() || id.len() > 128) {
        return Err("Identifiant de raster invalide.".into());
    }
    if !(header.width.is_finite() && header.width > 0.0) {
        return Err("Raster width missing.".into());
    }
    let session = sessions
        .lock()
        .map_err(|_| "Sessions indisponibles.")?
        .get(&header.session)?;
    let mut state = session.lock().map_err(|_| "Session indisponible.")?;
    // Match the browser boundary: an invalid replacement cannot retain old layouts
    // or silently route against a previous terrain. Release its grids before rebuilding.
    state.settlements = None;
    state.layouts = None;
    state.urban.invalidate_terrain();
    let count = header
        .n
        .checked_mul(header.n)
        .filter(|_| (16..=1024).contains(&header.n))
        .ok_or("RÃƒÆ’Ã‚Â©solution invalide.")?;
    let physical_count = match header.physical_n {
        Some(n) if (2..=8192).contains(&n) => n.checked_mul(n).ok_or("Surface physique invalide.")?,
        Some(_) => return Err("Surface physique: définition 2–8192 requise.".into()),
        None => 0,
    };
    let expected = physical_count.checked_mul(4).and_then(|bytes| bytes.checked_add(count * 17))
        .ok_or("Surface physique trop grande.")?;
    let data = body
        .get(end..)
        .filter(|data| data.len() == expected)
        .ok_or("Raster incomplet.")?;
    let floats = |index| -> Vec<f32> {
        data[index * count * 4..(index + 1) * count * 4]
            .as_chunks::<4>()
            .0
            .iter()
            .map(|bytes| f32::from_le_bytes(*bytes))
            .collect()
    };
    let height = floats(0);
    let water_level = floats(1);
    let river_width = floats(2);
    let river_ids: Vec<i32> = data[3 * count * 4..4 * count * 4]
        .as_chunks::<4>()
        .0
        .iter()
        .map(|bytes| i32::from_le_bytes(*bytes))
        .collect();
    let water = &data[4 * count * 4..17 * count];
    let mut terrain = settlements::Terrain::new(settlements::Raster {
        width: header.width,
        n: header.n,
        height: &height,
        water,
        water_level: &water_level,
        river_width: &river_width,
        river_ids: &river_ids,
    })?;
    if let Some(n) = header.physical_n {
        let physical = data[17 * count..].as_chunks::<4>().0.iter()
            .map(|bytes| f32::from_le_bytes(*bytes)).collect();
        match header.physical_interpolation.as_deref() {
            Some("bspline") => terrain.set_physical_spline(n, physical, header.physical_floor.unwrap_or(0.0))?,
            None => terrain.set_physical_height(n, physical)?,
            Some(_) => return Err("Interpolation physique inconnue.".into()),
        }
    }
    if let Some(geometry) = header.geometry {
        terrain.set_urban_geometry(geometry)?;
    }
    if let Some(region) = header.region {
        terrain.set_region(region);
    }
    let terrain = Arc::new(terrain);
    state.settlements = Some(Arc::clone(&terrain));
    state.urban.retain_terrain()?;
    drop(state);
    if let Some(id) = header.raster_id {
        let mut sessions = sessions.lock().map_err(|_| "Sessions indisponibles.")?;
        sessions.rasters.retain(|_, weak| weak.strong_count() > 0);
        sessions.rasters.insert(id, Arc::downgrade(&terrain));
    }
    json_reply(json!({"ok": true, "session": header.session}))
}

fn settlement_reply(input: Value, state: &Session) -> ApiResult<Reply> {
    let terrain = state
        .settlements
        .as_ref()
        // Coded: the client re-uploads its last raster and retries once (engine restart, eviction).
        .ok_or("[raster_missing] Generate the terrain before settlement sites and roads.")?;
    let seed = input["seed"].as_str().ok_or("Graine absente.")?;
    let mut sites = input
        .get("sites")
        .map(value::<Vec<settlements::roads::RoadSite>>)
        .transpose()?
        .unwrap_or_default();
    let mut placed = Value::Null;
    if let Some(config) = input.get("place").filter(|config| !config.is_null()) {
        let started = Instant::now();
        let result = terrain.place(seed, &value(config)?)?;
        sites = result.road_sites();
        placed = serde_json::to_value(result).map_err(|e| e.to_string())?;
        placed["ms"] = json!(millis(started));
    }
    let mut roads = Value::Null;
    if let Some(config) = input.get("roads").filter(|config| !config.is_null()) {
        let started = Instant::now();
        roads = serde_json::to_value(terrain.roads(seed, &sites, &value(config)?)?)
            .map_err(|e| e.to_string())?;
        roads["ms"] = json!(millis(started));
    }
    let mut result = json!({"id": input["id"], "roads": roads});
    if !placed.is_null() {
        result["settlements"] = placed;
    }
    if input["resources"].as_bool() == Some(true) {
        // Compact resource payload (resources/export.rs), computed once per terrain.
        result["resources"] = serde_json::to_value(terrain.resources().payload()).map_err(|e| e.to_string())?;
    }
    if input["soil"].as_bool() == Some(true) {
        if let Some(soil) = terrain.cached_soil() {
            result["soil"] = serde_json::to_value(soil).map_err(|e| e.to_string())?;
        }
    }
    json_reply(result)
}

/// Groups of a `builtCapacity` pack: reconciliation changes allocations, floor
/// needs, adjacency and environment; the shells travel in the header.
const BUILT_CAPACITY_GROUPS: &[&str] = &["allocations", "floorNeed", "adjacency", "environment"];

/// Serialize the generated partitions once and parse the text back: that decimal
/// boundary defines the values every later stage reads (and the WASM path reads
/// the same). Generated geometry is dropped before reparsing and the text before
/// the caller builds anything else; no whole-partition Value tree is made.
fn normalise_and_retain(
    layouts: Arc<Vec<urban::Layout>>,
    partitions: Vec<urban::Partition>,
    retained: &mut RetainedUrban,
) -> ApiResult<Arc<Vec<urban::Partition>>> {
    let text = serde_json::to_vec(&partitions).map_err(|e| e.to_string())?;
    drop(partitions);
    let partitions: Arc<Vec<urban::Partition>> = Arc::new(decode(&text)?);
    drop(text);
    retained.retain_partitions(layouts, Arc::clone(&partitions))?;
    Ok(partitions)
}

/// A `magna-city-parcels` pack as an octet-stream reply. `envelope` members
/// (`id`, `ms`, `urbanSource`) are copied into the pack header.
fn parcel_pack_reply(
    partitions: &[urban::Partition],
    groups: Option<&[&str]>,
    envelope: &Value,
) -> ApiResult<Reply> {
    Ok(Reply {
        kind: "application/octet-stream",
        body: urban::parcel_pack::pack(partitions, groups, envelope)?,
    })
}

/// Normalise and retain the partitions, then reply with a pack of the retained
/// snapshot; its header carries `id`, `urbanSource` and `ms`.
#[allow(clippy::too_many_arguments)]
fn retained_parcels_reply(
    id: &Value,
    session: &str,
    layouts: Arc<Vec<urban::Layout>>,
    partitions: Vec<urban::Partition>,
    retained: &mut RetainedUrban,
    started: Instant,
    groups: Option<&[&str]>,
) -> ApiResult<Reply> {
    let partitions = normalise_and_retain(layouts, partitions, retained)?;
    let source = retained.source(session)?;
    let envelope = json!({"id": id, "urbanSource": source, "ms": millis(started)});
    parcel_pack_reply(&partitions, groups, &envelope)
}

/// The retained partitions named by `keys` (retained order), or all of them.
fn selected_partitions<'a>(
    layouts: &[urban::Layout],
    partitions: &'a [urban::Partition],
    keys: Option<&[String]>,
) -> ApiResult<Vec<&'a urban::Partition>> {
    Ok(match keys {
        Some(keys) => selected_partition_indices(layouts, partitions, keys)?
            .into_iter()
            .map(|index| &partitions[index])
            .collect(),
        None => partitions.iter().collect(),
    })
}

fn selected_partition_indices(
    layouts: &[urban::Layout],
    partitions: &[urban::Partition],
    keys: &[String],
) -> ApiResult<Vec<usize>> {
    let selected: HashSet<&str> = keys.iter().map(String::as_str).collect();
    if selected.len() != keys.len() {
        return Err("[urban_source_keys] Duplicate selected layout key.".into());
    }
    let known: HashSet<&str> = layouts.iter().map(|layout| layout.key.as_str()).collect();
    if selected.iter().any(|key| !known.contains(key)) {
        return Err("[urban_source_keys] Unknown selected layout key.".into());
    }
    let mut missing = selected.clone();
    let indices = partitions
        .iter()
        .enumerate()
        .filter_map(|(index, partition)| {
            if selected.contains(partition.key.as_str()) {
                missing.remove(partition.key.as_str());
                Some(index)
            } else {
                None
            }
        })
        .collect();
    if !missing.is_empty() {
        return Err("[urban_source_keys] Selected layout has no retained partition.".into());
    }
    Ok(indices)
}

fn urban_reply(input: Value, state: &mut Session, session: &str) -> ApiResult<Reply> {
    if input["kind"] == "buildingSite" {
        let source: UrbanSourceHandle = value(&input["source"])?;
        let seed = input["seed"].as_str().ok_or("Graine absente.")?;
        let culture = input
            .get("architectureCulture")
            .map(value::<String>)
            .transpose()?;
        let snapshot = state.urban.validate_source(session, &source)?;
        let keys: Option<Vec<String>> = input.get("keys").map(value).transpose()?;
        let selected = if let Some(keys) = keys {
            selected_partition_indices(snapshot.layouts, snapshot.partitions, &keys)?
        } else {
            (0..snapshot.partitions.len()).collect()
        };
        let offset: usize = value(&input["offset"])?;
        let max_bytes: usize = value(&input["maxBytes"])?;
        let expected_id = input["expectedId"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 1024)
            .ok_or("[urban_site_identity] Invalid original building site ID.")?;
        let terrain = state
            .settlements
            .as_ref()
            .ok_or("Missing retained terrain for buildings")?;
        let started = Instant::now();
        let (placement_request, total) = state.urban.read_building_site(
            session,
            &source,
            &selected,
            seed,
            culture.as_deref(),
            terrain,
            offset,
            expected_id,
            max_bytes,
        )?;
        #[derive(Serialize)]
        #[serde(rename_all = "camelCase")]
        struct SiteReply {
            placement_request: Value,
            offset: usize,
            total: usize,
            ms: f64,
        }
        return json_reply(SiteReply {
            placement_request,
            offset,
            total,
            ms: millis(started),
        });
    }
    if input["kind"] == "buildingSitesBegin" {
        let source: UrbanSourceHandle = value(&input["source"])?;
        let seed = input["seed"].as_str().ok_or("Graine absente.")?;
        let culture = input
            .get("architectureCulture")
            .map(value::<String>)
            .transpose()?;
        let snapshot = state.urban.validate_source(session, &source)?;
        let keys: Option<Vec<String>> = input.get("keys").map(value).transpose()?;
        let selected = if let Some(keys) = keys {
            selected_partition_indices(snapshot.layouts, snapshot.partitions, &keys)?
        } else {
            (0..snapshot.partitions.len()).collect()
        };
        if state.settlements.is_none() {
            return Err("Missing retained terrain for buildings".into());
        }
        return json_reply(state.urban.begin_building_sites(
            session,
            &source,
            &selected,
            seed,
            culture.as_deref(),
        )?);
    }
    if input["kind"] == "buildingSitesPage" {
        // These values are fixed by begin. Never silently swap seed, culture or
        // selection while continuing an occupation stream.
        if ["seed", "architectureCulture", "keys"]
            .iter()
            .any(|key| input.get(key).is_some())
        {
            return Err("[urban_sites_query] Page query is fixed by buildingSitesBegin.".into());
        }
        let source: UrbanSourceHandle = value(&input["source"])?;
        let source_id = input["sourceId"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 128)
            .ok_or("[urban_sites_query] Invalid building sites sourceId.")?;
        let offset: usize = value(&input["offset"])?;
        let limit: usize = value(&input["limit"])?;
        let max_bytes: usize = value(&input["maxBytes"])?;
        let terrain = state
            .settlements
            .as_ref()
            .ok_or("Missing retained terrain for buildings")?;
        let started = Instant::now();
        let page = state.urban.page_building_sites(
            session, &source, source_id, terrain, offset, limit, max_bytes,
        )?;
        // Requests were serialised once while budgeting; splice those bytes.
        let total_raw: usize = page.raw.iter().map(|r| r.len() + 1).sum();
        let mut body = Vec::with_capacity(total_raw + 128);
        body.extend_from_slice(b"{\"placementRequests\":[");
        for (i, raw) in page.raw.iter().enumerate() {
            if i > 0 {
                body.push(b',');
            }
            body.extend_from_slice(raw);
        }
        body.extend_from_slice(format!(
            "],\"offset\":{},\"next\":{},\"total\":{}",
            page.offset, page.next, page.total
        ).as_bytes());
        if let Some(required) = page.required_bytes {
            body.extend_from_slice(format!(",\"requiredBytes\":{required}").as_bytes());
        }
        body.extend_from_slice(b",\"ms\":");
        serde_json::to_writer(&mut body, &millis(started)).map_err(|e| e.to_string())?;
        body.push(b'}');
        return Ok(Reply {
            kind: "application/json",
            body,
        });
    }
    if input["kind"] == "buildingSiteVisuals" {
        // Display projection of every building site of the retained snapshot (binary);
        // the complete requests stay here and are read one by one (`buildingSite`).
        let source: UrbanSourceHandle = value(&input["source"])?;
        let seed = input["seed"].as_str().ok_or("Graine absente.")?;
        let culture = input["architectureCulture"].as_str();
        // `version` 2 (capability urban.site-visuals-v2): per-site programme texts
        // without the fields no display reads; absent = version 1 for older pages.
        let version = match input.get("version").map(Value::as_u64) {
            None => 1,
            Some(Some(v @ (1 | 2))) => v as u32,
            Some(_) => return Err("Unsupported building site visuals version.".into()),
        };
        let terrain = state
            .settlements
            .as_ref()
            .ok_or("Missing retained terrain for buildings")?;
        let snapshot = state.urban.validate_source(session, &source)?;
        let origin = snapshot
            .layouts
            .first()
            .map_or(urban::Point { x: 0.0, y: 0.0 }, |layout| layout.center);
        // Requests are reduced to display rows as they are generated: the whole
        // town's request trees are never held at once.
        let blocks = input.get("blocks").map(value).transpose()?;
        let body = terrain.urban_building_site_display(
            seed,
            snapshot.layouts,
            snapshot.partitions,
            culture,
            origin,
            version,
            blocks.as_ref(),
        )?;
        return Ok(Reply {
            kind: "application/octet-stream",
            body,
        });
    }
    if input["kind"] == "displayBuffers" {
        let source: UrbanSourceHandle = value(&input["source"])?;
        let snapshot = state.urban.validate_source(session, &source)?;
        let ids = input
            .get("ids")
            .map(value::<bool>)
            .transpose()?
            .unwrap_or(false);
        let keys: Option<Vec<String>> = input.get("keys").map(value).transpose()?;
        let (layouts, partitions): (Vec<&urban::Layout>, Vec<&urban::Partition>) =
            if let Some(keys) = keys {
                let indices =
                    selected_partition_indices(snapshot.layouts, snapshot.partitions, &keys)?;
                let selected: HashSet<&str> = keys.iter().map(String::as_str).collect();
                (
                    snapshot
                        .layouts
                        .iter()
                        .filter(|layout| selected.contains(layout.key.as_str()))
                        .collect(),
                    indices
                        .into_iter()
                        .map(|index| &snapshot.partitions[index])
                        .collect(),
                )
            } else {
                (
                    snapshot.layouts.iter().collect(),
                    snapshot.partitions.iter().collect(),
                )
            };
        return Ok(Reply {
            kind: "application/octet-stream",
            body: urban::display::display_buffers_refs(&layouts, &partitions, ids),
        });
    }
    if input["kind"] == "parcelPack" {
        // The retained partitions as a pack, optionally a few cities and groups.
        let source: UrbanSourceHandle = value(&input["source"])?;
        let snapshot = state.urban.validate_source(session, &source)?;
        let keys: Option<Vec<String>> = input.get("keys").map(value).transpose()?;
        let groups: Option<Vec<String>> = input.get("groups").map(value).transpose()?;
        let groups: Option<Vec<&str>> =
            groups.as_ref().map(|groups| groups.iter().map(String::as_str).collect());
        let envelope = json!({"id": input["id"], "urbanSource": source});
        return match keys {
            Some(keys) => {
                let selected: Vec<urban::Partition> =
                    selected_partitions(snapshot.layouts, snapshot.partitions, Some(keys.as_slice()))?
                        .into_iter()
                        .cloned()
                        .collect();
                parcel_pack_reply(&selected, groups.as_deref(), &envelope)
            }
            None => parcel_pack_reply(snapshot.partitions, groups.as_deref(), &envelope),
        };
    }
    if input["kind"] == "parcelRecord" {
        // One parcel with its allocations, adjacency and environment, exact serde
        // of the retained records.
        let source: UrbanSourceHandle = value(&input["source"])?;
        let snapshot = state.urban.validate_source(session, &source)?;
        let key: String = value(&input["key"])?;
        let index: usize = value(&input["index"])?;
        let partition = selected_partitions(
            snapshot.layouts,
            snapshot.partitions,
            Some(std::slice::from_ref(&key)),
        )?
        .into_iter()
        .next()
        .ok_or("[urban_source_keys] Selected layout has no retained partition.")?;
        if index >= partition.parcels.len() {
            return Err("[urban_parcel_index] Parcel index is outside the selected partition.".into());
        }
        return json_reply(urban::parcel_pack::record(partition, index)?);
    }
    // `retained: true` continues the session's chain: the programme reads the
    // parcels' layouts and partitions kept here instead of a JSON upload.
    // `builtCapacity` with a `source` reconciles the snapshot that handle names;
    // it is read before the invalidation below.
    let continued = if input["kind"] == "programme" && input["retained"] == true {
        Some(state.urban.current().ok_or(
            "[urban_source_invalid] No retained parcels for the programme: regenerate the parcels.",
        )?)
    } else if input["kind"] == "builtCapacity" && input.get("source").is_some() {
        let source: UrbanSourceHandle = value(&input["source"])?;
        let snapshot = state.urban.validate_source(session, &source)?;
        Some((Arc::clone(snapshot.layouts), Arc::clone(snapshot.partitions)))
    } else {
        None
    };
    // Invalidate before parsing generation arguments, so a failed replacement
    // cannot leave a previously issued handle silently pointing at old data.
    match input["kind"].as_str() {
        Some("quarters") => {
            state.layouts = None;
            state.urban.invalidate_layouts();
        }
        Some("parcels" | "programme" | "builtCapacity") => state.urban.invalidate_partitions(),
        _ => {}
    }
    let seed = input["seed"].as_str().ok_or("Graine absente.")?;
    let started = Instant::now();
    if input["kind"] == "quarters" {
        let terrain = state
            .settlements
            .as_ref()
            .ok_or("[raster_missing] Generate the terrain before the quarters.")?;
        let sites = input
            .get("sites")
            .map(value::<Vec<urban::Site>>)
            .transpose()?
            .unwrap_or_default();
        let roads = input
            .get("roads")
            .map(value::<Vec<urban::Street>>)
            .transpose()?
            .unwrap_or_default();
        let config: urban::LayoutConfig = value(&input["layoutConfig"])?;
        let layouts = terrain.urban_quarters(seed, &sites, &config, &roads)?;
        let ms = millis(started);
        // Reparse serialized decimal coordinates, as the WASM parcel boundary does.
        // Deserializing Value directly retains native f64 bits and can change cuts.
        // One serialisation, written straight from the layouts (no Value tree),
        // serves both the reparse and the reply.
        let mut body = b"{\"id\":".to_vec();
        serde_json::to_writer(&mut body, &input["id"]).map_err(|e| e.to_string())?;
        body.extend_from_slice(b",\"layouts\":");
        let begin = body.len();
        serde_json::to_writer(&mut body, &layouts).map_err(|e| e.to_string())?;
        let end = body.len();
        drop(layouts);
        body.extend_from_slice(b",\"ms\":");
        serde_json::to_writer(&mut body, &ms).map_err(|e| e.to_string())?;
        body.push(b'}');
        let retained = Arc::new(decode(&body[begin..end])?);
        state.urban.retain_layouts(Arc::clone(&retained))?;
        state.layouts = Some((input["id"].as_u64().ok_or("ID invalide.")?, retained));
        Ok(Reply {
            kind: "application/json",
            body,
        })
    } else if input["kind"] == "parcels" {
        if state.settlements.is_none() {
            return Err("[raster_missing] Generate the terrain before the quarters.".into());
        }
        let explicit: Option<Vec<urban::Layout>> = input.get("layouts").map(value).transpose()?;
        let layouts = match explicit {
            Some(layouts) => Arc::new(layouts),
            None if input.get("layoutsId").is_none() => Arc::new(Vec::new()),
            None => Arc::clone(
                &state
                    .layouts
                    .as_ref()
                    .filter(|(id, _)| Some(*id) == input["layoutsId"].as_u64())
                    .ok_or("Le plan a changÃƒÆ’Ã‚Â©. RÃƒÆ’Ã‚Â©gÃƒÆ’Ã‚Â©nÃƒÆ’Ã‚Â©rez les quartiers avant les parcelles.")?
                    .1,
            ),
        };
        let config: urban::ParcelConfig = value(&input["parcelConfig"])?;
        let partitions = urban::generate_parcels(seed, &layouts, &config)?;
        // `reply: "handle"`: the programme follows on the retained parcels, so
        // the caller needs only the source handle, not the whole cadastre.
        if input["reply"] == "handle" {
            drop(normalise_and_retain(layouts, partitions, &mut state.urban)?);
            let source = state.urban.source(session)?;
            return json_reply(json!({"id": input["id"], "urbanSource": source, "ms": millis(started)}));
        }
        retained_parcels_reply(
            &input["id"],
            session,
            layouts,
            partitions,
            &mut state.urban,
            started,
            None,
        )
    } else if input["kind"] == "buildingSites" {
        let terrain = state
            .settlements
            .as_ref()
            .ok_or("Missing retained terrain for buildings")?;
        let culture = input["architectureCulture"].as_str();
        let output = if let Some(source) = input.get("source") {
            let source: UrbanSourceHandle = value(source)?;
            let snapshot = state.urban.validate_source(session, &source)?;
            if let Some(keys) = input.get("keys") {
                let keys: Vec<String> = value(keys)?;
                let indices =
                    selected_partition_indices(snapshot.layouts, snapshot.partitions, &keys)?;
                if indices.len() == snapshot.partitions.len() {
                    terrain.urban_building_sites_with_culture(
                        seed,
                        snapshot.layouts,
                        snapshot.partitions,
                        culture,
                    )?
                } else {
                    let mut output = Vec::new();
                    // Native sites are independently derived per partition and site
                    // identity. Iterate the retained order, never the caller's keys.
                    for index in indices {
                        output.extend(terrain.urban_building_sites_with_culture(
                            seed,
                            snapshot.layouts,
                            std::slice::from_ref(&snapshot.partitions[index]),
                            culture,
                        )?);
                    }
                    output
                }
            } else {
                terrain.urban_building_sites_with_culture(
                    seed,
                    snapshot.layouts,
                    snapshot.partitions,
                    culture,
                )?
            }
        } else {
            if input.get("keys").is_some() {
                return Err("[urban_source_keys] Selected keys require a retained source.".into());
            }
            let layouts: Vec<urban::Layout> = value(&input["layouts"])?;
            let partitions: Vec<urban::Partition> = value(&input["partitions"])?;
            terrain.urban_building_sites_with_culture(seed, &layouts, &partitions, culture)?
        };
        product_reply(&input["id"], "placementRequests", &output, started)
    } else if input["kind"] == "builtCapacity" {
        let scene: urban::programme::BuiltScene = value(&input["scene"])?;
        let groups = Some(BUILT_CAPACITY_GROUPS);
        match continued {
            // Reconciled from the retained snapshot and retained in its place
            // (same layouts), like the programme: later reads use the new handle.
            Some((layouts, partitions)) => {
                let output = urban::programme::reconcile_built(&partitions, &scene)?;
                drop(partitions);
                retained_parcels_reply(
                    &input["id"],
                    session,
                    layouts,
                    output,
                    &mut state.urban,
                    started,
                    groups,
                )
            }
            // Uploaded partitions: nothing is retained, the header has no `urbanSource`.
            None => {
                let partitions: Vec<urban::Partition> = value(&input["partitions"])?;
                let output = urban::programme::reconcile_built(&partitions, &scene)?;
                drop(partitions);
                let envelope = json!({"id": input["id"], "ms": millis(started)});
                parcel_pack_reply(&output, groups, &envelope)
            }
        }
    } else if input["kind"] == "programme" {
        let (layouts, partitions) = match continued {
            Some(pair) => pair,
            None => (
                Arc::new(value::<Vec<urban::Layout>>(&input["layouts"])?),
                Arc::new(value::<Vec<urban::Partition>>(&input["partitions"])?),
            ),
        };
        let output = urban::programme::reallocate(&layouts, &partitions)?;
        drop(partitions);
        // Retained like the parcels: building sites then read them through the source handle.
        retained_parcels_reply(&input["id"], session, layouts, output, &mut state.urban, started, None)
    } else {
        Err("ÃƒÆ’Ã¢â‚¬Â°tape urbaine inconnue.".into())
    }
}

fn houses_reply(path: &str, body: &[u8]) -> ApiResult<Reply> {
    let result = (|| -> ApiResult<Value> {
        match path {
            "/houses/catalogue" => Ok(
                json!({"catalogue": catalogue::catalogue()?, "inventory": catalogue::source_inventory()?}),
            ),
            "/houses/preflight" => {
                let config: HouseConfig = decode(body)?;
                serde_json::to_value(magna_urbis_houses::preflight(config)?)
                    .map_err(|e| e.to_string())
            }
            "/houses/placement" => {
                let input = decode(body)?;
                serde_json::to_value(magna_urbis_houses::placement::place_batch(input)?)
                    .map_err(|e| e.to_string())
            }
            "/houses/plans" => {
                let input = decode(body)?;
                serde_json::to_value(magna_urbis_houses::plans::plan_batch(input)?)
                    .map_err(|e| e.to_string())
            }
            "/houses/plan-parent-batch" => {
                if body.len()>32*1024*1024{return Err("Native parent input exceeds32MiB".into());}
                let input=magna_urbis_houses::plans::assembly::transport::parse_parent_batch_request(body)?;
                serde_json::to_value(magna_urbis_houses::plans::parent_batch::plan_parent_batch(input)?).map_err(|e|e.to_string())
            }
            "/houses/unpack-parent" => {
                if body.len()>32*1024*1024{return Err("Native parent input exceeds32MiB".into());}
                let input=magna_urbis_houses::plans::assembly::transport::parse_parent_archive(body)?;
                serde_json::to_value(magna_urbis_houses::plans::parent_batch::unpack_parent(input)?).map_err(|e|e.to_string())
            }
            "/houses/realize-parent" => {
                if body.len()>32*1024*1024{return Err("Native parent input exceeds32MiB".into());}
                let input=magna_urbis_houses::plans::assembly::transport::parse_parent_realize_request(body)?;
                serde_json::to_value(magna_urbis_houses::plans::parent_batch::realize_parent(input)?).map_err(|e|e.to_string())
            }
            "/houses/unpack-parent-batch" => {
                if body.len()>32*1024*1024{return Err("Native parent input exceeds32MiB".into());}
                let input=magna_urbis_houses::plans::assembly::transport::parse_parent_unpack_batch_request(body)?;
                serde_json::to_value(magna_urbis_houses::plans::parent_batch::unpack_parent_batch(input)?).map_err(|e|e.to_string())
            }
            "/houses/native-assembly-capability" => Ok(json!(magna_urbis_houses::plans::assembly::ASSEMBLY_CAPABILITY)),
            "/houses/assemble-pair" => {
                if body.len()>32*1024*1024{return Err("Native assembly input exceeds 32 MiB".into());}
                let input=magna_urbis_houses::plans::assembly::transport::parse_pair_request(body)?;
                serde_json::to_value(magna_urbis_houses::plans::assembly::assemble_pair(input)?).map_err(|e|e.to_string())
            }
            "/houses/unpack-assembly" => {
                if body.len()>32*1024*1024{return Err("Native assembly archive exceeds 32 MiB".into());}
                let input=magna_urbis_houses::plans::assembly::transport::parse_archive(body)?;
                serde_json::to_value(magna_urbis_houses::plans::assembly::unpack_assembly(input)?).map_err(|e|e.to_string())
            }
            "/houses/realize-assembly" => {
                if body.len()>32*1024*1024{return Err("Native assembly archive exceeds 32 MiB".into());}
                let input=magna_urbis_houses::plans::assembly::transport::parse_realize_request(body)?;
                serde_json::to_value(magna_urbis_houses::plans::assembly::realize_assembly(input)?).map_err(|e|e.to_string())
            }
            "/houses/realize-plan" => {
                let input = decode(body)?;
                serde_json::to_value(magna_urbis_houses::plans::realize_plan(input)?)
                    .map_err(|e| e.to_string())
            }
            "/houses/style-index" => {
                serde_json::to_value(magna_urbis_houses::style_index::style_index()?)
                    .map_err(|e| e.to_string())
            }
            "/houses/profiles" => {
                serde_json::to_value(magna_urbis_houses::placement::admissibility_profiles()?)
                    .map_err(|e| e.to_string())
            }
            "/houses/enrich" => {
                let input = decode(body)?;
                serde_json::to_value(magna_urbis_houses::placement::enrich_placement(input)?)
                    .map_err(|e| e.to_string())
            }
            "/houses/generate" => {
                let config: HouseConfig = decode(body)?;
                magna_urbis_houses::preflight(config.clone())?;
                serde_json::to_value(magna_urbis_houses::generate_batch(config)?)
                    .map_err(|e| e.to_string())
            }
            _ => Err("OpÃƒÆ’Ã‚Â©ration maisons inconnue.".into()),
        }
    })();
    match result {
        Ok(data) => {
            let reply=json_reply(json!({"ok": true, "data": data}))?;
            if (path.ends_with("assembly") || path=="/houses/assemble-pair" || matches!(path,"/houses/plan-parent-batch"|"/houses/unpack-parent"|"/houses/realize-parent"|"/houses/unpack-parent-batch")) && reply.body.len()>64*1024*1024 {
                return json_reply(json!({"ok":false,"error":{"code":"output_budget","field":null,"message":"Native assembly response exceeds 64 MiB"}}));
            }
            Ok(reply)
        },
        Err(message) => json_reply(
            json!({"ok": false, "error": {"code": "native_error", "field": null, "message": message}}),
        ),
    }
}

// Catch while the session guard is still held: unwinding past it poisons the
// mutex and leaves both this request and later retained-source reads unusable.
fn urban_guard<T>(state: &mut Session, work: impl FnOnce(&mut Session) -> ApiResult<T>) -> ApiResult<T> {
    match std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| work(state))) {
        Ok(result) => result,
        Err(panic) => {
            state.layouts = None;
            state.urban.invalidate_layouts();
            let message = panic.downcast_ref::<String>().map(String::as_str)
                .or_else(|| panic.downcast_ref::<&str>().copied()).unwrap_or("unknown panic");
            eprintln!("[urban_panic] {message}");
            Err("[urban_panic] Urban generation failed; regenerate the urban plan.".into())
        }
    }
}

thread_local! { static CLIENT_PROBE: std::cell::RefCell<Option<TcpStream>> = const { std::cell::RefCell::new(None) }; }
/// True when the peer already closed the connection (non-blocking peek sees EOF or a reset).
fn client_gone() -> bool {
    CLIENT_PROBE.with(|probe| probe.borrow().as_ref().is_some_and(socket_gone))
}

fn socket_gone(stream: &TcpStream) -> bool {
    if stream.set_nonblocking(true).is_err() { return false; }
    let mut byte = [0u8; 1];
    let gone = match stream.peek(&mut byte) {
        Ok(0) => true,
        Ok(_) => false,
        Err(e) => !matches!(e.kind(), std::io::ErrorKind::WouldBlock | std::io::ErrorKind::Interrupted),
    };
    let _ = stream.set_nonblocking(false);
    gone
}
/// Identity of this engine binary (package version, executable size and modification time): the page
/// keys its retained stage results with it, so a rebuilt and redeployed engine is asked again instead
/// of the page reusing what the previous binary produced. Read once per process.
fn engine_build() -> &'static str {
    static BUILD: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    BUILD.get_or_init(|| {
        let stamp = std::env::current_exe().and_then(std::fs::metadata).ok().map(|meta| {
            let modified = meta.modified().ok()
                .and_then(|time| time.duration_since(std::time::UNIX_EPOCH).ok())
                .map_or(0, |since| since.as_millis());
            format!("{}-{modified}", meta.len())
        }).unwrap_or_else(|| "unknown".to_string());
        format!("{}+{stamp}", env!("CARGO_PKG_VERSION"))
    })
}
pub(crate) fn dispatch(path: &str, body: &[u8], sessions: &Mutex<Sessions>) -> ApiResult<Reply> {
    if path == "/status" {
        return json_reply(
            json!({"ok": true, "service": "magna-urbis-local", "backend": "rust-native", "version": 1, "build": engine_build(),
                "capabilities": ["landuse.stage-v1", "terrain.water-v1", "terrain.relief-session-v1", "site.choose-v1", "terrain.forest-v1", "urban.programme", "urban.programme-functions-v1", "urban.building-sites", "urban.building-site-pages", "urban.building-site-read", "urban.built-capacity", "urban.architecture-culture", "urban.house-mix", "urban.retained-source", "urban.display-buffers", "urban.parcel-pack-v1", "urban.site-visuals-v2",
                    "houses.placement", "houses.profiles", "houses.enrich", "houses.config-template", "houses.workshop-template", "houses.parcel-fit", "houses.compact-plans", "houses.style-index", "houses.native-minimum-candidates-v1", "houses.functional-choices-v1", "houses.native-assembly-pair-1", "houses.native-assembly-std-json-v1", "houses.native-parent-batch-1"]}),
        );
    }
    if path == "/codex/status" {
        return codex::status();
    }
    if path == "/codex/paint" {
        return codex::paint(body);
    }
    if path == "/raster" {
        return raster_upload(body, sessions);
    }
    if path == "/terrain/relief" {
        return terrain_session::handle(body, sessions);
    }
    if path == "/site/choose" {
        return site::handle(body);
    }
    if path == "/terrain/forest" {
        return forest::handle(body);
    }
    if path == "/terrain/water" { return water::handle(body); }
    if path == "/landuse" { return landuse::handle(body); }
    if path.starts_with("/houses/") {
        return houses_reply(path, body);
    }
    let input: Value = decode(body)?;
    if path == "/urban" && input["kind"] == "freePlot" {
        return json_reply(urban::free_plot::building(value(&input)?)?);
    }
    if path == "/urban" && input["kind"] != "quarters"
        && input.pointer("/layoutConfig/programme/functions").is_some_and(|value| !value.is_null()) {
        return Err("Les fonctions du lieu se règlent en régénérant les quartiers ; cette étape ne peut pas appliquer un nouveau programme de plan.".into());
    }
    let source = input
        .get("source")
        .map(value::<UrbanSourceHandle>)
        .transpose()?;
    if path == "/urban"
        && matches!(
            input["kind"].as_str(),
            Some(
                "displayBuffers" | "buildingSitesBegin" | "buildingSitesPage" | "buildingSite"
                    | "buildingSiteVisuals" | "parcelPack" | "parcelRecord"
            )
        )
        && source.is_none()
    {
        return Err("[urban_source_invalid] This urban read requires a retained source.".into());
    }
    let id = if let Some(source) = source.as_ref() {
        source.validate_shape()?;
        if path != "/urban"
            || !matches!(
                input["kind"].as_str(),
                Some(
                    "buildingSites"
                        | "buildingSiteVisuals"
                        | "displayBuffers"
                        | "buildingSitesBegin"
                        | "buildingSitesPage"
                        | "buildingSite"
                        | "builtCapacity"
                        | "parcelPack"
                        | "parcelRecord"
                )
            )
        {
            return Err("[urban_source_invalid] Unsupported retained urban read kind.".into());
        }
        if ["layouts", "partitions", "raster", "layoutsId"]
            .iter()
            .any(|key| input.get(key).is_some())
        {
            return Err(
                "[urban_source_invalid] Use either a retained source or explicit geometry.".into(),
            );
        }
        if input
            .get("session")
            .is_some_and(|session| session.as_str() != Some(source.session.as_str()))
        {
            return Err("[urban_source_invalid] Session does not match retained source.".into());
        }
        source.session.clone()
    } else {
        input["session"].as_str().ok_or("Session absente.")?.into()
    };
    if path == "/release" {
        sessions
            .lock()
            .map_err(|_| "Sessions indisponibles.")?
            .entries
            .remove(&id);
        return json_reply(json!({"ok": true}));
    }
    let session = {
        let mut sessions = sessions.lock().map_err(|_| "Sessions indisponibles.")?;
        if source.is_some() {
            sessions.existing(&id)?
        } else {
            sessions.get(&id)?
        }
    };
    let mut state = session.lock().map_err(|_| "Session indisponible.")?;
    // Requests queue on the session lock while a long job runs; a client that timed out and
    // closed its socket meanwhile must not start (and keep computing) its abandoned job.
    if path != "/release" && client_gone() {
        return Err("[client_gone] Client disconnected before the job started.".into());
    }
    match path {
        "/terrain/stage" => {
            if input["command"]=="cancel" {state.terrain_pipeline=None;return json_reply(json!({"released":true}));}
            if input["command"]=="start" {
                let parameters:Vec<f32>=value(&input["parameters"])?;let surface:Vec<f32>=value(&input["surface"])?;let flags:Vec<u32>=value(&input["flags"])?;
                state.terrain_pipeline=Some(magna_urbis_core::TerrainPipeline::new(input["seed"].as_str().ok_or("Missing terrain seed")?,&parameters,&surface,&flags)?);
                if input["stepSeeds"].is_object() { state.terrain_pipeline.as_mut().unwrap().set_step_seeds(&input["stepSeeds"].to_string())?; }
                return json_reply(json!({"ready":true,"stepSeeds":true}));
            }
            let pipeline=state.terrain_pipeline.as_mut().ok_or("Missing retained terrain pipeline")?;
            let checkpoint=input["checkpoint"].as_u64().or_else(||input["stage"].as_u64()).filter(|&s|s<=8).ok_or("Invalid terrain checkpoint")? as usize;
            if input["command"]=="restore" {
                let parameters:Vec<f32>=value(&input["parameters"])?;let surface:Vec<f32>=value(&input["surface"])?;let flags:Vec<u32>=value(&input["flags"])?;
                pipeline.restore(checkpoint,&parameters,&surface,&flags)?;
                if input["stepSeeds"].is_object() { pipeline.set_step_seeds(&input["stepSeeds"].to_string())?; }
                return json_reply(json!({"ready":true,"stepSeeds":true}));
            }
            if input["command"]=="preview" {
                let height=pipeline.checkpoint_height(checkpoint)?;
                let mut body=Vec::with_capacity(height.len()*4);extend_f32_le(&mut body,&height);
                return Ok(Reply{kind:"application/octet-stream",body});
            }
            if input["command"]=="coast" {
                pipeline.cut_coast(input["mask"].as_u64().filter(|&m|m<=255).ok_or("Invalid coast mask")? as u32,input["mode"].as_str().ok_or("Missing coast mode")?, serde_json::from_value(input.get("coastProfile").cloned().unwrap_or_else(|| json!({}))).map_err(|e|e.to_string())?)?;
                pipeline.checkpoint(checkpoint)?;
                let height=if input["preview"]==true {pipeline.height()}else{Vec::new()};
                let mut body=Vec::with_capacity(height.len()*4);extend_f32_le(&mut body,&height);
                return Ok(Reply{kind:"application/octet-stream",body});
            }
            let stage=input["stage"].as_u64().filter(|&s|s<8).ok_or("Invalid terrain stage")? as u32;
            pipeline.advance(stage)?;
            pipeline.checkpoint(checkpoint)?;
            let height=if input["preview"]==true {pipeline.height()}else{Vec::new()};
            let mut body=Vec::with_capacity(height.len()*4);extend_f32_le(&mut body,&height);
            Ok(Reply{kind:"application/octet-stream",body})
        },
        "/terrain" => terrain_reply(value(&input)?, &mut state),
        "/settlements" => settlement_reply(input, &state),
        "/urban" => urban_guard(&mut state, |state| urban_reply(input, state, &id)),
        _ => Err("Point dÃƒÂ¢Ã¢â€šÂ¬Ã¢â€žÂ¢entrÃƒÆ’Ã‚Â©e local inconnu.".into()),
    }
}

fn local_origin(origin: &str) -> bool {
    if matches!(
        origin,
        "null" | "tauri://localhost" | "https://tauri.localhost" | "http://tauri.localhost"
    ) {
        return true;
    }
    origin
        .strip_prefix("http://")
        .or_else(|| origin.strip_prefix("https://"))
        .is_some_and(|host| {
            host == "localhost"
                || host.starts_with("localhost:")
                || host == "127.0.0.1"
                || host.starts_with("127.0.0.1:")
                || host == "[::1]"
                || host.starts_with("[::1]:")
        })
}
/// Idle time a kept-alive connection waits for its next request before the server closes it.
const IDLE_TIMEOUT: Duration = Duration::from_secs(120);
/// One write per response: status line, headers and body leave together, so a kept-alive socket
/// never stalls its tail segment on Nagle + the peer's delayed ACK.
fn respond_with(
    stream: &mut TcpStream,
    status: &str,
    origin: &str,
    reply: Reply,
    keep_alive: bool,
) -> std::io::Result<()> {
    let mut head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {}\r\nContent-Length: {}\r\nCache-Control: no-store\r\n",
        reply.kind,
        reply.body.len()
    );
    if keep_alive {
        head.push_str(&format!("Connection: keep-alive\r\nKeep-Alive: timeout={}\r\n", IDLE_TIMEOUT.as_secs()));
    } else {
        head.push_str("Connection: close\r\n");
    }
    if !origin.is_empty() {
        head.push_str(&format!(
            "Access-Control-Allow-Origin: {origin}\r\nVary: Origin\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type\r\nAccess-Control-Allow-Private-Network: true\r\n"
        ));
    }
    head.push_str("\r\n");
    let mut message = head.into_bytes();
    message.extend_from_slice(&reply.body);
    stream.write_all(&message)
}
fn respond(stream: &mut TcpStream, status: &str, origin: &str, reply: Reply) -> std::io::Result<()> {
    respond_with(stream, status, origin, reply, false)
}
const MAX_NATIVE_ASSEMBLY_BODY:usize=32*1024*1024;
fn native_assembly_body_budget(path:&str,length:usize)->bool {
    !matches!(path,"/houses/assemble-pair"|"/houses/unpack-assembly"|"/houses/realize-assembly"|"/houses/native-assembly-capability"|"/houses/plan-parent-batch"|"/houses/unpack-parent"|"/houses/realize-parent"|"/houses/unpack-parent-batch")
        ||length<=MAX_NATIVE_ASSEMBLY_BODY
}
fn respond_result(stream: &mut TcpStream, origin: &str, result: ApiResult<Reply>) {
    respond_result_with(stream, origin, result, false);
}
/// True when the complete response was written.
fn respond_result_with(stream: &mut TcpStream, origin: &str, result: ApiResult<Reply>, keep_alive: bool) -> bool {
    match result {
        Ok(reply) => respond_with(stream, "200 OK", origin, reply, keep_alive).is_ok(),
        Err(error) => {
            let status = if error.starts_with("[urban_panic]") { "500 Internal Server Error" } else { "400 Bad Request" };
            match json_reply(json!({"error": error})) {
                Ok(reply) => respond_with(stream, status, origin, reply, keep_alive).is_ok(),
                Err(_) => false,
            }
        }
    }
}
/// HTTP/1.1 persistent connection: requests are served one after the other on the same socket.
/// The server must not close after every response: each server-side close leaves a TIME_WAIT
/// for (8791, client port), and Windows hands that client port out again to a new connect,
/// whose SYN then hangs against the TIME_WAIT (Chrome: net::ERR_CONNECTION_TIMED_OUT). With
/// keep-alive the browser reuses its few sockets and closes them itself.
fn handle(mut stream: TcpStream, sessions: &Mutex<Sessions>) {
    // Also the idle wait for the next request on a kept-alive connection.
    let _ = stream.set_read_timeout(Some(IDLE_TIMEOUT));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(120)));
    let _ = stream.set_nodelay(true);
    let mut bytes = Vec::with_capacity(8192);
    let mut scratch = [0; 8192];
    while handle_one(&mut stream, sessions, &mut bytes, &mut scratch) {}
}
/// Serves one request; true when the connection stays open for the next one.
fn handle_one(stream: &mut TcpStream, sessions: &Mutex<Sessions>, bytes: &mut Vec<u8>, scratch: &mut [u8; 8192]) -> bool {
    let (head_end, header) = loop {
        if let Some(end) = bytes.windows(4).position(|s| s == b"\r\n\r\n") {
            if end > 16384 {
                return false;
            }
            break (end + 4, String::from_utf8_lossy(&bytes[..end]).into_owned());
        }
        if bytes.len() > 16384 {
            return false;
        }
        match stream.read(scratch) {
            Ok(0) | Err(_) => return false,
            Ok(n) => bytes.extend_from_slice(&scratch[..n]),
        }
    };
    let mut lines = header.lines();
    let mut request = lines.next().unwrap_or("").split_whitespace();
    let method = request.next().unwrap_or("");
    let path = request.next().unwrap_or("").split('?').next().unwrap_or("");
    let mut keep_alive = request.next() == Some("HTTP/1.1");
    let mut length = 0;
    let mut origin = "";
    let mut host = "";
    for line in lines {
        if let Some((name, val)) = line.split_once(':') {
            let val = val.trim();
            if name.eq_ignore_ascii_case("content-length") {
                length = val.parse().unwrap_or(MAX_BODY + 1);
            }
            if name.eq_ignore_ascii_case("origin") {
                origin = val;
            }
            if name.eq_ignore_ascii_case("host") {
                host = val;
            }
            if name.eq_ignore_ascii_case("connection") && val.eq_ignore_ascii_case("close") {
                keep_alive = false;
            }
            // Only Content-Length bodies are framed; anything else ends the connection after this reply.
            if name.eq_ignore_ascii_case("transfer-encoding") {
                keep_alive = false;
            }
        }
    }
    let valid_host = local_origin(&format!("http://{host}"));
    let spends_quota = path == "/codex/paint" && !codex::trusted(origin);
    if (!origin.is_empty() && !local_origin(origin)) || !valid_host || spends_quota {
        let _ = respond(stream, "403 Forbidden", "", Reply { kind: "text/plain", body: b"Local clients only".to_vec() });
        return false;
    }
    // Route-specific limit BEFORE reading/allocating the complete body or
    // JSON extraction. Only the bounded header/prefetch buffer exists here.
    if !native_assembly_body_budget(path,length) {
        if let Ok(reply)=json_reply(json!({"ok":false,"error":{"code":"input_budget","field":null,"message":"Native assembly HTTP body exceeds 32 MiB"}})) {
            let _=respond(stream,"413 Payload Too Large",origin,reply);
        }
        return false;
    }
    if length > MAX_BODY || !matches!(method, "GET" | "POST" | "OPTIONS") {
        let _ = respond(stream, "400 Bad Request", origin, Reply { kind: "text/plain", body: b"Invalid request".to_vec() });
        return false;
    }
    // Read large bodies (rasters: 15 MB) straight into the buffer, reserved once: no 8 KB
    // round trips through `scratch`, no regrowth copies.
    let total = head_end + length;
    bytes.reserve(total.saturating_sub(bytes.len()));
    while bytes.len() < total {
        let start = bytes.len();
        let end = total.min(start + (4 << 20));
        bytes.resize(end, 0);
        match stream.read(&mut bytes[start..end]) {
            Ok(0) | Err(_) => return false,
            Ok(n) => bytes.truncate(start + n),
        }
    }
    let result = if method == "OPTIONS" {
        Ok(Reply { kind: "text/plain", body: vec![] })
    } else {
        CLIENT_PROBE.with(|probe| *probe.borrow_mut() = stream.try_clone().ok());
        let result = std::panic::catch_unwind(std::panic::AssertUnwindSafe(||
            dispatch(path, &bytes[head_end..head_end + length], sessions)))
            .unwrap_or_else(|panic| {
                let message = panic.downcast_ref::<String>().map(String::as_str)
                    .or_else(|| panic.downcast_ref::<&str>().copied()).unwrap_or("unknown panic");
                Err(format!("Native request panicked: {message}"))
            });
        CLIENT_PROBE.with(|probe| *probe.borrow_mut() = None);
        result
    };
    // One stderr line per urban request, per refused request and per reply the client did not take:
    // the pages drop the text of a refusal, and a reply lost on the wire shows nowhere else.
    let outcome = match &result { Ok(reply) => format!("ok, {} bytes", reply.body.len()), Err(error) => format!("refused: {error}") };
    let logged = path == "/urban" || result.is_err();
    let path_text = path.to_owned();
    // Keep only what follows this request (nothing, unless the client pipelines).
    bytes.drain(..head_end + length);
    let written = if method == "OPTIONS" {
        result.is_ok_and(|reply| respond_with(stream, "204 No Content", origin, reply, keep_alive).is_ok())
    } else {
        respond_result_with(stream, origin, result, keep_alive)
    };
    if logged || !written {
        eprintln!("[request] {path_text} {outcome}{}", if written { "" } else { ", reply not written (client gone)" });
    }
    written && keep_alive
}

/// Installs a culture pack (`magna_urbis_core::data`), or every `.json` pack of a folder in name order.
fn install_culture_packs(path: &std::path::Path) -> ApiResult<String> {
    let told = |file: &std::path::Path, e: &dyn std::fmt::Display| format!("Culture pack {}: {e}", file.display());
    let files = if path.is_dir() {
        let entries = std::fs::read_dir(path).map_err(|e| told(path, &e))?;
        let mut files: Vec<_> = entries.filter_map(|e| Some(e.ok()?.path())).filter(|p| p.extension().is_some_and(|x| x == "json")).collect();
        files.sort();
        files
    } else {
        vec![path.to_path_buf()]
    };
    let read = |file: &std::path::PathBuf| {
        let text = std::fs::read_to_string(file).map_err(|e| told(file, &e))?;
        serde_json::from_str::<Value>(&text).map_err(|e| told(file, &e))
    };
    let packs = files.iter().map(read).collect::<ApiResult<Vec<_>>>()?;
    magna_urbis_core::data::install_packs(&packs).map_err(|e| told(path, &e))?;
    Ok(files.iter().filter_map(|f| f.file_name()).map(|n| n.to_string_lossy()).collect::<Vec<_>>().join(", "))
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    // No background throttling, two logical processors left to the desktop; before any pool use.
    eprintln!("{}", magna_urbis_core::threads::configure(2));
    let mut addr: SocketAddr = std::env::var("MAGNA_LOCAL_ADDR")
        .unwrap_or_else(|_| "127.0.0.1:8791".into())
        .parse()?;
    let mut culture_packs = std::env::var_os("MAGNA_CULTURE_PACKS").map(std::path::PathBuf::from);
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--port" {
            addr.set_port(args.next().ok_or("--port requires a number")?.parse()?);
        } else if arg == "--culture-packs" {
            culture_packs = Some(args.next().ok_or("--culture-packs requires a file or a folder")?.into());
        } else {
            return Err(format!("Unknown argument: {arg}").into());
        }
    }
    if !addr.ip().is_loopback() {
        return Err("The local engine must bind to a loopback address.".into());
    }
    if let Some(path) = culture_packs {
        eprintln!("[culture packs] {}", install_culture_packs(&path)?);
    }
    let listener = TcpListener::bind(addr)?;
    println!(
        "{}",
        json!({"ready": true, "port": listener.local_addr()?.port()})
    );
    let sessions = Arc::new(Mutex::new(Sessions::default()));
    let active = Arc::new(AtomicUsize::new(0));
    // Connection slots, not compute threads: browsers hold idle kept-alive and pre-connected sockets
    // (up to IDLE_TIMEOUT), so a low cap fills with idle sockets and answers 503 to real requests.
    let concurrency = 256;
    for stream in listener.incoming() {
        let Ok(mut stream) = stream else {
            continue;
        };
        if active.fetch_add(1, Ordering::Relaxed) >= concurrency {
            active.fetch_sub(1, Ordering::Relaxed);
            let _ = stream.set_write_timeout(Some(Duration::from_secs(2)));
            let _ = respond(
                &mut stream,
                "503 Service Unavailable",
                "",
                Reply {
                    kind: "text/plain",
                    body: b"Local engine busy; retry shortly".to_vec(),
                },
            );
            continue;
        }
        let sessions = Arc::clone(&sessions);
        let active = Arc::clone(&active);
        std::thread::spawn(move || {
            // A failing request must release its slot and preserve the service.
            let _ = std::panic::catch_unwind(|| handle(stream, &sessions));
            active.fetch_sub(1, Ordering::Relaxed);
        });
    }
    Ok(())
}

#[cfg(test)]
mod native_assembly_boundary_tests {
    use super::*;
    fn request_signature(v:&Value)->std::collections::BTreeMap<String,String>{
        fn walk(v:&Value,path:&str,out:&mut std::collections::BTreeMap<String,String>){
            let scalar=match v{
                Value::Number(n) if n.is_f64()=>Some(format!("f64:{:016x}",n.as_f64().unwrap().to_bits())),
                Value::Number(n)=>Some(format!("integer:{n}")),
                Value::String(s)=>Some(format!("string:{s}")),Value::Bool(b)=>Some(format!("bool:{b}")),Value::Null=>Some("null".into()),
                Value::Array(a)=>{out.insert(path.into(),format!("array:{}",a.len()));for (i,v) in a.iter().enumerate(){walk(v,&format!("{path}/{i}"),out);}None},
                Value::Object(a)=>{out.insert(path.into(),format!("object:{}",a.len()));for (k,v) in a{walk(v,&format!("{path}/{}",k.replace('~',"~0").replace('/',"~1")),out);}None},
            };if let Some(s)=scalar{out.insert(path.into(),s);}
        }
        let mut out=std::collections::BTreeMap::new();walk(v,"",&mut out);out
    }
    #[test]
    fn native_assembly_local_capability_and_archive_gate_are_explicit(){
        let legacy:Value=decode(br#"{"x":100.00000000119209}"#).unwrap();
        assert_eq!(legacy["x"].as_f64().unwrap().to_bits(),0x40590000000147ad);
        assert!(!native_assembly_body_budget("/houses/assemble-pair",MAX_NATIVE_ASSEMBLY_BODY+1));
        assert!(native_assembly_body_budget("/houses/plans",MAX_NATIVE_ASSEMBLY_BODY+1));
        let reply=dispatch("/status",b"{}",&Mutex::new(Sessions::default())).unwrap();
        let status:Value=serde_json::from_slice(&reply.body).unwrap();
        assert!(status["build"].as_str().is_some_and(|build|build.starts_with(env!("CARGO_PKG_VERSION"))));
        assert!(status["capabilities"].as_array().unwrap().iter().any(|v|v.as_str()==Some("houses.native-assembly-pair-1")));
        assert!(status["capabilities"].as_array().unwrap().iter().any(|v|v.as_str()==Some("houses.native-assembly-std-json-v1")));
        let reply=houses_reply("/houses/native-assembly-capability",b"{}").unwrap();
        let value:Value=serde_json::from_slice(&reply.body).unwrap();
        assert_eq!(value["data"],"native-assembly-pair-1");
        let bad=br#"{"format":"old-single","sha256":"not-a-signature","payload":null}"#;
        let reply=houses_reply("/houses/unpack-assembly",bad).unwrap();
        let value:Value=serde_json::from_slice(&reply.body).unwrap();
        assert_eq!(value["ok"],false);assert!(value["data"].is_null());
    }
    #[test]
    fn native_assembly_local_public_std_positive_is_standalone(){
        // Small root-validated native records on a SYNTHETIC site; this is a
        // public protocol regression, never a Java/capacity benchmark.
        let sessions=Mutex::new(Sessions::default());
        let status:Value=serde_json::from_slice(&dispatch("/status",b"{}",&sessions).unwrap().body).unwrap();
        for cap in ["houses.native-assembly-pair-1","houses.native-assembly-std-json-v1"]{
            assert!(status["capabilities"].as_array().unwrap().iter().any(|v|v.as_str()==Some(cap)));
        }
        let bytes=include_bytes!("../../houses/tests/fixtures/native-assembly-public-input.json");
        let expected_signature:Value=serde_json::from_slice(include_bytes!("../../houses/tests/fixtures/native-assembly-public-signature.json")).unwrap();
        let parsed=magna_urbis_houses::plans::assembly::transport::parse_pair_request(bytes).unwrap();
        assert_eq!(serde_json::to_value(request_signature(&serde_json::to_value(&parsed).unwrap())).unwrap(),expected_signature);
        let reply=dispatch("/houses/assemble-pair",bytes,&sessions).unwrap();
        let result:Value=serde_json::from_slice(&reply.body).unwrap();
        assert_eq!(result["ok"],true);assert_eq!(result["data"]["outcome"],"assembled");
        let data=&result["data"];assert_eq!(data["assembly"]["members"].as_array().unwrap().len(),2);
        assert_eq!(data["assembly"]["circulation"]["branches"][1]["target"]["kind"],"member_branch_cap");
        assert!(data["assembly"]["outcome"]["housed_households"].is_null());
        assert!(data["assembly"]["outcome"]["actual_useful_m2"].is_null());
        let archive=data["archive"].clone();
        let expected:Value=serde_json::from_slice(include_bytes!("../../houses/tests/fixtures/native-assembly-public-archive.json")).unwrap();
        assert_eq!(archive,expected,"whole native authority, not a projection, must match");
        let unpack=dispatch("/houses/unpack-assembly",&serde_json::to_vec(&archive).unwrap(),&sessions).unwrap();
        let unpack:Value=serde_json::from_slice(&unpack.body).unwrap();assert_eq!(unpack["ok"],true);
        assert_eq!(unpack["data"]["members"].as_array().unwrap().len(),2);
        let detail=dispatch("/houses/realize-assembly",&serde_json::to_vec(&json!({"assembly":archive,"interiors":true})).unwrap(),&sessions).unwrap();
        let detail:Value=serde_json::from_slice(&detail.body).unwrap();assert_eq!(detail["ok"],true,"{detail}");
        assert_eq!(detail["data"]["members"].as_array().unwrap().len(),2);
        for member in detail["data"]["members"].as_array().unwrap(){
            let units=member["architecture"]["units"].as_array().unwrap();assert_eq!(units.len(),1);
            assert!(!units[0]["access"]["portals"].as_array().unwrap().is_empty());
            assert!(!units[0]["roofs"]["faces"].as_array().unwrap().is_empty());
        }
    }

}
