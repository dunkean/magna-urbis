//! One town building on a flat lot centred at (0, 0), street at +y.
use super::{Parcel, Point, activities, culture, geometry, massing, parcels, roles};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
pub struct Request {
    role: String,
    culture: String,
    width: f64,
    depth: f64,
    seed: String,
    wealth: f64,
    /// Tissue it stands in: core, middle, edge, faubourg or village; a town street when nobody says.
    #[serde(default = "street")]
    zone: String,
    #[serde(default)]
    overrides: Value,
}
fn street() -> String { "middle".into() }

pub fn building(request: Request) -> Result<Value, String> {
    let Request { role, culture, width, depth, seed, wealth, zone, overrides } = request;
    let zone = if role == "dwelling.farm" { "village".into() } else { zone };
    if !(4.0..=200.0).contains(&width) || !(4.0..=200.0).contains(&depth)
        || !(0.0..=1.0).contains(&wealth) || seed.len() > 4000
    {
        return Err("Invalid lot dimensions, wealth or seed.".into());
    }
    if !["core", "middle", "edge", "faubourg", "village"].contains(&zone.as_str()) {
        return Err("Unknown zone.".into());
    }
    let pack = culture::architecture_pack(&culture).ok_or("Unknown building culture.")?;
    if crate::data::doc("services")["labels"].get(&role).is_none() {
        return Err("Unknown building type.".into());
    }
    // A people without such a building answers with its own of the same function.
    let role = super::functions::equivalent(&role, &culture).to_string();
    let function = roles::role_function(&role).unwrap_or_else(|| match role.split('.').next() {
        Some("dwelling") if role == "dwelling.shop" => "mixed",
        Some("dwelling") => "domestic",
        Some("craft") => "workshop",
        Some("storage") => "warehouse",
        Some("open") => "common",
        _ => "collective",
    });
    if matches!(function, "common" | "market" | "open_space") {
        return Err("This type is an open space.".into());
    }
    let (w, d) = (width / 2.0, depth / 2.0);
    let front = [Point { x: -w, y: d }, Point { x: w, y: d }];
    let axis = Point { x: 1.0, y: 0.0 };
    let ctx = activities::LotContext { river: role == "craft.mill", open: true, shore: false };
    let activity = activities::pick(&role, &culture, ctx, &seed).unwrap_or("");
    let form = |name| parcels::standalone::parts(name, &culture, Point { x: 0.0, y: 0.0 },
        axis, Point { x: 0.0, y: -1.0 }, width, depth, wealth, &seed);
    let monument = if role == "defence.tower" {
        form("rural.watchtower").or_else(|| form(&role))
    } else {
        form(&role)
    };
    if role == "defence.tower" && monument.is_none() {
        return Err("A watchtower needs at least 8 m on each side.".into());
    }
    let landmark = monument.is_some() || roles::is_landmark(&role);
    let (parts, house) = if let Some(parts) = monument {
        (parts, None)
    } else {
        let parcel = Parcel {
            shape: geometry::rectangle(-w, -d, w, d), axis, front: Some(front), rank: 1,
            pressure: 0.0, envelope: None, id: "free".into(), parent_ids: vec![], provenance: vec![],
            family: "frontage".into(), reason: String::new(), contacts: vec![], block: 0,
            use_kind: "plot".into(), access: None,
        };
        let tissue = if matches!(zone.as_str(), "middle" | "edge") { "ring" } else { zone.as_str() };
        let morph = [zone.as_str(), tissue, "village", "hamlet", "core"].into_iter().find_map(|recipe| {
            super::resolve(&culture, "culture", recipe, &zone, 1.0, &json!({}), "parcels").ok()
        }).ok_or("No building tradition for this culture.")?;
        let mut occupancy = parcels::Occupancy {
            morph: &morph, zone: &zone, function, role: &role, landmark, party_walls: false,
            wealth, seed: &seed, pack, court_lot: false, court_kept: None, ward: None,
            house: None,
        };
        occupancy.house = parcels::house_of(&parcel, &occupancy, &culture, "");
        // A documented house fills its front from party wall to party wall, or stands against one side of its yard.
        occupancy.party_walls = occupancy.house.is_some();
        let (mut parts, _, house) = parcels::occupation_house(&parcel, &occupancy, None);
        if role == "dwelling.farm" && !parts.is_empty()
            && !massing::pile_house(&culture, activities::culture_arch(&culture))
        {
            super::farmsteads::build(&mut parts, &parcel.shape, &culture, true, true, wealth, &seed, true);
        }
        (parts, house)
    };
    if parts.is_empty() || parts.len() > 512 {
        return Err("No standalone building fits this lot. Try another size or type.".into());
    }
    // How central its district is, and how sought its land: what a town measures for each of its lots.
    let (distance, pressure) = match zone.as_str() { "core" => (0.15, 0.9), "middle" => (0.45, 0.7), "edge" => (0.7, 0.45), "faubourg" => (0.95, 0.25), _ => (2.0, 0.0) };
    let mut pieces = massing::massing(&massing::Input {
        landmark, fronts: &[front], zone: &zone, house, distance, pressure, low_rural: zone == "village",
        archetype: if role == "defence.tower" { "" } else { activity },
        ..massing::Input::for_site(&parts, &culture, &role, function, wealth, &seed)
    });
    if overrides.get("floors").is_some_and(|v| !v.is_null() && !v.is_u64()) {
        return Err("Storeys must be a whole number.".into());
    }
    if overrides.as_object().is_some_and(|o| o.values().any(|v| !v.is_null())) {
        let shapes: Vec<_> = parts.iter().map(|(s, _)| s.clone()).collect();
        super::building_sites::edit_volume(&mut pieces, &shapes, &overrides)?;
    }
    let mut floors = 0;
    let mut height = 0.0_f64;
    let mut out = Vec::new();
    for ((shape, label), piece) in parts.into_iter().zip(pieces.as_array_mut().ok_or("Missing building volumes.")?) {
        for v in std::iter::once(&*piece).chain(piece["volumes"].as_array().into_iter().flatten()).filter(|v| v["minor"] != true) {
            floors = floors.max(v["floors"].as_u64().unwrap_or(0));
            height = height.max(v["eave_m"].as_f64().unwrap_or(0.0) + v["rise_m"].as_f64().unwrap_or(0.0));
        }
        out.push(json!({"label": label, "shape": shape, "massing": piece.take()}));
    }
    Ok(json!({ "parts": out, "function": function, "floors": floors, "height": height, "pack": pack, "role": role }))
}

#[test]
fn free_plot_uses_the_town_forms_and_roofs() {
    let make = |role: &str, culture: &str, overrides: Value| {
        let b = building(Request {
            role: role.into(), culture: culture.into(), width: 12.0, depth: 18.0,
            seed: "preview".into(), wealth: 0.5, zone: "village".into(), overrides,
        }).unwrap();
        assert!(b["height"].as_f64().unwrap() > 0.0);
        for part in b["parts"].as_array().unwrap() {
            let shape = serde_json::from_value(part["shape"].clone()).unwrap();
            assert!(geometry::simple(&shape) && geometry::area(&shape) > 0.0);
            let piece = &part["massing"];
            assert!(piece["roof"].is_string() && piece["eave_m"].as_f64().unwrap() > 0.0);
        }
        b
    };
    for culture in ["european-organic", "chinese"] {
        let tower = make("defence.tower", culture, Value::Null);
        let body = tower["parts"].as_array().unwrap().iter()
            .find(|p| p["label"] == "watch-tower").unwrap();
        assert!(body["massing"]["eave_m"].as_f64().unwrap() >= 8.0);
        assert!(body["massing"]["volumes"].as_array().unwrap().iter().any(|v| v["roof"] == "pyramid"));
        assert_ne!(tower["parts"], make("craft.mill", culture, Value::Null)["parts"]);
        let edited = make("dwelling", culture, json!({"floors": 3, "roof": "RF-FLAT", "infill": "stone", "cladding": "earth"}));
        assert_eq!(edited["floors"], 3);
        let piece = &edited["parts"][0]["massing"];
        for body in std::iter::once(piece).chain(piece["volumes"].as_array().into_iter().flatten()) {
            assert_eq!(body["wall"], "stone");
            assert_eq!(body["cover"], "earth");
        }
        assert_eq!(edited["parts"][0]["massing"]["roof"], "flat");
    }
    let eu = make("dwelling", "european-organic", Value::Null);
    let cn = make("dwelling", "chinese", Value::Null);
    assert_eq!(cn["pack"], "AS-CHI");
    assert_eq!(eu["pack"], "EUR-MED");
    assert_ne!(cn["parts"][0]["massing"], eu["parts"][0]["massing"]);
}

#[test]
fn a_free_plot_of_a_town_takes_a_documented_house() {
    let of = |culture: &str, zone: &str, seed: &str| building(Request {
        role: "dwelling.house".into(), culture: culture.into(), width: 7.0, depth: 22.0, seed: seed.into(), wealth: 0.5, zone: zone.into(), overrides: Value::Null,
    });
    for culture in ["european-organic", "hanseatic", "italian-comune"] {
        let typed = |zone: &str| (0..20).filter(|i| of(culture, zone, &format!("plot-{i}")).unwrap()["parts"][0]["massing"]["front"]["type"].is_string()).count();
        assert!(typed("core") > 15, "{culture}: {} of 20", typed("core"));
        // Their lists say nothing of the villages: those have the houses of the edge.
        assert!(typed("village") > 15, "{culture}: {} of 20", typed("village"));
    }
    assert!(of("hanseatic", "moat", "plot").is_err());
}

/// A lot wider than any type, or too short or crooked for its plan, takes the nearest one.
#[test]
fn no_ordinary_lot_is_left_without_a_documented_house() {
    for culture in ["newar", "medina", "persian", "korean", "japanese-jokamachi", "european-organic", "american-grid"] {
        for width in [5.0, 7.0, 9.0, 10.5, 12.0, 14.0, 17.0] { for depth in [9.0, 14.0, 24.0] { for (k, wealth) in [0.15, 0.5, 0.85].into_iter().enumerate() {
            let b = building(Request {
                role: "dwelling.house".into(), culture: culture.into(), width, depth, seed: format!("lot-{k}"), wealth, zone: "middle".into(), overrides: Value::Null,
            }).unwrap();
            assert!(b["parts"][0]["massing"]["front"]["type"].is_string(), "{culture} {width} x {depth} at {wealth}");
        } } }
    }
}

#[test]
fn a_house_apart_stands_behind_its_yard() {
    let fronts: Vec<Value> = (0..30).map(|k| building(Request {
        role: "dwelling.house".into(), culture: "roman-core".into(), width: 24.0, depth: 40.0, seed: format!("yard-{k}"), wealth: 0.2, zone: "village".into(), overrides: Value::Null,
    }).unwrap()["parts"][0]["massing"]["front"].clone()).collect();
    let front = fronts.iter().find(|f| f["type"] == "villa-rustica").expect("a house of the villages");
    assert_eq!(front["yard"], "wall", "{front}");
    assert!(front["sides"].as_array().unwrap().len() >= 3);
}

#[test]
fn a_documented_plan_lays_every_body_of_its_lot() {
    for (culture, zone, width, depth, types, bodies) in [
        ("medina", "middle", 13.0, 20.0, &["dar-fassi", "dar-notable"][..], 3),
        ("american-suburbia", "edge", 20.0, 36.0, &["minimal-tract-house", "ranch-house", "two-storey-stucco"][..], 1),
    ] {
        let lot = geometry::rectangle(-width / 2.0, -depth / 2.0, width / 2.0, depth / 2.0);
        for k in 0..6 {
            let b = building(Request {
                role: "dwelling.house".into(), culture: culture.into(), width, depth, seed: format!("plan-{k}"), wealth: 0.5, zone: zone.into(), overrides: Value::Null,
            }).unwrap();
            let parts = b["parts"].as_array().unwrap();
            let front = &parts[0]["massing"]["front"];
            assert!(types.contains(&front["type"].as_str().unwrap_or("")), "{culture}: {front}");
            assert!(parts.len() >= bodies, "{culture}: {} bodies", parts.len());
            if culture == "medina" {
                // The gallery round its court, with arches in the house of a notable.
                let small = parts.iter().filter_map(|p| p["massing"]["volumes"].as_array()).flatten().filter(|v| v["minor"] == true).count();
                assert!(small > 6, "{small} parts of a gallery: {front}");
                assert_eq!(front["type"] == "dar-notable", front["galleries"].is_array(), "{front}");
            }
            let shapes: Vec<super::Shape> = parts.iter().map(|p| serde_json::from_value(p["shape"].clone()).unwrap()).collect();
            for (i, a) in shapes.iter().enumerate() {
                let inside: f64 = geometry::intersection(a, &lot).iter().map(geometry::area).sum();
                assert!(inside > 0.96 * geometry::area(a), "{culture}: a body leaves its lot");
                assert!(shapes[..i].iter().all(|o| geometry::intersection(a, o).iter().map(geometry::area).sum::<f64>() < 0.5), "{culture}: two bodies share their ground");
            }
        }
    }
}

#[test]
fn an_arena_stands_on_a_large_lot() {
    for role in ["civic.arena", "civic.amphitheatre"] {
        building(Request { role: role.into(), culture: "roman-core".into(), width: 60.0, depth: 80.0, seed: "arena".into(), wealth: 0.5, zone: "village".into(), overrides: Value::Null }).unwrap();
    }
}

/// A customs hall keeps the storeys its walls can hold, and a plain store has a way in.
#[test]
fn a_public_building_has_walls_for_its_storeys_and_a_door() {
    let of = |role: &str, culture: &str| building(Request {
        role: role.into(), culture: culture.into(), width: 30.0, depth: 36.0, seed: "s1".into(), wealth: 0.6, zone: "middle".into(), overrides: Value::Null,
    }).unwrap();
    for culture in ["gnomish", "hadhrami-tower", "mongol-ordu", "native-plains"] {
        for part in of("civic.customs", culture)["parts"].as_array().unwrap() {
            for v in part["massing"]["volumes"].as_array().into_iter().flatten() {
                let (floors, eave) = (v["floors"].as_u64().unwrap(), v["eave_m"].as_f64().unwrap());
                assert!(floors <= 1 || eave / floors as f64 > 1.3, "{culture} {}: {floors} storeys in {eave} m", part["label"]);
            }
        }
    }
    for culture in ["cyberpunk", "dystopian-brutalism", "futuristic-space-colony"] {
        let store = of("commerce.warehouse", culture);
        assert!(store["parts"].as_array().unwrap().iter().flat_map(|p| p["massing"]["volumes"].as_array().into_iter().flatten()).any(|v| v["openings"] != "none"), "{culture}");
    }
}
