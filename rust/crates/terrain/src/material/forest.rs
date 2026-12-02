//! Retained forest stand and land occupation rasters (RGBA8), read texel by texel by the brush stamp plan.

use super::Point;
use std::{array::from_fn, sync::Arc};

pub(super) struct ByteTexture {
    origin: Point,
    width: f32,
    size: usize,
    texels: Vec<[u8; 4]>,
}

impl ByteTexture {
    fn new(origin: Point, width: f32, size: usize, rgba: &[u8]) -> Self {
        assert!(width.is_finite() && width > 0.0 && size > 0);
        assert_eq!(
            size.checked_mul(size).and_then(|n| n.checked_mul(4)),
            Some(rgba.len())
        );
        Self {
            origin,
            width,
            size,
            texels: rgba
                .chunks_exact(4)
                .map(|p| p.try_into().unwrap())
                .collect(),
        }
    }

    fn cell(&self) -> f32 {
        self.width / self.size as f32
    }

    pub(super) fn brush_texel(&self, world: Point) -> Option<[u8; 4]> {
        let xy = from_fn::<_, 2, _>(|axis| (world[axis] - self.origin[axis]) / self.cell());
        if xy.iter().all(|v| (0.0..self.size as f32).contains(v)) {
            Some(self.texels[xy[1] as usize * self.size + xy[0] as usize])
        } else {
            None
        }
    }
}

/// Stand (cover, height / 50 m, needle share, tone), occupation and holdings rasters, each optional.
#[derive(Clone, Default)]
pub struct ForestField {
    stand: Option<Arc<ByteTexture>>,
    occupation: Option<Arc<ByteTexture>>,
    land_detail: Option<Arc<ByteTexture>>,
}

impl ForestField {
    pub fn with_stands(mut self, origin: Point, width: f32, size: usize, rgba: &[u8]) -> Self {
        self.stand = Some(Arc::new(ByteTexture::new(origin, width, size, rgba)));
        self
    }

    /// RGBA8 occupation: signed open / wood distances, class, clearing.
    pub fn with_occupation(mut self, origin: Point, width: f32, size: usize, rgba: &[u8]) -> Self {
        self.occupation = Some(Arc::new(ByteTexture::new(origin, width, size, rgba)));
        self
    }

    /// RGBA8 holdings: crop, double-angle row direction, signed strip-edge distance.
    pub fn with_land_detail(mut self, origin: Point, width: f32, size: usize, rgba: &[u8]) -> Self {
        self.land_detail = Some(Arc::new(ByteTexture::new(origin, width, size, rgba)));
        self
    }

    pub(super) fn land_occupation(&self) -> Option<(&ByteTexture, Option<&ByteTexture>)> {
        self.occupation
            .as_deref()
            .map(|classes| (classes, self.land_detail.as_deref()))
    }

    /// Stand cover at the texel under `world`, clamped into the stand raster; None without stands.
    pub(super) fn brush_cover(&self, world: Point) -> Option<f32> {
        self.stand.as_deref().map(|stand| {
            let point = from_fn(|axis| {
                world[axis].clamp(
                    stand.origin[axis],
                    stand.origin[axis] + stand.width - stand.cell() * 0.5,
                )
            });
            f32::from(stand.brush_texel(point).map_or(0, |r| r[0])) / 255.0
        })
    }
}
