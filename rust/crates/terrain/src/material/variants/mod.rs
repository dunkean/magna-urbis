//! Appearance stages over the shared physical land and water samples.

mod diagnostic;
mod multiscale;
mod neural;
mod paper_wash;

use serde::{Deserialize, Serialize};

use super::{Color, LandSite, MaterialSample, land::Site};
pub use diagnostic::Diagnostic;
pub(super) use diagnostic::DiagnosticSample;
pub(super) use multiscale::brush;
pub(super) use neural::blend_forest as blend_neural_forest;
pub use paper_wash::PaperContext;

pub(super) const VERSION: &str = "physical-appearance/1";

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase", deny_unknown_fields)]
pub enum Appearance {
    Diagnostic { channel: Diagnostic },
    Neural,
    Multiscale { brushes: bool },
    PaperWash { paper: [f32; 3], grain: f32 },
}

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(deny_unknown_fields)]
pub struct ForestAppearance {
    pub floor: bool,
    pub crowns: bool,
}

impl Default for ForestAppearance {
    fn default() -> Self {
        Self {
            floor: true,
            crowns: true,
        }
    }
}

pub(super) struct LandContext {
    pub site: Site,
    pub seed: u32,
    pub temperature: f32,
    pub rainfall: f32,
    pub open: Color,
    pub closed: Color,
    pub woods: f32,
    pub flats: f32,
    pub beach: f32,
    pub sediment: Color,
    pub diagnostic: DiagnosticSample,
}

impl Appearance {
    pub(super) fn valid(self) -> bool {
        match self {
            Self::PaperWash { paper, grain } => paper
                .into_iter()
                .chain([grain])
                .all(|value| (0.0..=1.0).contains(&value)),
            _ => true,
        }
    }

    pub(super) fn forest_brushes(&self) -> bool {
        matches!(self, Self::Multiscale { brushes: true })
    }

    /// Returns whether the stage supplies its own cover in place of occupation and crowns.
    pub(super) fn apply_land(&self, context: LandContext, material: &mut MaterialSample) -> bool {
        match *self {
            Self::Diagnostic { channel } => {
                material.albedo = diagnostic::land(channel, context.diagnostic, material.snow);
                true
            }
            Self::Neural => {
                neural::apply(context, material);
                false
            }
            Self::Multiscale { .. } => {
                multiscale::apply(context, material);
                false
            }
            Self::PaperWash { .. } => false,
        }
    }

    pub(super) fn finish_land(
        &self,
        site: LandSite,
        seed: u32,
        autumn: f32,
        material: &mut MaterialSample,
    ) {
        match *self {
            Self::PaperWash { paper, grain } => {
                paper_wash::apply(site, seed, autumn, paper, grain, material);
            }
            Self::Multiscale { brushes: true } => multiscale::finish_brushes(site, material),
            _ => {}
        }
    }

    pub(super) fn finish_water(&self, land: MaterialSample, wet: &mut MaterialSample) {
        if let Self::Diagnostic { channel } = *self {
            diagnostic::water(channel, land, wet);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use serde_json::{Value, json};

    use crate::material::{HeightEncoding, MaterialSourceBuilder, SourceIdentity, TileRequest};

    #[test]
    fn physical_looks_share_tile_addresses_and_distinct_cached_planes() {
        let side = 8;
        let heights = (0..side * side)
            .map(|i| 30.0 + 1.5 * (i % side) as f32 + 0.6 * (i % 3) as f32)
            .collect();
        let mut builder = MaterialSourceBuilder::new(0.0, 0.0, 32.0, side, heights).unwrap();
        builder
            .set_byte_raster(
                "forest",
                0.0,
                0.0,
                32.0,
                side,
                [145, 100, 25, 128].repeat(side * side),
            )
            .unwrap();
        let source = builder
            .register(
                19,
                Some(SourceIdentity {
                    world: "c3-test".into(),
                    products: "hills-and-woods".into(),
                }),
            )
            .unwrap();
        let encoding = HeightEncoding {
            min: 0.0,
            span: 300.0,
        };
        let fixture: Value =
            serde_json::from_str(include_str!("../contract_fixture.json")).unwrap();
        let base = fixture["physical"].clone();
        let mut colors = BTreeSet::new();
        let mut keys = BTreeSet::new();
        let mut bake = |appearance: Value, forest: Value| {
            let mut wire = base.clone();
            wire["appearance"] = appearance.clone();
            wire["forest"] = forest;
            let configured = source
                .configure(serde_json::from_value(wire).unwrap(), encoding)
                .unwrap();
            let request = TileRequest {
                source_handle: 19,
                material_identity: configured.material_identity(),
                request_id: 1,
                level: 0,
                signed_pixel_origin: [10, 10],
                interior_size: 24,
                gutter: 3,
                metres_per_texel: 0.5,
            };
            let serial = configured.bake_tile(request, &[], false, || false).unwrap();
            let parallel = configured.bake_tile(request, &[], true, || false).unwrap();
            assert_eq!(serial.bytes, parallel.bytes);
            assert_eq!(serial.header, parallel.header);
            assert_eq!(serial.header.constant_planes, [None; 3]);
            assert!(keys.insert(configured.tile_cache_key(request, &[]).unwrap().unwrap()));
            let plane = &serial.bytes[..30 * 30 * 4];
            assert!(
                colors.insert(plane.to_vec()),
                "Appearance {appearance} repeated another albedo plane"
            );
            plane.chunks_exact(4).map(|p| p[3]).max().unwrap()
        };
        assert!(bake(Value::Null, Value::Null) > 0);
        assert_eq!(
            bake(Value::Null, json!({ "floor": true, "crowns": false })),
            0
        );
        for channel in ["substrate", "moisture", "vegetation", "snow"] {
            assert_eq!(
                bake(
                    json!({ "kind": "diagnostic", "channel": channel }),
                    Value::Null
                ),
                0
            );
        }
        assert!(bake(json!({ "kind": "neural" }), Value::Null) > 0);
        bake(
            json!({ "kind": "multiscale", "brushes": false }),
            Value::Null,
        );
        bake(
            json!({ "kind": "multiscale", "brushes": true }),
            Value::Null,
        );
        assert!(
            bake(
                json!({ "kind": "paperWash", "paper": [0.93, 0.89, 0.76], "grain": 0.022 }),
                Value::Null
            ) > 0
        );
    }
}
