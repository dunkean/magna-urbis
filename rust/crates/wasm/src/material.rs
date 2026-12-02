//! The brush stamp planner of the page's stamp worker (web/src/v2/display/stampPlan.worker.ts): the world grids once,
//! then one stamp plan per illustrated look. The ground itself is baked on the GPU.
use magna_urbis_core::material::brushes::{BrushClearance, BrushOptions};
use magna_urbis_core::material::{MaterialSourceBuilder, RegisteredSource};
use serde::de::DeserializeOwned;
use std::sync::Arc;
use wasm_bindgen::prelude::*;

#[wasm_bindgen]
pub struct MaterialSource {
    builder: Option<MaterialSourceBuilder>,
    source: Option<Arc<RegisteredSource>>,
}

#[wasm_bindgen]
impl MaterialSource {
    #[wasm_bindgen(constructor)]
    pub fn new(x: f32, y: f32, width: f32, n: usize, height: Vec<f32>) -> Result<Self, JsValue> {
        Ok(Self {
            builder: Some(MaterialSourceBuilder::new(x, y, width, n, height).map_err(js_error)?),
            source: None,
        })
    }

    pub fn set_float_raster(&mut self, kind: &str, x: f32, y: f32, width: f32, n: usize, data: Vec<f32>) -> Result<(), JsValue> {
        self.builder()?.set_float_raster(kind, x, y, width, n, data).map_err(js_error)
    }

    pub fn set_byte_raster(&mut self, kind: &str, x: f32, y: f32, width: f32, n: usize, data: Vec<u8>) -> Result<(), JsValue> {
        self.builder()?.set_byte_raster(kind, x, y, width, n, data).map_err(js_error)
    }

    /// A new source sharing this one's grids, for a patch of some rasters.
    pub fn fork(&self) -> Result<Self, JsValue> {
        Ok(Self { builder: Some(self.registered()?.builder()), source: None })
    }

    pub fn register(&mut self, source_handle: u32) -> Result<(), JsValue> {
        let builder = self.builder.take().ok_or_else(|| JsValue::from_str("Material source is already registered"))?;
        self.source = Some(builder.register(source_handle).map_err(js_error)?);
        Ok(())
    }

    pub fn brush_stamps(&self, seed: u32, options_json: &str, geometry_json: &str) -> Result<Vec<f32>, JsValue> {
        let options: BrushOptions = decode(options_json)?;
        let geometry: BrushClearance = decode(geometry_json)?;
        self.registered()?.brush_stamps(seed, options, &geometry, || false).map(|plan| plan.packed()).map_err(js_error)
    }
}

impl MaterialSource {
    fn builder(&mut self) -> Result<&mut MaterialSourceBuilder, JsValue> {
        self.builder.as_mut().ok_or_else(|| JsValue::from_str("Material source is already registered"))
    }

    fn registered(&self) -> Result<&Arc<RegisteredSource>, JsValue> {
        self.source.as_ref().ok_or_else(|| JsValue::from_str("Material source is not registered"))
    }
}

fn js_error(error: impl std::fmt::Display) -> JsValue {
    JsValue::from_str(&error.to_string())
}

fn decode<T: DeserializeOwned>(json: &str) -> Result<T, JsValue> {
    serde_json::from_str(json).map_err(js_error)
}
