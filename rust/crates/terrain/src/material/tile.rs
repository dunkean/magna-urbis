use serde::{Deserialize, Serialize};
use std::array::from_fn;

use super::{MaterialError, MaterialIdentity, Point};

const MAX_PADDED_SIDE: u16 = 1024;

/// A square of texels on a common level grid. Signed indices also address gutters.
#[derive(Clone, Copy, Debug)]
pub struct Tile {
    pub origin: [f32; 2],
    pub pixel_origin: [i32; 2],
    pub metres_per_pixel: f32,
    pub size: usize,
}

impl Tile {
    pub(super) fn world(self, x: usize, y: usize) -> Point {
        let index = [
            i64::from(self.pixel_origin[0]) + x as i64,
            i64::from(self.pixel_origin[1]) + y as i64,
        ];
        from_fn(|axis| self.origin[axis] + (index[axis] as f32 + 0.5) * self.metres_per_pixel)
    }
}

/// Signed address of the northwest interior texel. The returned planes include the gutter.
#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct TileRequest {
    pub source_handle: u32,
    pub material_identity: MaterialIdentity,
    pub request_id: u32,
    pub level: u32,
    pub signed_pixel_origin: [i32; 2],
    pub interior_size: u16,
    pub gutter: u16,
    pub metres_per_texel: f32,
}

impl TileRequest {
    pub(super) fn padded(self, origin: Point) -> Result<Tile, MaterialError> {
        let Some(side) = self
            .gutter
            .checked_mul(2)
            .and_then(|g| self.interior_size.checked_add(g))
        else {
            return Err(MaterialError::InvalidAddress);
        };
        let [Some(x), Some(y)] = self
            .signed_pixel_origin
            .map(|index| index.checked_sub(i32::from(self.gutter)))
        else {
            return Err(MaterialError::InvalidAddress);
        };
        if self.interior_size == 0
            || side > MAX_PADDED_SIDE
            || !self.metres_per_texel.is_finite()
            || self.metres_per_texel <= 0.0
            || [x, y]
                .iter()
                .any(|&v| v.checked_add(i32::from(side) - 1).is_none())
        {
            return Err(MaterialError::InvalidAddress);
        }
        let tile = Tile {
            origin,
            pixel_origin: [x, y],
            metres_per_pixel: self.metres_per_texel,
            size: usize::from(side),
        };
        if [tile.world(0, 0), tile.world(tile.size - 1, tile.size - 1)]
            .into_iter()
            .flatten()
            .all(f32::is_finite)
        {
            Ok(tile)
        } else {
            Err(MaterialError::InvalidAddress)
        }
    }
}
