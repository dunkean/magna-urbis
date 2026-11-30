//! Satellite material tiles in world coordinates. Lighting is applied by the presenter.

mod forest;
mod ground_detail;
mod land;
mod occupation;
mod raster;
pub mod water;

pub use forest::ForestField;
pub use land::LandInputs;
pub use raster::{HeightPyramid, ScalarGrid, ShoreRing};

use forest::CrownCache;
use std::array::from_fn;
use water::RiverTile;

type Point = [f32; 2];
type Color = [f32; 3];

/// A square of texels on a common level grid. Signed indices also address gutters.
#[derive(Clone, Copy, Debug)]
pub struct Tile {
    pub origin: [f32; 2],
    pub pixel_origin: [i32; 2],
    pub metres_per_pixel: f32,
    pub size: usize,
}

impl Tile {
    fn world(self, x: usize, y: usize) -> Point {
        let index = [
            i64::from(self.pixel_origin[0]) + x as i64,
            i64::from(self.pixel_origin[1]) + y as i64,
        ];
        from_fn(|axis| self.origin[axis] + (index[axis] as f32 + 0.5) * self.metres_per_pixel)
    }
}

/// Map-wide affine encoding of elevation in metres.
#[derive(Clone, Copy, Debug)]
pub struct HeightEncoding {
    pub min: f32,
    pub span: f32,
}

/// Contiguous row-major RGBA8 planes of equal length.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct MaterialPlanes {
    pub albedo_canopy: Vec<u8>,
    pub normal_height: Vec<u8>,
    pub water_ice_snow_roughness: Vec<u8>,
}

impl MaterialPlanes {
    pub fn new(size: usize) -> Self {
        let bytes = size
            .checked_mul(size)
            .and_then(|n| n.checked_mul(4))
            .expect("tile dimensions overflow");
        Self {
            albedo_canopy: vec![0; bytes],
            normal_height: vec![0; bytes],
            water_ice_snow_roughness: vec![0; bytes],
        }
    }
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

/// The shoreline-refined, footprint-filtered terrain and the local environment.
#[derive(Clone, Copy, Debug, Default)]
pub struct LandSite {
    pub world: [f32; 2],
    pub inside: bool,
    pub footprint: f32,
    pub height: f32,
    pub gradient: [f32; 2],
    pub temperature: f32,
    pub sand: f32,
    pub moisture: f32,
    pub mineral: f32,
    pub sediment: [f32; 3],
    pub beach: f32,
    pub water_coverage: f32,
    /// Resolved crowns that can overhang the water. Mean canopy cover is a
    /// lighting input. A standalone water sample can supply its cover through
    /// the material sample instead.
    pub resolved_crown: Option<f32>,
}

pub fn bake_land_tile(
    inputs: &LandInputs<'_>,
    tile: Tile,
    encoding: HeightEncoding,
    out: &mut MaterialPlanes,
    parallel: bool,
) {
    bake_tile_with(inputs, tile, encoding, out, parallel, |_, sample| sample);
}

/// Produce the complete Satellite material from prepared land and water inputs.
pub fn bake_water_tile(
    inputs: &LandInputs<'_>,
    water: &water::WaterMaterial<'_>,
    tile: Tile,
    encoding: HeightEncoding,
    out: &mut MaterialPlanes,
    parallel: bool,
) {
    bake_tile(
        inputs,
        water.rivers(),
        tile,
        encoding,
        out,
        parallel,
        |site, sample| water::apply(water, site, sample),
    );
}

/// Compose optional terrain layers before encoding the final material.
pub fn bake_tile_with(
    inputs: &LandInputs<'_>,
    tile: Tile,
    encoding: HeightEncoding,
    out: &mut MaterialPlanes,
    parallel: bool,
    compose: impl Fn(LandSite, MaterialSample) -> MaterialSample + Sync,
) {
    bake_tile(inputs, None, tile, encoding, out, parallel, compose);
}

fn bake_tile(
    inputs: &LandInputs<'_>,
    rivers: Option<&RiverTile>,
    tile: Tile,
    encoding: HeightEncoding,
    out: &mut MaterialPlanes,
    parallel: bool,
    compose: impl Fn(LandSite, MaterialSample) -> MaterialSample + Sync,
) {
    assert!(tile.size > 0 && tile.metres_per_pixel.is_finite() && tile.metres_per_pixel > 0.0);
    assert!(tile.origin.iter().all(|v| v.is_finite()));
    assert!(encoding.min.is_finite() && encoding.span.is_finite() && encoding.span > 0.0);
    let stride = tile.size.checked_mul(4).expect("row overflow");
    let bytes = stride
        .checked_mul(tile.size)
        .expect("tile dimensions overflow");
    assert_eq!(out.albedo_canopy.len(), bytes);
    assert_eq!(out.normal_height.len(), bytes);
    assert_eq!(out.water_ice_snow_roughness.len(), bytes);
    let sampler = inputs.tile(tile).with_rivers(rivers);
    let write =
        |cache: &mut CrownCache,
         (y, ((albedo, relief), masks)): (usize, ((&mut [u8], &mut [u8]), &mut [u8]))| {
            for x in 0..tile.size {
                let world = tile.world(x, y);
                let (site, sample) = sampler.sample(world, cache);
                let m = if site.inside {
                    compose(site, sample)
                } else {
                    sample
                };
                let i = x * 4;
                let [r, g, b] = m.albedo.map(unorm);
                albedo[i..i + 4].copy_from_slice(&[r, g, b, unorm(m.canopy)]);
                let elevation = (((m.height - encoding.min) / encoding.span).clamp(0.0, 1.0)
                    * 65535.0)
                    .round() as u16;
                let [high, low] = elevation.to_be_bytes();
                relief[i..i + 4].copy_from_slice(&[
                    unorm(0.5 + 0.5 * m.normal[0]),
                    unorm(0.5 + 0.5 * m.normal[1]),
                    high,
                    low,
                ]);
                masks[i..i + 4].copy_from_slice(&[
                    unorm(m.liquid),
                    unorm(m.ice),
                    unorm(m.snow),
                    unorm(m.roughness),
                ]);
            }
        };

    #[cfg(any(not(target_arch = "wasm32"), feature = "threads"))]
    if parallel {
        use rayon::prelude::*;
        out.albedo_canopy
            .par_chunks_exact_mut(stride)
            .zip(out.normal_height.par_chunks_exact_mut(stride))
            .zip(out.water_ice_snow_roughness.par_chunks_exact_mut(stride))
            .enumerate()
            .with_min_len(8)
            .for_each_init(CrownCache::default, write);
        return;
    }
    let _ = parallel;
    let mut cache = CrownCache::default();
    out.albedo_canopy
        .chunks_exact_mut(stride)
        .zip(out.normal_height.chunks_exact_mut(stride))
        .zip(out.water_ice_snow_roughness.chunks_exact_mut(stride))
        .enumerate()
        .for_each(|row| write(&mut cache, row));
}

fn unorm(value: f32) -> u8 {
    (value.clamp(0.0, 1.0) * 255.0).round() as u8
}

fn mix(a: f32, b: f32, t: f32) -> f32 {
    a + (b - a) * t
}

fn mix_color(a: Color, b: Color, t: f32) -> Color {
    from_fn(|i| mix(a[i], b[i], t))
}

fn tint(a: Color, b: Color) -> Color {
    from_fn(|i| a[i] * b[i])
}

fn to_linear(color: Color) -> Color {
    color.map(|v| v.max(0.0).powf(2.2))
}

fn to_display(color: Color) -> Color {
    color.map(|v| v.max(0.0).powf(1.0 / 2.2))
}

fn dot(a: Point, b: Point) -> f32 {
    a[0] * b[0] + a[1] * b[1]
}

fn length(v: Point) -> f32 {
    dot(v, v).sqrt()
}

fn dot3(a: Color, b: Color) -> f32 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

fn unit(v: Color) -> Color {
    let scale = dot3(v, v).sqrt().recip();
    v.map(|x| x * scale)
}

fn smooth(a: f32, b: f32, x: f32) -> f32 {
    let t = ((x - a) / (b - a)).clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[cfg(test)]
mod tests;
