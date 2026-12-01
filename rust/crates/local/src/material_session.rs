//! Native transport for the shared terrain material producer.

use super::{ApiResult, CLIENT_PROBE, Reply, Session, Sessions, decode, socket_gone};
use magna_urbis_core::material::{
    ConfiguredMaterial, HeightEncoding, MaterialRecipe, MaterialSourceBuilder, RegisteredSource,
    MaterialIdentity, SourceIdentity, TileRequest,
};
use magna_urbis_core::material::brushes::{BrushClearance, BrushOptions};
use serde::{Deserialize, Serialize};
use serde_json::json;
use std::{
    collections::HashSet,
    net::TcpStream,
    sync::{
        Arc, Mutex,
        atomic::{AtomicBool, AtomicU32, Ordering},
    },
    time::{Duration, Instant},
};

pub(crate) const PATH: &str = "/terrain/material";
const MAX_HEADER: usize = 16 * 1024;
const MAX_RASTER_SIDE: usize = 8192;
const MAX_TILE_BYTES: usize = 3 * 4 * 1024 * 1024;
const MAX_CAPSULE_BYTES: usize = 16 * 1024 * 1024;
const MISSING: &str =
    "[material_source_missing] Retained material source expired; register it again.";
const SUPERSEDED: &str = "[material_superseded] The material revision has been superseded.";
static NEXT_SOURCE: AtomicU32 = AtomicU32::new(1);

#[derive(Default)]
pub(super) struct MaterialSession {
    retained: Option<Retained>,
}

struct Retained {
    handle: u32,
    source: Arc<RegisteredSource>,
    revision: Option<Arc<Revision>>,
}

impl Drop for Retained {
    fn drop(&mut self) {
        if let Some(revision) = &self.revision {
            revision.cancelled.store(true, Ordering::Relaxed);
        }
    }
}

struct Revision {
    prepared: ConfiguredMaterial,
    recipe: MaterialRecipe,
    encoding: HeightEncoding,
    cancelled: AtomicBool,
}

impl Revision {
    fn new(
        source: &Arc<RegisteredSource>,
        recipe: MaterialRecipe,
        encoding: HeightEncoding,
    ) -> ApiResult<Arc<Self>> {
        let prepared = source
            .configure(recipe.clone(), encoding)
            .map_err(|error| error.to_string())?;
        Ok(Arc::new(Self {
            prepared,
            recipe,
            encoding,
            cancelled: AtomicBool::new(false),
        }))
    }
}

#[derive(Deserialize)]
struct Request {
    session: String,
    #[serde(flatten)]
    operation: Operation,
}

#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "camelCase", rename_all_fields = "camelCase")]
enum Operation {
    Register {
        previous_source_handle: Option<u32>,
        source_identity: Option<SourceIdentity>,
        rasters: Vec<Raster>,
    },
    Configure {
        source_handle: u32,
        recipe: MaterialRecipe,
        height_encoding: HeightEncoding,
    },
    Tile {
        request: TileRequest,
        #[serde(default)]
        key_only: bool,
    },
    BrushStamps {
        source_handle: u32,
        material_identity: MaterialIdentity,
        options: BrushOptions,
    },
    Release {
        source_handle: u32,
    },
}

#[derive(Clone, Copy, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "camelCase")]
enum RasterKind {
    Height,
    Shore,
    Coast,
    Lake,
    LakeCoverage,
    Forest,
    Bank,
    Occupation,
    LandDetail,
    Beach,
    Cave,
}

impl RasterKind {
    fn descriptor(self) -> (&'static str, usize, bool) {
        match self {
            Self::Height => ("height", 1, true),
            Self::Shore => ("shore", 2, true),
            Self::Coast => ("coast", 1, true),
            Self::Lake => ("lake", 2, true),
            Self::LakeCoverage => ("lakeCoverage", 1, false),
            Self::Forest => ("forest", 4, false),
            Self::Bank => ("bank", 4, false),
            Self::Occupation => ("occupation", 4, false),
            Self::LandDetail => ("landDetail", 4, false),
            Self::Beach => ("beach", 1, false),
            Self::Cave => ("cave", 1, false),
        }
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Raster {
    kind: RasterKind,
    x: f32,
    y: f32,
    width: f32,
    n: usize,
}

pub(crate) fn handle(body: &[u8], sessions: &Mutex<Sessions>) -> ApiResult<Reply> {
    let (header, bytes) = unframe(body)?;
    let Request { session, operation } = decode(header)?;
    if session.is_empty() || session.len() > 128 {
        return Err("Invalid material session ID.".into());
    }
    match operation {
        Operation::Register {
            previous_source_handle,
            source_identity,
            rasters,
        } => register(
            sessions,
            &session,
            previous_source_handle,
            source_identity,
            rasters,
            bytes,
        ),
        Operation::Configure {
            source_handle,
            recipe,
            height_encoding,
        } if bytes.is_empty() => {
            configure(sessions, &session, source_handle, recipe, height_encoding)
        }
        Operation::Tile { request, key_only } => tile(sessions, &session, request, key_only, bytes),
        Operation::BrushStamps { source_handle, material_identity, options } => {
            brush_stamps(sessions, &session, source_handle, material_identity, options, bytes)
        }
        Operation::Release { source_handle } if bytes.is_empty() => {
            release(sessions, &session, source_handle)
        }
        _ => Err("Unexpected material request payload.".into()),
    }
}

fn unframe(body: &[u8]) -> ApiResult<(&[u8], &[u8])> {
    let (length, rest) = body
        .split_first_chunk::<4>()
        .ok_or("Missing material request header.")?;
    let length = u32::from_le_bytes(*length) as usize;
    if length == 0 || length > MAX_HEADER {
        return Err("Invalid material request header length.".into());
    }
    rest.split_at_checked(length)
        .ok_or_else(|| "Incomplete material request header.".into())
}

fn frame(header: impl Serialize, bytes: Vec<u8>) -> ApiResult<Reply> {
    let header = serde_json::to_vec(&header).map_err(|error| error.to_string())?;
    if header.len() > MAX_HEADER || bytes.len() > MAX_TILE_BYTES {
        return Err("Material response exceeds the transport budget.".into());
    }
    let mut body = Vec::with_capacity(4 + header.len() + bytes.len());
    body.extend_from_slice(&(header.len() as u32).to_le_bytes());
    body.extend_from_slice(&header);
    body.extend_from_slice(&bytes);
    Ok(Reply {
        kind: "application/octet-stream",
        body,
    })
}

fn retained(state: &Session, handle: u32) -> ApiResult<&Retained> {
    state
        .material
        .retained
        .as_ref()
        .filter(|retained| retained.handle == handle)
        .ok_or_else(|| MISSING.into())
}

fn existing(sessions: &Mutex<Sessions>, id: &str) -> ApiResult<Arc<Mutex<Session>>> {
    sessions
        .lock()
        .map_err(|_| "Sessions unavailable.")?
        .existing(id)
        .map_err(|_| MISSING.into())
}

fn register(
    sessions: &Mutex<Sessions>,
    id: &str,
    previous: Option<u32>,
    identity: Option<SourceIdentity>,
    rasters: Vec<Raster>,
    bytes: &[u8],
) -> ApiResult<Reply> {
    let entry = previous.map(|_| existing(sessions, id)).transpose()?;
    let (base, old_revision) = if let (Some(handle), Some(entry)) = (previous, &entry) {
        let state = entry.lock().map_err(|_| "Material session unavailable.")?;
        let current = retained(&state, handle)?;
        (Some(Arc::clone(&current.source)), current.revision.clone())
    } else {
        (None, None)
    };

    let builder = load_rasters(
        base.as_deref().map(RegisteredSource::builder),
        rasters,
        bytes,
    )?;
    let handle = NEXT_SOURCE
        .fetch_update(Ordering::Relaxed, Ordering::Relaxed, |value| {
            value.checked_add(1)
        })
        .map_err(|_| "Material source handles exhausted.")?;
    let source = builder
        .register(handle, identity)
        .map_err(|error| error.to_string())?;
    let revision = old_revision
        .as_ref()
        .map(|old| Revision::new(&source, old.recipe.clone(), old.encoding))
        .transpose()?;
    let look = revision
        .as_ref()
        .map(|revision| revision.prepared.material_identity());
    let entry = match entry {
        Some(entry) => entry,
        None => sessions
            .lock()
            .map_err(|_| "Sessions unavailable.")?
            .get(id)?,
    };
    {
        let mut state = entry.lock().map_err(|_| "Material session unavailable.")?;
        if let Some(handle) = previous {
            let current = retained(&state, handle)?;
            if current.revision.as_ref().map(Arc::as_ptr) != old_revision.as_ref().map(Arc::as_ptr)
            {
                return Err(SUPERSEDED.into());
            }
        }
        state.material.retained = Some(Retained {
            handle,
            source,
            revision,
        });
    }
    frame(
        json!({ "sourceHandle": handle, "materialIdentity": look }),
        Vec::new(),
    )
}

fn load_rasters(
    mut builder: Option<MaterialSourceBuilder>,
    rasters: Vec<Raster>,
    mut bytes: &[u8],
) -> ApiResult<MaterialSourceBuilder> {
    if rasters.is_empty() || rasters.len() > 10 {
        return Err("Invalid material raster count.".into());
    }
    let mut seen = HashSet::new();
    for Raster {
        kind,
        x,
        y,
        width,
        n,
    } in rasters
    {
        if n == 0 || n > MAX_RASTER_SIDE || !seen.insert(kind) {
            return Err("Invalid or duplicate material raster.".into());
        }
        let (name, channels, float) = kind.descriptor();
        let length = n * n * channels * if float { 4 } else { 1 };
        let (data, rest) = bytes
            .split_at_checked(length)
            .ok_or("Incomplete material raster.")?;
        bytes = rest;
        if kind == RasterKind::Height {
            if builder.is_some() {
                return Err("Height must lead a full material source registration.".into());
            }
            builder = Some(
                MaterialSourceBuilder::new(x, y, width, n, floats(data))
                    .map_err(|error| error.to_string())?,
            );
        } else {
            let source = builder
                .as_mut()
                .ok_or("The material source requires a height grid.")?;
            if float {
                source.set_float_raster(name, x, y, width, n, floats(data))
            } else {
                source.set_byte_raster(name, x, y, width, n, data.to_vec())
            }
            .map_err(|error| error.to_string())?;
        }
    }
    if !bytes.is_empty() {
        return Err("Unexpected bytes after the material rasters.".into());
    }
    builder.ok_or_else(|| "The material source requires a height grid.".into())
}

fn floats(bytes: &[u8]) -> Vec<f32> {
    bytes
        .as_chunks::<4>()
        .0
        .iter()
        .map(|bytes| f32::from_le_bytes(*bytes))
        .collect()
}

fn configure(
    sessions: &Mutex<Sessions>,
    id: &str,
    handle: u32,
    recipe: MaterialRecipe,
    encoding: HeightEncoding,
) -> ApiResult<Reply> {
    let entry = existing(sessions, id)?;
    let source = {
        let state = entry.lock().map_err(|_| "Material session unavailable.")?;
        Arc::clone(&retained(&state, handle)?.source)
    };
    let incoming = Revision::new(&source, recipe, encoding)?;
    let material_identity = incoming.prepared.material_identity();
    {
        let mut state = entry.lock().map_err(|_| "Material session unavailable.")?;
        let current = state
            .material
            .retained
            .as_mut()
            .filter(|retained| retained.handle == handle)
            .ok_or(MISSING)?;
        if let Some(prior) = current.revision.replace(incoming) {
            prior.cancelled.store(true, Ordering::Relaxed);
        }
    }
    frame(
        json!({ "sourceHandle": handle, "materialIdentity": material_identity, "heightEncoding": encoding }),
        Vec::new(),
    )
}

fn tile(
    sessions: &Mutex<Sessions>,
    id: &str,
    request: TileRequest,
    key_only: bool,
    bytes: &[u8],
) -> ApiResult<Reply> {
    let (records, rest) = bytes.as_chunks::<48>();
    if !rest.is_empty() || bytes.len() > MAX_CAPSULE_BYTES {
        return Err("Invalid material river capsule payload.".into());
    }
    let revision = {
        let entry = existing(sessions, id)?;
        let state = entry.lock().map_err(|_| "Material session unavailable.")?;
        retained(&state, request.source_handle)?
            .revision
            .clone()
            .ok_or("Material source is unconfigured.")?
    };
    if revision.prepared.material_identity() != request.material_identity {
        return Err(SUPERSEDED.into());
    }
    let disconnect = Disconnect::new();
    let cancelled = || {
        revision.cancelled.load(Ordering::Relaxed)
            || disconnect.as_ref().is_some_and(Disconnect::gone)
    };
    if cancelled() {
        return Err(SUPERSEDED.into());
    }
    let capsules: Vec<[f32; 12]> = records
        .iter()
        .map(|row| {
            row.as_chunks::<4>()
                .0
                .first_chunk::<12>()
                .unwrap()
                .map(f32::from_le_bytes)
        })
        .collect();
    if key_only {
        let key = revision
            .prepared
            .tile_cache_key(request, &capsules)
            .map_err(|error| error.to_string())?;
        if cancelled() {
            return Err(SUPERSEDED.into());
        }
        return frame(json!({ "request": request, "cacheKey": key }), Vec::new());
    }
    let reply = revision
        .prepared
        .bake_tile(request, &capsules, true, cancelled)
        .map_err(|error| error.to_string())?;
    if cancelled() {
        return Err(SUPERSEDED.into());
    }
    frame(reply.header, reply.bytes)
}

fn brush_stamps(
    sessions: &Mutex<Sessions>,
    id: &str,
    source_handle: u32,
    material_identity: MaterialIdentity,
    options: BrushOptions,
    bytes: &[u8],
) -> ApiResult<Reply> {
    if bytes.len() > MAX_CAPSULE_BYTES {
        return Err("Brush clearance geometry exceeds the transport budget.".into());
    }
    let revision = {
        let entry = existing(sessions, id)?;
        let state = entry.lock().map_err(|_| "Material session unavailable.")?;
        retained(&state, source_handle)?
            .revision
            .clone()
            .ok_or("Material source is unconfigured.")?
    };
    if revision.prepared.material_identity() != material_identity {
        return Err(SUPERSEDED.into());
    }
    let geometry: BrushClearance = decode(bytes)?;
    let disconnect = Disconnect::new();
    let stamps = revision.prepared.brush_stamps(options, &geometry, || {
        revision.cancelled.load(Ordering::Relaxed) || disconnect.as_ref().is_some_and(Disconnect::gone)
    }).map_err(|error| error.to_string())?;
    let bytes = stamps.packed().into_iter().flat_map(f32::to_le_bytes).collect();
    frame(json!({ "sourceHandle": source_handle, "materialIdentity": material_identity }), bytes)
}

fn release(sessions: &Mutex<Sessions>, id: &str, handle: u32) -> ApiResult<Reply> {
    let entry = sessions
        .lock()
        .map_err(|_| "Sessions unavailable.")?
        .entries
        .get(id)
        .map(|(_, entry)| Arc::clone(entry));
    if let Some(entry) = entry {
        let mut state = entry.lock().map_err(|_| "Material session unavailable.")?;
        if retained(&state, handle).is_ok() {
            state.material.retained = None;
        }
    }
    frame(json!({ "released": true }), Vec::new())
}

/// Poll at most once per 8 ms across all Rayon rows. The HTTP thread writes only after the bake.
struct Disconnect {
    poll: Mutex<(TcpStream, Instant)>,
    closed: AtomicBool,
}

impl Disconnect {
    fn new() -> Option<Self> {
        CLIENT_PROBE.with(|probe| {
            let stream = probe.borrow().as_ref()?.try_clone().ok()?;
            Some(Self {
                poll: Mutex::new((stream, Instant::now())),
                closed: AtomicBool::new(false),
            })
        })
    }

    fn gone(&self) -> bool {
        if self.closed.load(Ordering::Relaxed) {
            return true;
        }
        if let Ok(mut poll) = self.poll.try_lock()
            && Instant::now() >= poll.1
        {
            poll.1 = Instant::now() + Duration::from_millis(8);
            if socket_gone(&poll.0) {
                self.closed.store(true, Ordering::Relaxed);
                return true;
            }
        }
        false
    }
}
