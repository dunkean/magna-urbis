use std::sync::Arc;

use super::{
    ForestField, HeightPyramid, LandInputs, MaterialError, ScalarGrid, ShoreRing, SourceIdentity,
    Tile,
    identity::{Digest, Footprint},
    recipe::PreparedPhysical,
    water::{InlandWater, RiverTile, WaterGrid, WaterInputs, WaterMaterial},
};

struct Grid<T> {
    origin: [f32; 2],
    width: f32,
    n: usize,
    data: Vec<T>,
}

impl<T: Copy> Grid<T> {
    fn water(&self) -> WaterGrid<'_, T> {
        WaterGrid::new(
            self.origin,
            [self.n; 2],
            self.width / self.n as f32,
            &self.data,
        )
    }

    fn with_data<U>(&self, data: Vec<U>) -> Grid<U> {
        Grid {
            origin: self.origin,
            width: self.width,
            n: self.n,
            data,
        }
    }
}

impl Grid<f32> {
    fn scalar(&self) -> ScalarGrid<'_> {
        ScalarGrid::new(self.origin, self.width, self.n, &self.data)
    }
}

#[derive(Clone)]
pub struct MaterialSourceBuilder {
    origin: [f32; 2],
    width: f32,
    height: Arc<HeightPyramid>,
    shore: Option<Arc<Grid<[f32; 4]>>>,
    coast: Option<Arc<Grid<f32>>>,
    coast_cells: Option<Arc<Grid<f32>>>,
    lake: Option<Arc<Grid<[f32; 2]>>>,
    lake_paint: Option<Arc<Grid<[u8; 4]>>>,
    lake_land: Option<Arc<Grid<f32>>>,
    forest: Option<ForestField>,
}

fn grid_size(
    origin: [f32; 2],
    width: f32,
    n: usize,
    channels: usize,
    len: usize,
) -> Result<(), MaterialError> {
    if origin
        .iter()
        .all(|v| v.is_finite() && (v + width).is_finite())
        && width.is_finite()
        && width / n as f32 > 0.0
        && width > 0.0
        && n > 0
        && n.checked_mul(n).and_then(|area| area.checked_mul(channels)) == Some(len)
    {
        Ok(())
    } else {
        Err(MaterialError::InvalidGrid)
    }
}

impl MaterialSourceBuilder {
    pub fn new(
        x: f32,
        y: f32,
        width: f32,
        n: usize,
        height: Vec<f32>,
    ) -> Result<Self, MaterialError> {
        grid_size([x, y], width, n, 1, height.len())?;
        if height.iter().any(|v| !v.is_finite()) {
            return Err(MaterialError::InvalidGrid);
        }
        Ok(Self {
            origin: [x, y],
            width,
            height: Arc::new(HeightPyramid::new([x, y], width, n, height)),
            shore: None,
            coast: None,
            coast_cells: None,
            lake: None,
            lake_paint: None,
            lake_land: None,
            forest: None,
        })
    }

    pub fn set_float_raster(
        &mut self,
        kind: &str,
        x: f32,
        y: f32,
        width: f32,
        n: usize,
        data: Vec<f32>,
    ) -> Result<(), MaterialError> {
        let origin = [x, y];
        if data.iter().any(|v| !v.is_finite()) {
            return Err(MaterialError::InvalidGrid);
        }
        grid_size(
            origin,
            width,
            n,
            if kind == "coast" { 1 } else { 2 },
            data.len(),
        )?;
        match kind {
            "shore" => {
                self.shore = Some(Arc::new(Grid {
                    origin,
                    width,
                    n,
                    data: data
                        .chunks_exact(2)
                        .map(|p| [p[0], p[1], 0.0, 0.0])
                        .collect(),
                }))
            }
            "lake" => {
                self.lake = Some(Arc::new(Grid {
                    origin,
                    width,
                    n,
                    data: data.chunks_exact(2).map(|p| [p[0], p[1]]).collect(),
                }))
            }
            "coast" => {
                let cells_per_metre = n as f32 / width;
                self.coast_cells = Some(Arc::new(Grid {
                    origin,
                    width,
                    n,
                    data: data.iter().map(|m| m * cells_per_metre).collect(),
                }));
                self.coast = Some(Arc::new(Grid {
                    origin,
                    width,
                    n,
                    data,
                }));
            }
            _ => return Err(MaterialError::UnknownRaster),
        }
        Ok(())
    }

    pub fn set_byte_raster(
        &mut self,
        kind: &str,
        x: f32,
        y: f32,
        width: f32,
        n: usize,
        data: Vec<u8>,
    ) -> Result<(), MaterialError> {
        let origin = [x, y];
        grid_size(
            origin,
            width,
            n,
            if matches!(kind, "beach" | "lakeCoverage") {
                1
            } else {
                4
            },
            data.len(),
        )?;
        match kind {
            "lakeCoverage" => {
                let coverage = Grid {
                    origin,
                    width,
                    n,
                    data,
                };
                self.lake_land = Some(Arc::new(
                    coverage.with_data(
                        coverage
                            .data
                            .iter()
                            .map(|&a| f32::from(a) / 255.0)
                            .collect(),
                    ),
                ));
                self.lake_paint = Some(Arc::new(
                    coverage.with_data(
                        coverage
                            .data
                            .iter()
                            .map(|&a| {
                                [
                                    0,
                                    (f32::from(a) * 0.30).round() as u8,
                                    (f32::from(a) * 0.36).round() as u8,
                                    a,
                                ]
                            })
                            .collect(),
                    ),
                ));
            }
            "forest" | "occupation" | "landDetail" => {
                let field = self
                    .forest
                    .take()
                    .unwrap_or_else(|| ForestField::land_only(self.origin, self.width));
                self.forest = Some(match kind {
                    "forest" => field.with_stands(origin, width, n, &data),
                    "occupation" => field.with_occupation(origin, width, n, &data),
                    _ => field.with_land_detail(origin, width, n, &data),
                });
            }
            "bank" => {
                let Some(field) = self.forest.as_ref() else {
                    return Err(MaterialError::InvalidGrid);
                };
                if !field.accepts_bank(origin, width, n) {
                    return Err(MaterialError::InvalidGrid);
                }
                self.forest = self.forest.take().map(|field| field.with_bank(&data));
            }
            "beach" => {
                let field = self
                    .forest
                    .take()
                    .unwrap_or_else(|| ForestField::land_only(self.origin, self.width));
                self.forest = Some(field.with_beach(origin, width, n, data));
            }
            _ => return Err(MaterialError::UnknownRaster),
        }
        Ok(())
    }
}

/// A complete source registered by one transport. Shares immutable products across revisions.
pub struct RegisteredSource {
    pub(super) handle: u32,
    pub(super) identity: Option<SourceIdentity>,
    grids: MaterialSourceBuilder,
}

impl MaterialSourceBuilder {
    pub fn validate_registration(
        source_handle: u32,
        identity: Option<&SourceIdentity>,
    ) -> Result<(), MaterialError> {
        if source_handle == 0
            || identity.is_some_and(|id| id.world.is_empty() || id.products.is_empty())
        {
            return Err(MaterialError::InvalidSource);
        }
        Ok(())
    }

    pub fn register(
        self,
        source_handle: u32,
        identity: Option<SourceIdentity>,
    ) -> Result<Arc<RegisteredSource>, MaterialError> {
        Self::validate_registration(source_handle, identity.as_ref())?;
        Ok(Arc::new(RegisteredSource {
            handle: source_handle,
            identity,
            grids: self,
        }))
    }
}

impl RegisteredSource {
    /// Stage a new source revision while sharing every unchanged grid and mip pyramid.
    pub fn builder(&self) -> MaterialSourceBuilder {
        self.grids.clone()
    }

    pub(super) fn origin(&self) -> [f32; 2] {
        self.grids.origin
    }

    pub(super) fn land(&self, look: &PreparedPhysical) -> LandInputs<'_> {
        let source = &self.grids;
        LandInputs {
            height: &source.height,
            shore: source
                .shore
                .as_deref()
                .map(|s| ShoreRing::new(s.origin, s.width, s.n, &s.data)),
            coast_distance: source.coast_cells.as_deref().map(Grid::scalar),
            inland_water: source
                .lake_land
                .as_deref()
                .filter(|_| look.water.visible && look.water.lakes)
                .map(Grid::scalar),
            bank_ribbon: None,
            forest: source.forest.as_ref(),
            seed: look.seed,
            temperature: look.climate.temperature,
            rainfall: look.climate.rainfall,
            season: look.climate.date,
        }
    }

    pub(super) fn water<'a>(
        &'a self,
        look: &PreparedPhysical,
        tile: Tile,
        rivers: &'a RiverTile,
    ) -> WaterMaterial<'a> {
        let source = &self.grids;
        let water = &look.water;
        WaterMaterial::with_winter(
            WaterInputs {
                seed: look.seed,
                climate: look.water_climate,
                visible: water.visible,
                coastal: source.coast.is_some(),
                coast_distance: source.coast.as_deref().map(Grid::water),
                coast_waves: water.waves,
                inland: source
                    .lake_paint
                    .as_deref()
                    .filter(|_| water.lakes)
                    .map(|r| InlandWater::Painted(r.water())),
                lake: source
                    .lake
                    .as_deref()
                    .filter(|_| water.lakes)
                    .map(Grid::water),
                procedural_lake_shore: water.procedural_lake_shore,
                map_width: source.width,
                lake_drawdown: water.lake_drawdown,
                coarse: tile.metres_per_pixel >= 16.0,
                palette: look.palette,
                ..WaterInputs::default()
            },
            look.winter,
        )
        .with_rivers(rivers, water.river_mouths)
    }

    pub(super) fn dependencies(&self, digest: &mut Digest, look: &PreparedPhysical, tile: Tile) {
        let source = &self.grids;
        let texel = tile.metres_per_pixel;
        let region = Footprint::tile(tile);
        source.height.dependencies(digest, region, texel);
        // Level-six crown centres can reach 1.86 * 16 m outside a sample.
        let roots = region.expand(32.0);
        let coast = if look.water.visible && look.water.waves > 0.0 {
            // The coast sampler looks along the wave direction up to 900 m.
            region.expand(901.0)
        } else {
            roots
        };
        optional_grid(digest, source.coast.as_deref(), coast, 2.0, |d, v| {
            d.f32(*v)
        });
        optional_grid(digest, source.shore.as_deref(), region, 2.0, |d, v| {
            d.f32(v[0]);
            d.f32(v[1]);
        });
        if look.water.visible && look.water.lakes {
            optional_grid(
                digest,
                source.lake.as_deref(),
                region.expand(0.5 * texel),
                4.0,
                |d, v| {
                    d.f32(v[0]);
                    d.f32(v[1]);
                },
            );
            // Fine freshwater samples a freezing band with a maximum reach of 692 m.
            let wet = if texel < 16.0 {
                region.expand(693.0)
            } else {
                roots
            };
            optional_grid(digest, source.lake_paint.as_deref(), wet, 2.0, |d, v| {
                d.bytes(v)
            });
        }
        digest.bytes(&[u8::from(source.forest.is_some())]);
        if let Some(forest) = &source.forest {
            forest.dependencies(digest, roots, texel);
        }
    }
}

fn optional_grid<T>(
    digest: &mut Digest,
    grid: Option<&Grid<T>>,
    region: Footprint,
    taps: f32,
    write: impl Fn(&mut Digest, &T),
) {
    digest.bytes(&[u8::from(grid.is_some())]);
    if let Some(grid) = grid {
        region.expand(taps * grid.width / grid.n as f32).grid(
            digest,
            grid.origin,
            grid.width,
            grid.n,
            &grid.data,
            write,
        );
    }
}
