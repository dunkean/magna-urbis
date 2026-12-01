use super::*;
use serde::Deserialize;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fixture {
    source: Source,
    source_identity: SourceIdentity,
    height_encoding: HeightEncoding,
    address: Address,
    capsules: Vec<[f32; 12]>,
    physical: MaterialRecipe,
    flat: MaterialRecipe,
    flat_constants: [[u8; 4]; 3],
}

#[derive(Deserialize)]
struct Source {
    origin: Point,
    width: f32,
    side: usize,
    height: Vec<f32>,
    coast: Vec<f32>,
    forest: Vec<u8>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Address {
    source_handle: u32,
    request_id: u32,
    level: u32,
    signed_pixel_origin: [i32; 2],
    interior_size: u16,
    gutter: u16,
    metres_per_texel: f32,
}

impl Address {
    fn request(&self, material: &ConfiguredMaterial) -> TileRequest {
        TileRequest {
            source_handle: self.source_handle,
            material_identity: material.material_identity(),
            request_id: self.request_id,
            level: self.level,
            signed_pixel_origin: self.signed_pixel_origin,
            interior_size: self.interior_size,
            gutter: self.gutter,
            metres_per_texel: self.metres_per_texel,
        }
    }
}

fn fixture() -> Fixture {
    serde_json::from_str(include_str!("contract_fixture.json")).unwrap()
}

fn register(fixture: &Fixture) -> Arc<RegisteredSource> {
    let source = &fixture.source;
    let [x, y] = source.origin;
    let mut builder =
        MaterialSourceBuilder::new(x, y, source.width, source.side, source.height.clone()).unwrap();
    builder
        .set_float_raster(
            "coast",
            x,
            y,
            source.width,
            source.side,
            source.coast.clone(),
        )
        .unwrap();
    builder
        .set_byte_raster(
            "forest",
            x,
            y,
            source.width,
            source.side,
            source.forest.clone(),
        )
        .unwrap();
    builder
        .register(
            fixture.address.source_handle,
            Some(fixture.source_identity.clone()),
        )
        .unwrap()
}

#[test]
fn material_contract_replays_both_recipes() {
    let fixture = fixture();
    let source = register(&fixture);
    let flat = source
        .configure(fixture.flat.clone(), fixture.height_encoding)
        .unwrap();
    let request = fixture.address.request(&flat);
    let reply = flat.bake_tile(request, &[], false, || false).unwrap();
    assert!(reply.bytes.is_empty());
    assert_eq!(
        reply.header.constant_planes,
        fixture.flat_constants.map(Some)
    );
    assert_eq!(reply.header.layout_version, LAYOUT_VERSION);
    assert_eq!(reply.header.height_encoding, fixture.height_encoding);
    let header = serde_json::to_string(&reply.header).unwrap();
    assert_eq!(
        serde_json::from_str::<TileHeader>(&header).unwrap(),
        reply.header
    );

    let physical = source
        .configure(fixture.physical.clone(), fixture.height_encoding)
        .unwrap();
    let request = fixture.address.request(&physical);
    let serial = physical
        .bake_tile(request, &fixture.capsules, false, || false)
        .unwrap();
    let parallel = physical
        .bake_tile(request, &fixture.capsules, true, || false)
        .unwrap();
    assert_eq!(serial.header, parallel.header);
    assert_eq!(serial.header.constant_planes, [None; 3]);
    assert_eq!(serial.bytes, parallel.bytes);
    assert_eq!(serial.bytes, include_bytes!("checkpoint_summer.rgba"));
    let mut winter = fixture.physical.clone();
    if let MaterialRecipe::Physical { climate, .. } = &mut winter {
        climate.date = 0.0;
    }
    let winter = source.configure(winter, fixture.height_encoding).unwrap();
    let winter_tile = winter
        .bake_tile(
            fixture.address.request(&winter),
            &fixture.capsules,
            false,
            || false,
        )
        .unwrap();
    assert_eq!(winter_tile.bytes, include_bytes!("checkpoint_winter.rgba"));
    assert_eq!(serial.bytes.len(), 13 * 13 * 12);
    assert!(
        serial.bytes[(13 * 13 * 8)..]
            .chunks_exact(4)
            .any(|p| p[0] > 0)
    );
}

#[test]
fn rejects_stale_and_out_of_range_requests_and_discards_cancelled_output() {
    let fixture = fixture();
    let source = register(&fixture);
    let physical = source
        .configure(fixture.physical.clone(), fixture.height_encoding)
        .unwrap();
    let request = fixture.address.request(&physical);
    let mut stale = request;
    stale.source_handle += 1;
    assert_eq!(
        physical.bake_tile(stale, &[], false, || false).unwrap_err(),
        MaterialError::StaleRequest
    );
    let mut invalid = request;
    invalid.signed_pixel_origin[0] = i32::MIN;
    assert_eq!(
        physical
            .bake_tile(invalid, &[], false, || false)
            .unwrap_err(),
        MaterialError::InvalidAddress
    );
    invalid = request;
    invalid.interior_size = 1024;
    assert_eq!(
        physical
            .bake_tile(invalid, &[], false, || false)
            .unwrap_err(),
        MaterialError::InvalidAddress
    );
    let checks = std::sync::atomic::AtomicUsize::new(0);
    let stop = || checks.fetch_add(1, std::sync::atomic::Ordering::Relaxed) >= 5;
    assert_eq!(
        physical
            .bake_tile(request, &fixture.capsules, true, stop)
            .unwrap_err(),
        MaterialError::Cancelled
    );

    let mut wrong = serde_json::to_value(&fixture.flat).unwrap();
    wrong["schemaVersion"] = 2.into();
    let wrong = serde_json::from_value(wrong).unwrap();
    assert!(matches!(
        source.configure(wrong, fixture.height_encoding),
        Err(MaterialError::UnsupportedRecipe)
    ));
    let invalid_encoding = HeightEncoding {
        min: f32::NAN,
        span: 30.0,
    };
    assert!(matches!(
        source.configure(fixture.flat, invalid_encoding),
        Err(MaterialError::InvalidHeightEncoding)
    ));
}

#[test]
fn regional_keys_survive_distant_edits_and_ignore_transport_handles() {
    let fixture = fixture();
    let register_edit = |handle, product: &str, change: [usize; 2]| {
        let side = 64;
        let mut height = vec![1.0; side * side];
        height[change[1] * side + change[0]] = 10.0;
        MaterialSourceBuilder::new(100.0, -50.0, 6400.0, side, height)
            .unwrap()
            .register(
                handle,
                Some(SourceIdentity {
                    world: "same-world".into(),
                    products: product.into(),
                }),
            )
            .unwrap()
            .configure(fixture.physical.clone(), fixture.height_encoding)
            .unwrap()
    };
    let first = register_edit(1, "initial", [63, 63]);
    let second = register_edit(2, "edited", [61, 58]);
    let near = register_edit(3, "near", [1, 1]);
    let request = |handle, material: &ConfiguredMaterial| TileRequest {
        source_handle: handle,
        signed_pixel_origin: [50, 50],
        ..fixture.address.request(material)
    };
    let key = |handle, material: &ConfiguredMaterial| {
        material
            .tile_cache_key(request(handle, material), &[])
            .unwrap()
            .unwrap()
    };
    assert_ne!(first.material_identity(), second.material_identity());
    assert_eq!(key(1, &first), key(2, &second));
    assert_ne!(key(1, &first), key(3, &near));
    let mut repeated = request(1, &first);
    repeated.request_id += 1;
    assert_eq!(
        key(1, &first),
        first.tile_cache_key(repeated, &[]).unwrap().unwrap()
    );
    assert_ne!(
        key(1, &first),
        first
            .tile_cache_key(repeated, &fixture.capsules)
            .unwrap()
            .unwrap()
    );
    repeated.gutter += 1;
    assert_ne!(
        key(1, &first),
        first.tile_cache_key(repeated, &[]).unwrap().unwrap()
    );
}

#[test]
fn raster_patch_keeps_the_old_registration_immutable() {
    let fixture = fixture();
    let source = register(&fixture);
    let mut patch = source.builder();
    let [x, y] = fixture.source.origin;
    patch
        .set_byte_raster(
            "forest",
            x,
            y,
            fixture.source.width,
            fixture.source.side,
            vec![0; 64],
        )
        .unwrap();
    let next = patch.register(18, None).unwrap();
    let before = source
        .configure(fixture.physical.clone(), fixture.height_encoding)
        .unwrap();
    let after = next
        .configure(fixture.physical, fixture.height_encoding)
        .unwrap();
    let request = fixture.address.request(&before);
    let before = before
        .bake_tile(request, &fixture.capsules, false, || false)
        .unwrap();
    let request = TileRequest {
        source_handle: 18,
        material_identity: after.material_identity(),
        ..request
    };
    let after_tile = after
        .bake_tile(request, &fixture.capsules, false, || false)
        .unwrap();
    assert_eq!(before.bytes, include_bytes!("checkpoint_summer.rgba"));
    assert_ne!(before.bytes, after_tile.bytes);
    assert_eq!(
        after.tile_cache_key(request, &fixture.capsules).unwrap(),
        None
    );
}
