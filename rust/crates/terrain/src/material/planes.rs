use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};

use super::{MaterialError, Tile, TileRequest};

pub const LAYOUT_VERSION: u16 = 1;

/// Map-wide affine encoding of elevation in metres.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize, Serialize)]
pub struct HeightEncoding {
    pub min: f32,
    pub span: f32,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TileHeader {
    #[serde(flatten)]
    pub request: TileRequest,
    pub layout_version: u16,
    pub height_encoding: HeightEncoding,
    pub constant_planes: [Option<[u8; 4]>; 3],
}

#[derive(Debug)]
pub struct TileReply {
    pub header: TileHeader,
    /// Full RGBA8 planes in slot order, north-first. Constant slots have no payload.
    pub bytes: Vec<u8>,
}

/// Unlit material before quantization. Normals use [east, south, up].
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MaterialSample {
    pub albedo: [f32; 3],
    pub canopy: f32,
    pub normal: [f32; 3],
    pub height: f32,
    pub liquid: f32,
    pub ice: f32,
    pub snow: f32,
    pub roughness: f32,
}

impl Default for MaterialSample {
    fn default() -> Self {
        Self {
            albedo: [0.0; 3],
            canopy: 0.0,
            normal: [0.0, 0.0, 1.0],
            height: 0.0,
            liquid: 0.0,
            ice: 0.0,
            snow: 0.0,
            roughness: 0.88,
        }
    }
}

pub(super) fn encode(m: MaterialSample, encoding: HeightEncoding) -> [[u8; 4]; 3] {
    let [r, g, b] = m.albedo.map(unorm);
    let elevation =
        (((m.height - encoding.min) / encoding.span).clamp(0.0, 1.0) * 65535.0).round() as u16;
    let [high, low] = elevation.to_be_bytes();
    [
        [r, g, b, unorm(m.canopy)],
        [
            unorm(0.5 + 0.5 * m.normal[0]),
            unorm(0.5 + 0.5 * m.normal[1]),
            high,
            low,
        ],
        [
            unorm(m.liquid),
            unorm(m.ice),
            unorm(m.snow),
            unorm(m.roughness),
        ],
    ]
}

pub(super) fn unorm(value: f32) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

pub(super) fn write_rows<State: Default + Send>(
    [albedo, relief, masks]: [&mut [u8]; 3],
    tile: Tile,
    encoding: HeightEncoding,
    parallel: bool,
    cancelled: impl Fn() -> bool + Sync,
    sample: impl Fn(super::Point, &mut State) -> MaterialSample + Sync,
) -> Result<(), MaterialError> {
    let stride = tile.size * 4;
    let stopped = AtomicBool::new(false);
    let write =
        |state: &mut State,
         (y, ((albedo, relief), masks)): (usize, ((&mut [u8], &mut [u8]), &mut [u8]))| {
            if stopped.load(Ordering::Relaxed) || cancelled() {
                stopped.store(true, Ordering::Relaxed);
                return;
            }
            for x in 0..tile.size {
                let [color, normal, mask] = encode(sample(tile.world(x, y), state), encoding);
                let i = x * 4;
                albedo[i..i + 4].copy_from_slice(&color);
                relief[i..i + 4].copy_from_slice(&normal);
                masks[i..i + 4].copy_from_slice(&mask);
            }
        };

    let serial = |albedo: &mut [u8], relief: &mut [u8], masks: &mut [u8]| {
        let mut state = State::default();
        albedo
            .chunks_exact_mut(stride)
            .zip(relief.chunks_exact_mut(stride))
            .zip(masks.chunks_exact_mut(stride))
            .enumerate()
            .for_each(|row| write(&mut state, row));
    };
    #[cfg(any(not(target_arch = "wasm32"), feature = "threads"))]
    if parallel {
        use rayon::prelude::*;
        albedo
            .par_chunks_exact_mut(stride)
            .zip(relief.par_chunks_exact_mut(stride))
            .zip(masks.par_chunks_exact_mut(stride))
            .enumerate()
            .with_min_len(8)
            .for_each_init(State::default, write);
    } else {
        serial(albedo, relief, masks);
    }
    #[cfg(all(target_arch = "wasm32", not(feature = "threads")))]
    {
        let _ = parallel;
        serial(albedo, relief, masks);
    }
    if stopped.load(Ordering::Relaxed) || cancelled() {
        return Err(MaterialError::Cancelled);
    }
    Ok(())
}

#[cfg(test)]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MaterialPlanes {
    pub albedo_canopy: Vec<u8>,
    pub normal_height: Vec<u8>,
    pub water_ice_snow_roughness: Vec<u8>,
}

#[cfg(test)]
impl MaterialPlanes {
    pub fn new(size: usize) -> Self {
        let bytes = size * size * 4;
        Self {
            albedo_canopy: vec![0; bytes],
            normal_height: vec![0; bytes],
            water_ice_snow_roughness: vec![0; bytes],
        }
    }

    pub(super) fn slices(&mut self) -> [&mut [u8]; 3] {
        [
            &mut self.albedo_canopy,
            &mut self.normal_height,
            &mut self.water_ice_snow_roughness,
        ]
    }
}
