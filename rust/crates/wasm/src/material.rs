use magna_urbis_core::material::{
    ConfiguredMaterial, MaterialError, MaterialSourceBuilder, RegisteredSource, TileReply,
};
use magna_urbis_core::material::brushes::{BrushClearance, BrushOptions};
use serde::de::DeserializeOwned;
use std::sync::Arc;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct MaterialSource {
    builder: Option<MaterialSourceBuilder>,
    source: Option<Arc<RegisteredSource>>,
    configured: Option<ConfiguredMaterial>,
}

#[wasm_bindgen]
pub struct MaterialTileOutput {
    tile: TileReply,
}

#[wasm_bindgen]
impl MaterialSource {
    #[wasm_bindgen(constructor)]
    pub fn new(x: f32, y: f32, width: f32, n: usize, height: Vec<f32>) -> Result<Self, JsValue> {
        Ok(Self {
            builder: Some(MaterialSourceBuilder::new(x, y, width, n, height).map_err(js_error)?),
            source: None,
            configured: None,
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
    ) -> Result<(), JsValue> {
        self.builder()?
            .set_float_raster(kind, x, y, width, n, data)
            .map_err(js_error)
    }

    pub fn set_byte_raster(
        &mut self,
        kind: &str,
        x: f32,
        y: f32,
        width: f32,
        n: usize,
        data: Vec<u8>,
    ) -> Result<(), JsValue> {
        self.builder()?
            .set_byte_raster(kind, x, y, width, n, data)
            .map_err(js_error)
    }

    pub fn fork(&self) -> Result<Self, JsValue> {
        let source = self
            .source
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Material source is not registered"))?;
        Ok(Self {
            builder: Some(source.builder()),
            source: None,
            configured: None,
        })
    }

    pub fn register(&mut self, source_handle: u32, identity_json: &str) -> Result<(), JsValue> {
        let identity: Option<magna_urbis_core::material::SourceIdentity> = decode(identity_json)?;
        MaterialSourceBuilder::validate_registration(source_handle, identity.as_ref())
            .map_err(js_error)?;
        let builder = self.builder.take().ok_or_else(registered_error)?;
        self.source = Some(
            builder
                .register(source_handle, identity)
                .map_err(js_error)?,
        );
        Ok(())
    }

    pub fn configure(&mut self, recipe_json: &str, encoding_json: &str) -> Result<String, JsValue> {
        let source = self
            .source
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Material source is not registered"))?;
        let configured = source
            .configure(decode(recipe_json)?, decode(encoding_json)?)
            .map_err(js_error)?;
        let identity = configured.material_identity().to_string();
        self.configured = Some(configured);
        Ok(identity)
    }

    pub fn tile_cache_key(
        &self,
        request_json: &str,
        capsules: &[f32],
    ) -> Result<Option<String>, JsValue> {
        self.configured()?
            .tile_cache_key(decode(request_json)?, records(capsules)?)
            .map_err(js_error)
    }

    pub fn brush_stamps(&self, options_json: &str, geometry_json: &str) -> Result<Vec<f32>, JsValue> {
        let options: BrushOptions = decode(options_json)?;
        let geometry: BrushClearance = decode(geometry_json)?;
        self.configured()?
            .brush_stamps(options, &geometry, || false)
            .map(|plan| plan.packed())
            .map_err(js_error)
    }

    pub fn bake_tile(
        &self,
        request_json: &str,
        capsules: &[f32],
    ) -> Result<MaterialTileOutput, JsValue> {
        self.configured()?
            .bake_tile(
                decode(request_json)?,
                records(capsules)?,
                cfg!(feature = "threads"),
                || false,
            )
            .map(|tile| MaterialTileOutput { tile })
            .map_err(js_error)
    }
}

impl MaterialSource {
    fn builder(&mut self) -> Result<&mut MaterialSourceBuilder, JsValue> {
        self.builder.as_mut().ok_or_else(registered_error)
    }

    fn configured(&self) -> Result<&ConfiguredMaterial, JsValue> {
        self.configured
            .as_ref()
            .ok_or_else(|| JsValue::from_str("Material source is not configured"))
    }
}

#[wasm_bindgen]
impl MaterialTileOutput {
    pub fn header(&self) -> Result<String, JsValue> {
        serde_json::to_string(&self.tile.header).map_err(js_error)
    }

    pub fn take_bytes(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.tile.bytes)
    }
}

fn registered_error() -> JsValue {
    JsValue::from_str("Material source is already registered")
}

fn js_error(error: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&error.to_string())
}

fn decode<T: DeserializeOwned>(json: &str) -> Result<T, JsValue> {
    serde_json::from_str(json).map_err(js_error)
}

fn records(capsules: &[f32]) -> Result<&[[f32; 12]], JsValue> {
    let (records, remainder) = capsules.as_chunks();
    if remainder.is_empty() {
        Ok(records)
    } else {
        Err(js_error(MaterialError::InvalidCapsules))
    }
}
