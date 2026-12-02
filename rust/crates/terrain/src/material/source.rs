//! The world grids the brush stamp plan reads, registered once per world and shared across revisions.

use std::sync::Arc;

use super::{ForestField, MaterialError, Point, ScalarGrid, brushes::Inputs};

pub(super) struct Grid<T> {
    origin: Point,
    width: f32,
    n: usize,
    data: Vec<T>,
}

impl<T: Copy> Grid<T> {
    pub(super) fn brush_texel(&self, world: Point) -> Option<T> {
        let pixel = std::array::from_fn::<_, 2, _>(|axis| ((world[axis] - self.origin[axis]) / self.width) * self.n as f32);
        if pixel.iter().all(|v| (0.0..self.n as f32).contains(v)) {
            Some(self.data[pixel[1] as usize * self.n + pixel[0] as usize])
        } else {
            None
        }
    }
}

impl Grid<f32> {
    fn scalar(&self) -> ScalarGrid<'_> {
        ScalarGrid::new(self.origin, self.width, self.n, &self.data)
    }
}

/// Height, coast distance (m), lake field, lake coverage and the forest field; `register` freezes it.
#[derive(Clone)]
pub struct MaterialSourceBuilder {
    height: Arc<Grid<f32>>,
    coast: Option<Arc<Grid<f32>>>,
    lake: Option<Arc<Grid<[f32; 2]>>>,
    lake_land: Option<Arc<Grid<f32>>>,
    forest: Option<ForestField>,
}

fn grid_size(origin: Point, width: f32, n: usize, channels: usize, len: usize) -> Result<(), MaterialError> {
    if origin.iter().all(|v| v.is_finite() && (v + width).is_finite()) && width.is_finite() && width > 0.0 && n > 0 && n.checked_mul(n).and_then(|area| area.checked_mul(channels)) == Some(len) {
        Ok(())
    } else {
        Err(MaterialError::InvalidGrid)
    }
}

impl MaterialSourceBuilder {
    pub fn new(x: f32, y: f32, width: f32, n: usize, height: Vec<f32>) -> Result<Self, MaterialError> {
        grid_size([x, y], width, n, 1, height.len())?;
        if height.iter().any(|h| !h.is_finite()) {
            return Err(MaterialError::InvalidGrid);
        }
        Ok(Self {
            height: Arc::new(Grid { origin: [x, y], width, n, data: height }),
            coast: None,
            lake: None,
            lake_land: None,
            forest: None,
        })
    }

    /// "coast": signed sea distance in metres; "lake": shore field and distance, two floats per texel.
    pub fn set_float_raster(&mut self, kind: &str, x: f32, y: f32, width: f32, n: usize, data: Vec<f32>) -> Result<(), MaterialError> {
        let origin = [x, y];
        if data.iter().any(|v| !v.is_finite()) {
            return Err(MaterialError::InvalidGrid);
        }
        match kind {
            "coast" => {
                grid_size(origin, width, n, 1, data.len())?;
                self.coast = Some(Arc::new(Grid { origin, width, n, data }));
            }
            "lake" => {
                grid_size(origin, width, n, 2, data.len())?;
                self.lake = Some(Arc::new(Grid { origin, width, n, data: data.chunks_exact(2).map(|p| [p[0], p[1]]).collect() }));
            }
            _ => return Err(MaterialError::UnknownRaster),
        }
        Ok(())
    }

    /// "lakeCoverage" (R8 wet coverage) and the RGBA8 forest field rasters "forest", "occupation", "landDetail".
    pub fn set_byte_raster(&mut self, kind: &str, x: f32, y: f32, width: f32, n: usize, data: Vec<u8>) -> Result<(), MaterialError> {
        let origin = [x, y];
        grid_size(origin, width, n, if kind == "lakeCoverage" { 1 } else { 4 }, data.len())?;
        if kind == "lakeCoverage" {
            self.lake_land = Some(Arc::new(Grid { origin, width, n, data: data.iter().map(|&a| f32::from(a) / 255.0).collect() }));
            return Ok(());
        }
        let field = self.forest.clone().unwrap_or_default();
        self.forest = Some(match kind {
            "forest" => field.with_stands(origin, width, n, &data),
            "occupation" => field.with_occupation(origin, width, n, &data),
            "landDetail" => field.with_land_detail(origin, width, n, &data),
            _ => return Err(MaterialError::UnknownRaster),
        });
        Ok(())
    }

    pub fn register(self, source_handle: u32) -> Result<Arc<RegisteredSource>, MaterialError> {
        if source_handle == 0 {
            return Err(MaterialError::InvalidSource);
        }
        Ok(Arc::new(RegisteredSource { grids: self }))
    }
}

/// A complete source registered by the stamp worker. Shares its grids with the revisions forked from it.
pub struct RegisteredSource {
    grids: MaterialSourceBuilder,
}

impl RegisteredSource {
    /// Stage a new source revision while sharing every unchanged grid.
    pub fn builder(&self) -> MaterialSourceBuilder {
        self.grids.clone()
    }

    pub(super) fn brush_inputs(&self) -> Inputs<'_> {
        let source = &self.grids;
        Inputs {
            origin: source.height.origin,
            width: source.height.width,
            height: source.height.scalar(),
            forest: source.forest.as_ref(),
            coast: source.coast.as_deref().map(Grid::scalar),
            lake: source.lake.as_deref(),
            lake_paint: source.lake_land.as_deref().map(Grid::scalar),
        }
    }
}
