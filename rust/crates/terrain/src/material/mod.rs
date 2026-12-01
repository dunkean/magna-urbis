//! Retained world material tiles in world coordinates. The presenter applies live lighting.

pub mod brushes;
mod cavern;
mod climate;
mod forest;
mod ground_detail;
mod hillshade;
mod hypsometry;
mod identity;
mod land;
mod occupation;
pub mod painted_map;
pub mod paper;
mod physical;
mod planes;
mod raster;
mod recipe;
mod relief;
mod sampling;
mod snow;
mod source;
mod symbols;
mod tile;
mod tree_brushes;
mod variants;
pub mod water;

pub use cavern::CavernRecipe;
pub use climate::{ClimateZone, PhysicalTerrain, SeasonCalendar};
pub use forest::ForestField;
pub use identity::{MaterialIdentity, SourceIdentity};
pub use land::{LandInputs, LandSite};
pub use planes::{HeightEncoding, LAYOUT_VERSION, MaterialSample, TileHeader, TileReply};
pub use raster::{ScalarGrid, ShoreRing};
pub use recipe::{ClimateRecipe, MaterialRecipe, RECIPE_SCHEMA_VERSION, WaterRecipe};
pub use relief::HeightPyramid;
pub use source::{MaterialSourceBuilder, RegisteredSource};
pub use tile::{Tile, TileRequest};
pub use variants::{Appearance, Diagnostic, ForestAppearance, PaperContext};

use identity::Digest;
use planes::encode;
use recipe::Sampler;
use sampling::{
    Color, Point, dot, dot3, length, mix, mix_color, smooth, tint, to_display, to_linear, unit,
};
use std::fmt;
use std::sync::Arc;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum MaterialError {
    InvalidSource,
    InvalidGrid,
    UnknownRaster,
    UnsupportedRecipe,
    InvalidRecipe,
    InvalidHeightEncoding,
    InvalidAddress,
    StaleRequest,
    InvalidCapsules,
    Cancelled,
}

impl fmt::Display for MaterialError {
    fn fmt(&self, out: &mut fmt::Formatter<'_>) -> fmt::Result {
        out.write_str(match self {
            Self::InvalidSource => "Invalid material source registration",
            Self::InvalidGrid => "Invalid material grid",
            Self::UnknownRaster => "Unknown material raster",
            Self::UnsupportedRecipe => "Unsupported material recipe version",
            Self::InvalidRecipe => "Invalid material recipe parameters",
            Self::InvalidHeightEncoding => "Invalid material height encoding",
            Self::InvalidAddress => "Invalid material tile address",
            Self::StaleRequest => "Material tile request does not match the configured revision",
            Self::InvalidCapsules => "Invalid material river capsule list",
            Self::Cancelled => "Material tile cancelled",
        })
    }
}

impl std::error::Error for MaterialError {}

/// An immutable material revision that shares its source products with other revisions.
pub struct ConfiguredMaterial {
    source: Arc<RegisteredSource>,
    sampler: Sampler,
    encoding: HeightEncoding,
    identity: MaterialIdentity,
    recipe_key: Digest,
    cavern: Option<(CavernRecipe, cavern::Vault)>,
}

impl RegisteredSource {
    pub fn configure(
        self: &Arc<Self>,
        mut recipe: MaterialRecipe,
        encoding: HeightEncoding,
    ) -> Result<ConfiguredMaterial, MaterialError> {
        let sampler = recipe.prepare(encoding)?;
        let cavern = if let Sampler::Physical(look) = &sampler {
            look.cavern.map(|settings| {
                let mask = self.cave().ok_or(MaterialError::InvalidSource)?;
                let vault = cavern::Vault::new(&mask, self.land(look).height, settings.roof);
                Ok((settings, vault))
            }).transpose()?
        } else {
            None
        };
        recipe.canonicalize();
        let mut recipe_key = Digest::new("material-recipe/1");
        recipe_key.text(recipe.module_version());
        if let Some(version) = recipe.terrain_version() {
            recipe_key.text(version);
        }
        if let Some(version) = recipe.appearance_version() {
            recipe_key.text(version);
        }
        recipe_key.text(&serde_json::to_string(&recipe).map_err(|_| MaterialError::InvalidRecipe)?);
        recipe_key.f32(encoding.min);
        recipe_key.f32(encoding.span);

        let mut revision = Digest::new("material-revision/1");
        revision.bytes(&recipe_key.value().to_le_bytes());
        if let Some(source) = &self.identity {
            revision.text(&source.world);
            revision.text(&source.products);
        } else {
            // Session-local validation still works when persistence is disabled.
            revision.u32(self.handle);
        }
        for coord in self.origin() {
            revision.f32(coord);
        }
        Ok(ConfiguredMaterial {
            source: Arc::clone(self),
            sampler,
            encoding,
            identity: MaterialIdentity(revision.value()),
            recipe_key,
            cavern,
        })
    }
}

impl ConfiguredMaterial {
    pub fn material_identity(&self) -> MaterialIdentity {
        self.identity
    }

    pub fn bake_tile(
        &self,
        request: TileRequest,
        capsules: &[[f32; 12]],
        parallel: bool,
        cancelled: impl Fn() -> bool + Sync,
    ) -> Result<TileReply, MaterialError> {
        let tile = self.check_request(request)?;
        if cancelled() {
            return Err(MaterialError::Cancelled);
        }
        let mut header = TileHeader {
            request,
            layout_version: LAYOUT_VERSION,
            height_encoding: self.encoding,
            constant_planes: [None; 3],
        };
        let bytes = match &self.sampler {
            Sampler::Illustration(look) => brushes::render(
                self.source.brush_inputs(), look, tile, self.encoding, parallel, &cancelled,
            )?,
            Sampler::Paper(look) => self.bake_paper(look, tile, parallel, &cancelled)?,
            Sampler::PaintedMap(look) => self.bake_painted_map(look, tile, capsules, parallel, &cancelled)?,
            Sampler::Flat { albedo, height } => {
                let sample = MaterialSample {
                    albedo: *albedo,
                    height: *height,
                    ..MaterialSample::default()
                };
                header.constant_planes = encode(sample, self.encoding).map(Some);
                Vec::new()
            }
            Sampler::Physical(look) => {
                let capsules = active_capsules(look.water.visible, capsules)?;
                let rivers = look.water.rivers(tile, capsules)?;
                if cancelled() {
                    return Err(MaterialError::Cancelled);
                }
                let land = self.source.land(look);
                let water = self.source.water(look, tile, &rivers);
                let stride = tile.size * tile.size * 4;
                let mut bytes = vec![0; stride * 3];
                let (albedo, rest) = bytes.split_at_mut(stride);
                let (relief, masks) = rest.split_at_mut(stride);
                let planes = [albedo, relief, masks];
                if let Some((settings, vault)) = &self.cavern {
                    let mask = self.source.cave().ok_or(MaterialError::InvalidSource)?;
                    cavern::render(
                        &land, &mask, vault, *settings,
                        matches!(look.appearance, Some(Appearance::PaperWash { .. })),
                        &water, tile, self.encoding, planes, parallel, &cancelled,
                    )?;
                } else {
                    physical::render(
                        &land, look.season, look.appearance.as_ref(), look.forest,
                        &water, tile, self.encoding, planes, parallel, &cancelled,
                    )?;
                }
                bytes
            }
        };
        if cancelled() {
            return Err(MaterialError::Cancelled);
        }
        Ok(TileReply { header, bytes })
    }

    /// May sample retained dependencies, so call only when the transport can use a disk key.
    pub fn tile_cache_key(
        &self,
        request: TileRequest,
        capsules: &[[f32; 12]],
    ) -> Result<Option<String>, MaterialError> {
        let tile = self.check_request(request)?;
        let Some(source) = &self.source.identity else {
            return Ok(None);
        };
        let mut key = Digest::new("material-tile/1");
        key.bytes(&self.recipe_key.value().to_le_bytes());
        key.text(&source.world);
        key.u32(u32::from(LAYOUT_VERSION));
        key.u32(request.level);
        for coord in request.signed_pixel_origin {
            key.bytes(&coord.to_le_bytes());
        }
        key.u32(u32::from(request.interior_size));
        key.u32(u32::from(request.gutter));
        key.f32(request.metres_per_texel);
        if let Sampler::Illustration(look) = &self.sampler {
            self.source.brush_dependencies(&mut key, tile, look.wash.is_some());
        }
        if let Sampler::Paper(look) = &self.sampler {
            self.source.paper_dependencies(&mut key, look, tile);
        }
        if let Sampler::PaintedMap(look) = &self.sampler {
            self.painted_map_dependencies(&mut key, look, tile, capsules)?;
        }
        if let Sampler::Physical(look) = &self.sampler {
            let capsules = active_capsules(look.water.visible, capsules)?;
            self.source.dependencies(&mut key, look, tile);
            if let Some((_, vault)) = &self.cavern {
                self.source.cave_dependencies(&mut key, tile);
                vault.dependencies(&mut key, tile);
            }
            key.u32(capsules.len() as u32);
            for capsule in capsules {
                for &value in capsule {
                    key.f32(value);
                }
            }
        }
        Ok(Some(format!("t1-{:032x}", key.value())))
    }

    fn check_request(&self, request: TileRequest) -> Result<Tile, MaterialError> {
        if request.source_handle != self.source.handle || request.material_identity != self.identity
        {
            return Err(MaterialError::StaleRequest);
        }
        request.padded(self.source.origin())
    }
}

fn active_capsules(visible: bool, capsules: &[[f32; 12]]) -> Result<&[[f32; 12]], MaterialError> {
    if !visible {
        return Ok(&[]);
    }
    const MAX_CAPSULES: usize = 131_072;
    if capsules.len() > MAX_CAPSULES || capsules.iter().flatten().any(|v| !v.is_finite()) {
        return Err(MaterialError::InvalidCapsules);
    }
    Ok(capsules)
}

#[cfg(test)]
use physical::{bake_land_tile, bake_water_tile};
#[cfg(test)]
use planes::MaterialPlanes;
#[cfg(test)]
mod contract_tests;
#[cfg(test)]
mod tests;
